import {calculate,Generations,Pokemon,Move,Field} from '@smogon/calc';
import {Dex} from '@pkmn/sim';
const gen=Generations.get(9);
const weatherMap={RainDance:'Rain',SunnyDay:'Sun',Sandstorm:'Sand',Snow:'Snow',Hail:'Hail',PrimordialSea:'Heavy Rain',DesolateLand:'Harsh Sunshine',DeltaStream:'Strong Winds'};
const statusMap={tox:'tox',psn:'psn',brn:'brn',par:'par',slp:'slp',frz:'frz'};
const terrainMap={ElectricTerrain:'Electric',GrassyTerrain:'Grassy',MistyTerrain:'Misty',PsychicTerrain:'Psychic'};
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
function side(c={}){return {isReflect:!!c.Reflect,isLightScreen:!!c['Light Screen'],isAuroraVeil:!!c['Aurora Veil'],isHelpingHand:false,isTailwind:!!c.Tailwind,spikes:c.Spikes||0,isSR:!!c['Stealth Rock']};}
function build(p){
 const species=p.transformed&&p.transformedSpecies?p.transformedSpecies:p.species;
 const item=p.itemRemoved?'':p.item||'';
 const options={level:p.level||100,item,ability:p.ability||'',nature:p.nature||'Serious',evs:p.evs||{},ivs:p.ivs||{},boosts:p.boosts||{},status:statusMap[p.status]||'',teraType:p.revealedTeraType||undefined,abilityOn:Boolean(p.volatiles?.['Flash Fire']||p.volatiles?.['Slow Start']||p.volatiles?.['Unburden']||p.volatiles?.['Protosynthesis']||p.volatiles?.['Quark Drive'])};
 if(p.types?.length&&!p.revealedTeraType)options.overrides={types:p.types};
 const mon=new Pokemon(gen,species,options);
 // Calculator uses its own stat model; request stats are used separately for speed.
 if(p.hp!=null)mon.originalCurHP=Math.max(1,Math.round(mon.maxHP()*p.hp/100));
 return mon;
}
function rolls(damage){
 if(typeof damage==='number')return [damage];
 if(!Array.isArray(damage)||!damage.length)return [0];
 if(typeof damage[0]==='number')return damage;
 // Multi-hit distributions are approximated by aligned quantiles, not a Cartesian explosion.
 const parts=damage.map(rolls);return Array.from({length:16},(_,i)=>parts.reduce((n,p)=>n+p[Math.round(i*(p.length-1)/15)],0));
}
export function estimateDamage(a,b,move,view,{reverse=false}={}){
 const attacker=build(a),defender=build(b),c=view.field?.conditions||{},own=view.ownSideConditions||{},opp=view.opponent?.sideConditions||{};
 const terrain=Object.keys(terrainMap).find(k=>c[k]);
 const field=new Field({gameType:'Singles',weather:weatherMap[view.field?.weather],terrain:terrainMap[terrain],attackerSide:side(reverse?opp:own),defenderSide:side(reverse?own:opp)});
 const m=Dex.moves.get(move),result=calculate(gen,attacker,defender,new Move(gen,m.name),field),r=rolls(result.damage);
 const maxHP=defender.maxHP(),remaining=(b.hp??100)/100,accuracy=typeof m.accuracy==='number'?m.accuracy/100:1;
 const values=r.map(n=>n/maxHP),mean=values.reduce((n,x)=>n+Math.min(remaining,x),0)/values.length;
 return {damage:mean*accuracy,ko:values.filter(n=>n+1e-9>=remaining).length/values.length*accuracy,min:Math.min(...values),max:Math.max(...values),accuracy,approx:false};
}
export function approximateDamage(a,b,move){
 const m=Dex.moves.get(move),sp=Dex.species.get(a.species),target=Dex.species.get(b.species),types=b.types?.length?b.types:target.types||[];
 const mult=types.reduce((v,t)=>v*(Dex.getImmunity(m.type,t)?2**Dex.getEffectiveness(m.type,t):0),1);
 const atk=m.category==='Physical'?'atk':'spa',def=m.category==='Physical'?'def':'spd';
 const stage=n=>n>=0?(2+n)/2:2/(2-n),as=a.stats?.[atk]||2*(sp.baseStats?.[atk]||80)+36,ds=b.stats?.[def]||2*(target.baseStats?.[def]||80)+36;
 const base=((2*(a.level||100)/5+2)*m.basePower*as*stage(a.boosts?.[atk]||0)/(Math.max(1,ds)*stage(b.boosts?.[def]||0))/50+2)*(sp.types?.includes(m.type)?1.5:1)*mult*.925/(2*(target.baseStats?.hp||80)+141);
 const value=m.category==='Status'?0:clamp(base,0,2),remaining=(b.hp??100)/100,accuracy=typeof m.accuracy==='number'?m.accuracy/100:1;
 return {damage:Math.min(remaining,value)*accuracy,ko:clamp((value*1.08-remaining)/Math.max(.001,value*.16),0,1)*accuracy,min:value*.92,max:value*1.08,accuracy,approx:true};
}
export function createEstimator(view,budget=140){
 const cache=new Map();let calls=0,fallbacks=0;
 function estimate(a,b,m,reverse=false){
  const key=JSON.stringify([a,b,m,reverse]);if(cache.has(key))return cache.get(key);
  let result;if(calls++<budget){try{result=estimateDamage(a,b,m,view,{reverse});if(!Number.isFinite(result.damage)||!Number.isFinite(result.ko))throw Error('Invalid damage estimate');}catch{result=approximateDamage(a,b,m);fallbacks++;}}else{result=approximateDamage(a,b,m);fallbacks++;}
  cache.set(key,result);return result;
 }
 return {estimate,metrics:()=>({calls,fallbacks})};
}
export function speed(p,view,reverse=false){
 const sp=Dex.species.get(p.species),base=sp.baseStats?.spe||80,level=p.level||100,raw=p.stats?.spe||Math.floor((Math.floor((2*base+(p.ivs?.spe??31)+Math.floor((p.evs?.spe||0)/4))*level/100)+5)*(['Jolly','Timid','Hasty','Naive'].includes(p.nature)?1.1:['Brave','Relaxed','Quiet','Sassy'].includes(p.nature)?.9:1));
 const stage=p.boosts?.spe||0;let s=raw*(stage>=0?(2+stage)/2:2/(2-stage));if(p.status==='par'&&p.ability!=='Quick Feet')s*=.5;
 if(p.item==='Choice Scarf'&&!p.itemRemoved)s*=1.5;
 if((reverse?view.opponent?.sideConditions:view.ownSideConditions)?.Tailwind)s*=2;
 if((p.ability==='Swift Swim'&&view.field?.weather==='RainDance')||(p.ability==='Sand Rush'&&view.field?.weather==='Sandstorm')||(p.ability==='Chlorophyll'&&view.field?.weather==='SunnyDay')||(p.ability==='Slush Rush'&&view.field?.weather==='Snow'))s*=2;
 return s;
}
export function firstChance(a,b,move,other,view){const x=Dex.moves.get(move).priority||0,y=Dex.moves.get(other).priority||0;if(x!==y)return x>y?1:0;let diff=speed(a,view)-speed(b,view,true);if(view.field?.conditions?.TrickRoom||view.field?.conditions?.['Trick Room'])diff=-diff;return diff===0?.5:diff>0?1:0;}
