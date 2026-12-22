// Damage calculator tab (Champions, Regulations M-A to M-D): the same engine as
// calc.pokemonshowdown.com, @smogon/calc, whose generation 0 is Champions
// (level 50, stat points 0-32, 66 in all). Species, item and move data come
// from the regulation's pinned dex, as in the battle AI, so changed moves
// calculate as they play. What the calculator lacks for the newer regulations
// comes from the AI's rules (src/ai/doubles-regulation-mechanics.mjs).
import {calculate,Generations,Pokemon,Move,Field} from '@smogon/calc';
import {getFinalSpeed} from '@smogon/calc/dist/mechanics/util.js';
import {championsEngine} from '../teams/champions-engine.mjs';
import {DEVELOPMENT_FORMAT,regulationFormat} from '../teams/formats.mjs';
import {moveOverrides,moveAccuracy,choiceCompatibility} from '../ai/damage-distribution.mjs';
import {regulationMove,applyRegulationStats,TYPE_BOOST_ABILITIES} from '../ai/doubles-regulation-mechanics.mjs';
import {loadTeamPool,battleSpecies} from '../teams/team-pool.mjs';
import {NATURES,STAT_KEYS} from '../teams/stats.mjs';

const gen=Generations.get(0);
const STAT_MAX=32,STAT_TOTAL=66;
export const WEATHERS=['','Sun','Rain','Sand','Snow'];
export const TERRAINS=['','Electric','Grassy','Psychic','Misty'];
export const STATUSES=['','brn','par','psn','tox','slp','frz'];
const SIDE_FLAGS=['isReflect','isLightScreen','isAuroraVeil','isHelpingHand','isFriendGuard','isBattery','isPowerSpot','isSteelySpirit','isTailwind','isSR'];

const formatOf=regulation=>regulation?regulationFormat(String(regulation)):DEVELOPMENT_FORMAT;
const text=(v,max=60)=>typeof v==='string'&&v.length<=max&&!/[\r\n]/.test(v)?v.trim():'';
const int=(v,lo,hi,d=0)=>{const n=Math.trunc(Number(v));return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):d;};

// The Pokémon as it battles: the Mega forme when it holds its stone and the
// Mega box is ticked (with the Mega's own ability), otherwise as entered.
export function battleForm(set,dex=championsEngine().dex){
 const base=dex.species.get(text(set?.species));
 if(!base.exists)throw Error('Unknown Pokémon: '+(set?.species||'(none)'));
 const item=dex.items.get(text(set.item)),stone=item.exists&&item.megaStone;
 const megaName=stone&&(typeof stone==='string'?(item.megaEvolves===base.name?stone:null):stone[base.name]);
 const mega=!!set.mega&&!!megaName,species=mega?dex.species.get(megaName):base;
 const ability=mega?species.abilities[0]:(dex.abilities.get(text(set.ability)).exists?dex.abilities.get(text(set.ability)).name:base.abilities[0]);
 return {species,ability,item:item.exists?item.name:'',mega,canMega:!!megaName};
}

// Stat points within the format's limits: 0-32 each, 66 in all (later stats
// are cut back when the total runs over).
export function cleanPoints(evs={}){
 const out={};let left=STAT_TOTAL;
 for(const k of STAT_KEYS){out[k]=Math.min(left,int(evs?.[k],0,STAT_MAX));left-=out[k];}
 return out;
}

function pokemon(set,dex){
 const form=battleForm(set,dex),evs=cleanPoints(set.evs);
 const boosts=Object.fromEntries(STAT_KEYS.filter(k=>k!=='hp').map(k=>[k,int(set.boosts?.[k],-6,6)]));
 const nature=Object.hasOwn(NATURES,set.nature)?set.nature:'Serious';
 const status=STATUSES.includes(set.status)?set.status:'';
 const mon=new Pokemon(gen,form.species.name,{level:50,nature,evs,boosts,status,ability:form.ability,item:form.item,abilityOn:!!set.abilityOn,
  overrides:{baseStats:form.species.baseStats,types:form.species.types,weightkg:form.species.weightkg}});
 const max=mon.maxHP(),pct=set.hpPct==null?100:Math.min(100,Math.max(0,Number(set.hpPct)||0));
 mon.originalCurHP=set.curHP!=null?int(set.curHP,1,max,max):Math.max(1,Math.ceil(max*pct/100));
 return {mon,form,evs};
}

function side(s={}){return Object.fromEntries([...SIDE_FLAGS.map(k=>[k,!!s[k]]),['spikes',int(s.spikes,0,3)]]);}
function field(f={},attackerIndex){
 const sides=[side(f.sides?.[0]),side(f.sides?.[1])];
 return new Field({gameType:f.gameType==='Singles'?'Singles':'Doubles',weather:WEATHERS.includes(f.weather)&&f.weather||undefined,terrain:TERRAINS.includes(f.terrain)&&f.terrain||undefined,
  isGravity:!!f.isGravity,isMagicRoom:!!f.isMagicRoom,isWonderRoom:!!f.isWonderRoom,
  attackerSide:sides[attackerIndex],defenderSide:sides[1-attackerIndex]});
}

const flat=d=>typeof d==='number'?[d]:Array.isArray(d)?(typeof d[0]==='number'?d:d.map(flat).reduce((a,b)=>a.map((x,i)=>x+(b[i]??b.at(-1))))):[0];
const pct=(n,max)=>Math.round(n/max*1000)/10;

