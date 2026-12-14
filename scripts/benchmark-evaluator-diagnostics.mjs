// Alpha 6.5.4.6 step 1: evaluator diagnostics.
//
// Plays mirror games for each policy and Damage Calculation level, records the
// chooser's forecast for every chosen action (benchmarkOutcomeForecast), and
// compares it with the turn that followed:
// - KO reliability: predicted probability that each active Pokemon faints this
//   turn against whether it did, for opposing Pokemon (our KOs) and our own.
// - Damage error: predicted against realised HP lost (fraction of max HP).
// - Opponent prediction: log-loss and top-1 accuracy of the response model
//   against the opponent's actual move or switch.
// Conditional figures keep only scenarios whose opponent actions match what
// really happened, to separate simulator error from prediction error.
//
// Policies default to the Damage Calculation benchmark baseline and the oracle
// (same agent, true opponent builds): the gap between them is the part of the
// error that build uncertainty explains.
//
// Alpha 6.5.5.0 (Prediction measurement):
// - --prediction 1,12,20 runs each Prediction rating (default 12, the neutral profile).
// - --control-policy / --control-prediction replace the mirror with a fixed
//   opponent; only the test player's forecasts are scored, so every rating is
//   graded against the same opponent behaviour. Prediction oracles
//   (attributes-predict-oracle) need a control opponent.
// - Prediction scores now include per-kind reliability (attack, Protect,
//   switch, status), confidence calibration, target accuracy, and our KO
//   forecasts split by what the opposing Pokemon really did.
import {writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {cpus,totalmem} from 'node:os';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {createSpeedPriorModel,excludeEvaluationTeams} from '../src/ai/doubles-speed-priors.mjs';
import {DAMAGE_BENCHMARK_BASELINE,DAMAGE_BENCHMARK_ORACLE,doublesPolicy} from '../src/ai/doubles-policies.mjs';
import {audit,databaseFor,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {buildJointPriorDatabase} from '../src/ai/doubles-build-priors.mjs';
import {createBuildConditioningModel} from '../src/ai/doubles-build-conditioning.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {protection} from '../src/ai/doubles-alpha62-sequence.mjs';
import {turnOutcomes,evaluateForecast,summarizeDiagnostics,planDodges} from './evaluator-diagnostics-core.mjs';
import {runJobs,parseWorkers,isEntryModule} from './parallel-games.mjs';

const singleTarget=m=>{const x=dex.moves.get(m);return x.exists&&x.category!=='Status'&&['normal','any','adjacentFoe'].includes(x.target);};
const statusMoves=new Set(dex.moves.all().filter(m=>m.category==='Status').map(m=>m.id)),moveKind=m=>protection.has(m)?'protect':statusMoves.has(m)?'status':'attack';

// Options. --workers N (default 'auto', see parallel-games.mjs) plays games in parallel;
// results are merged in the same order as a one-worker run.
const DEFAULTS={teams:3,seeds:2,seed:2027,sampleSeed:2029,bk:20,dc:'20',policies:DAMAGE_BENCHMARK_BASELINE+','+DAMAGE_BENCHMARK_ORACLE,maxGames:0,prediction:'12',controlPolicy:'',controlPrediction:0,tc:'12',scenarioBudget:0,out:'reports/alpha6546-evaluator-diagnostics.json',workers:'auto'};
const NAMES={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed',bk:'bk',dc:'dc',policies:'policies','max-games':'maxGames',prediction:'prediction','control-policy':'controlPolicy','control-prediction':'controlPrediction','scenario-budget':'scenarioBudget',out:'out',workers:'workers',tc:'tc'};
function parseOptions(argv){
 const opts={...DEFAULTS};
for(let i=0;i<argv.length;i+=2){const k=NAMES[argv[i].slice(2)],v=argv[i+1];if(!k||v==null)throw Error('Invalid option '+argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
for(const k of ['teams','seeds','seed','sampleSeed','bk','maxGames'])if(!Number.isInteger(opts[k])||opts[k]<(['teams','seeds'].includes(k)?1:0))throw Error('Invalid '+k);
 return opts;
}

// Everything a game needs that follows from the options. Deterministic, so
// every worker rebuilds the same teams, blocks and priors.
function configure(opts){
const levels=String(opts.dc).split(',').map(Number),predictions=String(opts.prediction).split(',').map(Number),tcs=String(opts.tc).split(',').map(Number),policies=String(opts.policies).split(',').map(s=>s.trim()).filter(Boolean);
if(!levels.length||levels.some(x=>!Number.isInteger(x)||x<1||x>20)||opts.bk<1||opts.bk>20)throw Error('Invalid --dc or --bk (1..20)');
if(!predictions.length||predictions.some(x=>!Number.isInteger(x)||x<1||x>20))throw Error('Invalid --prediction (1..20)');
if(!tcs.length||tcs.some(x=>!Number.isInteger(x)||x<1||x>20))throw Error('Invalid --tc (1..20)');
for(const p of policies)if(doublesPolicy(p).agent!=='alpha62')throw Error('Outcome forecasts need an alpha 6.2 policy: '+p);
// A control opponent: given by --control-policy or --control-prediction. The
// control keeps the test DC and BK; its Prediction defaults to 12.
const controlled=!!(opts.controlPolicy||opts.controlPrediction),controlPrediction=opts.controlPrediction||12;
if(controlled){doublesPolicy(opts.controlPolicy||'attributes');if(!Number.isInteger(controlPrediction)||controlPrediction<1||controlPrediction>20)throw Error('Invalid --control-prediction');}
for(const p of policies)if(doublesPolicy(p).options.predictionOracle&&!controlled)throw Error('A prediction oracle needs a control opponent (--control-policy)');
if(controlled&&doublesPolicy(opts.controlPolicy||'attributes').options.predictionOracle)throw Error('The control cannot be a prediction oracle');
// --scenario-budget overrides coverageScenarioCap (coverage policies only).
const neutral=attributeProfile(),tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0,...(opts.scenarioBudget?{coverageScenarioCap:opts.scenarioBudget}:{})};
const profileFor=(dc,prediction=12,tc=12)=>({...neutral,battling:{...neutral.battling,battleKnowledge:opts.bk,damageCalculation:dc,prediction,tacticalCoordination:tc}});
const eligible=[],excluded=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('battle-only form');eligible.push(prepareSpeedBenchmarkTeam(t));}catch(e){excluded.push({title:t.title,reason:String(e.message||e)});}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex);
const db=databaseFor(split.teams),blocks=crossSpeedBlocks(opts.teams,opts.seeds,opts.seed);
 return {levels,predictions,tcs,policies,controlled,controlPrediction,tuning,profileFor,teams,split,db,blocks};
}

// Worker entry point (see parallel-games.mjs): one runner per worker.
export async function createJobRunner(opts){
 const env=configure(opts),{policies,controlled,split}=env;
// Posterior policies (the primary) read a build prior without the sampled teams, like the Speed prior.
const conditioning=[...policies,...(controlled?[opts.controlPolicy||'attributes']:[])].some(p=>doublesPolicy(p).options.buildPosterior)?createBuildConditioningModel({dex,database:buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),config:{cacheLimit:256}}):null;
 return job=>playGame(opts,env,conditioning,job);
}

// One game: returns the game record, its scored forecasts and rows, or an error.
async function playGame(opts,{teams,db,blocks,controlled,controlPrediction,tuning,profileFor},conditioning,{policy,dc,pr,tc=12,blockIndex,role,swap}){
 const block=blocks[blockIndex],evaluations=[],rows=[];let game;
 // With a control, each roster of the block takes the test role once per side.
 const test='R'+block[role],policyOf=k=>controlled&&k!==test?opts.controlPolicy||'attributes':policy;
 const profileOf=k=>controlled&&k!==test?profileFor(dc,controlPrediction):profileFor(dc,pr,tc);
 const player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profileOf('R'+k)}),ids=['R'+block.a,'R'+block.b],decisions=new Map();
 try{
  const result=await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',priorModel:createSpeedPriorModel({dex,database:db}),
   agents:Object.fromEntries(ids.map(id=>[id,policyOf(id)])),tuningByPlayer:Object.fromEntries(ids.map(id=>[id,tuning])),benchmarkOptionsByPlayer:Object.fromEntries(ids.map(id=>[id,{outcomeForecast:true,...(doublesPolicy(policyOf(id)).options.buildPosterior?{buildConditioning:conditioning}:{})}])),benchmarkDecisionDiagnostics:false,timeoutMs:300000,
   onBenchmarkDecision:ctx=>{if(ctx.view.phase!=='move'||ctx.view.forced||controlled&&ctx.playerId!==test)return;if(!ctx.decision.forecast)throw Error('Missing outcome forecast');decisions.set(ctx.playerId+':'+ctx.view.turn,{player:ctx.playerId,side:ctx.side,turn:ctx.view.turn,forecast:ctx.decision.forecast,parts:(ctx.selected?.parts||[]).map(p=>({kind:p.kind,move:p.move,targetLoc:p.targetLoc}))});}});
  if(result.aiStats.errors)throw Error('Battle AI errors: '+result.aiStats.errors);
  const outcomes=turnOutcomes(result.log);let unresolved=0;
  for(const d of decisions.values()){
   const e=evaluateForecast({forecast:d.forecast,side:d.side,outcome:outcomes.get(d.turn),moveKind});
   if(!e){unresolved++;continue;}
   e.dodge=planDodges({parts:d.parts,outcome:outcomes.get(d.turn),side:d.side,singleTarget});
   evaluations.push(e);
   for(const m of e.mons)rows.push({policy,dc,prediction:pr,tc,block:block.id,role,swap,player:d.player,turn:d.turn,...m});
  }
  game={policy,dc,prediction:pr,tc,block:block.id,role,swap,turns:result.turns,winner:result.winner,testWon:controlled?result.winner===test:null,decisions:decisions.size,unresolved,oracleMisses:result.aiStats.byPlayer[test]?.oracleMisses||0,decisionTimes:Object.fromEntries(ids.map(id=>[controlled&&id!==test?'control':id===test?'test':id,result.aiStats.byPlayer[id]?.decisionTimes||[]]))};
 }catch(e){return {error:{policy,dc,prediction:pr,tc,block:block.id,swap,error:String(e.stack||e)}};}
 return {game,evaluations,rows};
}

