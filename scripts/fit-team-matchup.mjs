// Fits what the duels' team matchup (twoAnswers in src/teams/duel.mjs) is
// worth in engine games, on top of the species ratings, for the team builder
// (src/teams/team-matchup.mjs).
//
// The model is the species ratings' model (scripts/fit-team-pool-ratings.mjs)
// with one more term:
//
//   P(A wins) = logistic(c·off + side + Σ_species β_s (n_A,s - n_B,s) + δ · two(A, B) / sd)
//
// fitted jointly on the same rating games with the committed ratings' prior
// SDs, so the duel term is what the species ratings do not already explain.
// two(A, B) = -two(B, A), so it is scaled by its root mean square (sd) and
// not centred. 5-fold cross-validation by block compares the model with and
// without the duel term. δ is then put on quick resolve's per-game scale like
// the ratings (eloPerSd).
//
//   npm run fit:team-matchup -- --in reports/team-pool-games.json [--calibration reports/circuit-strength.json] [--workers auto] [--out <json>]
//
// The calibration games are M-A replica teams; their duels are M-A's.
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readResults} from './benchmark-team-pool.mjs';
import {readResults as readCalibration} from './fit-circuit-strength.mjs';
import {poolRows, calibrationRows, design, penalties, logLoss, fold, ridgeLogistic, choleskyFactor, choleskySolve} from './fit-team-pool-ratings.mjs';
import {STRENGTH_MODEL} from '../src/circuit/strength.mjs';
import {loadTeamRatings} from '../src/circuit/teams.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {loadTeamPool} from '../src/teams/team-pool.mjs';
import {loadReplicaTeams} from '../src/teams/replica-teams.mjs';
import {duelCache, duelGrid, matchWeather, twoAnswers, DUEL_REVISION} from '../src/teams/duel.mjs';
import {teamMatchupFile} from '../src/teams/team-matchup.mjs';
import {isEntryModule, parseWorkers, runJobs} from './parallel-games.mjs';

export const TEAM_MATCHUP_REVISION = 'team-matchup-1';
const ELO = 400 / Math.LN10;

// A job: team pairs [source, title A, title B] → two(A, B) for each.
export function createJobRunner({formatId}) {
  const sources = {pool: {format: formatId, teams: new Map(loadTeamPool(formatId).teams.map(t => [t.title, t.sets]))},
    calibration: {format: DEVELOPMENT_FORMAT, teams: new Map(loadReplicaTeams().teams.map(t => [t.title, t.sets]))}};
  const caches = {pool: duelCache({formatId}), calibration: formatId === DEVELOPMENT_FORMAT ? null : duelCache({formatId: DEVELOPMENT_FORMAT})};
  caches.calibration ??= caches.pool;
  return async ({pairs}) => pairs.map(([src, x, y]) => {
    const {format, teams} = sources[src], a = teams.get(x), b = teams.get(y);
    return twoAnswers(duelGrid(a, b, {formatId: format, weather: matchWeather(a, b, format), lookup: caches[src]}));
  });
}

// two(A, B) for every row, each unordered team pair worked out once.
export async function matchupFeatures(rows, {formatId, workers = 1, chunk = 40}) {
  const keyOf = r => [r.src === 'pool' ? 'pool' : 'calibration', ...[...r.teams].sort()];
  const seen = new Map();
  for (const r of rows) { const k = keyOf(r); seen.set(JSON.stringify(k), k); }
  const pairs = [...seen.values()], jobs = [];
  for (let i = 0; i < pairs.length; i += chunk) jobs.push({pairs: pairs.slice(i, i + chunk)});
  const results = (await runJobs({jobs, workers, module: import.meta.url, setup: {formatId}, createJobRunner})).flat();
  const value = new Map(pairs.map((k, i) => [JSON.stringify(k), results[i]]));
  return {pairs: pairs.length, two: rows.map(r => {
    const k = keyOf(r), v = value.get(JSON.stringify(k));
    return r.teams[0] === k[1] ? v : -v;
  })};
}

