// Cumulative optimization regression replay on identical actual battle states. Baseline drives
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
import {resetDamageProjectionCache,unconditionalDamage,compareDistributions,damageDependencies} from '../src/ai/doubles-build-damage.mjs';
import {audit,databaseFor,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {knowledgeID as id} from '../src/ai/doubles-knowledge.mjs';
import {hash,rng} from '../src/util.mjs';
import {damageBenchmarkBaseline,createOracleReplay} from './damage-benchmark-oracle.mjs';
import {finalReadiness,FINAL_TARGETS} from './final-performance-gates.mjs';
const opts={teams:3,seeds:1,seed:2027,sampleSeed:2029,repeats:1,maxStates:0,auditStates:24,accuracyStates:24,baseline:'',oracle:1,out:'reports/alpha6542457-turns.json'};
const names={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed',repeats:'repeats','max-states':'maxStates','audit-states':'auditStates','accuracy-states':'accuracyStates',baseline:'baseline',oracle:'oracle',out:'out'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
opts.baseline=damageBenchmarkBaseline(opts.baseline||undefined);
for(const k of Object.keys(opts).filter(k=>k!=='out'&&k!=='baseline'))if(!Number.isInteger(opts[k])||opts[k]<(['teams','seeds'].includes(k)?1:0))throw Error('Invalid '+k);
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20,damageCalculation:20}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
const eligible=[],excluded=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('battle-only form');eligible.push(prepareSpeedBenchmarkTeam(t));}catch(e){excluded.push({title:t.title,reason:String(e.message||e)});}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),started=performance.now();
const db=databaseFor(split.teams),joint=buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),databaseMs=performance.now()-started;
const blocks=crossSpeedBlocks(opts.teams,opts.seeds,opts.seed),pairs=['baseline','fixed8','conditional4'],modes=pairs.flatMap(m=>[m+'-reference',m]),rows=[],games=[],errors=[],auditRows=[],observations=[],accuracyRows=[],regressionFailures=[],accuracyKeys=new Set(),memorySamples=[];let auditedStates=0,accuracyStates=0;
const memory=()=>{const {heapUsed,heapTotal,rss,external,arrayBuffers}=process.memoryUsage();return {heapUsed,heapTotal,rss,external,arrayBuffers};};
const memoryStart=memory();
function sampleMemory(stage,where={}){memorySamples.push({stage,...where,...memory()});}
const modelMode=mode=>mode.replace(/-reference$/,'');
const stats=xs=>{const a=xs.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?{n:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1),sum:a.reduce((s,x)=>s+x,0)}:null;};
const sharedModels=new Map();let sharedModelInitMs=0;
function sharedModel(mode){if(!sharedModels.has(mode)){const t=performance.now();sharedModels.set(mode,createBuildConditioningModel({dex,database:joint,config:{cacheLimit:256}}));sharedModelInitMs+=performance.now()-t;}return sharedModels.get(mode);}
function makeSession(mode,{isolated=false}={}){
 const start=performance.now(),speed=createSpeedPriorModel({dex,database:db}),evidence=createSpeedEvidenceCache({dex}),reference=mode.endsWith('-reference'),legacyPrior=reference&&modelMode(mode)==='fixed8',model=modelMode(mode)==='baseline'?null:legacyPrior||isolated?createBuildConditioningModel({dex,database:joint,optimized:!legacyPrior,config:{cacheLimit:legacyPrior?16:256}}):sharedModel(mode),projectionStore=createProjectionStore({optimized:!legacyPrior}),priors=new Map();
 let rosterKey='',initMs=performance.now()-start;
 function prepare(view){
  if(!model)return 0;const roster=view.opponent.pokemon.filter(p=>p.sheet&&!p.identityUncertain).map(p=>p.sheet),key=JSON.stringify(roster);if(key===rosterKey)return 0;
  const t=performance.now(),targets=speed.getTeam(view);priors.clear();
  for(const sheet of roster){const k=id(sheet.species),target=targets[k]?.distributions.build;if(target)priors.set(k,model.infer(sheet,{roster,speed:target}).models['speed-reconciled']);}
  rosterKey=key;return performance.now()-t;
 }
 return {mode,speed,evidence,prepare,initMs,projectionStore,priors,model,estimatorFactory:modelMode(mode)==='baseline'?undefined:args=>createCalibratedEstimator({...args,priors,projectionStore,mode:modelMode(mode),pipeline:!legacyPrior})};
}
function run(input,session,seed,ratings=profile,audit=false){
 const reference=session.mode.endsWith('-reference'),comparison=input.observationComparison,view=reference?input.view:{...input.view,logSummary:comparison.logSummary};
 const before=session.model?{...session.model.metrics}:null,cpu=process.cpuUsage(),start=performance.now(),priorMs=session.prepare(view),priorCPU=process.cpuUsage(cpu),t=performance.now();
 const result=chooseDoubles({...input,view,policy:opts.baseline,profile:ratings,tuning,r:rng(seed),diagnostics:false,priorModel:session.speed,evidenceCache:session.evidence,benchmarkEstimatorFactory:session.estimatorFactory,benchmarkSequenceOptimization:!reference,benchmarkSequenceMetrics:true,benchmarkSequenceAudit:audit});
 const decisionMs=performance.now()-t,totalMs=performance.now()-start,usage=process.cpuUsage(cpu);
 if(!input.actions.some(a=>a.id===result.actionId))throw Error('Illegal action');
 if(result.metrics.fallbacks)throw Error('Raw calculator fallback '+session.mode);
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
   const ref=run(input,makeSession(mode+'-reference',{isolated:true}),seed,ratings,true),opt=run(input,makeSession(mode,{isolated:true}),seed,ratings,true);
   let error=null;try{if(ref.actionId!==opt.actionId)throw Error('Audit action divergence');if(!ref.audit||!opt.audit)throw Error('Missing sequence audit');compare(ref.audit,opt.audit);}catch(e){error=String(e.message||e);regressionFailures.push({...where,mode,rating,error});}
   auditRows.push({...where,mode,rating,passed:!error,error,referenceAction:ref.actionId,actionId:opt.actionId,candidates:opt.audit?.scores.length,rollouts:opt.audit?.trace.length});
  }
 }
}
// Audit independent exact distributions on unique public mechanical requests,
// sampled across games. Include full HP and partial HP; cap two-axis both-hidden
// work at 35,937 pairs. Record direction/coverage instead of implying diversity.
function auditAccuracy(input,seed,where){
 const session=makeSession('conditional4',{isolated:true});session.prepare(input.view);
 let n=0;const candidates=[],localKeys=new Set(),store=createProjectionStore(),view={...input.view,logSummary:input.observationComparison.logSummary};
 let factoryArgs;
 const factory=args=>{factoryArgs=args;return createCalibratedEstimator({...args,priors:session.priors,projectionStore:store,mode:'conditional4',onMixture:x=>{
  const dep=damageDependencies(x.m,x.a,x.b);
  if(x.both&&(!x.conditional||dep?.attacker.length>1))return;
  const key=JSON.stringify([x.a.species,x.a.sheet,x.a.stats,x.a.hp,x.a.volatiles,x.a.abilitySuppressed,x.a.item,x.a.revealedItem,x.a.itemRemoved,x.a.ability,x.a.revealedAbility,x.a.boosts,x.a.status,x.a.types,x.b.species,x.b.sheet,x.b.stats,x.b.hp,x.b.volatiles,x.b.abilitySuppressed,x.b.item,x.b.revealedItem,x.b.itemRemoved,x.b.ability,x.b.revealedAbility,x.b.boosts,x.b.status,x.b.types,x.m.id,x.foe,x.ally,x.ctx]);
  if(accuracyKeys.has(key)||localKeys.has(key))return;localKeys.add(key);const {a,b,ctx,m,foe,ally,both,conditional}=x;
  // Sequential field context can contain references to mutable rollout state.
  // Capture it at the actual calculation, not when the later audit runs.
  candidates.push({x:{...structuredClone({a,b,ctx,foe,ally,both,conditional}),m},key});
 }});};
 chooseDoubles({...input,view,policy:opts.baseline,profile,tuning,r:rng(seed),diagnostics:false,priorModel:session.speed,evidenceCache:session.evidence,benchmarkSequenceOptimization:true,benchmarkEstimatorFactory:factory});
 if(!factoryArgs)return 0;
 const make=(mode,pipeline)=>createCalibratedEstimator({...factoryArgs,priors:session.priors,projectionStore:store,mode,pipeline});
 // Select up to two distinct cases per state, preferring conditional and
 // opposite direction when available. Do not select by observed error.
 const selected=[];const available=candidates.filter(({x})=>!x.both||accuracyRows.filter(r=>r.both).length<2);
 for(const filter of [x=>x.conditional&&!x.both,x=>x.foe&&!x.both,x=>x.both,x=>true]){
  const v=available.find(({x,key})=>filter(x)&&!selected.some(s=>s.key===key));if(v&&selected.length<2)selected.push(v);
 }
 // Reserve at most two both-hidden audits across the benchmark.
 if(accuracyRows.filter(r=>r.both).length<2){const both=available.find(({x})=>x.both);if(both&&!selected.includes(both)){if(selected.length>=2)selected.pop();selected.push(both);}}
 for(const {x,key} of selected){
  if(x.both&&accuracyRows.filter(r=>r.both).length>=2)continue;
  const {a,b,m,foe,ally,ctx}=x,params=[a,b,m,foe,ally,ctx],remaining=b.hp/100;
  const exact=make('exact',false),fixed=make('fixed8',true),conditional=make('conditional4',true),ce=x.conditional?make('conditional-exact',true):null;
  const truth=unconditionalDamage(exact.damage(...params)),thresholds=[remaining,.25,.5,.75,1],models={fixed8:compareDistributions(unconditionalDamage(fixed.damage(...params)),truth,thresholds),conditional4:compareDistributions(unconditionalDamage(conditional.damage(...params)),truth,thresholds)};
  const exactConditional=ce?compareDistributions(unconditionalDamage(ce.damage(...params)),truth,thresholds):null;
  if([exact,fixed,conditional,ce].filter(Boolean).some(r=>r.metrics().fallbacks||r.metrics().competitive.mixtureErrors||!r.metrics().competitive.mixtures))throw Error('Accuracy audit calculator/mixture failure');
  if(exactConditional&&(exactConditional.wasserstein>FINAL_TARGETS.exactTolerance||exactConditional.thresholds.some(t=>t.error>FINAL_TARGETS.exactTolerance)))regressionFailures.push({...where,mode:'conditional-exact',error:'Exact conditional distribution divergence '+m.id});
  accuracyRows.push({...where,attacker:a.species,defender:b.species,move:m.id,remaining,foe,ally,both:x.both,conditional:x.conditional,models,exactConditional});accuracyKeys.add(key);n++;
 }
 return n;
}
function accuracySummary(rs=accuracyRows){return Object.fromEntries(['fixed8','conditional4'].map(mode=>{const xs=rs.map(r=>r.models[mode]);return [mode,{n:xs.length,meanDamageError:stats(xs.map(x=>x.meanError)),koError:stats(xs.map(x=>x.thresholds[0].error)),uncertainKOError:stats(xs.filter(x=>x.thresholds[0].uncertain).map(x=>x.thresholds[0].error)),wasserstein:stats(xs.map(x=>x.wasserstein)),falseCertain:xs.filter(x=>x.thresholds[0].falseCertain).length,falseSafe:xs.filter(x=>x.thresholds[0].falseSafe).length}];}));}
const oracle=createOracleReplay({teams,dex,profile,tuning,rng,enabled:!!opts.oracle});
function evaluate(states,block,game){
 // Reset projection cache between games; each mode gets independent immutable
 // conditioned distributions and own projection store. No reused raw damage
 // cache across decisions, including warm repeats.
 resetDamageProjectionCache();
 const sessions=new Map(),seen=new Set();
 // Spread audit selections over games rather than consuming all quota on game 1.
 const quota=(target,done)=>Math.max(0,Math.min(target-done,Math.ceil((target-done)/Math.max(1,opts.maxStates?1:blocks.length*2-games.length+1))));
 const availableStates=opts.maxStates?Math.min(states.length,Math.max(0,opts.maxStates-rows.length)):states.length;
 const select=n=>new Set(Array.from({length:Math.min(n,availableStates)},(_,i)=>Math.floor(i*availableStates/Math.min(n,availableStates))));
 const sequenceIndices=select(quota(opts.auditStates,auditedStates)),accuracyIndices=select(quota(opts.accuracyStates,accuracyStates));
 for(const [i,input] of states.entries()){
  if(opts.maxStates&&rows.length>=opts.maxStates)break;
  const where={block:block.id,game,player:input.playerId,turn:input.view.turn};
  try{
   if([...input.view.activeOpp,...input.view.opponent.pokemon].some(p=>p&&(p.sheet?.sp!==undefined||p.stats!=null||p.inferredStats!=null||p.inferredMaxHP!=null)))throw Error('Private opponent stats exposed');
   const seed=hash(block.seed,input.playerId,input.view.turn,'damage-turn'),first=!seen.has(input.playerId);seen.add(input.playerId);
   const result={},offset=rows.length%modes.length,order=[...modes.slice(offset),...modes.slice(0,offset)];
   for(const mode of order){
    const key=input.playerId+':'+mode;if(!sessions.has(key))sessions.set(key,makeSession(mode));const session=sessions.get(key);
    const beforeMemory=memory(),cold=run(input,session,seed),afterMemory=memory(),warm=[];for(let j=0;j<opts.repeats;j++){const r=run(input,session,seed);if(r.actionId!==cold.actionId)throw Error('Replay instability '+mode);warm.push(r);}
    result[mode]={...cold,sessionInitMs:first?session.initMs:0,warm,memory:{before:beforeMemory,after:afterMemory},cacheSizes:session.model?.cacheSizes()??null};
   }
   for(const m of pairs)if(result[m].actionId!==result[m+'-reference'].actionId)regressionFailures.push({...where,mode:m,error:'Paired action divergence',referenceAction:result[m+'-reference'].actionId,action:result[m].actionId});
   if(sequenceIndices.has(i)&&auditedStates<opts.auditStates){auditState(input,seed,where);auditedStates++;}
   if(accuracyIndices.has(i)&&accuracyStates<opts.accuracyStates){if(auditAccuracy(input,seed,where))accuracyStates++;}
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
 const comparison=Object.fromEntries(pairs.map(m=>{const r=summary[m+'-reference'],o=summary[m],lr=laterTurns[m+'-reference'],lo=laterTurns[m];return [m,{actionAgreement:rows.length?rows.filter(x=>x.models[m].actionId===x.models[m+'-reference'].actionId).length/rows.length:null,decisionSpeedup:r.decisionMs&&o.decisionMs?r.decisionMs.mean/o.decisionMs.mean:null,calculatorCallReduction:r.calculatorCalls&&o.calculatorCalls?1-o.calculatorCalls.sum/Math.max(1,r.calculatorCalls.sum):null,smogonCallReduction:r.smogonInvocations&&o.smogonInvocations?1-o.smogonInvocations.sum/Math.max(1,r.smogonInvocations.sum):null,sequentialSpeedup:r.sequence.sequentialMs&&o.sequence.sequentialMs?r.sequence.sequentialMs.mean/o.sequence.sequentialMs.mean:null,completeTurnSpeedup:r.completeTurnMs&&o.completeTurnMs?r.completeTurnMs.mean/o.completeTurnMs.mean:null,laterTurnSpeedup:lr.completeTurnMs&&lo.completeTurnMs?lr.completeTurnMs.mean/lo.completeTurnMs.mean:null,cpuSpeedup:r.cpuMs&&o.cpuMs?r.cpuMs.mean/o.cpuMs.mean:null}];}));
 const report={version:'alpha.6.5.4.2.4.5.7',revision:'final-performance-1',damageRevision:CALIBRATION_REVISION,config:opts,oracle:oracle.summary(rows,modes),hardware:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,totalMemoryBytes:totalmem()},databaseMs,training:{teams:split.teams.length,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets},plannedGames:blocks.length*2,completedGames:games.length,states:rows.length,passed:errors.length===0&&regressionFailures.length===0&&rows.length>0&&observations.length>0&&observations.some(x=>x.events>0)&&modes.filter(m=>modelMode(m)!=='baseline').every(m=>rows.some(r=>r.models[m].metrics.competitive?.phases?.sequential?.eligible>0))&&modes.filter(m=>modelMode(m)==='conditional4').every(m=>rows.some(r=>r.models[m].metrics.competitive?.phases?.sequential?.conditionalMixtures>0))&&auditedStates===Math.min(opts.auditStates,rows.length),complete:games.length===blocks.length*2&&!opts.maxStates&&rows.length===games.reduce((n,g)=>n+g.states,0),comparison,compressionComparison:{actionAgreement:rows.length?rows.filter(r=>r.models.fixed8.actionId===r.models.conditional4.actionId).length/rows.length:null,smogonCallReduction:summary.fixed8.smogonInvocations&&summary.conditional4.smogonInvocations?1-summary.conditional4.smogonInvocations.sum/Math.max(1,summary.fixed8.smogonInvocations.sum):null,laterCompleteTurnSpeedup:laterTurns.fixed8.completeTurnMs&&laterTurns.conditional4.completeTurnMs?laterTurns.fixed8.completeTurnMs.mean/laterTurns.conditional4.completeTurnMs.mean:null},observation:{requests:observations.length,snapshotMs:{reference:stats(observations.map(x=>x.referenceMs)),optimized:stats(observations.map(x=>x.optimizedMs))},ingestMs:{reference:stats(observations.map(x=>x.ingestion.referenceMs)),optimized:stats(observations.map(x=>x.ingestion.optimizedMs))},eventsCloned:{reference:observations.reduce((n,x)=>n+x.referenceEventsCloned,0),optimized:0},logLines:stats(observations.map(x=>x.logLines)),sheetMs:stats(observations.map(x=>x.sheetMs)),legalActionMs:stats(observations.map(x=>x.legalActionMs)),byTurn:Object.fromEntries([...new Set(observations.map(x=>x.turn))].map(turn=>{const a=observations.filter(x=>x.turn===turn);return [turn,{n:a.length,reference:stats(a.map(x=>x.referenceMs)),optimized:stats(a.map(x=>x.optimizedMs)),events:stats(a.map(x=>x.events))}];})),rows:observations},summary,firstTurn:summarize(rows.filter(r=>r.first)),laterTurns,partialHP:summarize(rows.filter(r=>r.partialHP)),fullHP:summarize(rows.filter(r=>!r.partialHP)),sharedModelInitMs,memory:{start:memoryStart,end:memory(),samples:memorySamples,observedPeak:Object.fromEntries(['heapUsed','rss','external','arrayBuffers'].map(k=>[k,Math.max(memoryStart[k],...memorySamples.map(x=>x[k]),...rows.flatMap(r=>modes.map(m=>r.models[m].memory.after[k])))])),perMode:Object.fromEntries(modes.map(m=>[m,{heapDelta:stats(rows.map(r=>r.models[m].memory.after.heapUsed-r.models[m].memory.before.heapUsed)),lastCacheSizes:rows.at(-1)?.models[m].cacheSizes??null}]))},longBattles:{thresholdTurns:12,games:games.filter(g=>g.turns>=12).length,decisions:rows.filter(r=>games.some(g=>g.block===r.block&&g.swap===r.game&&g.turns>=12)).length,summary:summarize(rows.filter(r=>games.some(g=>g.block===r.block&&g.swap===r.game&&g.turns>=12)))},accuracyAudit:{requestedStates:opts.accuracyStates,states:accuracyStates,cases:accuracyRows.length,bothHidden:accuracyRows.filter(r=>r.both).length,conditionalCases:accuracyRows.filter(r=>r.conditional).length,summary:accuracySummary(),conditionalSummary:accuracySummary(accuracyRows.filter(r=>r.conditional)),rows:accuracyRows},games,rows,errors,regressionFailures,sequenceAudit:{requestedStates:opts.auditStates,states:auditedStates,checks:auditRows.length,ratings:[4,12,20],rows:auditRows},elapsedMs:performance.now()-started,notes:['Fixed8-reference selects eager per-match priors, old background projection, full-HP-only factoring/object-key calculator, original sequential evaluator and reference observation. Fixed8 selects all current optimized paths. The reference is reconstructed from retained switches, not a historical checkout: shared stat-provenance, mirror and probability indexing remain common.','Baseline pair uses production damage in both modes and isolates sequential/observation; Conditional4 pair uses the same current conditional damage pipeline and shared priors in both modes and isolates sequential/observation. Cross-model Fixed8/Conditional4 agreement is descriptive, not a lossless requirement.','Complete-turn replay adds paired snapshot, ingestion since last request, shared sheet attachment and legal-action timings to measured prior/decision time. Simulator, JSON parsing, audit, history update and UI excluded; preview/forced requests are observation-only. Warm timing is chooser only.','Memory samples describe whole shared process, not isolated per-model ownership or true instantaneous peak; deltas include GC and prior caches.','Exact marginal accuracy is not battle strength. Accuracy cases use distinct public request signatures, include actual remaining HP and additional thresholds; audit coverage and uncertainty are reported. Readiness is separate from successful benchmark execution and cannot automatically enable production.']};
 report.readiness=finalReadiness({complete:report.complete,passed:report.passed,games:games.length,auditStates:auditedStates,accuracyStates,accuracyRows,later:laterTurns,comparison});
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
  sampleMemory('capture',{block:block.id,swap});evaluate(states,block,swap);sampleMemory('replay',{block:block.id,swap});save();
 }catch(e){errors.push({block:block.id,swap,error:String(e.stack||e)});}
}
const report=save();console.log(JSON.stringify({...report,rows:undefined,games:undefined,observation:{...report.observation,rows:undefined},memory:{...report.memory,samples:undefined},accuracyAudit:{...report.accuracyAudit,rows:undefined}},null,2));if(!report.passed)process.exitCode=1;
