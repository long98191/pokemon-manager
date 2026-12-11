import {Dex} from '@pkmn/sim';
const id=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function observedTypes(p){const natural=Dex.species.get(p.transformed&&p.transformedSpecies?p.transformedSpecies:p.species).types||[];const types=p.typeOverride?.length?p.typeOverride:natural;if(p.revealedTeraType&&p.revealedTeraType!=='Stellar')return [p.revealedTeraType];return [...new Set([...types,...(p.typeAdded?[p.typeAdded]:[])])];}
export function enrichObservation(view){
 const own=view.own.map(p=>({...p,types:observedTypes(p),itemName:p.item?Dex.items.get(p.item).name||p.item:null}));
 const pokemon=view.opponent.pokemon.map(p=>({...p,types:observedTypes(p)}));
 return {...view,own,opponent:{...view.opponent,pokemon}};
}
// The private registered team belongs to this agent only; current request fields take precedence.
export function ownKnowledge(view,sets){
 return view.own.map(p=>{const s=sets.find(s=>id(s.species)===id(p.species))||sets.find(s=>id(s.name)===id(String(p.ident||'').split(': ').at(-1)))||{};
 return {...s,...p,species:p.species,level:p.level||s.level||100,item:p.item?Dex.items.get(p.item).name||p.item:'',ability:p.ability?Dex.abilities.get(p.ability).name:s.ability,nature:s.nature||'Serious',evs:s.evs||{},ivs:s.ivs||{},moves:(p.moves?.length?p.moves:s.moves||[]).map(m=>Dex.moves.get(m).name||m),teraType:p.teraType||s.teraType};});
}
