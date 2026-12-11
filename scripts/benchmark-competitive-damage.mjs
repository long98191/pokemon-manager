// Actual live games: experimental damage choices are submitted to the engine.
// Four games per block balance both physical side and policy/team assignment.
import {writeFileSync,renameSync} from 'node:fs';
import {cpus,totalmem} from 'node:os';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {createSpeedPriorModel,excludeEvaluationTeams} from '../src/ai/doubles-speed-priors.mjs';
import {buildJointPriorDatabase} from '../src/ai/doubles-build-priors.mjs';
import {createBuildConditioningModel} from '../src/ai/doubles-build-conditioning.mjs';
import {createCalibratedEstimator,createProjectionStore,CALIBRATION_REVISION} from '../src/ai/doubles-build-damage-calibrated.mjs';
import {audit,databaseFor,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {knowledgeID as id} from '../src/ai/doubles-knowledge.mjs';
import {hash,rng} from '../src/util.mjs';

import {rankOpponentAwarePreview,chooseOpponentAwarePreview} from '../src/ai/opponent-aware-preview.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
const opts={teams:3,seeds:2,seed:2027,sampleSeed:2029,bk:20,dc:20,model:'conditional4',out:'reports/alpha6542457-competitive.json'};
const names={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed',bk:'bk',dc:'dc',model:'model',out:'out'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
for(const k of ['teams','seeds','seed','sampleSeed','bk','dc'])if(!Number.isInteger(opts[k])||opts[k]<(['seed','sampleSeed'].includes(k)?0:1))throw Error('Invalid '+k);
if(opts.bk>20||opts.dc>20||!['conditional4','fixed8'].includes(opts.model))throw Error('Invalid rating/model');
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:opts.bk,damageCalculation:opts.dc}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
const eligible=[],excluded=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('battle-only form');eligible.push(prepareSpeedBenchmarkTeam(t));}catch(e){excluded.push({title:t.title,reason:String(e.message||e)});}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),started=performance.now();
const db=databaseFor(split.teams),joint=buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),databaseMs=performance.now()-started;

const blocks=crossSpeedBlocks(opts.teams,opts.seeds,opts.seed),picks=new Map(),records=[],failures=[];
const controls={'legacy':'attributes-speed-legacy','pre-damage':'attributes-damage-legacy'};
function selection(k,opp,seed){const key=k+':'+opp;let x=picks.get(key);if(!x){const input={sets:teams[k].sets,view:{sheetMode:'open',opponent:{pokemon:publicSheet(teams[opp].sets).map(sheet=>({species:sheet.species,sheet}))}},dex,profile:neutral,opponentSelection:10},rank=rankOpponentAwarePreview(input);x={input,actions:rank.rows.map(r=>({id:r.actionId,slots:r.slots}))};picks.set(key,x);}
 return chooseOpponentAwarePreview({...x.input,actions:x.actions,r:rng(hash(seed,'R'+k+'-preview'))}).actionId.slice(5);}