if(isEntryModule(import.meta.url)){
const opts=parseOptions(process.argv.slice(2));opts.workers=parseWorkers(opts.workers);
const {levels,predictions,tcs,policies,controlled,controlPrediction,teams,split,blocks}=configure(opts);
const games=[],errors=[],rows=[],evaluations=new Map(),started=performance.now();
const group=(policy,dc,pr,tc=12)=>{const k=policy+'@'+dc+'@'+pr+'@'+tc;if(!evaluations.has(k))evaluations.set(k,[]);return evaluations.get(k);};

function save(){
 const summary={};for(const policy of policies){summary[policy]={};for(const dc of levels)for(const pr of predictions)for(const tc of tcs){const gs=games.filter(g=>g.policy===policy&&g.dc===dc&&g.prediction===pr&&(g.tc??12)===tc&&g.testWon!=null),times=k=>{const xs=games.filter(g=>g.policy===policy&&g.dc===dc&&g.prediction===pr&&(g.tc??12)===tc).flatMap(g=>g.decisionTimes?.[k]||[]).sort((a,b)=>a-b);return xs.length?{n:xs.length,mean:xs.reduce((a,b)=>a+b,0)/xs.length,p50:xs[Math.floor(xs.length*.5)],p95:xs[Math.floor(xs.length*.95)]}:null;};summary[policy][(predictions.length>1||pr!==12?dc+'/P'+pr:String(dc))+(tcs.length>1||tc!==12?'/TC'+tc:'')]={...summarizeDiagnostics(group(policy,dc,pr,tc)),decisionMs:controlled?{test:times('test'),control:times('control')}:null,...(controlled?{testWinRate:gs.length?gs.filter(g=>g.testWon).length/gs.length:null,testGames:gs.length,oracleMisses:gs.reduce((n,g)=>n+g.oracleMisses,0)}:{})};}}
 const planned=policies.length*levels.length*predictions.length*tcs.length*blocks.length*2*(controlled?2:1),played=games.length,unresolved=games.reduce((n,g)=>n+g.unresolved,0);
 const report={version:'alpha.6.5.6.1',revision:'evaluator-diagnostics-4',config:{...opts,levels,predictions,tcs,policies,control:controlled?{policy:opts.controlPolicy||'attributes',prediction:controlPrediction}:null},hardware:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,totalMemoryBytes:totalmem()},
  notes:(controlled?'Test player against a fixed control opponent (same DC and BK); only the test player is scored. ':'Mirror games per policy and DC (BK fixed). ')+'Open sheets, no choice noise. Forecasts are for the chosen action. Unconditional averages all scenarios; conditional keeps scenarios matching the realised opponent actions. HP is a fraction of max HP from the spectator log (whole percent). Speed and build priors exclude the sampled teams.',
  teams:teams.map(t=>t.title),training:{teams:split.teams.length,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets},planned,played,complete:played===planned,errors,unresolvedDecisions:unresolved,passed:!errors.length&&played>0,elapsedMs:performance.now()-started,summary,games,rows};
 mkdirSync(dirname(opts.out),{recursive:true});writeFileSync(opts.out+'.tmp',JSON.stringify(report)+'\n');renameSync(opts.out+'.tmp',opts.out);return report;
}

