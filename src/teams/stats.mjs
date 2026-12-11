export const STAT_KEYS=['hp','atk','def','spa','spd','spe'];
export const TYPES=['Normal','Fire','Water','Electric','Grass','Ice','Fighting','Poison','Ground','Flying','Psychic','Bug','Rock','Ghost','Dragon','Dark','Steel','Fairy','Stellar'];
export const NATURES={Hardy:[],Lonely:['atk','def'],Brave:['atk','spe'],Adamant:['atk','spa'],Naughty:['atk','spd'],Bold:['def','atk'],Docile:[],Relaxed:['def','spe'],Impish:['def','spa'],Lax:['def','spd'],Timid:['spe','atk'],Hasty:['spe','def'],Serious:[],Jolly:['spe','spa'],Naive:['spe','spd'],Modest:['spa','atk'],Mild:['spa','def'],Quiet:['spa','spe'],Bashful:[],Rash:['spa','spd'],Calm:['spd','atk'],Gentle:['spd','def'],Sassy:['spd','spe'],Careful:['spd','spa'],Quirky:[]};
export function calculateStats(base,s){const level=Number(s.level??100),nature=NATURES[s.nature]||[],out={};for(const k of STAT_KEYS){const raw=Math.floor((2*base[k]+Number(s.ivs?.[k]??31)+Math.floor(Number(s.evs?.[k]??0)/4))*level/100);out[k]=k==='hp'?(base[k]===1?1:raw+level+10):Math.floor((raw+5)*(nature[0]===k?110:nature[1]===k?90:100)/100);}return out;}
export const evTotal=s=>STAT_KEYS.reduce((n,k)=>n+Number(s.evs?.[k]??0),0);

const NATURE_STAT_LABEL={atk:'Atk',def:'Def',spa:'SpAtk',spd:'SpDef',spe:'Spe'};
export function natureLabel(n){const p=NATURES[n];return p?.length?n+' (+'+NATURE_STAT_LABEL[p[0]]+' −'+NATURE_STAT_LABEL[p[1]]+')':n+' (neutral)';}
export function evLimit(s,k){const own=Number(s.evs?.[k]??0);return Math.max(0,Math.min(252,510-(evTotal(s)-own)));}
export function setEV(s,k,value){if(!STAT_KEYS.includes(k)||!Number.isFinite(Number(value)))throw Error('Invalid EV allocation');const old=Number(s.evs?.[k]??0),limit=evLimit(s,k);const n=Math.max(0,Math.min(252,Math.trunc(Number(value))));s.evs??={};s.evs[k]=Math.min(n,Math.max(old,limit));return s.evs[k];}

export function allocationLimit(s,k,max=252,total=510){const own=Number(s.evs?.[k]??0);return Math.max(0,Math.min(max,total-(evTotal(s)-own)));}
export function allocateStat(s,k,value,max=252,total=510){if(!STAT_KEYS.includes(k)||!Number.isFinite(Number(value)))throw Error('Invalid allocation');const old=Number(s.evs?.[k]??0),cap=allocationLimit(s,k,max,total);s.evs??={};s.evs[k]=Math.min(max,Math.max(0,Math.trunc(Number(value))),Math.max(old,cap));return s.evs[k];}
export function calculateChampionStats(base,s){const nature=NATURES[s.nature]||[],out={};for(const k of STAT_KEYS){const n=base[k]+Number(s.evs?.[k]??0);out[k]=k==='hp'?n+75:Math.floor((n+20)*(nature[0]===k?110:nature[1]===k?90:100)/100);}return out;}
