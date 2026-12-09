// Preserve archival builds; reject actual round-trip changes rather than
// quietly guessing a missing registered ability or changing a team's SPs.
import {championsDex as dex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const stats=['hp','atk','def','spa','spd','spe'];
const fields=s=>({species:id(s.species),item:id(s.item),ability:id(s.ability),nature:id(s.nature),level:s.level||50,moves:(s.moves||[]).map(id),evs:Object.fromEntries(stats.map(k=>[k,s.evs?.[k]||0]))});
export function speedImportChanges(input,output){
 if(input.length!==output.length)return [{field:'teamSize',before:input.length,after:output.length}];
 return input.flatMap((s,i)=>{
  const a=fields(s),b=fields(output[i]);
  return Object.keys(a).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])).map(field=>{
   const base=dex.species.get(s.species),stone=dex.items.get(s.item).megaStone;
   const mega=typeof stone==='string'?stone:stone?.[base.name]||stone?.[base.id];
   const natural=Object.values(base.abilities||{}).map(id),megaAbilities=Object.values(dex.species.get(mega||'').abilities||{}).map(id);
   const megaOnly=field==='ability'&&!natural.includes(a.ability)&&megaAbilities.includes(a.ability);
   return {slot:i,species:s.species,field,before:a[field],after:b[field],reason:megaOnly?'mega-only-ability-on-registered-form':'round-trip-change',...(megaOnly?{registeredAbilities:natural,megaSpecies:mega}:{})};
  });
 });
}
export function prepareSpeedBenchmarkTeam(t){
 const input=structuredClone(t.sets).map(s=>({...s,name:s.name||s.species,level:s.level||50}));
 const team=ChampionsTeams.export(input).replace(/^Stat Points:/gm,'EVs:'),sets=ChampionsTeams.unpack(showdownValidate(team,DEVELOPMENT_FORMAT));
 const changes=speedImportChanges(input,sets);
 if(sets.length!==6||changes.length){const e=Error('Team import changed '+t.title);e.changes=changes;throw e;}
 return {...t,team,sets};
}
