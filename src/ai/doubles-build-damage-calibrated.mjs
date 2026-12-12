// Alpha 6.5.4.2.4.4: benchmark-only marginal damage adapter.
// No battle session or production policy selects this adapter.
import {championsStats,knowledgeID as id} from './doubles-knowledge.mjs';
import {damageDependencies,projectInvestment} from './doubles-build-damage.mjs';
import {compressProjection,createFactoredEstimator,canFactorHP} from './doubles-build-damage-optimized.mjs';
import {createConditionalStore} from './doubles-build-damage-conditional.mjs';
import {weightedDamage} from './damage-distribution.mjs';
export const CALIBRATION_REVISION='competitive-damage-conditional-1';
export const DEFAULT_BUDGETS=Object.freeze({ordinary:8,bothHidden:8,refined:16,critical:32});
const sum=a=>a.reduce((n,x)=>n+x,0);
const validHP=p=>p&&!p.fainted&&Number.isFinite(p.hp)&&p.hp>0&&p.hp<=100+1e-7;
export function hiddenRejection(p){
 if(p?.stats!=null)return 'undisclosed-stats';
 if(!p?.sheet)return 'missing-sheet';
 if(!p.sheet.nature)return 'missing-nature';
 if(p.transformed)return 'transformed';
 if(p.identityUncertain)return 'identity-uncertain';
 if(p.mega||id(p.species)!==id(p.sheet.species))return 'unsupported-form';
 return null;
}
const unit=[{sp:null,probability:1}];
const withSP=(p,sp)=>{if(!sp)return p;const {inferredStats,inferredMaxHP,...publicState}=p;return {...publicState,sheet:{...p.sheet,sp}};};
// Shared by decisions within one replay match; no battle-state damage
// results survive the turn. Projection cache uses immutable prior identity.
export function createProjectionStore({optimized=true}={}){
 const cache=new WeakMap(),metrics={hits:0,misses:0,buildMs:0};
 function get(d,keys,budget){
  const t=performance.now(),k=keys.slice().sort().join(',')+':'+budget;let c=cache.get(d);if(!c){c=new Map();cache.set(d,c);}
  if(c.has(k)){metrics.hits++;return c.get(k);}
  const p=compressProjection(projectInvestment(d,keys,{optimized}),budget);c.set(k,p);metrics.misses++;metrics.buildMs+=performance.now()-t;return p;
 }
 return {get,metrics,conditional:createConditionalStore()};
}
// Actual public HP (not oracle-derived thresholds). Ignore zero damage from
// misses/immunity when deciding proximity. A miss alone is not build uncertainty.
export function refinementBudget(d,remaining,{base=8,refined=16,critical=32,bothHidden=false}={}){
 if(!Number.isFinite(remaining)||remaining<=0)return base;
 const positive=d.rolls.filter(x=>x>0);if(!positive.length)return base;
 const lo=Math.min(...positive),hi=Math.max(...positive),width=hi-lo;
 if(width<1e-10)return base;
 const guard=Math.min(.04,Math.max(.008,width*.15));
 if(remaining<lo-guard||remaining>hi+guard)return base;
 // In both-hidden cases use a smaller cap: pair cost is quadratic.
 if(bothHidden)return refined;
 const hitKO=sum(weightedDamage(d.rolls,d.weights).map(r=>r.damage>=remaining-1e-8?r.weight:0));
 return hitKO>.15&&hitKO<.85&&width>.025?critical:refined;
}
export function createCalibratedEstimator({estimator,dex,view,sets,priors,projectionStore=createProjectionStore(),mode='calibrated',onMixture,pipeline=true}){
 if(!['fixed8','fixed16','calibrated','exact','conditional4','conditional6','conditional8','conditional-adaptive','conditional-exact'].includes(mode))throw Error('Invalid calibration mode');
 const raw=createFactoredEstimator({estimator,dex,view,sets,pipeline}),memo=new Map();
 const counters=()=>({requests:0,hiddenRequests:0,eligible:0,mixtures:0,cacheHits:0,pairs:0,refinements:0,budgets:{},fallbackReasons:{},mixtureErrors:0,conditionalMixtures:0,conditionalFallbacks:0,conditionalPairs:0,conditionalHPRows:0,conditionalRollTerms:0});
 const metrics=counters(),phases={};let phase='unclassified',phaseStart=raw.metrics();
 const current=()=>phases[phase]??=( {...counters(),calculatorCalls:0,calculatorHits:0,calculatorFallbacks:0} );
 function inc(k,n=1){metrics[k]+=n;current()[k]+=n;}
 function count(k,v){for(const x of [metrics,current()])x[k][v]=(x[k][v]||0)+1;}
 function rawDelta(){const m=raw.metrics();return {calculatorCalls:m.calls-phaseStart.calls,calculatorHits:m.hits-phaseStart.hits,calculatorFallbacks:m.fallbacks-phaseStart.fallbacks};}
 function setPhase(next){if(next===phase)return;const p=current();for(const [k,v] of Object.entries(rawDelta()))p[k]+=v;phase=next;phaseStart=raw.metrics();}
 function coverage(x){return {...x,covered:x.mixtures+x.cacheHits,coverage:x.eligible?(x.mixtures+x.cacheHits)/x.eligible:null};}
 function phaseMetrics(){const out=Object.fromEntries(Object.entries(phases).map(([k,v])=>[k,coverage(v)]));const p=out[phase]??=coverage(counters());for(const [k,v] of Object.entries(rawDelta()))p[k]=(p[k]||0)+v;return out;}
 const prior=p=>priors.get(id(p.sheet?.species));
 const skip=(reason,a,b,m,foe,ally,ctx)=>{count('fallbackReasons',reason);return raw.damage(a,b,m,foe,ally,ctx);};
 function damage(a,b,m,foe=false,ally=false,ctx=view.field){
  inc('requests');
  if(!validHP(a)||!validHP(b)||m.category==='Status')return skip('non-damaging-or-inactive',a,b,m,foe,ally,ctx);
  const unknownA=foe&&!a.sheet?.sp,unknownB=(foe?ally:!ally)&&!b.sheet?.sp;
  if(!unknownA&&!unknownB)return skip('known',a,b,m,foe,ally,ctx);
  inc('hiddenRequests');
  const rejection=(unknownA&&hiddenRejection(a))||(unknownB&&hiddenRejection(b));if(rejection)return skip(rejection,a,b,m,foe,ally,ctx);
  const ap=unknownA?prior(a):null,bp=unknownB?prior(b):null;
  if(unknownA&&!ap||unknownB&&!bp)return skip('missing-prior',a,b,m,foe,ally,ctx);
  const dep=damageDependencies(m,a,b);if(!dep)return skip('unsupported-dependency',a,b,m,foe,ally,ctx);
  // No claim of exact dependency for speed/HP-based variable moves in live
  // scenarios. Retain baseline for those, dynamic transformations and multihit.
  if(dep.attacker.includes('spe')||dep.defender.includes('spe')||dep.attacker.includes('hp')||m.multihit||!m.basePower)return skip('dynamic-or-multihit',a,b,m,foe,ally,ctx);
  inc('eligible');
  const mechanical=raw.mechanicalKey?.(a,b,m,foe,ally,ctx);
  const key=mechanical?JSON.stringify([mechanical,foe,ally,a.hp,b.hp,unknownA?a.sheet.species:null,unknownB?b.sheet.species:null,a.sheet?.nature,b.sheet?.nature]):JSON.stringify([a,b,m.id,foe,ally,ctx]),cached=memo.get(key);if(cached){inc('cacheHits');return cached;}
  const both=!!ap&&!!bp;
  function evaluateJoint(budget){
   const ar=ap?(budget===Infinity?projectInvestment(ap,dep.attacker):projectionStore.get(ap,dep.attacker,budget)).rows:unit,br=bp?(budget===Infinity?projectInvestment(bp,dep.defender):projectionStore.get(bp,dep.defender,budget)).rows:unit;
   if(ar.length*br.length>120000)throw Error('Pair limit');
   let accuracy=0,help=null;const map=new Map();inc('pairs',ar.length*br.length);
   for(const x of ar)for(const y of br){
    const r=raw.damage(withSP(a,x.sp),withSP(b,y.sp),m,foe,ally,ctx),p=x.probability*y.probability;
    if(!Array.isArray(r.rolls)||!Number.isFinite(r.accuracy)||r.accuracy<0||r.accuracy>1)throw Error('Missing corrected rolls');
    accuracy+=p*r.accuracy;const h=!!r.helpingHandApplied;if(help!==null&&help!==h)throw Error('Helping Hand mismatch');help=h;
    for(const v of weightedDamage(r.rolls,r.weights)){const w=p*r.accuracy*v.weight;if(w)map.set(v.damage,(map.get(v.damage)||0)+w);}
   }
   // Preserve hit-conditional rolls AND accuracy, required for secondary
   // effects in the existing sequence evaluator. Do not encode miss twice.
   if(accuracy<1e-15)return {rolls:[0],weights:[1],accuracy:0,damage:0,ko:0,helpingHandApplied:help};
   const rows=[...map].sort((x,y)=>x[0]-y[0]),mass=sum(rows.map(x=>x[1]));
   if(Math.abs(mass-accuracy)>1e-8||accuracy>1+1e-8)throw Error('Probability mismatch');
   const rolls=rows.map(x=>x[0]),weights=rows.map(x=>x[1]/mass),remaining=b.hp/100;
   return {rolls,weights,accuracy:Math.min(1,accuracy),damage:sum(rows.map(x=>x[0]*x[1])),ko:sum(rows.map(x=>x[0]>=remaining-1e-8?x[1]:0)),helpingHandApplied:help};
  }
  // The conditional path only factors a single defensive axis plus HP.
  // No independent HP resampling: each representative receives its own
  // cluster's pooled joint HP mass. Use canonical HP=0 SP only when the
  // existing mechanical factoring guard explicitly permits it.
  const conditional=mode.startsWith('conditional'),defAxis=dep.defender.filter(k=>k!=='hp'),conditionalEligible=conditional&&pipeline&&!!bp&&dep.defender.includes('hp')&&defAxis.length===1&&(!ap||dep.attacker.length<=1)&&canFactorHP(a,withSP(b,{hp:0,atk:0,def:0,spa:0,spd:0,spe:0}),m,foe,ally,{partial:true,dex});
  let conditionalUsed=false;
  function evaluateConditional(budget){
   const ar=ap?(dep.attacker.length===1?projectionStore.conditional.get(ap,dep.attacker[0],budget):projectInvestment(ap,[]).rows):unit;
   const br=projectionStore.conditional.get(bp,defAxis[0],budget,true);
   if(ar.length*br.length>120000)throw Error('Pair limit');
   const baseHP=championsStats(dex,b.species,{},b.sheet.nature).hp,map=new Map();let accuracy=0,help=null;
   inc('pairs',ar.length*br.length);inc('conditionalPairs',ar.length*br.length);
   for(const x of ar)for(const y of br){
    // raw.damage may internally reuse canonical rolls from an earlier
    // budget or state. The attacker HP is never canonicalized.
    const r=raw.damage(withSP(a,x.sp),withSP(b,y.sp),m,foe,ally,ctx);
    if(!Array.isArray(r.rolls)||r.maxHP!==baseHP||!Number.isFinite(r.accuracy)||r.accuracy<0||r.accuracy>1)throw Error('Invalid conditional canonical rolls');
    const hit=weightedDamage(r.rolls,r.weights),absolute=hit.map(v=>Math.round(v.damage*baseHP));
    if(hit.some((v,k)=>Math.abs(v.damage*baseHP-absolute[k])>1e-7))throw Error('Noninteger conditional rolls');
    accuracy+=x.probability*y.probability*r.accuracy;
    const h=!!r.helpingHandApplied;if(help!==null&&help!==h)throw Error('Helping Hand mismatch');help=h;
    inc('conditionalHPRows',y.hpRows.length);inc('conditionalRollTerms',y.hpRows.length*hit.length);
    for(const hp of y.hpRows){const p=x.probability*hp.mass*r.accuracy,denom=baseHP+hp.hp;
     for(let k=0;k<hit.length;k++){const v=absolute[k]/denom,w=p*hit[k].weight;if(w)map.set(v,(map.get(v)||0)+w);}
    }
   }
   conditionalUsed=true;
   if(accuracy<1e-15)return {rolls:[0],weights:[1],accuracy:0,damage:0,ko:0,helpingHandApplied:help};
   const rows=[...map].sort((x,y)=>x[0]-y[0]),mass=sum(rows.map(x=>x[1])),remaining=b.hp/100;
   if(Math.abs(mass-accuracy)>1e-8||accuracy>1+1e-8)throw Error('Conditional probability mismatch');
   return {rolls:rows.map(x=>x[0]),weights:rows.map(x=>x[1]/mass),accuracy:Math.min(1,accuracy),damage:sum(rows.map(x=>x[0]*x[1])),ko:sum(rows.map(x=>x[0]>=remaining-1e-8?x[1]:0)),helpingHandApplied:help};
  }
  function evaluate(budget){return conditionalEligible?evaluateConditional(budget):evaluateJoint(budget);}
  // Propagate numerical errors to benchmark diagnostics, never silently
  // count an estimator failure as a successful competitive mixture.
  let budget=['exact','conditional-exact'].includes(mode)?Infinity:mode==='fixed16'?16:mode==='conditional4'?4:mode==='conditional6'?6:8,d;
  try{d=evaluate(budget);if(mode==='calibrated'||mode==='conditional-adaptive'){const next=refinementBudget(d,b.hp/100,{bothHidden:both});if(next>budget){budget=next;inc('refinements');d=evaluate(budget);}}}
  catch(e){inc('mixtureErrors');return skip('mixture-error',a,b,m,foe,ally,ctx);}
  inc('mixtures');if(conditional)inc(conditionalUsed?'conditionalMixtures':'conditionalFallbacks');count('budgets',String(budget));memo.set(key,d);onMixture?.({a,b,m,foe,ally,ctx,budget,distribution:d,both,conditional:conditionalUsed});return d;
 }
 // pointDamage: the point-build calculator underneath, for the crit ratio (doubles-crit.mjs).
 return {damage,pointDamage:raw.damage,setPhase,metrics:()=>({...raw.metrics(),competitive:{...coverage(metrics),phases:phaseMetrics(),projection:{...projectionStore.metrics,conditional:{...projectionStore.conditional.metrics}},reuse:{...raw.reuse}}}),failures:raw.failures,damageSamples:[]};
}
