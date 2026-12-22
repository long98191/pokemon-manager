import {findRegisteredForm,sameSpeciesFamily} from '../battle/form-identity.mjs';
// Public open-sheet knowledge. Never expose the opponent's chosen four,
// SP or actual stats in ordinary open-sheet mode. Nature is public.
export const knowledgeID=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const kid=knowledgeID;
export function resolveSheetMode(mode='open'){if(!['open','closed','full'].includes(mode))throw Error('Unknown team sheet mode: '+mode);return mode;}
export function publicSheet(sets,mode='open'){
 return resolveSheetMode(mode)==='closed'?[]:sets.map(s=>({species:s.species,name:s.name||s.species,moves:(s.moves||[]).map(kid),moveNames:[...(s.moves||[])],item:kid(s.item),itemName:s.item||'',ability:kid(s.ability),abilityName:s.ability||'',nature:s.nature||'Serious',...(mode==='full'?{sp:{...s.evs}}:{})}));
}
export function attachSheet(view,sheet,dex,{apparent=false}={}){
 const find=p=>findRegisteredForm(dex,apparent&&p.identityUncertain?{...p,identityUncertain:false}:p,sheet);
 const add=p=>{if(!p||apparent&&p.sheet)return p;const s=find(p);if(!s)return p;const form=dex.species.get(p.species),natural=[...new Set(Object.values(form.abilities||{}))],changed=kid(p.species)!==kid(s.species),uniqueAbility=changed&&natural.length===1&&!natural.map(kid).includes(kid(s.ability))?natural[0]:null;return {...p,registeredSpecies:s.species,sheet:s,...(!p.transformed&&!p.revealedAbility&&uniqueAbility?{revealedAbility:uniqueAbility}:{})};};
 return {...view,activeOpp:view.activeOpp.map(add),opponent:{...view.opponent,pokemon:view.opponent.pokemon.map(add)}};
}
// What a person sees: the open sheet of every opposing Pokémon as it appears.
// attachSheet leaves a Pokémon that may be an Illusion user in disguise
// without a sheet, so an agent never takes a possibly false identity as
// certain; the game still shows a person the sheet of the Pokémon in view.
// For the person's screen only, never an agent's view.
export function apparentSheets(view,sheet,dex){const v=attachSheet(view,sheet,dex,{apparent:true});return {activeOpp:v.activeOpp,opponent:v.opponent};}
// Benchmark ceilings only: attach the opponent's full sheet, true SP spreads
// included, and mark the view as a full-sheet view.
export function oracleView(view,opponentSets,dex){return {...attachSheet(view,publicSheet(opponentSets,'full'),dex),sheetMode:'full'};}
export const effectiveItem=p=>p?.itemRemoved?'':kid(p?.item!==undefined?p.item:p?.revealedItem||p?.sheet?.item);
export const effectiveAbility=p=>kid(p?.ability||p?.revealedAbility||p?.sheet?.ability);
const stats=['atk','def','spa','spd','spe'];
export function championsStats(dex,species,sp={},nature='Serious'){
 const b=dex.species.get(species).baseStats,n=dex.natures?.get?.(nature)||{},out={hp:b.hp+75+(sp.hp||0)};
 for(const k of stats)out[k]=Math.floor((b[k]+20+(sp[k]||0))*(n.plus===k?110:n.minus===k?90:100)/100);
 return out;
}
// Cache canonical keys for the match's stable registered sets, not observed
// active forms. Detect mutable roster edits with cheap content signatures.
const mirrorIndices=new WeakMap(),sheetKeys=new WeakMap();
const mirrorBase=(species,item,ability,moves)=>JSON.stringify([kid(species),item,ability,moves]);
const signature=x=>[x.species,x.item,x.ability,x.nature,...(x.moves||[])];
const sameSignature=(x,a)=>x.species===a[0]&&x.item===a[1]&&x.ability===a[2]&&x.nature===a[3]&&(x.moves||[]).length===a.length-4&&(x.moves||[]).every((m,i)=>m===a[i+4]);
export function createMirrorIndex(sets){
 const exact=new Map(),wild=new Map();
 for(const x of sets){const b=mirrorBase(x.species,kid(x.item),kid(x.ability),(x.moves||[]).map(kid).sort()),e=JSON.stringify([b,kid(x.nature||'Serious')]);if(!exact.has(e))exact.set(e,x);if(!wild.has(b))wild.set(b,x);}
 return {exact,wild};
}
export function mirrorSet(p,own,sets){
 const s=p?.sheet;if(!s||!Array.isArray(s.moves)||!sets.length)return null;
 let index=mirrorIndices.get(sets);if(!index||index.stamp.length!==sets.length||sets.some((x,i)=>x!==index.refs[i]||!sameSignature(x,index.stamp[i]))){index={refs:sets.slice(),stamp:sets.map(signature),...createMirrorIndex(sets)};mirrorIndices.set(sets,index);}
 let sk=sheetKeys.get(s);
 if(!sk||!sameSignature(s,sk.stamp)){const base=mirrorBase(s.species,s.item,s.ability,[...s.moves].sort());sk={stamp:signature(s),base,exact:JSON.stringify([base,kid(s.nature)])};sheetKeys.set(s,sk);}
 return (s.nature?index.exact.get(sk.exact):index.wild.get(sk.base))||null;
}
// Point build (role hypothesis): a full sheet's SP, else our identical set,
// else a template from base stats alone (Attack wins ties) with the sheet's
// nature when shown. It does not read the sheet's moves, and stays that way
// on purpose: it is the frozen previous-primary behaviour that
// attributes-build-point and the build-prior benchmarks' legacy row keep. Production damage uses
// the build posterior instead (doubles-build-posterior.mjs).
export function inferredSpread(dex,p,sets=[]){
 if(p?.sheet?.sp)return {sp:p.sheet.sp,nature:p.sheet.nature,source:'full'};
 const mirror=mirrorSet(p,null,sets);if(mirror)return {sp:mirror.evs||{},nature:mirror.nature||'Serious',source:'mirror hypothesis'};
 const b=dex.species.get(p.species).baseStats,physical=b.atk>=b.spa,fast=b.spe>=90;
 return {sp:fast?{hp:2,[physical?'atk':'spa']:32,spe:32}:{hp:32,[physical?'atk':'spa']:32,spd:2},nature:p?.sheet?.nature||(fast?(physical?'Jolly':'Timid'):(physical?'Adamant':'Modest')),source:'role hypothesis'};
}
// Derived opponent stats are hypotheses, never request/disclosed stats.
export function opponentSequenceStats(dex,p,sets=[]){
 if(!p)return p;
 const inf=inferredSpread(dex,p,sets),stats=championsStats(dex,p.species,inf.sp,inf.nature);
 // Preserve an unexpected raw stats field rather than laundering it into an
 // inferred field; the competitive adapter must reject it on hidden sheets.
 return p.sheet?.sp?{...p,stats,max:stats.hp}:{...p,inferredStats:stats,inferredMaxHP:stats.hp};
}
export function sequenceMaxHP(p){return p?.stats?.hp||p?.inferredMaxHP||p?.max||150;}
// Ordinary OTS does not reveal investment. Matching public sets are a
// hypothesis, not evidence of identical SP. Sample tie and non-tie outcomes.
export function speedEstimate(dex,p,side,sets,variant=0,field={},conditions={}){
 if(!p||p.fainted)return 0;
 const b=dex.species.get(p.species).baseStats,inf=inferredSpread(dex,p,sets);
 let value=side===0&&p.stats?.spe!=null?p.stats.spe:championsStats(dex,p.species,inf.sp,inf.nature).spe;
 if(side===1&&inf.source!=='full'&&variant!==0){
  const nature=p.sheet?.nature,low=nature?championsStats(dex,p.species,{},nature).spe:Math.floor((b.spe+20)*.9),high=nature?championsStats(dex,p.species,{spe:32},nature).spe:Math.floor((b.spe+52)*1.1);
  value=variant<0?Math.max(low,Math.min(value-1,Math.round((value+low)/2))):Math.min(high,Math.max(value+1,Math.round((value+high)/2)));
 }
 const boost=p.boosts?.spe||0;value=Math.floor(value*(boost>=0?(2+boost)/2:2/(2-boost)));
 if(p.status==='par'&&effectiveAbility(p)!=='quickfeet')value=Math.floor(value/2);
 if(effectiveItem(p)==='choicescarf')value=Math.floor(value*1.5);
 if(conditions?.Tailwind)value*=2;
 const a=effectiveAbility(p),w=kid(field.weather);
 if((a==='swiftswim'&&w==='raindance')||(a==='chlorophyll'&&w==='sunnyday')||(a==='sandrush'&&w==='sandstorm')||(a==='slushrush'&&w==='snow'))value*=2;
 if(a==='quickfeet'&&p.status)value=Math.floor(value*1.5);
 return value;
}
export function megaForm(dex,p,part,sets=[],side=0){
 if(!part?.mega||!p)return null;
 const item=dex.items.get(effectiveItem(p)),stone=item.megaStone,base=dex.species.get(p.species);
 let name=typeof part.megaSpecies==='string'?part.megaSpecies:typeof stone==='string'?stone:stone?.[base.name]||stone?.[base.id];
 if(!name){const forms=base.otherFormes||[];name=forms.find(x=>kid(dex.species.get(x).requiredItem)===effectiveItem(p));}
 if(!name||base.isMega||p.mega||p.transformed)return null;const sp=dex.species.get(name);if(!sp.exists||!sp.baseStats||(sp.baseSpecies&&!sameSpeciesFamily(dex,sp.name,base.name)))return null;
 const own=side===0&&findRegisteredForm(dex,p,sets),inf=own?{sp:own.evs,nature:own.nature}:inferredSpread(dex,p,sets);
 return {...p,species:sp.name,types:sp.types,ability:kid(sp.abilities?.[0]),revealedAbility:kid(sp.abilities?.[0]),stats:championsStats(dex,sp.name,inf.sp,inf.nature),mega:true};
}
// Alpha.6.5.12.1: battle logs name snow 'Snowscape'; the AI's own weather
// events call it 'Snow'. Both are the same weather.
const weatherKey=w=>w==='Snowscape'?'Snow':w||null;
export function sameWeather(a,b){return weatherKey(a)===weatherKey(b);}
export function weatherForAbility(p){return ({drought:'SunnyDay',drizzle:'RainDance',sandstream:'Sandstorm',snowwarning:'Snow'})[effectiveAbility(p)]||null;}
export function tieAdjustedUtility(mean,variance,risk,weight=.18){return mean-weight*(1-risk)*Math.sqrt(Math.max(0,variance));}