export function fitMatchup(rows, two, {sharedSd, ownSd, matchupSd = STRENGTH_MODEL.matchupSd}) {
  const sd = Math.sqrt(two.reduce((t, v) => t + v * v, 0) / two.length);
  const withDuel = rows.map((r, i) => ({...r, extra: [two[i] / sd]}));
  const species = [...new Set(rows.flatMap(r => [...r.a, ...r.b]))].sort(), S = species.length;
  // Held-out log loss by source for: side and trainers only, species, duels only, both.
  const variants = {
    sideOnly: {rows, shared: 0, own: 0, extra: 0},
    species: {rows, shared: sharedSd, own: ownSd, extra: 0},
    duelOnly: {rows: withDuel, shared: 0, own: 0, extra: 1},
    speciesAndDuel: {rows: withDuel, shared: sharedSd, own: ownSd, extra: 1},
  };
  const cv = {coinFlip: +Math.LN2.toFixed(5)};
  for (const [name, v] of Object.entries(variants)) {
    const loss = {}, count = {};
    for (let f = 0; f < 5; f++) {
      const train = v.rows.filter(r => fold(r.block) !== f), held = v.rows.filter(r => fold(r.block) === f);
      const {beta} = ridgeLogistic(design(train, species), 2 + 2 * S + v.extra, penalties(S, v.shared, v.own, v.extra));
      for (const src of ['all', 'pool', 'calibration']) {
        const part = src === 'all' ? held : held.filter(r => r.src === src);
        if (!part.length) continue;
        loss[src] = (loss[src] || 0) + logLoss(design(part, species), beta) * part.length;
        count[src] = (count[src] || 0) + part.length;
      }
    }
    cv[name] = Object.fromEntries(Object.keys(loss).map(k => [k, +(loss[k] / count[k]).toFixed(5)]));
  }
  const n = 2 + 2 * S + 1, {beta, H} = ridgeLogistic(design(withDuel, species), n, penalties(S, sharedSd, ownSd, 1));
  const unit = new Float64Array(n);
  unit[n - 1] = 1;
  const se = Math.sqrt(choleskySolve(choleskyFactor(H), unit)[n - 1]);
  const scale = Math.sqrt(1 + Math.PI / 8 * (matchupSd / ELO) ** 2), delta = beta[n - 1];
  return {
    games: {pool: rows.filter(r => r.src === 'pool').length, calibration: rows.filter(r => r.src !== 'pool').length},
    priors: {sharedSd, ownSd},
    crossValidatedLogLoss: cv,
    sideAdvantageElo: +(beta[1] * ELO).toFixed(1), trainerScale: +beta[0].toFixed(3), perGameScale: +scale.toFixed(3),
    // two / sd is one SD of the matchup; coef is δ per SD in the logistic,
    // eloPerSd the same on quick resolve's per-game scale.
    two: {sd: +sd.toFixed(5), coef: +delta.toFixed(4), se: +se.toFixed(4),
      eloPerSd: +(delta * ELO * scale).toFixed(1), eloPerSdCi95: [delta - 1.96 * se, delta + 1.96 * se].map(x => +(x * ELO * scale).toFixed(1))},
  };
}

if (isEntryModule(import.meta.url)) {
  const args = process.argv.slice(2), o = {in: 'reports/team-pool-games.json', calibration: '', workers: 'auto', out: ''};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i].replace(/^--/, '');
    if (!(k in o) || args[i + 1] === undefined) throw Error('Usage: --in <rating games> [--calibration <circuit-strength report>] [--workers auto] [--out <json>]');
    o[k] = args[i + 1];
  }
  const started = performance.now(), workers = parseWorkers(o.workers);
  const games = readResults(o.in), formatId = games.header.format;
  const rows = [...poolRows(games, loadTeamPool(formatId).teams),
    ...(o.calibration ? calibrationRows(readCalibration(o.calibration), loadReplicaTeams().teams) : [])];
  const ratings = loadTeamRatings(formatId);
  const {pairs, two} = await matchupFeatures(rows, {formatId, workers});
  const duelSeconds = (performance.now() - started) / 1000;
  const result = fitMatchup(rows, two, {sharedSd: ratings?.sharedSd ?? 25, ownSd: ratings?.ownSd ?? 15});
  const out = {revision: TEAM_MATCHUP_REVISION, duelRevision: DUEL_REVISION, format: formatId,
    benchmark: {revision: games.header.revision, seed: games.header.seed, blocks: games.blocks.length}, teamPairs: pairs,
    note: 'Elo per game for one SD of two-answers (duel grid), beside the species ratings', ...result};
  const path = o.out || teamMatchupFile(formatId);
  writeFileSync(path, JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify({...result, teamPairs: pairs, workers, duelSeconds: +duelSeconds.toFixed(1),
    seconds: +((performance.now() - started) / 1000).toFixed(1), out: typeof path === 'string' ? path : fileURLToPath(path)}, null, 1));
}
