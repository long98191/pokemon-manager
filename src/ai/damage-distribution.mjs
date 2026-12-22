// Offline engine truth never enters this production calculation adapter.
import {regulationMove,applyRegulationStats} from './doubles-regulation-mechanics.mjs';
export const DAMAGE_REVISION='alpha65411';
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function weightedDamage(rolls,weights){
 if(!Array.isArray(rolls)||!rolls.length||rolls.some(x=>!Number.isFinite(x)||x<0))throw Error('Invalid damage rolls');
 if(weights==null)return rolls.map(damage=>({damage,weight:1/rolls.length}));
 if(weights.length!==rolls.length||weights.some(x=>!Number.isFinite(x)||x<0))throw Error('Invalid damage weights');
 const total=weights.reduce((a,b)=>a+b,0);if(!(total>0))throw Error('Empty distribution');
 return rolls.map((damage,i)=>({damage,weight:weights[i]/total}));
}
function merge(rows){const out=new Map();for(const {damage,weight} of rows)out.set(damage,(out.get(damage)||0)+weight);return [...out].sort((a,b)=>a[0]-b[0]).map(([damage,weight])=>({damage,weight}));}
export function combineHits(matrix){
 let rows=[{damage:0,weight:1}];
 for(const hit of matrix){const values=weightedDamage(typeof hit==='number'?[hit]:hit);rows=merge(rows.flatMap(a=>values.map(b=>({damage:a.damage+b.damage,weight:a.weight*b.weight}))));}
 return rows;
}
export function calcDamageRows(raw,hits=1){
 if(typeof raw==='number')return hits>1&&raw!==0?combineHits(Array(hits).fill(raw)):weightedDamage([raw]);
 if(!Array.isArray(raw)||!raw.length)throw Error('Missing calculator damage');
 if(Array.isArray(raw[0]))return combineHits(raw);
 if(raw.length===2&&hits===1)return combineHits(raw); // fixed Parental Bond hits
 if(hits>1)return combineHits(Array.from({length:hits},()=>raw));
 return weightedDamage(raw);
}
export function hitCountBranches(m,ability,item,accuracy){
 const h=m.multihit;if(!h)return [{hits:1,weight:1}];
 if(typeof h==='number'){
  if(!m.multiaccuracy&&!['tripleaxel','triplekick','populationbomb'].includes(m.id)||id(ability)==='skilllink')return [{hits:h,weight:1}];
  const out=[];for(let n=1;n<=h;n++)out.push({hits:n,weight:accuracy**(n-1)*(n===h?1:1-accuracy)});return out.filter(x=>x.weight>0);
 }
 if(id(ability)==='skilllink')return [{hits:h[1],weight:1}];
 if(h[0]===2&&h[1]===5)return id(item)==='loadeddice'?[{hits:4,weight:.5},{hits:5,weight:.5}]:[.35,.35,.15,.15].map((weight,i)=>({hits:i+2,weight}));
 throw Error('Unsupported variable hit-count distribution: '+h);
}
export function moveOverrides(gen,m,context={}){
 const native=gen.moves.get(m.id),spread=['allAdjacent','allAdjacentFoes'].includes(m.target);
 const flags={...(native?.flags||{}),...Object.fromEntries(Object.entries(m.flags||{}).filter(([,v])=>v))};
 return {basePower:m.basePower,type:m.type,category:m.category,flags,target:spread&&context.spreadTargets===1?'any':m.target||native?.target||'any',priority:m.priority||0,...(m.multihit?{multihit:m.multihit}:{}),...(m.multiaccuracy||['tripleaxel','triplekick','populationbomb'].includes(m.id)?{multiaccuracy:true}:{}),...(m.drain?{drain:m.drain}:{}),...(m.recoil?{recoil:m.recoil}:{})};
}
// Choice Band/Specs are not modeled in Gen 0. Mechanical fixtures may use
// items outside the format. Apply a stat-stage modifier for ordinary attacks,
// not a final damage multiplier. Compound modifiers remain to be audited.
export function choiceCompatibility(a,b,m,{embargo=false,magicRoom=false}={}){
 const stat=a.item==='Choice Band'&&m.category==='Physical'?'atk':a.item==='Choice Specs'&&m.category==='Special'?'spa':null;
 if(!stat||!m.basePower||['seismictoss','nightshade','finalgambit','endeavor','superfang','ruination','foulplay','bodypress'].includes(m.id))return;
 if(a.ability==='Klutz'||embargo||magicRoom)return;
 const stage=a.boosts[stat]||0,v=a.rawStats[stat],boosted=b.ability==='Unaware'?v:Math.floor(v*(stage>=0?(2+stage)/2:2/(2-stage)));
 const value=Math.floor(boosted*3/2),clone=a.clone.bind(a);
 a.clone=()=>{const q=clone();q.rawStats[stat]=value;q.stats[stat]=value;q.boosts[stat]=0;return q;};
}
// Only ordinary identical-power variable-hit moves qualify. Keep all
// successive-power/accuracy and unusual per-hit mechanics on reference path.
const repeatMoves=new Set(['bulletseed','rockblast','iciclespear']);
const hitSensitive=new Set(['parentalbond','stamina','weakarmor','multiscale','shadowshield','sturdy','disguise','iceface','berserk','angerpoint','powerconstruct','colorchange','lingeringaroma','mummy','wanderingspirit','gooey','tanglinghair','roughskin','ironbarbs','cursedbody','weakarmor','terrashell','terashell']);
export function incrementalHitRows(raw,branches){
 if(typeof raw!=='number'&&(!Array.isArray(raw)||raw.length!==16||raw.some(x=>typeof x!=='number')))return null;
 const values=weightedDamage(typeof raw==='number'?[raw]:raw),weights=new Map(branches.map(b=>[b.hits,b.weight])),out=[];let rows=[{damage:0,weight:1}];
 for(let h=1;h<=Math.max(...weights.keys());h++){
  const next=new Map();for(const a of rows)for(const b of values){const key=a.damage+b.damage;next.set(key,(next.get(key)||0)+a.weight*b.weight);}
  rows=[...next].sort((a,b)=>a[0]-b[0]).map(([damage,weight])=>({damage,weight}));
  if(weights.has(h))for(const r of rows)out.push({damage:r.damage,weight:r.weight*weights.get(h)});
 }
 return merge(out);
}
// Weather-dependent accuracy, as in the simulator's onModifyMove: Blizzard
// never misses in snow or hail; Thunder, Hurricane and the Storm moves never
// miss in the target's rain, and Thunder and Hurricane fall to 50% in its sun.
// Air Lock or Cloud Nine on either Pokemon suppresses the weather, and the
// target's Utility Umbrella shields it from rain and sun. a and b are calc
// Pokemon, field a calc Field.
const rainSureHit=new Set(['thunder','hurricane','bleakwindstorm','wildboltstorm','sandsearstorm']);
export function moveAccuracy(m,field,a,b){
 const base=typeof m.accuracy==='number'?m.accuracy/100:1,weather=field?.weather;
 if(base>=1||!weather||[a?.ability,b?.ability].some(x=>x==='Air Lock'||x==='Cloud Nine'))return base;
 if(id(m.id)==='blizzard')return weather==='Snow'||weather==='Hail'?1:base;
 if(!rainSureHit.has(id(m.id))||b?.item==='Utility Umbrella')return base;
 if(weather==='Rain'||weather==='Heavy Rain')return 1;
 if((weather==='Sun'||weather==='Harsh Sunshine')&&['thunder','hurricane'].includes(id(m.id)))return .5;
 return base;
}
// regulation: {dex, vest} adds what the calculator lacks for the newer
// regulations (doubles-regulation-mechanics.mjs); null leaves it out.
export function correctedDamage({gen,calculate,Move,a,b,m,field,context,pipeline=false,itemSuppression={},regulation=null}){
 if(regulation)m=regulationMove(a,m);
 const accuracy=moveAccuracy(m,field,a,b);
 const overrides=moveOverrides(gen,m,context),branches=hitCountBranches(m,a.ability,a.item,accuracy);
 // context.crit: every hit is a critical hit (doubles-crit.mjs takes its ratio to normal damage).
 const crit=context?.crit?{isCrit:true}:{};
 choiceCompatibility(a,b,m,pipeline?itemSuppression:undefined);
 if(regulation)applyRegulationStats(a,b,m,{...itemSuppression,...regulation});
 if(pipeline&&branches.length>1&&repeatMoves.has(m.id)&&!m.multiaccuracy&&!hitSensitive.has(id(a.ability))&&!hitSensitive.has(id(b.ability))&&!['focussash','focusband','rockyhelmet','weaknesspolicy','keeberry','marangaberry'].includes(id(b.item))){
  const move=new Move(gen,m.name,{ability:a.ability,item:a.item,hits:1,...crit,overrides:{...overrides,multihit:1}}),r=calculate(gen,a,b,move,field),rows=incrementalHitRows(r.damage,branches);
  if(rows)return {rows,accuracy};
 }
 const rows=[];
 for(const branch of branches){
  const move=new Move(gen,m.name,{ability:a.ability,item:a.item,hits:branch.hits,...crit,overrides:{...overrides,...(m.multihit?{multihit:branch.hits}:{})}});
  const r=calculate(gen,a,b,move,field);
  for(const x of calcDamageRows(r.damage,branch.hits))rows.push({damage:x.damage,weight:x.weight*branch.weight});
 }
 return {rows:branches.length===1&&branches[0].hits===1?rows:merge(rows),accuracy};
}
