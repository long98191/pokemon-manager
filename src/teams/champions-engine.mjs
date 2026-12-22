// The simulators behind each Champions regulation. A Showdown release carries
// only the recent regulations and folds each new one into its Champions mod, so
// every regulation names the release it plays on:
//   M-A       @pkmn/sim 0.10.10, the last release this project audited with it
//   M-B       @pkmn/sim 0.11.3, its 'championsregmb' mod
//   M-C, M-D  @pkmn/sim 0.11.3, its 'champions' mod
// The newer release loads the first time a regulation needs it (about 1.2 s and
// 65 MB), so a game that stays in M-A never pays for it.
//
// championsEngine(formatId) -> {formatId, dex, simDex, validator, Teams, Streams}
//   dex     one object per regulation: caches keyed by dex (priors, movesets)
//           never mix regulations, and dexFormat(dex) names its regulation.
//   simDex  the mod itself, for BattleStream.
import {createRequire} from 'node:module';
import {Dex,Teams,TeamValidator,BattleStreams} from '@pkmn/sim-champions';
import * as Champions from '@pkmn/mods/champions';
import {DEVELOPMENT_FORMAT,getFormat} from './formats.mjs';
import {registerDex} from './dex-format.mjs';

const require=createRequire(import.meta.url),engines=new Map();
const MODS={'M-B':'championsregmb'};
let latest=null;
function latestRelease(){
 if(latest)return latest;
 const sim=require('@pkmn/sim-champions-latest');
 // Regulation M-B's mod inherits the Champions mod, which must be there first.
 const champions=sim.Dex.mod('champions',require('@pkmn/mods-latest/champions')),championsregmb=sim.Dex.mod('championsregmb',require('@pkmn/mods-latest/championsregmb'));
 return latest={sim,mods:{champions,championsregmb}};
}
function build(formatId,simDex,{Teams,TeamValidator,BattleStreams},dex=simDex){
 const f=simDex.formats.get(formatId);
 if(!f.exists||f.gameType!=='doubles'||simDex.currentMod!==f.mod)throw Error('The pinned simulator does not contain '+getFormat(formatId).name+' doubles');
 registerDex(dex,formatId);
 return Object.freeze({formatId,dex,simDex,validator:new TeamValidator(formatId,simDex),Teams,Streams:BattleStreams});
}
export function championsEngine(formatId=DEVELOPMENT_FORMAT){
 if(engines.has(formatId))return engines.get(formatId);
 if(!getFormat(formatId).champions)throw Error(formatId+' is not a Champions format');
 let engine;
 if(formatId===DEVELOPMENT_FORMAT)engine=build(formatId,Dex.mod('champions',Champions),{Teams,TeamValidator,BattleStreams});
 else{
  const {sim,mods}=latestRelease(),simDex=mods[MODS[getFormat(formatId).regulation]||'champions'];
  engine=build(formatId,simDex,sim,Object.create(simDex));
 }
 engines.set(formatId,engine);return engine;
}
// Regulation M-A, the default.
const base=championsEngine(DEVELOPMENT_FORMAT);
export const championsDex=base.dex,championsValidator=base.validator;
export {Teams as ChampionsTeams,BattleStreams as ChampionsStreams};
