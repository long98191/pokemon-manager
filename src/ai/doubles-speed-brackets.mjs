// Public event classifier for pinned @pkmn/sim 0.10.10, source commit
// pkmn/ps@a0d35250e9c928f525ef19e9ac3141601a8eda45.
// Battle#getCallback aliases ability onStart to onSwitchIn; resolvePriority
// reads onSwitchInOrder/Priority (NOT onStartPriority). fieldEvent sorts
// once by order, priority, speed, then subOrder. Different subOrders can
// share an ordering bracket: they break ties AFTER Speed. No callback executes.
import {knowledgeID as id} from './doubles-knowledge.mjs';
const actorRE=/^(p[12])([ab]): /;
const fromRE=/^\[from\]\s*(?:(ability|item|move):\s*)?(.+)$/i;
const effectRE=/^(ability|item|move):\s*(.+)$/i;
export const BRACKET_SOURCE='pkmn/ps@a0d35250e9c928f525ef19e9ac3141601a8eda45';
function actorAt(e,ident){const m=actorRE.exec(ident||'');if(!m)return null;const side=m[1],slot=Number(m[2]==='b'),p=e.before.board[side]?.[slot];return p?.id?{side,slot,actorId:p.id,actor:ident}:null;}
export function publicEffect(e){
 // [of] identifies the activating holder for Frisk, weather and terrain.
 // A recipient of a revealed item or a stat drop is NOT the activator.
 const fields=[e.actor,...e.args].filter(x=>typeof x==='string');
 const from=fields.map(x=>fromRE.exec(x)).find(Boolean);
 const explicit=e.tag==='-ability'?['','ability',e.args[0]]:effectRE.exec(e.args[0]||'');
 const effect=e.tag==='-ability'?explicit:from||explicit;
 if(!effect||!effect[2])return null;
 const type=(effect[1]||'condition').toLowerCase(),effectId=id(effect[2]),of=fields.find(x=>x.startsWith('[of] '))?.slice(5);
 if(!effectId)return null;
 const holder=actorAt(e,e.tag==='-ability'?e.actor:of||e.actor);
 return {type,effect:effectId,holder,of:of||null,from:!!from,tag:e.tag};
}
export function abilityAnnouncement(e,dex){
 let p=publicEffect(e);
 // Some abilities announce an unprefixed volatile name (e.g. Slow Start).
 // Only an exact existing ability name can be inventoried this way.
 if(!p&&['-start','-activate','-end'].includes(e.tag)&&dex?.abilities?.get?.(e.args[0])?.exists===true)p={type:'ability',effect:id(e.args[0]),holder:actorAt(e,e.actor),of:null,from:false,tag:e.tag};
 if(p?.type!=='ability')return null;
 // Preserve every explicit announcement for audit, even if the source or
 // callback is not attributable to a Speed-ordered activation bracket.
 return {...p,event:p.holder?{...e,...p.holder}:e};
}
const get=(dex,type,effect)=>{if(type==='ability')return dex.abilities?.get?.(effect);if(type==='item')return dex.items?.get?.(effect);const d=dex.conditions?.get?.(effect);return d&&d.exists!==false?d:dex.moves?.get?.(effect)?.condition;};
const exists=e=>!!e&&e.exists!==false;
const callback=(e,k)=>typeof e?.[k]==='function';
function bracket(effect,cb,category,defaultSubOrder=0){
 if(!exists(effect))return null;
 const order=effect[cb+'Order']||4294967296,priority=effect[cb+'Priority']||0,subOrder=effect[cb+'SubOrder']||defaultSubOrder;
 if(![order,priority,subOrder].every(Number.isFinite))return null;
 return {category,callback:cb,order,priority,subOrder,key:[category,order,priority].join(':')};
}
// Explicit source attribution is mandatory for effects on somebody else.
 // Direct self-announcements and the known self-only entry boosts are safe.
