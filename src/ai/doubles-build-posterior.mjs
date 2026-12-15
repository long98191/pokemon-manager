// Alpha 6.5.4.3.3: opponent build posterior for production damage estimation.
//
// prior      = joint competitive build prior (ladder + replica + rule floor),
//              conditioned on the open sheet and team context, reconciled with
//              the species Speed prior (6.5.4.2).
// likelihood = exact integer HP/roll likelihood of each observed direct hit
//              (6.5.4.3.2), plus the evidence-narrowed Speed candidates.
// posterior  = robust Bayes: every update keeps an outlier share of the
//              previous distribution, so one misread or unmodelled hit cannot
//              eliminate the true build.
//
// Investment vectors stay joint (one SP vector for every stat), so damage in
// both directions and Speed draw from the same hypothesis. Never consumes a
// hidden opponent registration or the current private request.
import {STAT_KEYS,UNIFORM_STAT_MARGINAL,legalInvestment,buildJointPriorDatabase} from './doubles-build-priors.mjs';
import {createBuildConditioningModel} from './doubles-build-conditioning.mjs';
import {extractHistoricalDamage} from './doubles-damage-evidence.mjs';
import {prepareDamageLikelihood} from './doubles-damage-likelihood.mjs';
import {createCalibratedEstimator,createProjectionStore,hiddenRejection} from './doubles-build-damage-calibrated.mjs';
import {productionCompetitiveSources,productionSpeedPrior} from './doubles-speed-action.mjs';
import {knowledgeID as id} from './doubles-knowledge.mjs';
import {rng,hash} from '../util.mjs';
export const BUILD_POSTERIOR_REVISION='build-posterior-1';
export const DEFAULT_POSTERIOR_CONFIG=Object.freeze({
 // Representatives replacing the implicit uniform background once evidence arrives.
 backgroundParticles:1024,
 // Share of the previous distribution retained by every damage update.
 outlier:.02,
 // Share retained when restricting Speed to evidence-narrowed candidates.
 speedOutlier:.02,
 // Likelihood tables prepared per decision; later observations wait a turn.
 stepsPerDecision:8,
 // Production damage mixture budget (Conditional 4, see 6.5.4.2.4.5.4).
 mode:'conditional4'
});
const sum=a=>a.reduce((n,x)=>n+x,0);
const dp=Array.from({length:7},()=>Array(67).fill(0));dp[0].fill(1);
for(let n=1;n<=6;n++)for(let b=0;b<=66;b++)for(let x=0;x<=Math.min(32,b);x++)dp[n][b]+=dp[n-1][b-x];
const vectorKey=sp=>STAT_KEYS.map(k=>sp[k]).join(',');
const axisKey=(sp,axes)=>axes.map(k=>sp[k]).join(',');
const backgroundBySpeed=d=>d.backgroundBySpeed||UNIFORM_STAT_MARGINAL.map(p=>p*(d.background||0));
function finite(d){
 const rows=d.explicit.filter(r=>r.probability>0),total=sum(rows.map(r=>r.probability));
 if(!(total>0))throw Error('Empty build distribution');
 return Object.freeze({explicit:Object.freeze(rows.map(r=>Object.freeze({sp:r.sp,probability:r.probability/total}))),background:0,backgroundBySpeed:Object.freeze(Array(33).fill(0))});
}

// Replace the implicit uniform background by deterministic stratified
// representatives. Explicit rows are kept exactly; background mass is
// preserved and split evenly. Same input and seed give the same particles.
export function materializeBuild(d,{particles=DEFAULT_POSTERIOR_CONFIG.backgroundParticles,seed='build'}={}){
 if(!d?.explicit)throw Error('Invalid build distribution');
 if(!Number.isInteger(particles)||particles<1)throw Error('Invalid background particle count');
 const bg=backgroundBySpeed(d),mass=sum(bg),rows=new Map();
 const add=(sp,p)=>{if(!p)return;const k=vectorKey(sp),r=rows.get(k);if(r)r.probability+=p;else rows.set(k,{sp,probability:p});};
 for(const r of d.explicit){if(!legalInvestment(r.sp))throw Error('Illegal build row');add(r.sp,r.probability);}
 if(mass>0){
  const r=rng(hash('build-posterior',seed)),cdf=[];let acc=0;for(const p of bg)cdf.push(acc+=p);
  for(let k=0;k<particles;k++){
   const u=(k+r())/particles*mass;let speed=0;while(speed<32&&cdf[speed]<=u)speed++;
   let budget=66-speed;const a=[];
   for(let i=0;i<5;i++){let p=r()*dp[5-i][budget],x=0;for(;x<Math.min(32,budget);x++){p-=dp[4-i][budget-x];if(p<0)break;}a.push(x);budget-=x;}
   add(Object.freeze(Object.fromEntries(STAT_KEYS.map((key,i)=>[key,i<5?a[i]:speed]))),mass/particles);
  }
 }
 return finite({explicit:[...rows.values()]});
}

