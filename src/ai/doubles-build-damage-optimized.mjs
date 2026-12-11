// 6.5.4.2.4.1–3: shadow-only calculator reuse, weighted compression, adaptive refinement.
import {championsStats,effectiveItem,effectiveAbility,knowledgeID as id} from './doubles-knowledge.mjs';
import {legalInvestment} from './doubles-build-priors.mjs';
import {weightedDamage} from './damage-distribution.mjs';
import {projectInvestment,damageDependencies,createDamageReference,damageMean,koAt} from './doubles-build-damage.mjs';
export const OPTIMIZATION_REVISION='competitive-damage-opt-3';
const sum=a=>a.reduce((n,x)=>n+x,0);
// Conservative fixed-power whitelist. Do not factor HP for HP-derived moves,
// changing power, multi-hit survival interactions or unverified mechanics.
const safeMoves=new Set('dragonclaw earthquake rockslide stoneedge closecombat drainpunch brickbreak machpunch bulletpunch ironhead iciclecrash icepunch firepunch thunderpunch flareblitz bravebird waterfall liquidation aquajet crunch shadowclaw shadowsneak xscissor poisonjab direclaw playrough highhorsepower woodhammer leafblade powerwhip seedbomb drillrun drillpeck aerialace fakeout firstimpression extremespeed quickattack uturn sacredsword doubleedge tackle psychic psyshock psystrike flamethrower fireblast heatwave overheat hydropump surf muddywater scald waterpulse icebeam blizzard freezedry thunderbolt thunder discharge voltswitch electroweb energyball gigadrain leafstorm solarbeam shadowball darkpulse snarl dazzlinggleam moonblast hypervoice focusblast aurasphere earthpower sludgebomb sludgewave acidspray airslash hurricane dracometeor dragonpulse bugbuzz flashcannon icywind powergem bodypress foulplay'.split(' '));
const excludedAbilities=new Set('sturdy multiscale shadowshield disguise iceface parentalbond emergencyexit wimpout powerconstruct berserk angerpoint'.split(' '));
const thresholdDefender=new Set(['terashell','shielddown','schooling','zenmode','powerconstruct','multiscale','shadowshield','sturdy','disguise','iceface','berserk','angerpoint','emergencyexit','wimpout','protosynthesis','quarkdrive']);
export function canFactorHP(a,b,m,foe,ally,{partial=false,dex}={}){
 const defenderAbility=effectiveAbility(b)||id(dex?.species.get(b.species).abilities?.[0]);
 const hpSafe=partial?Number.isFinite(a.hp)&&a.hp>0&&a.hp<=100&&Number.isFinite(b.hp)&&b.hp>0&&b.hp<=100&&!thresholdDefender.has(defenderAbility):a.hp===100&&b.hp===100;
 return (foe?ally:!ally)&&hpSafe&&!!b.sheet?.sp&&legalInvestment(b.sheet.sp)&&!!b.sheet.nature&&!b.stats&&!b.transformed&&safeMoves.has(id(m.id||m.name))&&!m.multihit&&!excludedAbilities.has(effectiveAbility(a))&&!excludedAbilities.has(effectiveAbility(b))&&!['focussash','focusband'].includes(effectiveItem(b))&&!!damageDependencies(m,a,b);
}
export function createFactoredEstimator({estimator,dex,view,sets,pipeline=false}){
 const raw=estimator(view,sets,3,false,false,{pipeline}),metrics={requests:0,factored:0,partialFactored:0,rawCacheHits:0,rawCalls:0},cache=new Map();
 function damage(a,b,m,foe=false,ally=false,context=view.field){
  metrics.requests++;
  if(!canFactorHP(a,b,m,foe,ally,{partial:pipeline,dex}))return raw.damage(a,b,m,foe,ally,context);
  metrics.factored++;if(a.hp!==100||b.hp!==100)metrics.partialFactored++;
  const targetHP=championsStats(dex,b.species,b.sheet.sp,b.sheet.nature).hp,canonical={...b,...(pipeline?{hp:100}:{}),sheet:{...b.sheet,sp:{...b.sheet.sp,hp:0}}};
  const canonicalHP=championsStats(dex,b.species,canonical.sheet.sp,b.sheet.nature).hp;
  const key=raw.mechanicalKey?.(a,canonical,m,foe,ally,context)??JSON.stringify([a,canonical,m.id,foe,ally,context]);let x=cache.get(key);
  if(x)metrics.rawCacheHits++;else{
   const r=raw.damage(a,canonical,m,foe,ally,context);metrics.rawCalls++;
   if(!Array.isArray(r.rolls)||r.maxHP!==canonicalHP)return raw.damage(a,b,m,foe,ally,context);
   const rows=weightedDamage(r.rolls,r.weights),absolute=rows.map(v=>Math.round(v.damage*canonicalHP));
   if(rows.some((v,i)=>Math.abs(v.damage*canonicalHP-absolute[i])>1e-7))return raw.damage(a,b,m,foe,ally,context);
   x={absolute,weights:rows.map(v=>v.weight),accuracy:r.accuracy,helpingHandApplied:r.helpingHandApplied};cache.set(key,x);
  }
  const rolls=x.absolute.map(v=>v/targetHP),weights=x.weights;
  return {rolls,weights,accuracy:x.accuracy,maxHP:targetHP,damage:sum(rolls.map((v,i)=>v*weights[i]))*x.accuracy,ko:sum(rolls.map((v,i)=>v>=b.hp/100?weights[i]:0))*x.accuracy,helpingHandApplied:x.helpingHandApplied};
 }
 return {damage,metrics:()=>raw.metrics(),failures:raw.failures,reuse:metrics,mechanicalKey:raw.mechanicalKey};
}
// Deterministic weighted partitioning. Split the highest weighted-variance
// cluster along its highest-variance axis; choose a real legal medoid-like row
// nearest its weighted center. No mass discarded, no fictional mean spread.
// One-dimensional case is a weighted quantile partition.
export function compressProjection(p,budget){
 if(!Number.isInteger(budget)||budget<1)throw Error('Invalid hypothesis budget');
 if(p.rows.length<=budget)return p;
 const keys=p.keys,sortKey=(a,b)=>a.key.localeCompare(b.key);
 function describe(rows){
  const mass=sum(rows.map(r=>r.probability)),center=keys.map(k=>sum(rows.map(r=>r.sp[k]*r.probability))/mass);
  const vars=keys.map((k,i)=>sum(rows.map(r=>r.probability*(r.sp[k]-center[i])**2)));
  const axis=vars.indexOf(Math.max(...vars));return {rows,mass,center,axis,score:sum(vars)};
 }
 const clusters=[describe(p.rows)];
 while(clusters.length<budget){
  let j=-1;for(let i=0;i<clusters.length;i++)if(clusters[i].rows.length>1&&(j<0||clusters[i].score>clusters[j].score))j=i;
  if(j<0)break;const c=clusters[j],k=keys[c.axis],rs=[...c.rows].sort((a,b)=>a.sp[k]-b.sp[k]||sortKey(a,b));let mass=0,cut=1;
  for(let i=0;i<rs.length-1;i++){mass+=rs[i].probability;cut=i+1;if(mass>=c.mass/2)break;}
  clusters.splice(j,1,describe(rs.slice(0,cut)),describe(rs.slice(cut)));
 }
 const rows=clusters.map(c=>{
  const distance=r=>sum(keys.map((k,i)=>(r.sp[k]-c.center[i])**2));let best=c.rows[0];
  for(const r of c.rows){const d=distance(r),b=distance(best);if(d<b-1e-12||Math.abs(d-b)<=1e-12&&(r.probability>best.probability||r.probability===best.probability&&sortKey(r,best)<0))best=r;}
  return {...best,probability:c.mass,explicitMass:sum(c.rows.map(r=>r.explicitMass)),backgroundMass:sum(c.rows.map(r=>r.backgroundMass)),represented:c.rows.length};
 });
 if(rows.some(r=>!legalInvestment(r.sp))||Math.abs(sum(rows.map(r=>r.probability))-p.mass)>1e-8)throw Error('Compression mass/legality failure');
 return {...p,rows,originalRows:p.rows.length};
}
export function createOptimizedDamageReference({estimator,dex,view,sets=[],mode='lossless',budget=8,maxBudget=32,koTolerance=.02,meanTolerance=.005,guard=.10}){
 if(!['lossless','compressed','adaptive'].includes(mode)||!Number.isInteger(budget)||budget<1||!Number.isInteger(maxBudget)||maxBudget<budget)throw Error('Invalid optimization config');
 const raw=createFactoredEstimator({estimator,dex,view,sets}),cache=new WeakMap();let activeBudget=mode==='lossless'?Infinity:budget;
 const project=(d,keys)=>{
  const p=projectInvestment(d,keys);if(activeBudget===Infinity)return p;let c=cache.get(p);if(!c){c=new Map();cache.set(p,c);}if(!c.has(activeBudget))c.set(activeBudget,compressProjection(p,activeBudget));return c.get(activeBudget);
 };
 const ref=createDamageReference({estimator:()=>raw,view,sets,project});
 function run(kind,args,thresholds=[1]){
  if(!thresholds.length||thresholds.some(h=>!Number.isFinite(h)||h<=0||h>1))throw Error('Public KO thresholds must be in (0,1]');
  activeBudget=mode==='lossless'?Infinity:budget;let d=ref[kind](args),history=[{budget:Number.isFinite(activeBudget)?activeBudget:null,pairs:d.projection.pairs}],reason='fixed';
  if(mode==='adaptive'){
   // A coarse approximation is not a certified bound. Always compare one
   // higher budget when available; additionally refine near any public KO
   // threshold or when the two approximations disagree materially.
   while(activeBudget<maxBudget){
    const near=thresholds.some(h=>{const p=koAt(d,h);return p>.02&&p<.98||Math.abs(damageMean(d)-h)<=guard||d.rolls.some(x=>x>0&&Math.abs(x-h)<=guard/2);});
    if(history.length>1&&!near&&history.at(-1).koDelta<=koTolerance&&history.at(-1).meanDelta<=meanTolerance){reason='stable-away-from-KO';break;}
    const previous=d;activeBudget=Math.min(maxBudget,activeBudget*2);d=ref[kind](args);
    const koDelta=Math.max(...thresholds.map(h=>Math.abs(koAt(d,h)-koAt(previous,h)))),meanDelta=Math.abs(damageMean(d)-damageMean(previous));
    history.push({budget:activeBudget,pairs:d.projection.pairs,koDelta,meanDelta});
    if(koDelta<=koTolerance&&meanDelta<=meanTolerance&&(!near||history.length>=3)){reason=near?'stable-near-KO':'stable-away-from-KO';break;}
    reason=activeBudget===maxBudget?'budget-cap':'refined';
   }
  }
  return {...d,optimization:{mode,reason,history,finalBudget:history.at(-1).budget}};
 }
 return {evaluate:(args,thresholds)=>run('evaluate',args,thresholds),combined:(args,thresholds)=>run('combined',args,thresholds),metrics:ref.metrics,calculator:ref.calculator,reuse:raw.reuse};
}
