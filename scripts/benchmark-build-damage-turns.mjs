// Full chooser replay on identical actual battle states. Baseline drives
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
import {resetDamageProjectionCache,unconditionalDamage,compareDistributions} from '../src/ai/doubles-build-damage.mjs';
import {audit,databaseFor,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {knowledgeID as id} from '../src/ai/doubles-knowledge.mjs';
import {hash,rng} from '../src/util.mjs';
import {damageBenchmarkBaseline,createOracleReplay} from './damage-benchmark-oracle.mjs';
const opts={teams:3,seeds:1,seed:2027,sampleSeed:2029,repeats:1,maxStates:0,accuracyStates:24,baseline:'',oracle:1,out:'reports/alpha6542454-turns.json'};
const names={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed',repeats:'repeats','max-states':'maxStates','accuracy-states':'accuracyStates',baseline:'baseline',oracle:'oracle',out:'out'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
opts.baseline=damageBenchmarkBaseline(opts.baseline||undefined);
for(const k of Object.keys(opts).filter(k=>k!=='out'&&k!=='baseline'))if(!Number.isInteger(opts[k])||opts[k]<(['teams','seeds'].includes(k)?1:0))throw Error('Invalid '+k);
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20,damageCalculation:20}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
const eligible=[],excluded=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('battle-only form');eligible.push(prepareSpeedBenchmarkTeam(t));}catch(e){excluded.push({title:t.title,reason:String(e.message||e)});}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),started=performance.now();
const db=databaseFor(split.teams),joint=buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),databaseMs=performance.now()-started;
const blocks=crossSpeedBlocks(opts.teams,opts.seeds,opts.seed),modes=['baseline','fixed8','fixed16','calibrated','conditional4','conditional6','conditional8','conditional-adaptive'],rows=[],games=[],errors=[],accuracyRows=[];let auditedStates=0;
const stats=xs=>{const a=xs.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?{n:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1),sum:a.reduce((s,x)=>s+x,0)}:null;};
const sharedModels=new Map();let sharedModelInitMs=0;
function sharedModel(mode){if(!sharedModels.has(mode)){const t=performance.now();sharedModels.set(mode,createBuildConditioningModel({dex,database:joint,config:{cacheLimit:256}}));sharedModelInitMs+=performance.now()-t;}return sharedModels.get(mode);}
function makeSession(mode){
 const start=performance.now(),speed=createSpeedPriorModel({dex,database:db}),evidence=createSpeedEvidenceCache({dex}),model=mode==='baseline'?null:sharedModel(mode),projectionStore=createProjectionStore(),priors=new Map();
 let rosterKey='',initMs=performance.now()-start;
 function prepare(view){
  if(!model)return 0;const roster=view.opponent.pokemon.filter(p=>p.sheet&&!p.identityUncertain).map(p=>p.sheet),key=JSON.stringify(roster);if(key===rosterKey)return 0;
  const t=performance.now(),targets=speed.getTeam(view);priors.clear();
  for(const sheet of roster){const k=id(sheet.species),target=targets[k]?.distributions.build;if(target)priors.set(k,model.infer(sheet,{roster,speed:target}).models['speed-reconciled']);}
  rosterKey=key;return performance.now()-t;
 }
 return {mode,speed,evidence,prepare,initMs,projectionStore,priors,model,estimatorFactory:mode==='baseline'?undefined:args=>createCalibratedEstimator({...args,priors,projectionStore,mode,pipeline:true})};
}
function run(input,session,seed){
 const before=session.model?{...session.model.metrics}:null,cpu=process.cpuUsage(),start=performance.now(),priorMs=session.prepare(input.view),priorCPU=process.cpuUsage(cpu),t=performance.now();
 const result=chooseDoubles({...input,policy:opts.baseline,profile,tuning,r:rng(seed),diagnostics:false,priorModel:session.speed,evidenceCache:session.evidence,benchmarkEstimatorFactory:session.estimatorFactory});
 const decisionMs=performance.now()-t,totalMs=performance.now()-start,usage=process.cpuUsage(cpu);
 if(!input.actions.some(a=>a.id===result.actionId))throw Error('Illegal action');
 const competitive=result.metrics.competitive;
 if(competitive){
  if(competitive.mixtureErrors||competitive.fallbackReasons['undisclosed-stats'])throw Error('Competitive mixture or provenance failure');
  if(competitive.covered!==competitive.eligible)throw Error('Eligible mixture coverage failure');
  for(const [phase,x] of Object.entries(competitive.phases))if(x.covered!==x.eligible)throw Error('Phase coverage failure '+phase);
 }
 const after=session.model?.metrics,priorWork=before?Object.fromEntries(Object.keys(before).filter(k=>typeof before[k]==='number').map(k=>[k,after[k]-before[k]])):null;
 return {actionId:result.actionId,decisionMs,totalMs,priorMs,priorCPUms:(priorCPU.user+priorCPU.system)/1000,priorWork,cpuMs:(usage.user+usage.system)/1000,metrics:result.metrics};
}
const accuracyModes=modes.filter(m=>m!=='baseline');
function auditState(input,session,seed,where){
 // Independent untimed audit cache. Prefer conditionally eligible requests,
 // include incoming/outgoing and at most two both-hidden cases overall.
 let n=0;const store=createProjectionStore(),evidence=createSpeedEvidenceCache({dex});
 const factory=args=>{
  const make=(mode,pipeline=true,onMixture)=>createCalibratedEstimator({...args,priors:session.priors,projectionStore:store,mode,pipeline,onMixture});
  const refs=Object.fromEntries([...accuracyModes,'conditional-exact'].map(m=>[m,make(m)])),exact=make('exact',false);
  return make('conditional-adaptive',true,x=>{
   if(n>=4||x.b.hp>=99.999||x.both&&(!x.conditional||accuracyRows.filter(r=>r.both).length>=2))return;
   const {a,b,m,foe,ally,ctx}=x,remaining=Math.min(1,b.hp/100),params=[a,b,m,foe,ally,ctx];
   // Exact uncompressed reference, including both-hidden only in the
   // ordinary one-axis case (at most 35,937 pairs per audited request).
   const truth=unconditionalDamage(exact.damage(...params));
   const models=Object.fromEntries(accuracyModes.map(k=>[k,compareDistributions(unconditionalDamage(k==='conditional-adaptive'?x.distribution:refs[k].damage(...params)),truth,[remaining])]));
   const exactConditional=compareDistributions(unconditionalDamage(refs['conditional-exact'].damage(...params)),truth,[remaining]);
   if([exact,...Object.values(refs)].some(r=>r.metrics().competitive.mixtureErrors||r.metrics().fallbacks))throw Error('Accuracy audit calculator error');
   if(x.conditional&&(exactConditional.wasserstein>1e-8||exactConditional.thresholds[0].error>1e-8))throw Error('Exact conditional equivalence failure '+m.id);
   accuracyRows.push({...where,attacker:a.species,defender:b.species,move:m.id,remaining,budget:x.budget,both:x.both,conditional:x.conditional,models,exactConditional});n++;
  });
 };
 chooseDoubles({...input,policy:opts.baseline,profile,tuning,r:rng(seed),diagnostics:false,priorModel:session.speed,evidenceCache:evidence,benchmarkEstimatorFactory:factory});
 return n;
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
   if(auditedStates<opts.accuracyStates&&input.view.activeOpp.some(p=>p&&p.hp>0&&p.hp<100)){const n=auditState(input,sessions.get(input.playerId+':conditional-adaptive'),seed,where);if(n)auditedStates++;}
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
 const a=rs.map(r=>r.models[mode]),base=rs.map(r=>r.models.baseline),w=a.flatMap(x=>x.warm),total=stats(a.map(x=>x.totalMs)),b=stats(base.map(x=>x.totalMs));
 const reasons={},budgets={};for(const x of a){for(const [k,v] of Object.entries(x.metrics.competitive?.fallbackReasons||{}))reasons[k]=(reasons[k]||0)+v;for(const [k,v] of Object.entries(x.metrics.competitive?.budgets||{}))budgets[k]=(budgets[k]||0)+v;}
 return [mode,{decisions:a.length,decisionMs:stats(a.map(x=>x.decisionMs)),totalMs:total,priorMs:stats(a.map(x=>x.priorMs)),sessionInitMs:stats(a.filter(x=>x.sessionInitMs>0).map(x=>x.sessionInitMs)),cpuMs:stats(a.map(x=>x.cpuMs)),warmMs:stats(w.map(x=>x.totalMs)),warmCPUms:stats(w.map(x=>x.cpuMs)),ratioToBaseline:b&&total?total.mean/b.mean:null,under100ms:a.length?a.filter(x=>x.totalMs<100).length/a.length:null,actionAgreement:a.length?rs.filter(r=>r.models[mode].actionId===r.models.baseline.actionId).length/a.length:null,calculatorCalls:stats(a.map(x=>x.metrics.calls)),smogonInvocations:stats(a.map(x=>x.metrics.calcInvocations)),meanCacheKeyLength:a.reduce((n,x)=>n+(x.metrics.keyBytes||0),0)/Math.max(1,a.reduce((n,x)=>n+(x.metrics.keyRequests||0),0)),partialFactored:a.reduce((n,x)=>n+(x.metrics.competitive?.reuse?.partialFactored||0),0),factored:a.reduce((n,x)=>n+(x.metrics.competitive?.reuse?.factored||0),0),absoluteRollCacheHits:a.reduce((n,x)=>n+(x.metrics.competitive?.reuse?.rawCacheHits||0),0),calculatorHits:stats(a.map(x=>x.metrics.hits)),calculatorFallbacks:a.reduce((n,x)=>n+(x.metrics.fallbacks||0),0),mixtures:stats(a.map(x=>x.metrics.competitive?.mixtures)),mixtureCacheHits:stats(a.map(x=>x.metrics.competitive?.cacheHits)),pairs:stats(a.map(x=>x.metrics.competitive?.pairs)),refinements:stats(a.map(x=>x.metrics.competitive?.refinements)),conditional:Object.fromEntries(['conditionalMixtures','conditionalFallbacks','conditionalPairs','conditionalHPRows','conditionalRollTerms'].map(k=>[k,a.reduce((n,x)=>n+(x.metrics.competitive?.[k]||0),0)])),fallbackReasons:reasons,budgets,phases:phaseCoverage(a)}];
 }));}
