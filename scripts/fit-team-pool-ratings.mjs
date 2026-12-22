// Rates the AI team pool's teams for the circuit (src/circuit/teams.mjs):
// how much a team is worth, in Elo, when the primary AI plays it.
//
// A team's rating is the sum of a rating per species (cosmetic formes count as
// their base species, see battleSpecies). The M-A pool has 4,723 teams and each
// plays only a couple of rating games, far too few to rate a team on its own,
// but every species is seen in many games. On the step 4 calibration games
// (replica teams), species ratings also predicted results better than a
// rating per team (5-fold log loss 0.640 against 0.661), and moves or items
// on top did not help, so the rating is per species only.
//
// A game is modelled as
//
//   P(A wins) = logistic(c·(S(A) - S(B)) / k + side + Σ_species β_s (n_A,s - n_B,s))
//
// with S the trainers' attribute strength (Elo, quick resolve's curves; 0 in
// the pool games, where every trainer is at 12), k = 400 / ln 10, n_X,s how
// many of species s team X has, and a ridge on β that is the mode of β ~ N(0,
// σ²). σ is picked by 5-fold cross-validation by block on a grid. The
// ratings are then put on quick resolve's per-game scale: the plain logistic
// shrinks them by the matchup swing it leaves out (see splitTeamSwing in
// fit-circuit-strength.mjs).
//
//   npm run fit:team-pool-ratings -- --in reports/team-pool-games.json [--calibration reports/circuit-strength.json] [--out <ratings json>]
//
// The regulation is the one the games were played in, and the default output is
// that regulation's committed ratings file. The calibration games are M-A
// replica teams; for a later regulation they only inform the Pokémon both have.
import {writeFileSync} from 'node:fs';
import {readResults} from './benchmark-team-pool.mjs';
import {readResults as readCalibration} from './fit-circuit-strength.mjs';
import {attributeStrength, STRENGTH_MODEL} from '../src/circuit/strength.mjs';
import {loadTeamPool, battleSpecies} from '../src/teams/team-pool.mjs';
import {loadReplicaTeams} from '../src/teams/replica-teams.mjs';
import {ratingsFile} from '../src/circuit/teams.mjs';
import {isEntryModule} from './parallel-games.mjs';

export const TEAM_POOL_RATINGS_REVISION = 'team-pool-ratings-1';
const ELO = 400 / Math.LN10;
const sigmoid = z => 1 / (1 + Math.exp(-z));

// Rows: {block, src, off, side, y, a: species[], b: species[], teams: [title A, title B]}.
export function poolRows({header, blocks}, teams) {
  const species = t => t.sets.map(s => battleSpecies(s.species, header.format));
  const byTitle = new Map(teams.map(t => [t.title, t]));
  const rows = [];
  for (const b of blocks) {
    if (b.results.some(g => g.error)) continue;
    b.games.forEach((g, i) => {
      const w = b.results[i].winner;
      const [ta, tb] = [header.teamTitles[g.teamA], header.teamTitles[g.teamB]].map(t => byTitle.get(t));
      if (!ta || !tb) throw Error('Pool team missing: rebuild the rating games after a pool rebuild');
      rows.push({block: 'p' + b.id, src: 'pool', off: 0, side: g.p1 === 'A' ? 1 : -1, y: w === null ? 0.5 : w === 'A' ? 1 : 0,
        a: species(ta), b: species(tb), teams: [ta.title, tb.title]});
    });
  }
  return rows;
}

// The step 4 calibration games (random trainers, replica teams).
export function calibrationRows({header, blocks}, teams) {
  const byTitle = new Map(teams.map(t => [t.title, t]));
  const rows = [];
  for (const b of blocks) {
    if (b.results.some(g => g.error)) continue;
    const off = (attributeStrength(b.A.battling) - attributeStrength(b.B.battling)) / ELO;
    b.games.forEach((g, i) => {
      const w = b.results[i].winner;
      const [ta, tb] = [header.teamTitles[g.teamA], header.teamTitles[g.teamB]].map(t => byTitle.get(t));
      rows.push({block: 'c' + b.id, src: 'calibration', off, side: g.p1 === 'A' ? 1 : -1, y: w === null ? 0.5 : w === 'A' ? 1 : 0,
        a: ta.sets.map(s => battleSpecies(s.species)), b: tb.sets.map(s => battleSpecies(s.species)), teams: [ta.title, tb.title]});
    });
  }
  return rows;
}

