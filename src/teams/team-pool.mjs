// The AI team pool: distinct teams from open-sheet Showdown replays of
// Regulation M-A (tournament games and the top quarter of rated ladder
// games), with natures and Stat Points the sheets hide filled in by the spread
// guesser. Built by `npm run build:team-pool` (scripts/build-team-pool.mjs);
// the replays themselves are not in the repository.
//
// Teams come in the replica team shape ({title, text, sets}) plus how often
// each was seen and won, where it was seen, and each set's provenance
// ('<nature source>/<spread source>', see scripts/build-team-pool.mjs).
import {existsSync,readFileSync} from 'node:fs';
import {ChampionsTeams,championsDex} from './champions-engine.mjs';

export const TEAM_POOL=new URL('../../data/competitive/reg-ma/team-pool.json',import.meta.url);
export const teamText=sets=>ChampionsTeams.export(structuredClone(sets)).replace(/^Stat Points:/gm,'EVs:');

// null when the pool has not been built.
export function loadTeamPool(path=TEAM_POOL){
 if(!existsSync(path))return null;
 const pool=JSON.parse(readFileSync(path,'utf8'));
 return {...pool,teams:pool.teams.map(t=>({...t,text:teamText(t.sets)}))};
}

// The species as it plays: a cosmetic forme (Vivillon-Fancy,
// Sinistcha-Masterpiece, Maushold-Four) is its base species, any other forme
// (Rotom-Wash, Floette-Eternal) its own. Returns a Showdown id.
const speciesIds=new Map();
export function battleSpecies(name){
 if(!speciesIds.has(name)){
  const s=championsDex.species.get(name),base=championsDex.species.get(s.baseSpecies);
  if(!s.exists)throw Error('Unknown species '+name);
  const same=base.exists&&JSON.stringify([s.baseStats,s.types,s.abilities])===JSON.stringify([base.baseStats,base.types,base.abilities]);
  speciesIds.set(name,same?base.id:s.id);
 }
 return speciesIds.get(name);
}
