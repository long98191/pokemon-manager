// Paired observation pipeline replay on identical actual battle states. Baseline drives
// battles; experimental decisions are scored/timed but never submitted.
import {writeFileSync,renameSync} from 'node:fs';
import {cpus,totalmem} from 'node:os';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {createSpeedEvidenceCache} from '../src/ai/doubles-speed-evidence.mjs';
import {createSpeedPriorModel,excludeEvaluationTeams} from '../src/ai/doubles-speed-priors.mjs';
import {buildJointPriorDatabase} from '../src/ai/doubles-build-priors.mjs';
import {createBuildConditioningModel} from '../src/ai/doubles-build-conditioning.mjs';
import {createCalibratedEstimator,createProjectionStore,CALIBRATION_REVISION} from '../src/ai/doubles-build-damage-calibrated.mjs';
import {resetDamageProjectionCache} from '../src/ai/doubles-build-damage.mjs';
import {audit,databaseFor,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {knowledgeID as id} from '../src/ai/doubles-knowledge.mjs';
import {hash,rng} from '../src/util.mjs';
import {damageBenchmarkBaseline,createOracleReplay} from './damage-benchmark-oracle.mjs';
const opts={teams:3,seeds:1,seed:2027,sampleSeed:2029,repeats:1,maxStates:0,auditStates:24,baseline:'',oracle:1,out:'reports/alpha6542456-turns.json'};
const names={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed',repeats:'repeats','max-states':'maxStates','audit-states':'auditStates',baseline:'baseline',oracle:'oracle',out:'out'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
opts.baseline=damageBenchmarkBaseline(opts.baseline||undefined);
for(const k of Object.keys(opts).filter(k=>k!=='out'&&k!=='baseline'))if(!Number.isInteger(opts[k])||opts[k]<(['teams','seeds'].includes(k)?1:0))throw Error('Invalid '+k);
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20,damageCalculation:20}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
const eligible=[],excluded=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('battle-only form');eligible.push(prepareSpeedBenchmarkTeam(t));}catch(e){excluded.push({title:t.title,reason:String(e.message||e)});}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),started=performance.now();
const db=databaseFor(split.teams),joint=buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),databaseMs=performance.now()-started;
const blocks=crossSpeedBlocks(opts.teams,opts.seeds,opts.seed),pairs=['baseline','fixed8','conditional4'],modes=pairs.flatMap(m=>[m+'-reference',m]),rows=[],games=[],errors=[],auditRows=[],observations=[];let auditedStates=0;
const modelMode=mode=>mode.replace(/-reference$/,'');
const stats=xs=>{const a=xs.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?{n:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1),sum:a.reduce((s,x)=>s+x,0)}:null;};
const sharedModels=new Map();let sharedModelInitMs=0;
function sharedModel(mode){if(!sharedModels.has(mode)){const t=performance.now();sharedModels.set(mode,createBuildConditioningModel({dex,database:joint,config:{cacheLimit:256}}));sharedModelInitMs+=performance.now()-t;}return sharedModels.get(mode);}
function makeSession(mode){
 const start=performance.now(),speed=createSpeedPriorModel({dex,database:db}),evidence=createSpeedEvidenceCache({dex}),model=modelMode(mode)==='baseline'?null:sharedModel(mode),projectionStore=createProjectionStore(),priors=new Map();
 let rosterKey='',initMs=performance.now()-start;
 function prepare(view){
  if(!model)return 0;const roster=view.opponent.pokemon.filter(p=>p.sheet&&!p.identityUncertain).map(p=>p.sheet),key=JSON.stringify(roster);if(key===rosterKey)return 0;
  const t=performance.now(),targets=speed.getTeam(view);priors.clear();
  for(const sheet of roster){const k=id(sheet.species),target=targets[k]?.distributions.build;if(target)priors.set(k,model.infer(sheet,{roster,speed:target}).models['speed-reconciled']);}
  rosterKey=key;return performance.now()-t;
 }
 return {mode,speed,evidence,prepare,initMs,projectionStore,priors,model,estimatorFactory:modelMode(mode)==='baseline'?undefined:args=>createCalibratedEstimator({...args,priors,projectionStore,mode:modelMode(mode),pipeline:true})};
}
function run(input,session,seed,ratings=profile,audit=false){
 const reference=session.mode.endsWith('-reference'),comparison=input.observationComparison,view=reference?input.view:{...input.view,logSummary:comparison.logSummary};
 const before=session.model?{...session.model.metrics}:null,cpu=process.cpuUsage(),start=performance.now(),priorMs=session.prepare(view),priorCPU=process.cpuUsage(cpu),t=performance.now();
 const result=chooseDoubles({...input,view,policy:opts.baseline,profile:ratings,tuning,r:rng(seed),diagnostics:false,priorModel:session.speed,evidenceCache:session.evidence,benchmarkEstimatorFactory:session.estimatorFactory,benchmarkSequenceOptimization:true,benchmarkSequenceMetrics:true,benchmarkSequenceAudit:audit});
 const decisionMs=performance.now()-t,totalMs=performance.now()-start,usage=process.cpuUsage(cpu);
 if(!input.actions.some(a=>a.id===result.actionId))throw Error('Illegal action');
 const competitive=result.metrics.competitive;
 if(competitive){
  if(competitive.mixtureErrors||competitive.fallbackReasons['undisclosed-stats'])throw Error('Competitive mixture or provenance failure');
  if(competitive.covered!==competitive.eligible)throw Error('Eligible mixture coverage failure');
  for(const [phase,x] of Object.entries(competitive.phases))if(x.covered!==x.eligible)throw Error('Phase coverage failure '+phase);
 }
 const after=session.model?.metrics,priorWork=before?Object.fromEntries(Object.keys(before).filter(k=>typeof before[k]==='number').map(k=>[k,after[k]-before[k]])):null;
 const snapshotMs=reference?comparison.referenceMs:comparison.optimizedMs,ingestMs=reference?comparison.ingestion.referenceMs:comparison.ingestion.optimizedMs;
 return {actionId:result.actionId,decisionMs,totalMs,completeTurnMs:totalMs+snapshotMs+ingestMs+comparison.sheetMs+comparison.legalActionMs,snapshotMs,ingestMs,priorMs,priorCPUms:(priorCPU.user+priorCPU.system)/1000,priorWork,cpuMs:(usage.user+usage.system)/1000,metrics:result.metrics,...(audit?{audit:result.sequenceAudit}: {})};
}
// Untimed, independent replay. Compare every retained candidate, rollout
// execution order, score/feature and recognized evidence at three skill levels.
function compare(a,b,path='audit'){
 if(typeof a==='number'&&typeof b==='number'){if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>1e-10*Math.max(1,Math.abs(a),Math.abs(b)))throw Error('Numerical divergence '+path+': '+a+' vs '+b);return;}
 if(a===b)return;
 if(!a||!b||typeof a!=='object'||typeof b!=='object')throw Error('Replay divergence '+path);
 const keys=Object.keys(a),other=Object.keys(b);if(keys.length!==other.length||keys.some(k=>!Object.hasOwn(b,k)))throw Error('Shape divergence '+path);
 for(const k of keys)compare(a[k],b[k],path+'.'+k);
}
function auditState(input,seed,where){
 for(const rating of [4,12,20]){
  const ratings={...profile,battling:{...profile.battling,battleKnowledge:rating,damageCalculation:rating}};
  for(const mode of pairs){
   const ref=run(input,makeSession(mode+'-reference'),seed,ratings,true),opt=run(input,makeSession(mode),seed,ratings,true);
   if(ref.actionId!==opt.actionId)throw Error('Audit action divergence '+mode+' BK/DC '+rating);
   if(!ref.audit||!opt.audit)throw Error('Missing sequence audit');
   compare(ref.audit,opt.audit);auditRows.push({...where,mode,rating,actionId:opt.actionId,candidates:opt.audit.scores.length,rollouts:opt.audit.trace.length});
  }
 }
}
const oracle=createOracleReplay({teams,dex,profile,tuning,rng,enabled:!!opts.oracle});
function evaluate(states,block,game){
 // Reset projection cache between games; each mode gets independent immutable
 // conditioned distributions and own projection store. No reused raw damage
 // cache across decisions, including warm repeats.
 resetDamageProjectionCache();
 const sessions=new Map(),seen=new Set();
 for(const [i,input] of states.entries()){
  if(opts.maxStates&&rows.length>=opts.maxStates)break;
  const where={block:block.id,game,player:input.playerId,turn:input.view.turn};
  try{
   if([...input.view.activeOpp,...input.view.opponent.pokemon].some(p=>p&&(p.sheet?.sp!==undefined||p.stats!=null||p.inferredStats!=null||p.inferredMaxHP!=null)))throw Error('Private opponent stats exposed');
   const seed=hash(block.seed,input.playerId,input.view.turn,'damage-turn'),first=!seen.has(input.playerId);seen.add(input.playerId);
   const result={},offset=rows.length%modes.length,order=[...modes.slice(offset),...modes.slice(0,offset)];
   for(const mode of order){
    const key=input.playerId+':'+mode;if(!sessions.has(key))sessions.set(key,makeSession(mode));const session=sessions.get(key);
    const cold=run(input,session,seed),warm=[];for(let j=0;j<opts.repeats;j++){const r=run(input,session,seed);if(r.actionId!==cold.actionId)throw Error('Replay instability '+mode);warm.push(r);}
    result[mode]={...cold,sessionInitMs:first?session.initMs:0,warm};
   }
   for(const m of pairs)if(result[m].actionId!==result[m+'-reference'].actionId)throw Error('Paired action divergence '+m);
   if(auditedStates<opts.auditStates){auditState(input,seed,where);auditedStates++;}
   const oracleKey=input.playerId+':oracle';if(!sessions.has(oracleKey))sessions.set(oracleKey,makeSession('baseline'));const oracleAction=oracle.action({input,block,session:sessions.get(oracleKey),seed,where});
   rows.push({...where,first,partialHP:[...input.view.activeOwn,...input.view.activeOpp].some(p=>p&&p.hp>0&&p.hp<100),legalActions:input.actions.length,models:result,oracleAction});
  }catch(e){errors.push({...where,error:String(e.stack||e)});}
 }
}
function phaseCoverage(a){
 const phases={};for(const x of a)for(const [k,p] of Object.entries(x.metrics.competitive?.phases||{})){const q=phases[k]??={requests:0,hiddenRequests:0,eligible:0,covered:0,mixtures:0,cacheHits:0,pairs:0,refinements:0,conditionalMixtures:0,conditionalFallbacks:0,conditionalPairs:0,conditionalHPRows:0,conditionalRollTerms:0,calculatorCalls:0,calculatorHits:0,calculatorFallbacks:0,fallbackReasons:{}};for(const n of Object.keys(q).filter(n=>n!=='fallbackReasons'))q[n]+=p[n]||0;for(const [reason,count] of Object.entries(p.fallbackReasons||{}))q.fallbackReasons[reason]=(q.fallbackReasons[reason]||0)+count;}
 for(const p of Object.values(phases))p.coverage=p.eligible?p.covered/p.eligible:null;return phases;
}
function summarize(rs){return Object.fromEntries(modes.map(mode=>{
 const a=rs.map(r=>r.models[mode]),base=rs.map(r=>r.models['baseline-reference']),w=a.flatMap(x=>x.warm),total=stats(a.map(x=>x.totalMs)),b=stats(base.map(x=>x.totalMs));
 const reasons={},budgets={};for(const x of a){for(const [k,v] of Object.entries(x.metrics.competitive?.fallbackReasons||{}))reasons[k]=(reasons[k]||0)+v;for(const [k,v] of Object.entries(x.metrics.competitive?.budgets||{}))budgets[k]=(budgets[k]||0)+v;}
 return [mode,{decisions:a.length,decisionMs:stats(a.map(x=>x.decisionMs)),totalMs:total,completeTurnMs:stats(a.map(x=>x.completeTurnMs)),snapshotMs:stats(a.map(x=>x.snapshotMs)),ingestMs:stats(a.map(x=>x.ingestMs)),priorMs:stats(a.map(x=>x.priorMs)),sessionInitMs:stats(a.filter(x=>x.sessionInitMs>0).map(x=>x.sessionInitMs)),cpuMs:stats(a.map(x=>x.cpuMs)),warmMs:stats(w.map(x=>x.totalMs)),warmCPUms:stats(w.map(x=>x.cpuMs)),ratioToBaseline:b&&total?total.mean/b.mean:null,under100ms:a.length?a.filter(x=>x.totalMs<100).length/a.length:null,actionAgreement:a.length?rs.filter(r=>r.models[mode].actionId===r.models['baseline-reference'].actionId).length/a.length:null,calculatorCalls:stats(a.map(x=>x.metrics.calls)),smogonInvocations:stats(a.map(x=>x.metrics.calcInvocations)),meanCacheKeyLength:a.reduce((n,x)=>n+(x.metrics.keyBytes||0),0)/Math.max(1,a.reduce((n,x)=>n+(x.metrics.keyRequests||0),0)),partialFactored:a.reduce((n,x)=>n+(x.metrics.competitive?.reuse?.partialFactored||0),0),factored:a.reduce((n,x)=>n+(x.metrics.competitive?.reuse?.factored||0),0),absoluteRollCacheHits:a.reduce((n,x)=>n+(x.metrics.competitive?.reuse?.rawCacheHits||0),0),calculatorHits:stats(a.map(x=>x.metrics.hits)),calculatorFallbacks:a.reduce((n,x)=>n+(x.metrics.fallbacks||0),0),mixtures:stats(a.map(x=>x.metrics.competitive?.mixtures)),mixtureCacheHits:stats(a.map(x=>x.metrics.competitive?.cacheHits)),pairs:stats(a.map(x=>x.metrics.competitive?.pairs)),refinements:stats(a.map(x=>x.metrics.competitive?.refinements)),conditional:Object.fromEntries(['conditionalMixtures','conditionalFallbacks','conditionalPairs','conditionalHPRows','conditionalRollTerms'].map(k=>[k,a.reduce((n,x)=>n+(x.metrics.competitive?.[k]||0),0)])),sequence:Object.fromEntries([...new Set(a.flatMap(x=>Object.keys(x.metrics.sequence||{})))].map(k=>[k,stats(a.map(x=>x.metrics.sequence?.[k]))])),fallbackReasons:reasons,budgets,phases:phaseCoverage(a)}];
 }));}