const jobs=[];
for(const policy of policies)for(const dc of levels)for(const pr of predictions)for(const tc of tcs)for(let blockIndex=0;blockIndex<blocks.length;blockIndex++)for(const role of controlled?['a','b']:['a'])for(const swap of [false,true])jobs.push({policy,dc,pr,tc,blockIndex,role,swap});
// --max-games caps the number of games started (a smoke-test limit).
if(opts.maxGames)jobs.length=Math.min(jobs.length,opts.maxGames);
await runJobs({jobs,workers:opts.workers,module:import.meta.url,createJobRunner,setup:opts,onResult:(r,_,job)=>{
 if(r.error)errors.push(r.error);else{games.push(r.game);group(job.policy,job.dc,job.pr,job.tc).push(...r.evaluations);rows.push(...r.rows);}
 if(games.length%8===0)save();
}});
const report=save();
console.log(JSON.stringify({passed:report.passed,played:report.played,planned:report.planned,errors:report.errors.length,unresolvedDecisions:report.unresolvedDecisions,summary:Object.fromEntries(Object.entries(report.summary).map(([p,x])=>[p,Object.fromEntries(Object.entries(x).map(([dc,s])=>[dc,{decisions:s.decisions,decisionMs:s.decisionMs,testWinRate:s.testWinRate,testGames:s.testGames,coverage:s.conditionalCoverage,modelCoverage:s.modelCoverage,scenarioMass:s.scenarioMass,responsePairs:s.responsePairs,koOpp:{n:s.opponent.ko.n,predicted:s.opponent.ko.predictedRate,realized:s.opponent.ko.realizedRate,ece:s.opponent.ko.ece,brier:s.opponent.ko.brier},koOwn:{predicted:s.own.ko.predictedRate,realized:s.own.ko.realizedRate,ece:s.own.ko.ece},damageOpp:s.opponent.damage,damageOwn:s.own.damage,prediction:{n:s.prediction.n,logLoss:s.prediction.logLoss,meanProbability:s.prediction.meanProbability,topAccuracy:s.prediction.topAccuracy,missRate:s.prediction.missRate,confidenceECE:s.prediction.confidence?.ece,target:s.prediction.target,byKind:Object.fromEntries(Object.entries(s.prediction.byKind||{}).map(([k,v])=>[k,{forecast:v.reliability.predictedRate,realized:v.reliability.realizedRate,ece:v.reliability.ece,missRate:v.whenRealized.missRate,meanProbability:v.whenRealized.meanProbability}]))},koByOpponentAction:s.koByOpponentAction}]))]))},null,1));
if(!report.passed)process.exitCode=1;
}
