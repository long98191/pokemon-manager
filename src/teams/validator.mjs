import {Teams,TeamValidator} from '@pkmn/sim';
import {championsEngine} from './champions-engine.mjs';
import {getFormat} from './formats.mjs';
const cache = new Map();
export function showdownValidate(text, formatId) {
  const format = getFormat(formatId);
  if (typeof text !== 'string' || text.length > 14000) throw Error('Invalid team text');
  const key = JSON.stringify([format.id,text]);
  if (cache.has(key)) return cache.get(key);
  const engine=format.champions?championsEngine(format.id):null,api=engine?engine.Teams:Teams;
  const team = api.import(format.champions?text.replace(/^Stat Points:/gm,'EVs:'):text);
  if (!team || team.length !== format.teamSize) throw Error('Showdown could not import '+format.teamSize+' Pokémon.');
  const errors = (engine?engine.validator:new TeamValidator(format.id)).validateTeam(team);
  if (errors?.length) throw Error(errors.join('\n'));
  const result = api.pack(team);
  if (cache.size >= 500) cache.delete(cache.keys().next().value);
  cache.set(key,result);
  return result;
}
