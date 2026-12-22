// Deterministic, public-only opponent set reconstruction.
import {dexFormat} from '../teams/dex-format.mjs';
import {knowledgeID as id} from './doubles-knowledge.mjs';
export const OPPONENT_PROFILE_REVISION='public-profile-3';
const statKeys=['hp','atk','def','spa','spd','spe'];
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
   ...(s?.nature?{nature:s.nature}:{}),...(full?{sp:Object.fromEntries(statKeys.map(k=>[k,s.sp[k]??0]))}: {})};
 }).sort((a,b)=>sort(a.species,b.species)||sort(JSON.stringify(a),JSON.stringify(b)));
}
const pools=new WeakMap();
function poolFor(dex,sp){
 let c=pools.get(dex);if(!c){c=new Map();pools.set(dex,c);}
 const key=sp.id||id(sp.name);if(c.has(key))return c.get(key);
 let result=[];
 try{
  const pool=dex.species.getMovePool?.(key),format=dex.formats?.get?.(dexFormat(dex)),rules=format&&dex.formats?.getRuleTable?.(format);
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
// Preview-only inference. Keep battle-turn knowledge and full-sheet SP unchanged.
const fixedOrDefense=new Set(['fakeout','foulplay','bodypress','seismictoss','nightshade','superfang','ruination','endeavor','finalgambit','counter','mirrorcoat','metalburst','bide']);
const utilityAttacks=new Set(['uturn','voltswitch','flipturn','icywind','electroweb','bulldoze','snarl','nuzzle','rapidspin','clearsmog','pollenpuff','feint']);
const supportMoves=new Set([...pivot,...support,'perishsong','spore','sleeppowder','yawn','encore','haze','imprison','recover','roost','strengthsap','healpulse','coaching','disable','safeguard']);
export function inferPreviewSpread(dex,{species,ability,item,moves,sp,nature}){
 if(sp)return {sp:{...sp},nature:nature||'Serious',source:'full',role:'disclosed',effectiveSpecies:species};
 const base=dex.species.get(species),held=dex.items.get(item||''),stone=held?.megaStone;
 const form=typeof stone==='string'?stone:stone?.[base.name]||stone?.[base.id]||(item&&(base.otherFormes||[]).find(x=>id(dex.species.get(x).requiredItem)===id(item)));
 const candidate=form&&!base.isMega?dex.species.get(form):base;
 const effective=candidate?.baseStats&&candidate.exists!==false&&(!candidate.baseSpecies||base.isMega||id(candidate.baseSpecies)===id(base.name))?candidate:base;
 const b=effective.baseStats,ab=id(effective!==base?effective.abilities?.[0]:ability),ids=moves.map(id),ms=ids.map(x=>dex.moves.get(x));
 const evidence={atk:0,spa:0},actual={atk:0,spa:0};
 for(const m of ms){
  if(!m||!['Physical','Special'].includes(m.category)||fixedOrDefense.has(m.id)||!(m.basePower>0||['lowkick','grassknot','electroball','gyroball'].includes(m.id)))continue;
  const key=m.category==='Physical'?'atk':'spa',power=m.id==='lastrespects'?50:Math.max(40,m.basePower||60),weight=power*(effective.types.includes(m.type)?1.5:1)*(typeof m.accuracy==='number'?m.accuracy/100:1)*(utilityAttacks.has(m.id)?.35:1);
  evidence[key]+=weight;if(!utilityAttacks.has(m.id))actual[key]++;
 }
 const offensiveSetup=ids.some(x=>['dragondance','swordsdance','bulkup','bellydrum','nastyplot','calmmind','quiverdance','clangoroussoul','shellsmash'].includes(x));
 // An exclusively physical/special moveset must override species stats or item.
 let offense=evidence.atk>0&&!evidence.spa?'atk':evidence.spa>0&&!evidence.atk?'spa':null;
 if(!offense){
  if(evidence.atk>0&&evidence.spa>0){
   if(ids.some(x=>['dragondance','swordsdance','bulkup','bellydrum'].includes(x)))evidence.atk*=1.65;
   if(ids.some(x=>['nastyplot','calmmind','quiverdance'].includes(x)))evidence.spa*=1.65;
   if(id(item)==='choiceband'||['hugepower','purepower'].includes(ab))evidence.atk*=1.5;
   if(id(item)==='choicespecs')evidence.spa*=1.5;
   if(evidence.atk>1.6*evidence.spa)offense='atk';else if(evidence.spa>1.6*evidence.atk)offense='spa';else offense='mixed';
  }else offense=b.atk>=b.spa?'atk':'spa';
 }
 const supportCount=ids.filter(x=>supportMoves.has(x)).length;
 const attackCount=actual.atk+actual.spa,room=ids.includes('trickroom')&&b.spe<90;
 const fast=!room&&(b.spe>=90||id(item)==='choicescarf'||ids.includes('dragondance')||ids.includes('quiverdance')||['chlorophyll','swiftswim','sandrush','slushrush','unburden'].includes(ab));
 const supportive=!offensiveSetup&&!['choiceband','choicespecs','lifeorb'].includes(id(item))&&(attackCount===0||supportCount>=2&&attackCount<=1||ab==='prankster'&&supportCount>=1&&attackCount<=1);
 let spread,n,role;
 if(supportive){
  role=fast?'fast support':'bulky support';
  const lower=offense==='atk'?'spa':'atk',fastNature=offense==='mixed'?'Hasty':lower==='atk'?'Timid':'Jolly';
  if(fast){spread={hp:32,spe:32,spd:2};n=fastNature;}
  else {const def=b.def<=b.spd?'def':'spd',other=def==='def'?'spd':'def';
   spread={hp:32,[def]:32,[other]:2};
   n=room?(def==='def'?'Relaxed':'Sassy'):offense==='mixed'?'Serious':def==='def'?(lower==='atk'?'Bold':'Impish'):(lower==='atk'?'Calm':'Careful');}
 }else if(offense==='mixed'){
  role='mixed attacker';spread=fast?{atk:16,spa:16,spe:32,hp:2}:{atk:16,spa:16,hp:32,spd:2};n=fast?'Hasty':'Serious';
 }else{
  role=offense==='atk'?'physical attacker':'special attacker';
  spread=fast?{hp:2,[offense]:32,spe:32}:{hp:32,[offense]:32,spd:2};
  n=fast?(offense==='atk'?'Jolly':'Timid'):room?(offense==='atk'?'Brave':'Quiet'):(offense==='atk'?'Adamant':'Modest');
 }
 return {sp:spread,nature:nature||n,source:'moveset hypothesis',role,effectiveSpecies:effective.name||species,offense,evidence};
}
export function inferOpponentSets(roster,dex){
 if(roster.length!==6||roster.some(p=>!p.species))return null;
 const sets=[],sources=[];
 for(const p of roster){
  const sp=dex.species.get(p.species);if(!sp?.baseStats||sp.exists===false||!sp.types?.length)return null;
  const species=sp.name||p.species,ability=p.ability||id(Object.values(sp.abilities||{})[0]);
  const moves=p.hasSheet?p.moves:inferMoves(dex,sp,{...p,ability});
  if(!moves?.length||moves.some(x=>{const m=dex.moves.get(x);return !m?.id||m.exists===false;}))return null;
  const item=p.item||'',spread=inferPreviewSpread(dex,{species,ability,item,moves,sp:p.sp,nature:p.nature});
  if(!spread?.sp||Object.values(spread.sp).some(x=>!Number.isFinite(x)||x<0||x>32)||Object.values(spread.sp).reduce((a,b)=>a+b,0)>66)return null;
  sets.push({species,ability,item,moves:[...moves],evs:{...spread.sp},nature:spread.nature||'Serious',level:50});
  sources.push({species,moves:p.hasSheet?'public sheet':'legal pool hypothesis',ability:p.ability?'public':'species hypothesis',item:p.knownItem?'public':'unknown (no assumed item)',spread:spread.source,role:spread.role,effectiveSpecies:spread.effectiveSpecies,offense:spread.offense,evidence:spread.evidence});
 }
 return {sets,sources,revision:OPPONENT_PROFILE_REVISION};
}
