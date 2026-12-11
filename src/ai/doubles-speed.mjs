// Alpha.6.5.3.1: standalone public-information Speed model. No chooser calls.
import {knowledgeID as id} from './doubles-knowledge.mjs';
import {findRegisteredForm} from '../battle/form-identity.mjs';
export const SPEED_REVISION='legal-speed-1.2';
const has=(o,k)=>Object.hasOwn(o||{},k),flag=(o,k)=>Object.entries(o||{}).some(([n,v])=>id(n)===k&&!!v);
const legalSP=s=>Number.isInteger(s)&&s>=0&&s<=32;
const stat=(base,sp,nature)=>Math.floor((base+20+sp)*nature/100);
const empty=(species,source,reason)=>({species,source,candidates:[],unresolved:[reason]});
const unique=a=>[...new Set(a)].sort();
// Bound immutable candidate templates by Dex. Field changes never mutate them.
const templates=new WeakMap();
function candidateTemplate(dex,base,ns,sps){let m=templates.get(dex);if(!m){m=new Map();templates.set(dex,m);}const k=JSON.stringify([base,ns,sps]),cached=m.get(k);if(cached)return cached;const probability=1/(ns.length*sps.length),v=Object.freeze(ns.flatMap(nature=>sps.map(sp=>Object.freeze({sp,nature,speed:stat(base,sp,nature),probability}))));if(m.size>=256)m.delete(m.keys().next().value);m.set(k,v);return v;}
function natureMultiplier(dex,nature){
 if(!nature)return null;const n=dex.natures.get(nature);if(!n||n.exists===false)return null;
 return n.plus==='spe'?110:n.minus==='spe'?90:100;
}
export function buildSpeedDistribution({dex,pokemon:p,side,mode='open',ownSet}){
 if(!['own','opponent'].includes(side)||!['open','closed','full'].includes(mode))throw Error('Invalid Speed information policy');
 const species=p?.species,base=dex.species.get(species||'').baseStats?.spe;
 if(!p||p.fainted||!Number.isFinite(base))return empty(species,'unavailable','unavailable-pokemon');
 const unresolved=[];
 if(flag(p.volatiles,'transform')||p.transformed)unresolved.push('transformed-stat');
 if(flag(p.volatiles,'illusion')||p.identityUncertain)unresolved.push('illusion');
 const sheet=side==='opponent'&&mode!=='closed'?p.sheet:null;
 let source=side==='own'?'own':mode==='full'?'full-sheet':mode==='open'?'open-sheet':'closed-sheet';
 let n=natureMultiplier(dex,side==='own'?ownSet?.nature:sheet?.nature),sp=side==='own'?ownSet?.evs?.spe??(ownSet?0:undefined):mode==='full'&&sheet?.sp?(sheet.sp.spe??0):undefined;
 if(side==='own'&&Number.isFinite(p.stats?.spe)){
  const known=p.stats.spe;
  // Retain the registered investment only when consistent with the current form.
  const agrees=n!==null&&legalSP(sp)&&stat(base,sp,n)===known;
  return {species,source,candidates:[{sp:agrees?sp:null,nature:agrees?n:null,speed:known,probability:1}],unresolved:unique(unresolved)};
 }
 if(side==='own'&&(!legalSP(sp)||n===null))return empty(species,source,'missing-own-stat');
 if(side==='opponent'&&mode==='full'&&(!legalSP(sp)||n===null)){unresolved.push('missing-full-sheet');source='incomplete-full-sheet';}
 if(side==='opponent'&&mode==='open'&&n===null)unresolved.push('missing-public-nature');
 // Equal mass across the three Speed-nature categories when unknown. Not usage data.
 const ns=n===null?[90,100,110]:[n],sps=legalSP(sp)?[sp]:Array.from({length:33},(_,i)=>i);
 return {species,source,candidates:candidateTemplate(dex,base,ns,sps),unresolved:unique(unresolved)};
}
// Store SP and Nature separately so evidence survives a legitimate form change.
// Do not use this for Transform (which copies an entirely different set of stats).
export function rebaseSpeedDistribution(dex,distribution,species){
 const b=dex.species.get(species).baseStats?.spe;
 if(!Number.isFinite(b)||distribution.candidates.some(c=>!legalSP(c.sp)||![90,100,110].includes(c.nature)))return empty(species,distribution.source,'unresolved-form-investment');
 return {...distribution,species,candidates:distribution.candidates.map(c=>({...c,speed:stat(b,c.sp,c.nature)}))};
}
export function aggregateSpeed(candidates){
 const map=new Map();for(const c of candidates)map.set(c.speed,(map.get(c.speed)||0)+c.probability);
 return [...map].sort(([a],[b])=>a-b).map(([speed,probability])=>({speed,probability}));
}
function publicItem(p,side,mode){
 if(p.itemRemoved)return {known:true,value:''};
 if(side==='own'&&has(p,'item'))return {known:true,value:id(p.item)};
 if(has(p,'revealedItem')&&p.revealedItem!=null)return {known:true,value:id(p.revealedItem)};
 if(side==='opponent'&&mode!=='closed'&&has(p.sheet,'item'))return {known:true,value:id(p.sheet.item)};
 return {known:false,value:''};
}
function publicAbility(p,side,mode,dex){
 if(side==='own'&&p.ability)return {known:true,value:id(p.ability)};
 if(p.revealedAbility)return {known:true,value:id(p.revealedAbility)};
 if(side==='opponent'&&mode!=='closed'&&p.sheet?.ability)return {known:true,value:id(p.sheet.ability)};
 const possible=unique(Object.values(dex.species.get(p.species).abilities||{}).map(id).filter(Boolean));
 return possible.length===1?{known:true,value:possible[0]}:{known:false,value:''};
}
const weatherAbilities={chlorophyll:['sunnyday','desolateland'],swiftswim:['raindance','primordialsea'],sandrush:['sandstorm'],slushrush:['snow','snowscape','hail']};
const boostAbilities=new Set(['chlorophyll','swiftswim','sandrush','slushrush','quickfeet','unburden','surgesurfer','slowstart']);
const suppress=p=>flag(p.volatiles,'gastroacid')||flag(p.volatiles,'abilitysuppressed')||p.abilitySuppressed===true;
const live=p=>p&&!p.fainted&&p.hp!==0;
function currentEntryEvents(p,events){const ident=p.observationId||p.id;if(!ident)return [];const es=(events||[]).filter(e=>e.actorId===ident),entry=es.findLastIndex(e=>['switch','drag','replace'].includes(e.tag));return entry<0?[]:es.slice(entry+1);}
function unburdenState(p,events,knownItem){
 if(knownItem.value)return false;
 if(p.unburdenActive===true||flag(p.volatiles,'unburden'))return true;
 if(p.unburdenActive===false)return false;
 const ident=p.observationId||p.id;
 const es=(events||[]).filter(e=>e.actorId===ident);
 const entry=es.findLastIndex(e=>['switch','drag','replace'].includes(e.tag));
 if(entry<0)return null;
 const since=es.slice(entry+1);
 // An observed loss after the latest entry is enough for the ordinary,
 // unchanged Unburden case. Complex ability/item changes remain unresolved.
 if(since.some(e=>['-endability','-ability','-transform'].includes(e.tag)||e.tag==='-start'&&id(e.args?.[0])==='gastroacid'))return null;
 if(since.some(e=>e.tag==='-enditem'))return true;
 if(knownItem.known)return false;
 return null;
}
// Context uses public active boards; no hidden sets. Missing effects are explicit,
// not interpreted as absent. Raw protocol aliases are normalized.
export function speedModifierSignature({dex,pokemon:p,side,mode='open',field={},conditions={},board=[]}){
 const actor=p.observationId||p.id,ability=publicAbility(p,side,mode,dex),item=publicItem(p,side,mode);
 const v=p.volatiles,terrain=Object.keys(field.conditions||{}).find(k=>id(k).endsWith('terrain')&&field.conditions[k]);
 return JSON.stringify([actor,side,p.species,ability.known,ability.value,item.known,item.value,p.boosts?.spe??0,p.status,p.unburdenActive,p.itemSuppressed===true,suppress(p),!!p.transformed,!!p.identityUncertain,...['transform','illusion','embargo','unburden','slowstart','powertrick','speedswap'].map(k=>flag(v,k)),id(field.weather),id(terrain),flag(field.conditions,'magicroom'),flag(conditions,'tailwind'),board.filter(x=>live(x.pokemon)).map(({pokemon:q,side:s})=>{const a=publicAbility(q,s,mode,dex),i=publicItem(q,s,mode);return [s,q.species,a.known,a.value,i.value,suppress(q)];})]);
}
export function speedModifierContext({dex,pokemon:p,side,mode='open',field={},conditions={},board=[],events=[]}){
 const unresolved=[],effects=[],i=publicItem(p,side,mode),a=publicAbility(p,side,mode,dex),active=board.filter(x=>live(x.pokemon));
 const abilities=active.map(x=>({p:x.pokemon,side:x.side,...publicAbility(x.pokemon,x.side,mode,dex)}));
 const gas=abilities.some(x=>x.value==='neutralizinggas'&&!suppress(x.p)),unknownGas=abilities.some(x=>!x.known&&Object.values(dex.species.get(x.p.species).abilities||{}).map(id).includes('neutralizinggas'));
 const rawStage=p.boosts?.spe??0,stage=Number.isInteger(rawStage)&&rawStage>=-6&&rawStage<=6?rawStage:0;
 if(stage!==rawStage)unresolved.push('invalid-speed-stage');
 if(!a.known)unresolved.push('unknown-ability');
 if(!i.known)unresolved.push('unknown-item');
 if(unknownGas)unresolved.push('unknown-neutralizing-gas');
 if(flag(p.volatiles,'transform')||p.transformed)unresolved.push('transformed-stat');
 if(flag(p.volatiles,'illusion')||p.identityUncertain)unresolved.push('illusion');
 // Gas and Gastro Acid disable ordinary Speed abilities, not the item itself.
 const shield=i.value==='abilityshield'&&!flag(field.conditions,'magicroom')&&!flag(p.volatiles,'embargo');
 const abilitySuppressed=suppress(p)||(gas&&a.value!=='neutralizinggas'&&!shield);
 const ability=abilitySuppressed?'':a.value;
 const itemSuppressed=flag(field.conditions,'magicroom')||flag(p.volatiles,'embargo')||ability==='klutz'||p.itemSuppressed===true;
 const item=itemSuppressed?'':i.value;
 const weatherSuppressed=abilities.some(x=>['airlock','cloudnine'].includes(x.value)&&!suppress(x.p)&&(!gas||publicItem(x.p,x.side,mode).value==='abilityshield'));
 if(abilities.some(x=>!x.known&&Object.values(dex.species.get(x.p.species).abilities||{}).map(id).some(k=>['airlock','cloudnine'].includes(k))))unresolved.push('unknown-weather-suppression');
 const weather=weatherSuppressed?'':id(field.weather);
 const terrain=Object.keys(field.conditions||{}).find(k=>id(k).endsWith('terrain')&&field.conditions[k]);
 let multiplier=4096;
 const add=(name,n)=>{effects.push({name,multiplier:n});multiplier=Math.floor((multiplier*Math.round(n*4096)+2048)/4096);};
 if(flag(conditions,'tailwind'))add('tailwind',2);
 if(item==='choicescarf')add('choice-scarf',1.5);
 if(['ironball','machobrace','poweranklet','powerband','powerbelt','powerbracer','powerlens','powerweight'].includes(item))add(item,.5);
 if(weatherAbilities[ability]?.includes(weather))add(ability,2);
 if(ability==='quickfeet'&&p.status&&p.status!=='fnt')add('quick-feet',1.5);
 if(ability==='surgesurfer'&&id(terrain)==='electricterrain')add('surge-surfer',2);
 if(ability==='unburden'){
  const state=unburdenState(p,events,i);if(state===true)add('unburden',2);else if(state===null)unresolved.push('unresolved-unburden');
 }
 if(ability==='slowstart'){if(flag(p.volatiles,'slowstart'))add('slow-start',.5);else unresolved.push('unresolved-slow-start');}
 if(ability==='protosynthesis'||ability==='quarkdrive')unresolved.push('unresolved-paradox-boost');
 if(flag(p.volatiles,'slowstart')&&ability!=='slowstart')unresolved.push('unresolved-slow-start');
 if(flag(p.volatiles,'powertrick')||flag(p.volatiles,'speedswap'))unresolved.push('unresolved-stat-copy');
 const since=currentEntryEvents(p,events);
 if(since.some(e=>e.tag==='-transform'))unresolved.push('transformed-stat');
 const latestClear=since.findLastIndex(e=>e.tag==='-clearboost');
 if(since.slice(latestClear+1).some(e=>['-copyboost','-swapboost'].includes(e.tag)))unresolved.push('unresolved-copied-boost');
 // The observation tracker does not reconstruct all ability transitions.
 const endAbility=since.findLastIndex(e=>e.tag==='-endability'),revealAbility=since.findLastIndex(e=>e.tag==='-ability');
 if(endAbility>revealAbility&&!abilitySuppressed)unresolved.push('unresolved-ability-change');
 // Future mechanics with a direct simulator Speed hook must not silently
 // become "supported". Whitelisted handlers above are modelled explicitly.
 const abilityData=dex.abilities?.get?.(ability),itemData=dex.items?.get?.(item);
 if(abilityData?.onModifySpe&&!boostAbilities.has(ability))unresolved.push('unsupported-ability:'+ability);
 if(itemData?.onModifySpe&&!['choicescarf','ironball','machobrace','poweranklet','powerband','powerbelt','powerbracer','powerlens','powerweight'].includes(item))unresolved.push('unsupported-item:'+item);
 const par=p.status==='par'&&ability!=='quickfeet';
 if(par)effects.push({name:'paralysis',multiplier:.5});
 return {stage,multiplier,par,effects,ability,item,weather,unresolved:unique(unresolved)};
}
export function effectiveSpeed(speed,context){
 const s=context.stage,boosted=Math.floor(speed*(s>=0?2+s:2)/(s>=0?2:2-s));
 // Simulator fixed-point chained modifiers; half-integer ties round down.
 const modified=Math.floor((boosted*context.multiplier+2047)/4096);
 return Math.min(10000,context.par?Math.floor(modified/2):modified);
}
export function applySpeedModifiers(distribution,context){
 const candidates=distribution.candidates.map(c=>({...c,speed:effectiveSpeed(c.speed,context)}));
 return {...distribution,candidates,values:aggregateSpeed(candidates),effects:context.effects,stage:context.stage,unresolved:unique([...distribution.unresolved,...context.unresolved])};
}
export function compareSpeedDistributions(a,b,{trickRoom=false}={}){
 const unresolved=unique([...a.unresolved,...b.unresolved]);
 const av=a.values||aggregateSpeed(a.candidates),bv=b.values||aggregateSpeed(b.candidates);
 if(!av.length||!bv.length)return {faster:null,tie:null,slower:null,firstProbability:null,deterministic:false,order:'unavailable',unresolved};
 let faster=0,tie=0,slower=0,less=0,j=0;
 const total=bv.reduce((n,c)=>n+c.probability,0);
 // Sorted cumulative mass: O(n+m), not Cartesian product.
 for(const x of av){while(j<bv.length&&bv[j].speed<x.speed)less+=bv[j++].probability;
 const equal=j<bv.length&&bv[j].speed===x.speed?bv[j].probability:0;
 faster+=x.probability*less;tie+=x.probability*equal;slower+=x.probability*Math.max(0,total-less-equal);}
 if(trickRoom)[faster,slower]=[slower,faster];
 const mass=faster+tie+slower;faster/=mass;tie/=mass;slower/=mass;
 const allFaster=trickRoom?av.at(-1).speed<bv[0].speed:av[0].speed>bv.at(-1).speed;
 const allSlower=trickRoom?av[0].speed>bv.at(-1).speed:av.at(-1).speed<bv[0].speed;
 const allTie=av.length===1&&bv.length===1&&av[0].speed===bv[0].speed;
 const order=unresolved.length?'conditional':allFaster?'faster':allSlower?'slower':allTie?'tie':'uncertain';
 // A guaranteed tie is a deterministic speed relation, not deterministic first action.
 return {faster,tie,slower,firstProbability:faster+tie/2,deterministic:!unresolved.length&&(allFaster||allSlower||allTie),order,unresolved};
}
export function describeSpeedKnowledge(distribution){
 const values=distribution.values||aggregateSpeed(distribution.candidates);
 return {species:distribution.species,source:distribution.source,candidateCount:distribution.candidates.length,distinctValues:values.length,min:values[0]?.speed??null,max:values.at(-1)?.speed??null,values,unresolved:distribution.unresolved,effects:distribution.effects||[],stage:distribution.stage??0};
}
export function observeSpeedBoard({dex,view,sets=[]}){
 const mode=view.sheetMode||'open',board=[...view.activeOwn.map(pokemon=>({pokemon,side:'own'})),...view.activeOpp.map(pokemon=>({pokemon,side:'opponent'}))].filter(x=>live(x.pokemon));
 function entry(p,side,slot){
 if(!live(p))return null;
 const ownSet=side==='own'?findRegisteredForm(dex,p,sets):undefined;
 let base=buildSpeedDistribution({dex,pokemon:p,side,mode,ownSet});
 if(currentEntryEvents(p,view.battleEvents).some(e=>e.tag==='-transform'))base={...base,unresolved:unique([...base.unresolved,'transformed-stat'])};
 const context=speedModifierContext({dex,pokemon:p,side,mode,field:view.field,conditions:side==='own'?view.ownSideConditions:view.opponent.sideConditions,board,events:view.battleEvents});
 const effective=applySpeedModifiers(base,context);
 return {slot,name:p.name,species:p.species,registeredSpecies:p.registeredSpecies||p.sheet?.species||p.species,observationId:p.observationId||p.id,sheetSpecies:p.sheet?.species,nature:p.sheet?.nature,base,effective};
 }
 const own=view.activeOwn.map((p,i)=>entry(p,'own',i)),opponent=view.activeOpp.map((p,i)=>entry(p,'opponent',i)),trickRoom=flag(view.field?.conditions,'trickroom');
 const comparisons=own.flatMap(a=>a?opponent.flatMap(b=>b?[{ownSlot:a.slot,opponentSlot:b.slot,...compareSpeedDistributions(a.effective,b.effective,{trickRoom})}]:[]):[]);
 return {revision:SPEED_REVISION,own,opponent,trickRoom,comparisons};
}
