// Deterministic, public-only opponent set reconstruction.
import {knowledgeID as id,inferredSpread} from './doubles-knowledge.mjs';
export const OPPONENT_PROFILE_REVISION='public-profile-1';
const FORMAT='gen9championsvgc2026regma',statKeys=['hp','atk','def','spa','spd','spe'];
const sort=(a,b)=>a.localeCompare(b);
const cleanMoves=xs=>[...new Set((Array.isArray(xs)?xs:[]).map(id).filter(Boolean))].slice(0,4);
// Whitelist only public data. Do not read actual stats, chosen slots, private
// sets, profiles, or our own sets. Canonical opponent order stabilizes prediction.
export function publicPreviewRoster(view){
 const mode=view?.sheetMode==='closed'?'closed':view?.sheetMode==='full'?'full':'open',roster=view?.opponent?.pokemon;
 if(!Array.isArray(roster)||roster.length!==6)return [];
 return roster.map(p=>{
  const s=mode==='closed'?null:p?.sheet,moves=cleanMoves(s?.moves??s?.moveNames??p?.revealedMoves).sort(sort);
  const ability=id(s?.ability??s?.abilityName??p?.revealedAbility),item=id(s?.item??s?.itemName??p?.revealedItem);
  const full=mode==='full'&&s?.sp&&typeof s.sp==='object';
  return {species:id(p?.species),moves,ability,item,hasSheet:!!s,knownItem:!!s||!!p?.revealedItem,
   ...(full?{sp:Object.fromEntries(statKeys.map(k=>[k,s.sp[k]??0])),nature:s.nature||'Serious'}:{})};
 }).sort((a,b)=>sort(a.species,b.species)||sort(JSON.stringify(a),JSON.stringify(b)));
}
const pools=new WeakMap();
function poolFor(dex,sp){
 let c=pools.get(dex);if(!c){c=new Map();pools.set(dex,c);}
 const key=sp.id||id(sp.name);if(c.has(key))return c.get(key);
 let result=[];
 try{
  const pool=dex.species.getMovePool?.(key),format=dex.formats?.get?.(FORMAT),rules=format&&dex.formats?.getRuleTable?.(format);
  if(pool&&typeof pool[Symbol.iterator]==='function')result=[...new Set([...pool].map(id))].map(x=>dex.moves.get(x)).filter(m=>m.exists!==false&&m.id&&!m.isNonstandard&&!rules?.isBanned?.('move:'+m.id));
 }catch{}
 c.set(key,result);return result;
}
const pivot=['partingshot','uturn','voltswitch','flipturn','chillyreception'];
const support=['fakeout','followme','ragepowder','tailwind','trickroom','willowisp','thunderwave','wideguard','helpinghand','lifedew','pollenpuff','encore','taunt','reflect','lightscreen','auroraveil'];
const setupPhysical=['dragondance','swordsdance','bulkup'],setupSpecial=['nastyplot','calmmind','quiverdance'];
function inferMoves(dex,sp,p){
 const pool=poolFor(dex,sp);if(!pool.length)return null;
 const lookup=new Map(pool.map(m=>[m.id,m])),picked=[...p.moves],b=sp.baseStats,physical=b.atk>=b.spa;
 if(picked.some(m=>!lookup.has(m)))return null;
 const add=x=>{if(x&&lookup.has(x)&&!picked.includes(x)&&picked.length<4)picked.push(x);};
 const attack=m=>m&&m.category!=='Status'&&m.basePower>0&&!['fakeout','explosion','selfdestruct','mistyexplosion','finalgambit','lastresort'].includes(m.id)&&!['self','adjacentAlly','adjacentAllyOrSelf','randomNormal'].includes(m.target);
 const value=m=>m.basePower*(sp.types.includes(m.type)?1.5:1)*(m.category===(physical?'Physical':'Special')?1:.65)*(typeof m.accuracy==='number'?m.accuracy/100:1)*(m.target==='allAdjacent'?.85:1);
 const attacks=pool.filter(attack).sort((a,b)=>value(b)-value(a)||sort(a.id,b.id));
 const primary=attacks.find(m=>sp.types.includes(m.type))||attacks[0];add(primary?.id);
 const bulky=(b.hp+(b.def+b.spd)/2)>=175,slow=b.spe<80,weather=['drought','drizzle','snowwarning','sandstream'].includes(p.ability);
 const roleMoves=[...(bulky?['fakeout',...pivot,'ragepowder','followme','willowisp','lifedew']:[]),...(weather?['tailwind','auroraveil']:[]),...(slow?['trickroom']:['tailwind']),...support];
 const utility=roleMoves.find(x=>lookup.has(x)&&!picked.includes(x)&&!(x==='auroraveil'&&p.ability!=='snowwarning'));
 const secondary=attacks.find(m=>m.type!==primary?.type&&!picked.includes(m.id));
 if(bulky||weather||p.ability==='prankster'){add(utility);add(secondary?.id);}else{add(secondary?.id);add((physical?setupPhysical:setupSpecial).find(x=>lookup.has(x))||utility);}
 add('protect');for(const m of attacks)add(m.id);
 return picked.some(x=>attack(lookup.get(x)))?picked:null;
}
export function inferOpponentSets(roster,dex){
 if(roster.length!==6||roster.some(p=>!p.species))return null;
 const sets=[],sources=[];
 for(const p of roster){
  const sp=dex.species.get(p.species);if(!sp?.baseStats||sp.exists===false||!sp.types?.length)return null;
  const species=sp.name||p.species,ability=p.ability||id(Object.values(sp.abilities||{})[0]);
  const moves=p.hasSheet?p.moves:inferMoves(dex,sp,{...p,ability});
  if(!moves?.length||moves.some(x=>{const m=dex.moves.get(x);return !m?.id||m.exists===false;}))return null;
  const item=p.item||'',spread=inferredSpread(dex,{species,...(p.sp?{sheet:{sp:p.sp,nature:p.nature}}:{})});
  if(!spread?.sp||Object.values(spread.sp).some(x=>!Number.isFinite(x)||x<0||x>32)||Object.values(spread.sp).reduce((a,b)=>a+b,0)>66)return null;
  sets.push({species,ability,item,moves:[...moves],evs:{...spread.sp},nature:spread.nature||'Serious',level:50});
  sources.push({species,moves:p.hasSheet?'public sheet':'legal pool hypothesis',ability:p.ability?'public':'species hypothesis',item:p.knownItem?'public':'unknown (no assumed item)',spread:spread.source});
 }
 return {sets,sources,revision:OPPONENT_PROFILE_REVISION};
}
