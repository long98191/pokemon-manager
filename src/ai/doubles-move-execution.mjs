// Alpha 6.5.3.4.4: public current-turn execution, not a Turn 2 forecast.
import {effectiveItem,effectiveAbility} from './doubles-knowledge.mjs';
import {changeStages} from './doubles-effectiveness.mjs';
const id=x=>String(x||'').replace(/^move:\s*/i,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const charges=new Set(['solarbeam','solarblade','dig','fly','bounce','dive','phantomforce','shadowforce','skullbash','meteorbeam','electroshot','razorwind','skyattack','iceburn','freezeshock']);
const chargeBoosts={electroshot:{spa:1},meteorbeam:{spa:1},skullbash:{def:1}};
export const isChargingMove=m=>!!m?.flags?.charge||charges.has(id(m?.id||m));
// Showdown emits move, then -prepare on the charging turn. Reset on
// continuation, interruption or switch. Do not consult simulator internals.
export function observedChargePreparations(view){
 const pending=new Map();
 for(const line of view.log||[]){
  const [,tag,who,move]=line.split('|');if(!/^p[12][ab]: /.test(who||''))continue;
  const k=(who.slice(0,2)===view.perspective?0:1)+':'+(who[2]==='b'?1:0);
  if(['move','cant','switch','drag','replace','faint'].includes(tag))pending.delete(k);
  if(tag==='-prepare')pending.set(k,id(move));
  if(tag==='-end'&&(id(move)==='twoturnmove'||pending.get(k)===id(move)))pending.delete(k);
 }
 return pending;
}
export function weatherActive(weather,board=[]){
 return board.some(p=>p&&!p.fainted&&(p.hp??100)>0&&['airlock','cloudnine'].includes(effectiveAbility(p))&&!p.abilitySuppressed)?null:weather;
}
export function moveExecution({move,charge,pokemon,prepared=false,weather,field={}}){
 const name=id(move),charging=charge??isChargingMove(move);
 if(!charging)return {immediate:true,firstCharge:false,consumeHerb:false,boosts:null,weatherBypass:false,prepared:false};
 const continuation=prepared||!!pokemon?.volatiles?.[name],w=id(weather);
 const bypass=['solarbeam','solarblade'].includes(name)&&['sunnyday','sun','desolateland','harshsunshine'].includes(w)||name==='electroshot'&&['raindance','rain','primordialsea','heavyrain'].includes(w);
 const itemDisabled=effectiveAbility(pokemon)==='klutz'||!!pokemon?.volatiles?.embargo||Object.keys(field.conditions||{}).some(k=>id(k)==='magicroom'&&field.conditions[k]);
 const consumeHerb=!continuation&&!bypass&&!itemDisabled&&effectiveItem(pokemon)==='powerherb';
 return {immediate:continuation||bypass||consumeHerb,firstCharge:!continuation,consumeHerb,boosts:continuation?null:chargeBoosts[name]||null,weatherBypass:!!bypass,prepared:continuation};
}
export function chargeEffect(pokemon,timing,setupValue=0){
 if(!timing.boosts)return {pokemon,utility:0,changed:false};
 const result=changeStages(pokemon,timing.boosts);
 // Use the existing setup coefficient, scaled to the actual stage change
 // (one stage is half of a standard two-stage setup).
 const delta=Object.keys(timing.boosts).reduce((n,k)=>n+(result.boosts[k]||0)-(pokemon.boosts?.[k]||0),0);
 return {pokemon:{...pokemon,boosts:result.boosts},utility:setupValue*.5*delta,changed:result.changed};
}
export function immediateFraction({move,charge,pokemon,prepared,weather,field,possibleWeather=[]}){
 const timing=moveExecution({move,charge,pokemon,prepared,weather,field});
 if(timing.immediate)return 1;
 // Conditional weather setup is retained for the actual sequential order
 // evaluator; this is a provisional ranking fraction, not a calibrated probability.
 return possibleWeather.some(w=>moveExecution({move,charge,pokemon,prepared,weather:w,field}).immediate)?.5:0;
}
export function preliminaryAttack({individual,foes,fraction,setup=0}){
 const hp=p=>(p?.hp??100)/100,attack=individual.targets.reduce((s,t)=>s+Math.min(hp(foes[t.i]),t.damage)+.4*t.ko,0)-individual.allyDamage*.7;
 return {...individual,score:individual.score+(fraction-1)*attack+setup,targets:individual.targets.map(t=>({...t,damage:t.damage*fraction,ko:t.ko*fraction})),allyDamage:individual.allyDamage*fraction};
}
