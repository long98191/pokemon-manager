// Alpha.6.5.4.4.2: critical hits for Damage Calculation 16+.
//
// A trainer from DC 16 counts the chance of a critical hit. The chance comes
// from the crit stage, as in the simulator: 1/24 at stage 1, 1/8 at 2, 1/2
// at 3, always from 4. High-crit moves start at 2; Super Luck, Scope Lens
// and Razor Claw add 1, Focus Energy adds 2, Leek and Lucky Punch add 2 for
// their holders. Battle Armor, Shell Armor and Lucky Chant prevent crits.
// Always-crit moves, and Merciless against a poisoned target, are already
// critical in the calculator's rolls, so they get no extra branch.
//
// A crit multiplies damage by 1.5 (2.25 with Sniper) and ignores the
// attacker's lowered attacking stat, the defender's raised defending stat and
// screens. The wrapper scales the estimate's rolls by the ratio of crit to
// normal damage: 1.5 or 2.25 when none of those is in play, otherwise from one
// calculation pair at the point build (rather than repeating every build in
// the posterior). All hits of a multi-hit move
// share the branch, which keeps the mean and overstates the spread a little.
// Item and ability effects count only when Battle Knowledge recognises them.
import {effectiveItem,effectiveAbility} from './doubles-knowledge.mjs';
import {perceivedRoll} from './doubles-alpha62-sequence.mjs';
export const CRIT_CHANCE=Object.freeze([0,1/24,1/8,1/2,1]);
const ID=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const hpOf=p=>Math.max(0,Math.min(1,(p?.hp??100)/100));
const has=(record,name)=>Object.entries(record||{}).some(([k,v])=>ID(k)===name&&!!v);
// Crit stage of attacker p's move m against q, or 0 when no extra crit branch applies.
// defenderSide: the defending side's conditions (for Lucky Chant).
export function critStage(p,q,m,{defenderSide=null,items=true,abilities=true}={}){
 if(!m||m.category==='Status'||m.willCrit)return 0;
 const ability=abilities?effectiveAbility(p):'',target=abilities?effectiveAbility(q):'',item=items?effectiveItem(p):'';
 if(['battlearmor','shellarmor'].includes(target)||has(defenderSide,'luckychant'))return 0;
 if(ability==='merciless'&&['psn','tox'].includes(q?.status))return 0;
 const species=ID(p?.species);
 let stage=Math.max(1,m.critRatio||1);
 if(ability==='superluck')stage++;
 if(['scopelens','razorclaw'].includes(item))stage++;
 if(item==='leek'&&['farfetchd','farfetchdgalar','sirfetchd'].includes(species))stage+=2;
 if(item==='luckypunch'&&species==='chansey')stage+=2;
 if(has(p?.volatiles,'focusenergy'))stage+=2;
 return Math.min(4,stage);
}
export const critChance=stage=>CRIT_CHANCE[Math.max(0,Math.min(4,stage|0))];
// KO chance of estimate d against remaining HP, each roll seen as uniform on
// x(1±width), with d's crit branch when it has one.
export function critKO(d,crit,remaining,width=0){
 const w=d.weights,total=w?w.reduce((n,x)=>n+x,0):d.rolls.length,c=crit?.ratio>0?Math.min(1,Math.max(0,crit.chance||0)):0;let ko=0;
 d.rolls.forEach((x,i)=>{const k=(c<1?(1-c)*perceivedRoll(x,remaining,width)[1]:0)+(c>0?c*perceivedRoll(x*crit.ratio,remaining,width)[1]:0);ko+=(w?w[i]:1)*k;});
 return d.accuracy*ko/total;
}
const lowered=(p,ks)=>ks.some(k=>(p?.boosts?.[k]||0)<0),raised=(p,ks)=>ks.some(k=>(p?.boosts?.[k]||0)>0);
const stages=p=>['atk','def','spa','spd'].map(k=>p?.boosts?.[k]||0).join(',');
const screens=side=>['reflect','lightscreen','auroraveil'].map(k=>has(side,k)?1:0).join('');
const mean=d=>{if(!Array.isArray(d?.rolls)||!d.rolls.length)return 0;const w=d.weights,total=w?w.reduce((n,x)=>n+x,0):d.rolls.length;return d.rolls.reduce((n,x,i)=>n+x*(w?w[i]:1),0)/total;};
// Wrap a corrected estimator: each damaging estimate gains crit {chance,
// ratio}, and its expected damage and KO chance include the crit branch so the
// beam and opponent prediction see what the turn simulator sees (the ladder's
// perceiveEstimator, applied outside this one, widens both branches).
// pointDamage(p,q,m,foe,ally,context) is the point-build calculator;
// context.crit asks it for a crit. view supplies the side conditions when the
// context has none, as the estimator does.
export function critEstimator(est,{pointDamage=est.pointDamage||est.damage,modifiers=null,view=null}={}){
 const items=modifiers?.items!==false,abilities=modifiers?.abilities!==false,ratios=new Map(),wrapped=new WeakMap();
 let branches=0,ratioCalls=0;
 // The ratio depends on what a crit changes (stat stages, screens, Sniper),
 // not on HP, spreads, weather or other multipliers: key it on those and
 // compute it once at full HP.
 function ratioFor(p,q,m,foe,ally,context,defenderSide){
  const sniper=abilities&&effectiveAbility(p)==='sniper'?2.25:1.5;
  if(!lowered(p,['atk','spa'])&&!raised(q,['def','spd'])&&screens(defenderSide)==='000')return sniper;
  const key=[p.species,effectiveAbility(p),effectiveItem(p),stages(p),q.species,effectiveAbility(q),effectiveItem(q),stages(q),m.id,m.basePower,m.category,foe?1:0,ally?1:0,screens(defenderSide)].join('|');
  if(ratios.has(key))return ratios.get(key);
  let ratio=0;ratioCalls++;
  try{const a={...p,hp:100},b={...q,hp:100},normal=mean(pointDamage(a,b,m,foe,ally,context)),crit=mean(pointDamage(a,b,m,foe,ally,{...context,crit:true}));ratio=normal>0&&crit>0?crit/normal:0;}catch{ratio=0;}
  ratios.set(key,ratio);return ratio;
 }
 function damage(p,q,m,foe=false,ally=false,context){
  const d=est.damage(p,q,m,foe,ally,context);
  if(!d||typeof d!=='object'||!Array.isArray(d.rolls)||!d.rolls.length||!(d.accuracy>0)||d.qualitative)return d;
  const sides=context?.sideConditions,defenderSide=Array.isArray(sides)?sides[(foe?1:0)^(ally?0:1)]:view?(foe!==ally?view.ownSideConditions:view.opponent?.sideConditions):null;
  const chance=critChance(critStage(p,q,m,{defenderSide,items,abilities}));if(!(chance>0))return d;
  // Estimates are immutable and cached by their inputs, so the wrapped one is too.
  let byChance=wrapped.get(d);const seen=byChance?.get(chance);if(seen)return seen;
  const ratio=ratioFor(p,q,m,foe,ally,context??{},defenderSide);if(!(ratio>0))return d;
  if(!byChance){byChance=new Map();wrapped.set(d,byChance);}
  const crit={chance,ratio},out={...d,damage:d.accuracy*mean(d)*(1-chance+chance*ratio),ko:critKO(d,crit,hpOf(q)),crit};branches++;byChance.set(chance,out);return out;
 }
 return {...est,damage,metrics:()=>({...est.metrics(),crit:{branches,ratioCalls}})};
}