function save(){
 const summary=summarize(rows),laterTurns=summarize(rows.filter(r=>!r.first));
 const comparison=Object.fromEntries(pairs.map(m=>{const r=summary[m+'-reference'],o=summary[m],lr=laterTurns[m+'-reference'],lo=laterTurns[m];return [m,{actionAgreement:rows.length?rows.filter(x=>x.models[m].actionId===x.models[m+'-reference'].actionId).length/rows.length:null,decisionSpeedup:r.decisionMs&&o.decisionMs?r.decisionMs.mean/o.decisionMs.mean:null,sequentialSpeedup:r.sequence.sequentialMs&&o.sequence.sequentialMs?r.sequence.sequentialMs.mean/o.sequence.sequentialMs.mean:null,completeTurnSpeedup:r.completeTurnMs&&o.completeTurnMs?r.completeTurnMs.mean/o.completeTurnMs.mean:null,laterTurnSpeedup:lr.totalMs&&lo.totalMs?lr.totalMs.mean/lo.totalMs.mean:null,cpuSpeedup:r.cpuMs&&o.cpuMs?r.cpuMs.mean/o.cpuMs.mean:null}];}));
 const report={version:'alpha.6.5.4.2.4.5.6',revision:'observation-pipeline-1',damageRevision:CALIBRATION_REVISION,config:opts,oracle:oracle.summary(rows,modes),hardware:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,totalMemoryBytes:totalmem()},databaseMs,training:{teams:split.teams.length,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets},plannedGames:blocks.length*2,completedGames:games.length,states:rows.length,passed:errors.length===0&&rows.length>0&&observations.length>0&&observations.some(x=>x.events>0)&&modes.filter(m=>modelMode(m)!=='baseline').every(m=>rows.some(r=>r.models[m].metrics.competitive?.phases?.sequential?.eligible>0))&&modes.filter(m=>modelMode(m)==='conditional4').every(m=>rows.some(r=>r.models[m].metrics.competitive?.phases?.sequential?.conditionalMixtures>0))&&auditedStates===Math.min(opts.auditStates,rows.length),complete:games.length===blocks.length*2&&!opts.maxStates,comparison,observation:{requests:observations.length,snapshotMs:{reference:stats(observations.map(x=>x.referenceMs)),optimized:stats(observations.map(x=>x.optimizedMs))},ingestMs:{reference:stats(observations.map(x=>x.ingestion.referenceMs)),optimized:stats(observations.map(x=>x.ingestion.optimizedMs))},eventsCloned:{reference:observations.reduce((n,x)=>n+x.referenceEventsCloned,0),optimized:0},logLines:stats(observations.map(x=>x.logLines)),sheetMs:stats(observations.map(x=>x.sheetMs)),legalActionMs:stats(observations.map(x=>x.legalActionMs)),byTurn:Object.fromEntries([...new Set(observations.map(x=>x.turn))].map(turn=>{const a=observations.filter(x=>x.turn===turn);return [turn,{n:a.length,reference:stats(a.map(x=>x.referenceMs)),optimized:stats(a.map(x=>x.optimizedMs)),events:stats(a.map(x=>x.events))}];})),rows:observations},summary,firstTurn:summarize(rows.filter(r=>r.first)),laterTurns,partialHP:summarize(rows.filter(r=>r.partialHP)),fullHP:summarize(rows.filter(r=>!r.partialHP)),sharedModelInitMs,heapUsedBytes:process.memoryUsage().heapUsed,games,rows,errors,sequenceAudit:{states:auditedStates,checks:auditRows.length,ratings:[4,12,20],rows:auditRows},elapsedMs:performance.now()-started,notes:['Both modes use the same optimized sequential path and same damage model; only optimized observations provide incremental log summaries. Reference tracker drives capture. Shadow tracker receives the same side-visible protocol lines and requests; raw snapshots and historical summaries are compared at every request, including preview and forced switches.','Snapshot and ingestion times are paired, with alternating order. Sheet attachment and legal action times are shared measured costs. Complete-turn latency adds those costs and ingestion since previous request to prior and chooser time; excludes simulator, request JSON parsing, audit and UI. Warm replays measure chooser only.','Observation rows include all requests from completed capture games; action rows may be limited by max-states. Reference historical event clone counts count records, not nested nodes. Optimized snapshots still shallow-copy event and log arrays.','Untimed audits compare retained beam, every rollout execution and features, candidate scores and Speed evidence at BK/DC 4/12/20. All timed actions must agree. No production policy or new compression changes.']};
 writeFileSync(opts.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(opts.out+'.tmp',opts.out);return report;
}
for(const block of blocks)for(const swap of [false,true]){
 if(opts.maxStates&&rows.length>=opts.maxStates)break;
 const states=[],player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile});
 try{
  const result=await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',priorModel:createSpeedPriorModel({dex,database:db}),agents:{['R'+block.a]:opts.baseline,['R'+block.b]:opts.baseline},timeoutMs:120000,benchmarkObservation:true,onBenchmarkObservation:({logSummary,...x})=>observations.push({block:block.id,swap,...x}),onBenchmarkDecision:ctx=>{
   if(ctx.view.phase!=='move'||ctx.view.forced)return;
   const {debug,actions:duplicateActions,...view}=ctx.view;
   states.push(structuredClone({view,actions:ctx.actions,sets:ctx.sets,history:ctx.history,playerId:ctx.playerId,observationComparison:ctx.observationComparison}));
  }});
  games.push({block:block.id,swap,turns:result.turns,winner:result.winner,states:states.length,engineMs:result.simulationMs,aiErrors:result.aiStats.errors});if(result.aiStats.errors)throw Error('Capture battle AI errors');
  evaluate(states,block,swap);save();
 }catch(e){errors.push({block:block.id,swap,error:String(e.stack||e)});}
}
const report=save();console.log(JSON.stringify({...report,rows:undefined,games:undefined,observation:{...report.observation,rows:undefined}},null,2));if(!report.passed)process.exitCode=1;