const conditioning=createBuildConditioningModel({dex,database:joint,config:{cacheLimit:256}});
function currentSession(){
 const speed=createSpeedPriorModel({dex,database:db}),projectionStore=createProjectionStore(),priors=new Map();let rosterKey='';
 return {priorModel:speed,optimizeObservation:true,optimizeSequence:true,prepareEstimator(view){
  const roster=view.opponent.pokemon.filter(p=>p.sheet&&!p.identityUncertain).map(p=>p.sheet),key=JSON.stringify(roster);
  if(key!==rosterKey){const targets=speed.getTeam(view);priors.clear();for(const sheet of roster){const k=id(sheet.species),target=targets[k]?.distributions.build;if(target)priors.set(k,conditioning.infer(sheet,{roster,speed:target}).models['speed-reconciled']);}rosterKey=key;}
  return args=>createCalibratedEstimator({...args,priors,projectionStore,mode:opts.model,pipeline:true});
 }};
}
const stats=xs=>{const a=xs.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?{n:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)}:null;};
const point=r=>r.winner===null?.5:Number(r.winner===r.testId);
function summarize(control){
 const rs=records.filter(r=>r.control===control),points=rs.map(point),means=blocks.map(b=>rs.filter(r=>r.block===b.id)).filter(a=>a.length===4).map(a=>a.reduce((n,r)=>n+point(r),0)/4),byTeam={};
 for(const r of rs){const x=byTeam[r.testId]??={games:0,points:0,wins:0};x.games++;x.points+=point(r);x.wins+=Number(point(r)===1);}
 const counters=rs.reduce((a,r)=>{for(const [k,v] of Object.entries(r.coverage))a[k]=(a[k]||0)+v;return a;},{});
 return {completed:rs.length,planned:blocks.length*4,wins:points.filter(x=>x===1).length,losses:points.filter(x=>x===0).length,draws:points.filter(x=>x===.5).length,pointRate:points.length?points.reduce((n,x)=>n+x,0)/points.length:null,completeBlocks:means.length,blockPointRates:means,byTeam,turns:stats(rs.map(r=>r.turns)),currentMs:stats(rs.flatMap(r=>r.currentMs)),controlMs:stats(rs.flatMap(r=>r.controlMs)),currentCompleteMs:stats(rs.flatMap(r=>r.currentCompleteMs)),controlCompleteMs:stats(rs.flatMap(r=>r.controlCompleteMs)),coverage:counters};
}
function save(){const summary=Object.fromEntries(Object.keys(controls).map(k=>[k,summarize(k)])),planned=blocks.length*4*Object.keys(controls).length,complete=records.length===planned,passed=complete&&!failures.length&&Object.values(summary).every(s=>s.coverage.eligible>0&&s.coverage.eligible===s.coverage.covered&&(opts.model==='fixed8'||s.coverage.conditionalMixtures>0));
 const report={version:'alpha.6.5.4.2.4.5.7',revision:'competitive-damage-1',damageRevision:CALIBRATION_REVISION,opts,controls,profile,teams:teams.map(t=>({title:t.title,source:t.source})),excluded,training:{teams:split.teams.length,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets},hardware:{node:process.version,cpu:cpus()[0]?.model,totalMemoryBytes:totalmem()},databaseMs,planned,completed:records.length,complete,passed,summary,failures,records,elapsedMs:performance.now()-started,notes:['Current = attributes chooser with experimental competitive damage estimator and optimized sequence/observation. Controls are retained policy switches, not historical checkouts.','Legacy = attributes-speed-legacy (pre-Speed evaluation); pre-damage = attributes-damage-legacy (full calibrated Speed, legacy damage).','Four games per team pair/seed: both policy/team assignments, both physical sides. Same fixed preview across models and both assignments; open sheets; equal profiles; choice noise disabled.','Training excludes sampled public builds and near-clones; ladder aggregate shared. Actual actions drive battles. No live production enablement.','Chooser latency includes prior preparation, excludes observation ingestion; completeMs adds measured snapshot/sheet/legal action cost, not ingestion or simulator. Battle strength sample is paired and correlated, not independent Bernoulli trials.']};
 writeFileSync(opts.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(opts.out+'.tmp',opts.out);return report;
}
for(const block of blocks){
 const fixedPreview={['R'+block.a]:selection(block.a,block.b,block.seed),['R'+block.b]:selection(block.b,block.a,block.seed)};
 for(const [control,policy] of Object.entries(controls))for(const testTeam of [block.a,block.b])for(const swap of [false,true]){
  const controlTeam=testTeam===block.a?block.b:block.a,testId='R'+testTeam,controlId='R'+controlTeam,player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile});
  const currentMs=[],controlMs=[],currentCompleteMs=[],controlCompleteMs=[],coverage={eligible:0,covered:0,hidden:0,conditionalMixtures:0,mixtureErrors:0,calculatorFallbacks:0},decisions=[],rejections=[];
  try{
   const result=await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',fixedPreview,agents:{[testId]:'attributes',[controlId]:policy},tuningByPlayer:{[testId]:tuning,[controlId]:tuning},priorModel:createSpeedPriorModel({dex,database:db}),benchmarkOptionsByPlayer:{[testId]:currentSession()},benchmarkDecisionDiagnostics:false,timeoutMs:120000,onChoiceRejection:e=>rejections.push(e),onBenchmarkDecision:ctx=>{
    if(ctx.view.phase!=='move')return;const current=ctx.playerId===testId,met=ctx.decision.metrics;
    (current?currentMs:controlMs).push(ctx.ms);(current?currentCompleteMs:controlCompleteMs).push(ctx.ms+ctx.observationMs+ctx.legalActionMs);
    if(ctx.view.opponent.pokemon.some(p=>p&&(p.stats!==undefined||p.sheet?.sp!==undefined))||ctx.view.activeOpp.some(p=>p&&(p.stats!==undefined||p.sheet?.sp!==undefined)))throw Error('Private opponent stats exposed');
    if(current){const c=met.competitive;if(!c)throw Error('Missing competitive estimator metrics');if(c.mixtureErrors||c.fallbackReasons['undisclosed-stats']||c.covered!==c.eligible||Object.values(c.phases).some(x=>x.covered!==x.eligible)||met.fallbacks)throw Error('Competitive calculator/provenance failure');const seq=c.phases.sequential||{};coverage.eligible+=seq.eligible||0;coverage.covered+=seq.covered||0;coverage.hidden+=seq.hidden||0;coverage.conditionalMixtures+=seq.conditionalMixtures||0;coverage.mixtureErrors+=c.mixtureErrors;coverage.calculatorFallbacks+=met.fallbacks;}
    decisions.push({playerId:ctx.playerId,turn:ctx.view.turn,actionId:ctx.decision.actionId,ms:ctx.ms,calls:met.calls,fallbacks:met.fallbacks,competitive:current?met.competitive:undefined});
   }});
   records.push({control,block:block.id,seed:block.seed,testId,controlId,swap,winner:result.winner,turns:result.turns,simulationMs:result.simulationMs,fixedPreview,currentMs,controlMs,currentCompleteMs,controlCompleteMs,coverage,decisions,rejections});
   if(result.aiStats.errors||rejections.length)failures.push({control,block:block.id,testId,swap,errors:result.aiStats.errors,rejections});
  }catch(e){failures.push({control,block:block.id,testId,swap,error:String(e.stack||e)});}
 }
 save();console.error('Completed block '+block.id+' ('+records.length+' games)');
}
const report=save();console.log(JSON.stringify({completed:report.completed,planned:report.planned,passed:report.passed,summary:report.summary,failures:report.failures},null,2));if(!report.passed)process.exitCode=1;
