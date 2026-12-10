// Alpha 6.5.4.2.4.4: benchmark-only marginal damage adapter.
// No battle session or production policy selects this adapter.
import {knowledgeID as id} from './doubles-knowledge.mjs';
import {damageDependencies,projectInvestment} from './doubles-build-damage.mjs';
import {compressProjection,createFactoredEstimator} from './doubles-build-damage-optimized.mjs';
import {weightedDamage} from './damage-distribution.mjs';
export const CALIBRATION_REVISION='competitive-damage-calibrated-1';
export const DEFAULT_BUDGETS=Object.freeze({ordinary:8,bothHidden:8,refined:16,critical:32});
const sum=a=>a.reduce((n,x)=>n+x,0);
const validHP=p=>p&&!p.fainted&&Number.isFinite(p.hp)&&p.hp>0&&p.hp<=100+1e-7;
const hidden=(p)=>p?.sheet?.nature&&!p.sheet.sp&&!p.stats&&!p.transformed&&!p.identityUncertain&&!p.mega&&id(p.species)===id(p.sheet.species);
const unit=[{sp:null,probability:1}];
const withSP=(p,sp)=>sp?{...p,sheet:{...p.sheet,sp}}:p;
// Shared by decisions within one replay match; no battle-state damage
// results survive the turn. Projection cache uses immutable prior identity.
export function createProjectionStore(){
 const cache=new WeakMap(),metrics={hits:0,misses:0,buildMs:0};
 function get(d,keys,budget){
  const t=performance.now(),k=keys.slice().sort().join(',')+':'+budget;let c=cache.get(d);if(!c){c=new Map();cache.set(d,c);}
  if(c.has(k)){metrics.hits++;return c.get(k);}
  const p=compressProjection(projectInvestment(d,keys),budget);c.set(k,p);metrics.misses++;metrics.buildMs+=performance.now()-t;return p;
 }
 return {get,metrics};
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
export function createCalibratedEstimator({estimator,dex,view,sets,priors,projectionStore=createProjectionStore(),mode='calibrated',onMixture}){
 if(!['fixed8','fixed16','calibrated','exact'].includes(mode))throw Error('Invalid calibration mode');
 const raw=createFactoredEstimator({estimator,dex,view,sets}),memo=new Map(),metrics={requests:0,mixtures:0,cacheHits:0,pairs:0,refinements:0,budgets:{},fallbackReasons:{},mixtureErrors:0};
 const prior=p=>priors.get(id(p.sheet?.species));
 const skip=(reason,a,b,m,foe,ally,ctx)=>{metrics.fallbackReasons[reason]=(metrics.fallbackReasons[reason]||0)+1;return raw.damage(a,b,m,foe,ally,ctx);};
 function damage(a,b,m,foe=false,ally=false,ctx=view.field){
  metrics.requests++;
  if(!validHP(a)||!validHP(b)||m.category==='Status')return raw.damage(a,b,m,foe,ally,ctx);
  const unknownA=foe&&!a.sheet?.sp,unknownB=(foe?ally:!ally)&&!b.sheet?.sp;
  if(!unknownA&&!unknownB)return skip('known',a,b,m,foe,ally,ctx);
  if(unknownA&&!hidden(a)||unknownB&&!hidden(b))return skip('identity-or-sheet',a,b,m,foe,ally,ctx);
  const ap=unknownA?prior(a):null,bp=unknownB?prior(b):null;
  if(unknownA&&!ap||unknownB&&!bp)return skip('missing-prior',a,b,m,foe,ally,ctx);
  const dep=damageDependencies(m,a,b);if(!dep)return skip('unsupported-dependency',a,b,m,foe,ally,ctx);
  // No claim of exact dependency for speed/HP-based variable moves in live
  // scenarios. Retain baseline for those, dynamic transformations and multihit.
  if(dep.attacker.includes('spe')||dep.defender.includes('spe')||dep.attacker.includes('hp')||m.multihit||!m.basePower)return skip('dynamic-or-multihit',a,b,m,foe,ally,ctx);
  const key=JSON.stringify([a,b,m.id,foe,ally,ctx]),cached=memo.get(key);if(cached){metrics.cacheHits++;return cached;}
  const both=!!ap&&!!bp;
  function evaluate(budget){
   const ar=ap?(budget===Infinity?projectInvestment(ap,dep.attacker):projectionStore.get(ap,dep.attacker,budget)).rows:unit,br=bp?(budget===Infinity?projectInvestment(bp,dep.defender):projectionStore.get(bp,dep.defender,budget)).rows:unit;
   if(ar.length*br.length>120000)throw Error('Pair limit');
   let accuracy=0,help=null;const map=new Map();metrics.pairs+=ar.length*br.length;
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
  // Propagate numerical errors to benchmark diagnostics, never silently
  // count an estimator failure as a successful competitive mixture.
  let budget=mode==='exact'?Infinity:mode==='fixed16'?16:8,d;
  try{d=evaluate(budget);if(mode==='calibrated'){const next=refinementBudget(d,b.hp/100,{bothHidden:both});if(next>budget){budget=next;metrics.refinements++;d=evaluate(budget);}}}
  catch(e){metrics.mixtureErrors++;return skip('mixture-error',a,b,m,foe,ally,ctx);}
  metrics.mixtures++;const k=String(budget);metrics.budgets[k]=(metrics.budgets[k]||0)+1;memo.set(key,d);onMixture?.({a,b,m,foe,ally,ctx,budget,distribution:d,both});return d;
 }
 return {damage,metrics:()=>({...raw.metrics(),competitive:{...metrics,projection:{...projectionStore.metrics},reuse:{...raw.reuse}}}),failures:raw.failures,damageSamples:[]};
}
