// Team against team from the duels (Team builder.1): the duel grid's
// two-answers summary (src/teams/duel.mjs) and what it is worth in a game, on
// top of the teams' species ratings (src/circuit/teams.mjs).
//
// The model file (data/circuit/team-matchup.json for M-A) comes from
// `npm run fit:team-matchup`, which fits the duel term jointly with the
// species ratings on the rating games. The duels name no species, so a
// regulation without its own fit uses M-A's.
import {existsSync, readFileSync} from 'node:fs';
import {DEVELOPMENT_FORMAT} from './formats.mjs';
import {regulationFolder} from './team-pool.mjs';
import {duelGrid, matchWeather, twoAnswers} from './duel.mjs';

export const teamMatchupFile = (formatId = DEVELOPMENT_FORMAT) =>
  new URL(`../../data/circuit/team-matchup${formatId === DEVELOPMENT_FORMAT ? '' : '-' + regulationFolder(formatId)}.json`, import.meta.url);

const models = new Map();
// The fitted model of a regulation (M-A's when it has none), or null.
export function loadTeamMatchupModel(formatId = DEVELOPMENT_FORMAT) {
  const own = teamMatchupFile(formatId), path = existsSync(own) ? own : teamMatchupFile(DEVELOPMENT_FORMAT), key = String(path);
  if (!models.has(key)) models.set(key, existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);
  return models.get(key);
}

// Team a against team b: the match's weather, the duel grid (a's sets by b's),
// the two-answers summary and, with a model, its worth in Elo per game (on
// quick resolve's per-game scale, beside the species ratings' difference).
// lookup: a duel function such as libraryLookup(loadDuelLibrary(formatId)).
export function teamMatchup(a, b, {formatId = DEVELOPMENT_FORMAT, lookup, model = loadTeamMatchupModel(formatId)} = {}) {
  const weather = matchWeather(a, b, formatId), grid = duelGrid(a, b, {formatId, weather, lookup}), two = twoAnswers(grid);
  return {weather, grid, two, elo: model ? two / model.two.sd * model.two.eloPerSd : null};
}