// One robust Bayes step on a finite distribution. The likelihood depends on
// the listed axes only and is evaluated once per distinct projection.
export function updateBuild(d,axes,likelihood,{outlier=DEFAULT_POSTERIOR_CONFIG.outlier}={}){
 if(d.background>0)throw Error('Materialize the build distribution before updating');
 if(!Array.isArray(axes)||!axes.length||axes.some(k=>!STAT_KEYS.includes(k)))throw Error('Invalid likelihood axes');
 if(!Number.isFinite(outlier)||outlier<0||outlier>=1)throw Error('Invalid outlier share');
 const memo=new Map();let z=0;
 const w=d.explicit.map(r=>{
  const k=axisKey(r.sp,axes);let l=memo.get(k);
  if(l===undefined){l=likelihood(Object.fromEntries(STAT_KEYS.map(s=>[s,axes.includes(s)?r.sp[s]:0])));if(!Number.isFinite(l)||l<0)throw Error('Invalid likelihood');memo.set(k,l);}
  const x=r.probability*l;z+=x;return x;
 });
 if(!(z>0))return {distribution:d,status:'contradiction',evaluations:memo.size};
 const distribution=finite({explicit:d.explicit.map((r,i)=>({sp:r.sp,probability:(1-outlier)*w[i]/z+outlier*r.probability}))});
 return {distribution,status:'updated',evaluations:memo.size,evidence:z,effectiveRows:1/sum(distribution.explicit.map(r=>r.probability**2))};
}
export function restrictSpeed(d,allowed,{outlier=DEFAULT_POSTERIOR_CONFIG.speedOutlier}={}){
 return updateBuild(d,['spe'],sp=>allowed.has(sp.spe)?1:0,{outlier});
}

// Lazily built once per process from the same audited archive as the
// production Speed prior.
const models=new WeakMap();
export function productionBuildPrior(dex){
 if(models.has(dex))return models.get(dex);
 const {audit,legalSpecies,archive,ladder}=productionCompetitiveSources(dex);
 const database=buildJointPriorDatabase({dex,teams:audit.accepted,legalSpecies,archive,ladder});
 // 32 results: each holds ~1.5 MB of build rows, and a battle reuses its own
 // opponents' results; 256 kept ~0.4 GB per battle worker for no speed gain.
 const model=createBuildConditioningModel({dex,database,config:{cacheLimit:32}});
 models.set(dex,model);return model;
}

const rowKey=(row,perspective)=>[perspective,row.sequence,row.target?.side,row.target?.slot].join(':');
function opponentSheetFor(roster,dex,species){
 const s=id(species),base=id(dex.species.get(species)?.baseSpecies);
 return roster.find(x=>id(x.species)===s)||roster.find(x=>id(x.species)===base)||null;
}