// Sparse design: columns 0 (trainer offset) and 1 (side), then one per
// species shared by all games, then one per species for the pool games only
// (the pool's own deviation from the shared rating), then a row's `extra`
// values if it has any (the team matchup fit, scripts/fit-team-matchup.mjs).
export function design(rows, species) {
  const S = species.length, col = new Map(species.map((s, i) => [s, 2 + i]));
  return rows.map(r => {
    const x = new Map([[0, r.off], [1, r.side]]);
    const add = (k, v) => x.set(k, (x.get(k) || 0) + v);
    for (const [list, sign] of [[r.a, 1], [r.b, -1]]) for (const s of list) {
      if (!col.has(s)) continue;
      add(col.get(s), sign);
      if (r.src === 'pool') add(col.get(s) + S, sign);
    }
    (r.extra || []).forEach((v, k) => x.set(2 + 2 * S + k, v));
    const idx = [...x.keys()].filter(k => x.get(k) !== 0);
    return {idx, val: idx.map(k => x.get(k)), y: r.y};
  });
}

// Ridge logistic regression by Newton's method. Returns the coefficients and
// the inverse Hessian at the optimum (the Laplace posterior covariance).
export function ridgeLogistic(X, n, penalty) {
  const beta = new Float64Array(n);
  let H;
  for (let iter = 0; iter < 50; iter++) {
    const g = new Float64Array(n);
    H = Array.from({length: n}, () => new Float64Array(n));
    for (const r of X) {
      let z = 0;
      for (let k = 0; k < r.idx.length; k++) z += beta[r.idx[k]] * r.val[k];
      const p = sigmoid(z), w = p * (1 - p);
      for (let a = 0; a < r.idx.length; a++) {
        g[r.idx[a]] += (r.y - p) * r.val[a];
        const Ha = H[r.idx[a]];
        for (let b = 0; b < r.idx.length; b++) Ha[r.idx[b]] += w * r.val[a] * r.val[b];
      }
    }
    for (let i = 0; i < n; i++) { H[i][i] += penalty[i]; g[i] -= penalty[i] * beta[i]; }
    const step = solve(H, g);
    let max = 0;
    for (let i = 0; i < n; i++) { beta[i] += step[i]; max = Math.max(max, Math.abs(step[i])); }
    if (max < 1e-8) break;
  }
  return {beta, H};
}

// Solves A x = b for a symmetric positive definite A (Cholesky).
export function choleskyFactor(A) {
  const n = A.length, L = A.map(row => Float64Array.from(row));
  for (let j = 0; j < n; j++) {
    const Lj = L[j];
    let s = Lj[j];
    for (let k = 0; k < j; k++) s -= Lj[k] * Lj[k];
    Lj[j] = Math.sqrt(s);
    for (let i = j + 1; i < n; i++) {
      const Li = L[i];
      let t = Li[j];
      for (let k = 0; k < j; k++) t -= Li[k] * Lj[k];
      Li[j] = t / Lj[j];
    }
  }
  return L;
}
export function choleskySolve(L, b) {
  const n = b.length, y = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}
const solve = (A, b) => choleskySolve(choleskyFactor(A), b);

export const logLoss = (X, beta) => {
  let t = 0;
  for (const r of X) {
    let z = 0;
    for (let k = 0; k < r.idx.length; k++) z += beta[r.idx[k]] * r.val[k];
    const p = Math.min(1 - 1e-12, Math.max(1e-12, sigmoid(z)));
    t -= r.y * Math.log(p) + (1 - r.y) * Math.log(1 - p);
  }
  return t / X.length;
};