function accuracySummary(rs=accuracyRows){return Object.fromEntries(accuracyModes.map(k=>{const xs=rs.map(r=>r.models[k]),uncertain=xs.filter(x=>x.thresholds[0].uncertain);return [k,{n:xs.length,damageDeviation:stats(xs.map(x=>x.meanError)),koDeviation:stats(xs.map(x=>x.thresholds[0].error)),uncertainKODeviation:stats(uncertain.map(x=>x.thresholds[0].error)),wasserstein:stats(xs.map(x=>x.wasserstein)),falseCertain:xs.filter(x=>x.thresholds[0].falseCertain).length,falseSafe:xs.filter(x=>x.thresholds[0].falseSafe).length}];}));}
function save(){
 const report={version:'alpha.6.5.4.2.4.5.4',revision:CALIBRATION_REVISION,config:opts,oracle:oracle.summary(rows,modes),hardware:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,totalMemoryBytes:totalmem()},databaseMs,training:{teams:split.teams.length,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets},plannedGames:blocks.length*2,completedGames:games.length,states:rows.length,passed:errors.length===0&&rows.length>0&&accuracyModes.every(m=>rows.some(r=>r.models[m].metrics.competitive?.phases?.sequential?.eligible>0))&&modes.filter(m=>m.startsWith('conditional')).every(m=>rows.some(r=>r.models[m].metrics.competitive?.phases?.sequential?.conditionalMixtures>0)),complete:games.length===blocks.length*2&&!opts.maxStates,conditionalComparison:{n:rows.length,sharedModelInitMs,heapUsedBytes:process.memoryUsage().heapUsed,models:Object.fromEntries(modes.filter(m=>m.startsWith('conditional')).map(mode=>{const a=rows.map(r=>r.models[mode]),ref=rows.map(r=>r.models.fixed8),sumMetric=(a,k)=>a.reduce((n,x)=>n+x.metrics[k],0);return [mode,{actionAgreement:rows.length?rows.filter(r=>r.models[mode].actionId===r.models.fixed8.actionId).length/rows.length:null,decisionSpeedup:a.length?ref.reduce((n,x)=>n+x.decisionMs,0)/a.reduce((n,x)=>n+x.decisionMs,0):null,calculatorCallReduction:a.length?1-sumMetric(a,'calls')/Math.max(1,sumMetric(ref,'calls')):null,smogonCallReduction:a.length?1-sumMetric(a,'calcInvocations')/Math.max(1,sumMetric(ref,'calcInvocations')):null,cacheSizes:sharedModels.get(mode)?.cacheSizes()??null}];}))},summary:summarize(rows),firstTurn:summarize(rows.filter(r=>r.first)),laterTurns:summarize(rows.filter(r=>!r.first)),partialHP:summarize(rows.filter(r=>r.partialHP)),fullHP:summarize(rows.filter(r=>!r.partialHP)),games,rows,errors,accuracyAudit:{states:auditedStates,summary:accuracySummary(),conditionalEligible:accuracySummary(accuracyRows.filter(r=>r.conditional)),bothHidden:accuracySummary(accuracyRows.filter(r=>r.both)),exactConditionalMaxWasserstein:accuracyRows.length?Math.max(...accuracyRows.filter(r=>r.conditional).map(r=>r.exactConditional.wasserstein),0):null,exactConditionalMaxKODeviation:accuracyRows.length?Math.max(...accuracyRows.filter(r=>r.conditional).map(r=>r.exactConditional.thresholds[0].error),0):null,rows:accuracyRows},elapsedMs:performance.now()-started,notes:['Conditional 4/6/8 and adaptive compared with current Fixed8, Fixed16 and Calibrated on identical frozen requests. Existing pipeline/prior references remain in earlier benchmark versions. Conditional path preserves all HP mass within each pooled defensive-axis cluster; multi-axis or unsafe mechanics use joint compression at same budget. Incoming-only uses existing joint compression.','Coverage gate requires nonzero sequential eligible requests in all experimental modes, 100% eligible coverage and no undisclosed stats rejections. Baseline drives battles; experimental choices never submitted.','Fresh calculator each decision, persistent match-side build/projection and speed/evidence caches; warm repeats are same-state chooser replays, not raw damage cache reuse. Prior construction and session init separated.','Actual partial HP passed to corrected calculator. Unsupported dynamic/identity cases use baseline estimator; coverage and fallback reasons reported. No independent simulator damage truth in this benchmark.','Marginal damage adapter preserves nominal hit accuracy, but does not maintain a common build across sequential events or condition on sampled Speed evidence. This is timing/feasibility only, not final action integration or win-rate validation.','All modes use same attributes, seed, tuning and diagnostics disabled; capture battle overhead excluded. CPU time is process usage.','Untimed partial-HP accuracy audit compares up to four single-hidden mixtures per selected state with the exact marginal adapter; includes at most two eligible both-hidden cases; exact reference can be expensive. No hidden truth or action oracle.']};
 writeFileSync(opts.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(opts.out+'.tmp',opts.out);return report;
}
for(const block of blocks)for(const swap of [false,true]){
 if(opts.maxStates&&rows.length>=opts.maxStates)break;
 const states=[],player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile});
 try{
  const result=await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',priorModel:createSpeedPriorModel({dex,database:db}),agents:{['R'+block.a]:opts.baseline,['R'+block.b]:opts.baseline},timeoutMs:120000,onBenchmarkDecision:ctx=>{
   if(ctx.view.phase!=='move'||ctx.view.forced)return;
   const {debug,actions:duplicateActions,...view}=ctx.view;
   states.push(structuredClone({view,actions:ctx.actions,sets:ctx.sets,history:ctx.history,playerId:ctx.playerId}));
  }});
  games.push({block:block.id,swap,turns:result.turns,winner:result.winner,states:states.length,engineMs:result.simulationMs,aiErrors:result.aiStats.errors});if(result.aiStats.errors)throw Error('Capture battle AI errors');
  evaluate(states,block,swap);save();
 }catch(e){errors.push({block:block.id,swap,error:String(e.stack||e)});}
}
const report=save();console.log(JSON.stringify({...report,rows:undefined,games:undefined},null,2));if(!report.passed)process.exitCode=1;