// Modifiers in the numbers that the calculator's own sentence does not name.
function regulationExtras(a,b,m,f){
 const out=[];
 if(TYPE_BOOST_ABILITIES[a.ability]?.[0]===m.type)out.push(a.ability);
 if(a.ability==='Toxic Boost'&&['psn','tox'].includes(a.status)&&m.category==='Physical')out.push(a.ability);
 if(!f.isMagicRoom&&(a.item==='Choice Band'&&m.category==='Physical'||a.item==='Choice Specs'&&m.category==='Special'))out.push(a.item);
 if(!f.isMagicRoom&&b.item==='Assault Vest'&&m.category==='Special')out.push(b.item);
 return out;
}
function moveResult(attacker,defender,entry,f,gameType,dex,brief=false){
 const name=text(entry?.name??entry);if(!name)return null;
 const m=dex.moves.get(name);if(!m.exists)return {name,error:'Unknown move'};
 const base={name:m.name,type:m.type,category:m.category,bp:m.basePower,accuracy:m.accuracy===true?null:m.accuracy,priority:m.priority||0};
 if(m.category==='Status')return {...base,status:true};
 const hits=m.multihit?int(entry?.hits,Array.isArray(m.multihit)?m.multihit[0]:1,Array.isArray(m.multihit)?m.multihit[1]:m.multihit,0)||undefined:undefined;
 const move=new Move(gen,m.name,{ability:attacker.ability,item:attacker.item,isCrit:!!entry?.crit,...(hits?{hits}:{}),
  overrides:moveOverrides(gen,regulationMove(attacker,m),{spreadTargets:gameType==='Singles'?1:2})});
 const extras=regulationExtras(attacker,defender,m,f);
 choiceCompatibility(attacker,defender,m,{magicRoom:f.isMagicRoom});applyRegulationStats(attacker,defender,m,{dex,magicRoom:f.isMagicRoom});
 const r=calculate(gen,attacker,defender,move,f),rolls=flat(r.damage),max=defender.maxHP();
 let desc='',ko='';
 if(!brief){
  try{desc=r.desc();}catch{desc='';}
  try{ko=r.kochance().text||'';}catch{ko='';}
 }
 const acc=moveAccuracy(m,f,attacker,defender);
 return {...base,accuracy:m.accuracy===true?null:Math.round(acc*100),crit:!!entry?.crit,hits:move.hits,rolls,min:Math.min(...rolls),max:Math.max(...rolls),minPct:pct(Math.min(...rolls),max),maxPct:pct(Math.max(...rolls),max),desc,ko,extras};
}

function monView(p,f,i){
 const {mon,form,evs}=p;
 let speed=mon.stats.spe;try{speed=getFinalSpeed(gen,mon,f,f.attackerSide);}catch{}
 return {species:form.species.name,types:form.species.types,ability:form.ability,item:form.item,mega:form.mega,canMega:form.canMega,
  baseStats:form.species.baseStats,stats:mon.rawStats,evs,maxHP:mon.maxHP(),curHP:mon.curHP(),speed,side:i};
}

// Both Pokémon's moves against each other, like the calc's two columns.
// regulation: 'M-A' (default) to 'M-D'. brief: leave out the calculator's
// sentence and KO text (the team builder's duels, src/teams/duel.mjs, call
// this millions of times and need only the rolls).
export function calculateMatchup({sides,field:f,regulation,brief=false}={}){
 if(!Array.isArray(sides)||sides.length!==2)throw Error('Two Pokémon are needed');
 const dex=championsEngine(formatOf(regulation)).dex,mons=sides.map(s=>pokemon(s,dex)),gameType=f?.gameType==='Singles'?'Singles':'Doubles';
 const results=[0,1].map(i=>{
  const fi=field(f,i),moves=(sides[i].moves||[]).slice(0,4);
  return moves.map(m=>{try{return moveResult(mons[i].mon.clone(),mons[1-i].mon.clone(),m,fi,gameType,dex,brief);}catch(e){return {name:text(m?.name??m),error:e.message};}});
 });
 return {mons:mons.map((p,i)=>monView(p,field(f,i),i)),results};
}

// Common builds of a species in a regulation's AI team pool, most used first.
const poolSets=new Map();
function buildIndex(formatId){
 const pool=loadTeamPool(formatId),by=new Map();
 for(const t of pool?.teams||[])for(const s of t.sets){
  const id=battleSpecies(s.species,formatId),key=JSON.stringify([s.item,s.ability,s.nature,STAT_KEYS.map(k=>s.evs?.[k]||0),[...s.moves].sort()]);
  if(!by.has(id))by.set(id,new Map());
  const m=by.get(id),row=m.get(key)||{count:0,set:{species:s.species,ability:s.ability,item:s.item,nature:s.nature,evs:s.evs,moves:s.moves}};
  row.count++;m.set(key,row);
 }
 return by;
}
export function commonSets(species,{limit=8,regulation}={}){
 const formatId=formatOf(regulation);
 if(!poolSets.has(formatId))poolSets.set(formatId,buildIndex(formatId));
 const s=championsEngine(formatId).dex.species.get(text(species));if(!s.exists)throw Error('Unknown Pokémon: '+species);
 const rows=[...(poolSets.get(formatId).get(battleSpecies(s.name,formatId))?.values()||[])].sort((a,b)=>b.count-a.count);
 const total=rows.reduce((n,r)=>n+r.count,0);
 return {species:s.name,total,sets:rows.slice(0,limit).map(r=>({count:r.count,share:Math.round(r.count/total*1000)/10,set:r.set}))};
}