// Ridge per column: none on the offset, side and extra columns, (k / σ)² on
// the shared and pool species ratings (σ 0: left out).
export const penalties = (S, shared, own, extra = 0) => Float64Array.from({length: 2 + 2 * S + extra},
  (_, i) => i < 2 || i >= 2 + 2 * S ? 1e-6 : (i < 2 + S ? shared : own) > 0 ? (ELO / (i < 2 + S ? shared : own)) ** 2 : 1e12);
export const fold = block => {
  let h = 0;
  for (const c of block) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 5;
};

// 5-fold cross-validated log loss by block, on the pool games, of the species
// model with prior SDs shared and own (Elo).
export function crossValidate(rows, species, shared, own) {
  let total = 0, count = 0;
  for (let f = 0; f < 5; f++) {
    const train = rows.filter(r => fold(r.block) !== f), held = rows.filter(r => fold(r.block) === f && r.src === 'pool');
    if (!held.length) continue;
    const {beta} = ridgeLogistic(design(train, species), 2 + 2 * species.length, penalties(species.length, shared, own));
    total += logLoss(design(held, species), beta) * held.length;
    count += held.length;
  }
  return total / count;
}

// Prior SD grids (Elo): the shared species ratings, and the pool's own part.
// Own 0 is one rating per species for all games; shared 0 rates the pool
// from its own games only.
const SHARED = [0, 15, 25, 35, 50];
const OWN = [0, 15, 25, 35, 50];

export function fit({pool, calibration = []}, teams, {matchupSd = STRENGTH_MODEL.matchupSd, shared = calibration.length ? SHARED : [0], own = OWN, formatId} = {}) {
  const rows = [...pool, ...calibration];
  const species = [...new Set(rows.flatMap(r => [...r.a, ...r.b]))].sort(), S = species.length;
  const at = new Map(species.map((s, i) => [s, i]));
  // Cross-validation, scored on the pool games (the teams being rated).
  const grid = [];
  for (const sh of shared) for (const ow of own) {
    if (!sh && !ow) continue;
    grid.push({sharedSd: sh, ownSd: ow, logLoss: +crossValidate(rows, species, sh, ow).toFixed(5)});
  }
  const best = grid.reduce((x, y) => (y.logLoss < x.logLoss ? y : x));
  const cv = {coinFlip: +Math.LN2.toFixed(5), sideOnly: +crossValidate(rows, species, 0, 0).toFixed(5), grid};
  // How well species ratings from the replica teams alone carry over to the
  // pool's teams (whose natures and spreads are guessed).
  if (calibration.length) {
    const sd = best.sharedSd || 25;
    const {beta} = ridgeLogistic(design(calibration, species), 2 + 2 * S, penalties(S, sd, 0));
    cv.calibrationOnlyOnPoolGames = +logLoss(design(pool, species).map(r => ({...r, ...ownless(r, S)})), beta).toFixed(5);
  }
  const n = 2 + 2 * S;
  const {beta, H} = ridgeLogistic(design(rows, species), n, penalties(S, best.sharedSd, best.ownSd));
  // The plain logistic leaves the per-match matchup swing out, which shrinks
  // every coefficient by about 1/√(1 + π/8 · σ²).
  const scale = Math.sqrt(1 + Math.PI / 8 * (matchupSd / ELO) ** 2);
  const L = choleskyFactor(H);
  const games = new Map(species.map(s => [s, 0]));
  for (const r of rows) for (const s of new Set([...r.a, ...r.b])) games.set(s, games.get(s) + 1);
  const weights = list => {
    const w = new Float64Array(n);
    for (const s of list) if (at.has(s)) { w[2 + at.get(s)]++; w[2 + S + at.get(s)]++; }
    return w;
  };
  const posterior = w => {
    let elo = 0, variance = 0;
    const v = choleskySolve(L, w);
    for (let i = 2; i < n; i++) { elo += w[i] * beta[i]; variance += w[i] * v[i]; }
    return {elo, variance};
  };
  // A species no game had is rated 0, with the priors' spread.
  const priorVar = ((best.sharedSd ** 2 + best.ownSd ** 2)) / ELO ** 2;
  // Each pool team's rating and its posterior variance (w' H⁻¹ w).
  const rated = teams.map(t => {
    const list = t.sets.map(x => battleSpecies(x.species, formatId)), unseen = list.filter(s => !at.has(s)).length;
    const {elo, variance} = posterior(weights(list));
    return {title: t.title, elo: elo * ELO * scale, sd: Math.sqrt(variance + unseen * priorVar) * ELO * scale, unseen};
  });
  const mean = rated.reduce((s, t) => s + t.elo, 0) / rated.length;
  const sdRated = Math.sqrt(rated.reduce((s, t) => s + (t.elo - mean) ** 2, 0) / rated.length);
  const posteriorSd = Math.sqrt(rated.reduce((s, t) => s + t.sd ** 2, 0) / rated.length);
  const sdTrue = Math.hypot(sdRated, posteriorSd);
  return {
    games: {pool: pool.length, calibration: calibration.length},
    crossValidatedLogLoss: cv,
    sharedSd: best.sharedSd, ownSd: best.ownSd,
    sideAdvantageElo: +(beta[1] * ELO).toFixed(1), trainerScale: +beta[0].toFixed(3),
    perGameScale: +scale.toFixed(3),
    center: +mean.toFixed(2),
    // sdRated: SD of the pool teams' ratings; posteriorSd: root mean posterior
    // variance of a team's rating; sdTrue: the SD of true quality they imply.
    pool: {teams: rated.length, sdRated: +sdRated.toFixed(1), posteriorSd: +posteriorSd.toFixed(1), sdTrue: +sdTrue.toFixed(1),
      teamsWithUnseenSpecies: rated.filter(t => t.unseen).length},
    // A pool team's species rating: shared plus the pool's own part.
    species: Object.fromEntries(species.map(s => {
      const {elo, variance} = posterior(weights([s]));
      return [s, {elo: +(elo * ELO * scale).toFixed(1), sd: +(Math.sqrt(variance) * ELO * scale).toFixed(1), games: games.get(s)}];
    })),
    rated,
  };
}