// One tracker per player per battle. It keeps prepared likelihood tables,
// incremental posteriors and the projection cache across decisions.
export function createBuildPosteriorTracker({config={},conditioning=null,projectionStore=createProjectionStore()}={}){
 const cfg={...DEFAULT_POSTERIOR_CONFIG,...config};
 const steps=new Map(),species=new Map(),speedCache=new Map(),materialized=new Map(),windowed=new Map();
 const metrics={decisions:0,observations:0,ready:0,deferred:{},errors:0,contradictions:0,updates:0,evaluations:0,likelihoodMs:0,priorMs:0,speedRestrictions:0,speedContradictions:0};
 const count=(o,k)=>{o[k]=(o[k]||0)+1;};
 // layer: which conditioning layer is the prior (Damage Calculation ladder);
 // the default reconciles the full context with the trainer's Speed prior.
 function priorsFor(view,dex,priorModel,layer='speed-reconciled'){
  const roster=(view.opponent?.pokemon||[]).filter(p=>p.sheet&&!p.identityUncertain).map(p=>p.sheet),out=new Map();
  if(!roster.length)return {roster,priors:out};
  const model=conditioning||productionBuildPrior(dex),team=(priorModel||productionSpeedPrior(dex)).getTeam(view);
  for(const sheet of roster){
   if(sheet.sp||sheet.evs||sheet.stats)continue; // disclosed sheets bypass mixtures
   const k=id(sheet.species),target=team[k]?.distributions?.build;
   try{const m=model.infer(sheet,{roster,speed:target}).models;out.set(k,layer==='speed-reconciled'?(target?m['speed-reconciled']:m.context):m[layer]);}catch{count(metrics.deferred,'prior-unavailable');}
  }
  return {roster,priors:out};
 }
 function prepareSteps(view,dex,sets,roster,estimator){
  const perspective=view.perspective;if(!perspective||!view.battleEvents?.length)return;
  let budget=cfg.stepsPerDecision;
  for(const row of extractHistoricalDamage({view,dex,ownSets:sets}).rows){
   if(row.status!=='candidate')continue;
   const key=rowKey(row,perspective);if(steps.has(key))continue;
   if(budget--<=0)break;metrics.observations++;
   const side=row.direction==='incoming'?row.attacker:row.target,sheet=opponentSheetFor(roster,dex,side?.species);
   if(!sheet){steps.set(key,{status:'deferred',reason:'unregistered-opponent'});count(metrics.deferred,'unregistered-opponent');continue;}
   const started=performance.now();
   try{
    const prepared=prepareDamageLikelihood({row,perspective,dex,ownSets:sets,opponentSheet:roster,estimator});
    if(prepared.status!=='ready'){steps.set(key,{status:'deferred',reason:prepared.reason});count(metrics.deferred,prepared.reason);continue;}
    steps.set(key,{status:'ready',sequence:row.sequence,species:id(sheet.species),axes:prepared.axes,evaluate:prepared.evaluate,direction:row.direction,move:row.move});metrics.ready++;
   }catch(e){steps.set(key,{status:'error',reason:String(e?.message||e)});metrics.errors++;}
   finally{metrics.likelihoodMs+=performance.now()-started;}
  }
 }
 function posteriorFor(k,prior){
  const ready=[...steps.entries()].filter(([,s])=>s.status==='ready'&&s.species===k).sort((a,b)=>a[1].sequence-b[1].sequence);
  if(!ready.length)return {distribution:prior,used:0,contradictions:0};
  let st=species.get(k);
  if(!st||st.prior!==prior)st={prior,applied:new Set(),distribution:materializeBuild(prior,{particles:cfg.backgroundParticles,seed:k}),used:0,contradictions:0};
  const started=performance.now();
  for(const [key,s] of ready){
   if(st.applied.has(key))continue;st.applied.add(key);let r;
   try{r=updateBuild(st.distribution,s.axes,s.evaluate,{outlier:cfg.outlier});}catch(e){s.status='error';s.reason=String(e?.message||e);metrics.errors++;continue;}
   metrics.evaluations+=r.evaluations;
   if(r.status==='contradiction'){st.contradictions++;metrics.contradictions++;continue;}
   st.distribution=r.distribution;st.used++;metrics.updates++;
  }
  metrics.likelihoodMs+=performance.now()-started;species.set(k,st);
  return {distribution:st.distribution,used:st.used,contradictions:st.contradictions};
 }
 // Lower Damage Calculation uses only the latest observations per opponent,
 // tempered: recomputed from the prior each decision (window <= 5 hits).
 function windowedPosterior(k,prior,window,temper){
  if(!(window>0))return {distribution:prior,used:0,contradictions:0};
  const ready=[...steps.entries()].filter(([,s])=>s.status==='ready'&&s.species===k).sort((a,b)=>a[1].sequence-b[1].sequence).slice(-window);
  if(!ready.length)return {distribution:prior,used:0,contradictions:0};
  const key=k+'|'+temper+'|'+ready.map(([x])=>x).join(','),hit=windowed.get(key);
  if(hit?.prior===prior)return hit.result;
  let base=materialized.get(k);
  if(base?.prior!==prior){base={prior,distribution:materializeBuild(prior,{particles:cfg.backgroundParticles,seed:k})};materialized.set(k,base);}
  const started=performance.now();let distribution=base.distribution,used=0,contradictions=0;
  for(const [,s] of ready){
   let r;try{r=updateBuild(distribution,s.axes,temper===1?s.evaluate:sp=>s.evaluate(sp)**temper,{outlier:cfg.outlier});}catch(e){s.status='error';s.reason=String(e?.message||e);metrics.errors++;continue;}
   metrics.evaluations+=r.evaluations;
   if(r.status==='contradiction'){contradictions++;metrics.contradictions++;continue;}
   distribution=r.distribution;used++;metrics.updates++;
  }
  metrics.likelihoodMs+=performance.now()-started;
  const result={distribution,used,contradictions};windowed.set(key,{prior,result});if(windowed.size>64)windowed.delete(windowed.keys().next().value);
  return result;
 }
 // Build the estimator's prior map for this decision. layer, window and
 // temper come from the Damage Calculation ladder; the defaults are the full
 // posterior (every observation, untempered).
 function observe({view,dex,sets,estimator,priorModel,layer='speed-reconciled',window=Infinity,temper=1}){
  metrics.decisions++;const started=performance.now();
  const {roster,priors}=priorsFor(view,dex,priorModel,layer);metrics.priorMs+=performance.now()-started;
  prepareSteps(view,dex,sets,roster,estimator);
  const out=new Map(),summary={};
  for(const [k,prior] of priors){const p=window===Infinity&&temper===1?posteriorFor(k,prior):windowedPosterior(k,prior,window,temper);out.set(k,p.distribution);summary[k]={observations:p.used,contradictions:p.contradictions||0};}
  return {priors:out,summary};
 }
 // Restrict each opponent's Speed coordinate to its evidence-narrowed
 // candidates before any damage call of the decision is made.
 function applySpeed(priors,domains,view){
  for(const d of domains||[]){
   const p=(view.opponent?.pokemon||[]).find(x=>(x.observationId||x.id)===d.identity),k=id(p?.sheet?.species||d.registeredSpecies);
   const base=priors.get(k);if(!base||!Array.isArray(d.candidates))continue;
   const allowed=new Set(d.candidates.filter(c=>Number.isInteger(c.sp)&&c.sp>=0&&c.sp<=32).map(c=>c.sp));
   if(!allowed.size||allowed.size>=33)continue;
   const ck=k+':'+[...allowed].sort((a,b)=>a-b).join(','),cached=speedCache.get(ck);
   if(cached?.base===base){priors.set(k,cached.distribution);continue;}
   const finiteBase=base.background>0?materializeBuild(base,{particles:cfg.backgroundParticles,seed:k}):base,r=restrictSpeed(finiteBase,allowed,{outlier:cfg.speedOutlier});
   if(r.status==='contradiction'){metrics.speedContradictions++;continue;}
   metrics.speedRestrictions++;speedCache.set(ck,{base,distribution:r.distribution});if(speedCache.size>64)speedCache.delete(speedCache.keys().next().value);
   priors.set(k,r.distribution);
  }
 }
 return {observe,applySpeed,projectionStore,config:cfg,metrics:()=>({...metrics,deferred:{...metrics.deferred},steps:steps.size,species:species.size})};
}