const selfBoostEntry=new Set(['download','intrepidsword','dauntlessshield','embodyaspect','embodyaspectcornerstone','embodyaspecthearthflame','embodyaspectwellspring','embodyaspectteal']);
export function entryAnnouncementEligible(a){
 if(!a?.holder||a.event.args.includes('[silent]'))return false;
 if(a.tag==='-ability')return !a.from;
 if(a.from)return !!a.of||a.tag==='-boost'&&selfBoostEntry.has(a.effect);
 return ['-activate','-start'].includes(a.tag);
}
export function entryAbilityBracket(dex,ability){
 const a=get(dex,'ability',ability);
 if(!exists(a)||callback(a,'onAnySwitchIn')||!callback(a,'onSwitchIn')&&!callback(a,'onStart'))return null;
 return bracket(a,'onSwitchIn','switch-in',ability==='poisontouch'||ability==='perishbody'?6:ability==='stall'?9:7);
}
export function residualEffectBracket(dex,type,effect){const d=get(dex,type,effect),sub=type==='item'?8:type==='ability'?effect==='poisontouch'||effect==='perishbody'?6:effect==='stall'?9:7:effect==='grassyterrain'?5:['psn','tox','brn'].includes(effect)?0:2;return callback(d,'onResidual')?bracket(d,'onResidual','residual',sub):null;}
const tags=new Set(['-heal','-damage','-status','-curestatus','-boost','-unboost','-activate','-start','-end']);
const flag=(o,k)=>Object.entries(o||{}).some(([n,v])=>id(n)===k&&!!v);
export function residualAnnouncement(dex,e,actor,field,weatherTick){
 if(!tags.has(e.tag)||!actor)return null;
 const actorHolder=actorAt(e,e.actor),perish=e.tag==='-start'&&/^perish[0-3]$/i.test(e.args[0]||'')&&Object.keys(actor.p.volatiles||{}).some(k=>/^perish[1-3]$/i.test(k)||id(k)==='perishsong');
 const p=perish?{effect:'perishsong',type:'condition',holder:actorHolder}:publicEffect(e);if(!p||!p.holder)return null;
 // Leech Seed's damage is sorted by the seeded holder; the heal recipient
 // and its [of] source are not independently ordered residual callbacks.
 const seedDamage=p.effect==='leechseed'&&e.tag==='-damage'&&flag(actor.p.volatiles,'leechseed');
 if(!seedDamage&&(p.holder.actorId!==e.actorId||p.holder.side!==e.side))return null;
 if(p.effect==='leechseed'&&e.tag!=='-damage')return null;
 let effect=p.effect,type=p.type,category='residual',cb='onResidual',sub=0;
 const mon=actor.p,ctx=actor.context,weather=id(field.weather);
 if(type==='item'){if(ctx.item!==effect)return null;sub=8;}
 else if(type==='ability'){if(ctx.ability!==effect)return null;sub=effect==='poisontouch'||effect==='perishbody'?6:effect==='stall'?9:7;}
 else if(['psn','tox','brn'].includes(effect)){
  if(e.tag!=='-damage'||!['psn','tox','brn'].includes(mon.status))return null;
  if(effect==='brn'&&mon.status!=='brn'||effect!=='brn'&&mon.status==='brn')return null;
  effect=mon.status;type='condition';
 }else if(effect==='grassyterrain'){
  if(e.tag!=='-heal'||!flag(field.conditions,'grassyterrain'))return null;
  type='condition';sub=5;
 }else if(effect===weather&&['sandstorm','hail','snowscape'].includes(effect)&&weatherTick){
  // onFieldResidual invokes eachEvent('Weather'), a nested per-Pokémon
  // speed sort, not the same bracket as an ordinary onResidual callback.
  if(e.tag!=='-damage')return null;category='weather-tick:'+weather;cb='onWeather';type='condition';sub=0;
 }else if(perish||flag(mon.volatiles,effect)){
  type='condition';sub=2;
 }else return null;
 const d=get(dex,type,effect);
 if(!exists(d))return null;
 if(type==='ability'&&!callback(d,cb)&&weatherTick&&callback(d,'onWeather')){
  category='weather-tick:'+weather;cb='onWeather';sub=0;
 }
 if(!callback(d,cb))return null;
 // Nested Weather handlers are invoked for each actor in cached Speed order,
 // rather than globally interleaved according to individual onWeather priority.
 const b=cb==='onWeather'?{category,callback:cb,order:1,priority:0,subOrder:0,key:category}:residualEffectBracket(dex,type,effect);
 return b?{event:e,effect,type,bracket:b}:null;
}