// A pool game's row without the pool's own columns (to score ratings fitted
// without pool games).
const ownless = (r, S) => {
  const keep = r.idx.map((k, i) => [k, r.val[i]]).filter(([k]) => k < 2 + S);
  return {idx: keep.map(x => x[0]), val: keep.map(x => x[1])};
};

if (isEntryModule(import.meta.url)) {
  const args = process.argv.slice(2), o = {in: 'reports/team-pool-games.json', calibration: '', out: ''};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i].replace(/^--/, '');
    if (!(k in o) || args[i + 1] === undefined) throw Error('Usage: --in <rating games> [--calibration <circuit-strength report>] [--out <ratings json>]');
    o[k] = args[i + 1];
  }
  const started = performance.now();
  const games = readResults(o.in), formatId = games.header.format;
  const pool = loadTeamPool(formatId);
  const poolGames = poolRows(games, pool.teams);
  const calibration = o.calibration ? calibrationRows(readCalibration(o.calibration), loadReplicaTeams().teams) : [];
  const {rated, ...result} = fit({pool: poolGames, calibration}, pool.teams, {formatId});
  const out = {revision: TEAM_POOL_RATINGS_REVISION, format: formatId,
    benchmark: {revision: games.header.revision, seed: games.header.seed, blocks: games.blocks.length, ...(games.meta || {})},
    note: 'Elo per species for the primary AI (cosmetic formes as their base species); a team is the sum of its six, less center',
    ...result};
  writeFileSync(o.out || ratingsFile(formatId), JSON.stringify(out, null, 1) + '\n');
  const {species, ...summary} = result;
  console.log(JSON.stringify({...summary, top: Object.entries(species).sort((a, b) => b[1].elo - a[1].elo).slice(0, 10).map(([s, v]) => `${s} ${v.elo}`),
    seconds: +((performance.now() - started) / 1000).toFixed(1)}, null, 1));
}
