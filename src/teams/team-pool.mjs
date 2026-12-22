// The AI team pool: distinct teams from open-sheet Showdown replays of
// each regulation (tournament games and the top quarter of rated ladder
// games), with natures and Stat Points the sheets hide filled in by the spread
// guesser. Built by `npm run build:team-pool` (scripts/build-team-pool.mjs);
// the replays themselves are not in the repository.
//
// Teams come in the replica team shape ({title, text, sets}) plus how often
// each was seen and won, where it was seen, and each set's provenance
// ('<nature source>/<spread source>', see scripts/build-team-pool.mjs).
import {existsSync,readFileSync} from 'node:fs';
import {ChampionsTeams,championsEngine} from './champions-engine.mjs';
import {DEVELOPMENT_FORMAT,FORMATS,getFormat} from './formats.mjs';

// 'reg-ma' … 'reg-md': a regulation's folder in data/competitive.
export const regulationFolder=formatId=>'reg-'+getFormat(formatId).regulation.replace('-','').toLowerCase();
export const teamPoolFile=(formatId=DEVELOPMENT_FORMAT)=>new URL(`../../data/competitive/${regulationFolder(formatId)}/team-pool.json`,import.meta.url);
export const TEAM_POOL=teamPoolFile();
export const teamText=sets=>ChampionsTeams.export(structuredClone(sets)).replace(/^Stat Points:/gm,'EVs:');

// source: a format id (its committed pool; default M-A) or a pool file.
// null when the pool has not been built.
export function loadTeamPool(source=DEVELOPMENT_FORMAT){
 const path=Object.hasOwn(FORMATS,String(source))?teamPoolFile(source):source;
 if(!existsSync(path))return null;
 const pool=JSON.parse(readFileSync(path,'utf8'));
 return {...pool,teams:pool.teams.map(t=>({...t,text:teamText(t.sets)}))};
}

// The species as it plays: a cosmetic forme (Vivillon-Fancy,
// Sinistcha-Masterpiece, Maushold-Four) is its base species, any other forme
// (Rotom-Wash, Floette-Eternal) its own. Returns a Showdown id.
const speciesIds=new Map();
export function battleSpecies(name,formatId=DEVELOPMENT_FORMAT){
 const key=formatId+':'+name;
 if(!speciesIds.has(key)){
  const championsDex=championsEngine(formatId).dex;
  const s=championsDex.species.get(name),base=championsDex.species.get(s.baseSpecies);
  if(!s.exists)throw Error('Unknown species '+name);
  const same=base.exists&&JSON.stringify([s.baseStats,s.types,s.abilities])===JSON.stringify([base.baseStats,base.types,base.abilities]);
  speciesIds.set(key,same?base.id:s.id);
 }
 return speciesIds.get(key);
}
