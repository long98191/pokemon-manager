// Damage estimators for the low Damage Calculation tiers (doubles-dc-ladder.mjs)
// and the perception wrapper shared by every ladder tier. They return the same
// {damage, ko, rolls, accuracy} shape as the corrected estimator, in fractions
// of the target's max HP.
import {perceivedRoll} from './doubles-alpha62-sequence.mjs';
const hpOf=p=>Math.max(0,Math.min(1,(p?.hp??100)/100));
const alive=p=>!!p&&!p.fainted&&(p.hp??100)>0;
const hitsOf=m=>Array.isArray(m.multihit)?(m.multihit[0]===2&&m.multihit[1]===5?3:(m.multihit[0]+m.multihit[1])/2):Number.isFinite(m.multihit)?m.multihit:1;
const accuracyOf=m=>typeof m.accuracy==='number'?m.accuracy/100:1;
const typesOf=(dex,p)=>p?.types||dex.species.get(p?.species)?.types||[];
export function typeMultiplier(dex,type,defender){
 return typesOf(dex,defender).reduce((s,t)=>s*(dex.getImmunity(type,t)?2**dex.getEffectiveness(type,t):0),1);
}
const stabOf=(dex,p,m,modifiers)=>modifiers.stab&&typesOf(dex,p).includes(m.type)?1.5:1;
// DC 1-2: an ordinal attack-quality score on the HP-fraction scale so the
// existing weights still apply: power class (weak .15, medium .3, strong .45)
// x type effectiveness x STAB (from DC 2).
export function attackQuality(dex,p,q,m,modifiers){
 if(m.category==='Status')return 0;
 const power=(m.basePower||0)*hitsOf(m),cls=!(m.basePower>0)?.3:power<60?.15:power<90?.3:.45;
 return cls*typeMultiplier(dex,m.type,q)*stabOf(dex,p,m,modifiers);
}
// DC 3-4: base power x type x STAB, then (DC 4) attack over defence base stat
// divided by the target's base HP. scale is fitted per DC against the exact
// calculator. Fixed-damage moves deal 50 HP of an estimated level-50 pool.
export function primitiveDamage(dex,p,q,m,modifiers,scale){
 if(m.category==='Status')return 0;
 const b=dex.species.get(q.species)?.baseStats;
 if(!(m.basePower>0))return m.damage?Math.min(1,50/((b?.hp||80)+75)):0;
 const a=dex.species.get(p.species)?.baseStats,physical=m.category==='Physical';
 const stats=modifiers.baseStats&&a&&b?(physical?a.atk:a.spa)/(physical?b.def:b.spd)*100/b.hp:1;
 return scale*m.basePower*hitsOf(m)*typeMultiplier(dex,m.type,q)*stabOf(dex,p,m,modifiers)*stats;
}
function simpleEstimator(fn,{qualitative=false,width=0}={}){
 let calls=0;
 function damage(p,q,m){
  if(!alive(p)||!alive(q)||m.category==='Status')return {damage:0,ko:0};
  calls++;const x=Math.max(0,fn(p,q,m)),accuracy=accuracyOf(m);
  return {damage:x*accuracy,ko:qualitative?0:accuracy*perceivedRoll(x,hpOf(q),width)[1],rolls:[x],accuracy,...(qualitative?{qualitative:true}:{})};
 }
 return {damage,metrics:()=>({calls,fallbacks:0,hits:0,calcInvocations:0}),failures:[],damageSamples:[]};
}
export const qualitativeEstimator=({dex,ladder})=>simpleEstimator((p,q,m)=>attackQuality(dex,p,q,m,ladder.modifiers),{qualitative:true});
export const primitiveEstimator=({dex,ladder})=>simpleEstimator((p,q,m)=>primitiveDamage(dex,p,q,m,ladder.modifiers,ladder.primitiveScale),{width:ladder.width});
// The beam and opponent prediction read est.damage's KO chance directly, so
// they see the same widened rolls as the turn simulator.
export function perceiveEstimator(est,width){
 if(!(width>0))return est;
 return {...est,damage:(p,q,...rest)=>{
  const d=est.damage(p,q,...rest);if(!Array.isArray(d?.rolls)||!d.rolls.length||!(d.accuracy>0))return d;
  const w=d.weights,total=w?w.reduce((n,x)=>n+x,0):d.rolls.length;let ko=0;
  d.rolls.forEach((x,i)=>{ko+=(w?w[i]:1)*perceivedRoll(x,hpOf(q),width)[1];});
  return {...d,ko:d.accuracy*ko/total};
 }};
}
