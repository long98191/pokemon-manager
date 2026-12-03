// Separate historical simulator: later Champions mods contain later regulations.
import {Dex,Teams,TeamValidator,BattleStreams} from '@pkmn/sim-champions';
import * as Champions from '@pkmn/mods/champions';
import {DEVELOPMENT_FORMAT} from './formats.mjs';
export const championsDex=Dex.mod('champions',Champions);
const fmt=championsDex.formats.get(DEVELOPMENT_FORMAT);
if(!fmt.exists||fmt.mod!=='champions'||fmt.gameType!=='doubles')throw Error('Pinned Champions mod does not contain Regulation M-A doubles');
export const championsValidator=new TeamValidator(DEVELOPMENT_FORMAT,championsDex);
export {Teams as ChampionsTeams,BattleStreams as ChampionsStreams};