// Production estimator: posterior-weighted Conditional 4 mixtures for hidden
// opponent investment, the corrected calculator for everything else.
// ladder (doubles-dc-ladder.mjs) sets the prior layer, the evidence window and
// temper, whether Speed evidence narrows the same build, and which modifiers
// the damage estimate recognises. Observed damage is always read with the
// exact calculator.
export function createPosteriorEstimator({estimator,dex,view,sets,priorModel,tracker=createBuildPosteriorTracker(),ladder=null}){
 const {priors,summary}=tracker.observe({view,dex,sets,estimator,priorModel,...(ladder?{layer:ladder.prior.layer,window:ladder.evidence.window,temper:ladder.evidence.temper}:{})});
 const perceived=ladder?.modifiers?(v,s,e,c,l,o={})=>estimator(v,s,e,c,l,{...o,perception:ladder.modifiers}):estimator;
 const est=createCalibratedEstimator({estimator:perceived,dex,view,sets,priors,projectionStore:tracker.projectionStore,mode:tracker.config.mode,pipeline:true});
 return {...est,observeSpeed:ctx=>{if(!ladder||ladder.prior.speed)tracker.applySpeed(priors,ctx?.speedDomains,view);},metrics:()=>({...est.metrics(),posterior:{revision:BUILD_POSTERIOR_REVISION,summary,...tracker.metrics()}})};
}
export {hiddenRejection};
