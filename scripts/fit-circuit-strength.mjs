// Fits the circuit's quick-resolve strength model to the calibration games of
// `npm run benchmark:circuit-strength` (circuit build step 4).
//
// A game's result is modelled as logistic in the difference of the two
// trainers' strengths, a side (p1) term, a team matchup swing u shared by the
// games where the same trainer has the same team, and a trainer-pair swing v
// shared by all four games of a block:
//
//   P(A wins) = logistic(S(A) - S(B) + side + s·u + v),  u ~ N(0, σu²), v ~ N(0, σv²)
//
// where s is +1 when A has the first team of the block and -1 when the teams
// are swapped. S is a sum over the battling attributes of a curve per
// attribute, fixed at 0 for rating 12. Several curve shapes are compared by
// 5-fold cross-validation (blocks split at random) with plain logistic fits;
// the best shape is then fitted with the swings by maximum marginal
// likelihood (Gauss-Hermite quadrature), which gives the per-game
// coefficients a quick resolve needs. Last, the team swing is split into each
// team's own quality, which quick resolve draws once per trainer and event
// (a trainer keeps a team for the event), and the rest of the matchup, which
// it draws once per match with the pair swing: see teamQuality.
//
//   npm run fit:circuit-strength -- --in reports/circuit-strength.json [--out data/circuit/strength-fit.json]
import {readFileSync, writeFileSync} from 'node:fs';
import {BATTLING_ATTRIBUTES, PERSONALITY_ATTRIBUTES} from '../src/ai/battler-profile.mjs';
import {PROVISIONAL_STRENGTH, attributeStrength} from '../src/circuit/strength.mjs';
import {isEntryModule} from './parallel-games.mjs';

export const CIRCUIT_STRENGTH_FIT_REVISION = 'circuit-strength-fit-2';
const ELO = 400 / Math.LN10; // Elo points per logit
const KNOTS = [1, 4, 8, 12, 16, 20];
const RATINGS = Array.from({length: 20}, (_, i) => i + 1);

export function readResults(path) {
  if (path.endsWith('.jsonl')) {
    const lines = readFileSync(path, 'utf8').trimEnd().split('\n');
    const header = JSON.parse(lines.shift());
    return {header, blocks: lines.filter(l => l.endsWith('}')).map(l => JSON.parse(l))};
  }
  const report = JSON.parse(readFileSync(path, 'utf8'));
  return {header: report.header, blocks: report.blocks, meta: {node: report.node, cpu: report.cpu, workers: report.workers, elapsedMs: report.elapsedMs}};
}

const interpolate = (xs, ys, x) => {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys.at(-1);
};
// Tent function of knot j, for piecewise-linear curves.
const tent = (j, x) => {
  const t = KNOTS;
  if (j > 0 && x >= t[j - 1] && x <= t[j]) return (x - t[j - 1]) / (t[j] - t[j - 1]);
  if (j < t.length - 1 && x >= t[j] && x <= t[j + 1]) return (t[j + 1] - x) / (t[j + 1] - t[j]);
  return x === t[j] ? 1 : 0;
};
const FREE_KNOTS = KNOTS.map((_, j) => j).filter(j => KNOTS[j] !== 12);

// Curve shapes: features of one trainer (a profile), and the curve per
// attribute from the fitted coefficients (in logits).
export const SHAPES = {
  // The provisional curves, scaled as a whole.
  provisional: {
    features: p => [attributeStrength(p.battling, PROVISIONAL_STRENGTH) / ELO],
    names: ['scale'],
    curve: (beta, k, x) => beta[0] * interpolate(PROVISIONAL_STRENGTH.ratings, PROVISIONAL_STRENGTH.elo[k], x) / ELO,
  },
  // The provisional curves, scaled per attribute.
  scaled: {
    features: p => BATTLING_ATTRIBUTES.map(k => interpolate(PROVISIONAL_STRENGTH.ratings, PROVISIONAL_STRENGTH.elo[k], p.battling[k]) / ELO),
    names: BATTLING_ATTRIBUTES,
    curve: (beta, k, x) => beta[BATTLING_ATTRIBUTES.indexOf(k)] * interpolate(PROVISIONAL_STRENGTH.ratings, PROVISIONAL_STRENGTH.elo[k], x) / ELO,
  },
  // a ln(x / 12) + b (x - 12) / 19 per attribute.
  logLinear: {
    features: p => BATTLING_ATTRIBUTES.flatMap(k => [Math.log(p.battling[k] / 12), (p.battling[k] - 12) / 19]),
    names: BATTLING_ATTRIBUTES.flatMap(k => [k + '.log', k + '.linear']),
    curve: (beta, k, x) => { const i = 2 * BATTLING_ATTRIBUTES.indexOf(k); return beta[i] * Math.log(x / 12) + beta[i + 1] * (x - 12) / 19; },
  },
  // Piecewise linear through ratings 1, 4, 8, 12 (fixed at 0), 16 and 20.
  knots: {
    features: p => BATTLING_ATTRIBUTES.flatMap(k => FREE_KNOTS.map(j => tent(j, p.battling[k]))),
    names: BATTLING_ATTRIBUTES.flatMap(k => FREE_KNOTS.map(j => `${k}@${KNOTS[j]}`)),
    curve: (beta, k, x) => { const i = FREE_KNOTS.length * BATTLING_ATTRIBUTES.indexOf(k); return FREE_KNOTS.reduce((s, j, n) => s + beta[i + n] * tent(j, x), 0); },
  },
};
// Diagnostic only: log-linear plus a linear term per personality attribute.
const PERSONALITY_SHAPE = {
  features: p => [...SHAPES.logLinear.features(p), ...PERSONALITY_ATTRIBUTES.map(k => (p.personality[k] - 10.5) / 5.5)],
  names: [...SHAPES.logLinear.names, ...PERSONALITY_ATTRIBUTES],
};

// Games of the blocks with no failed game: x = features(A) - features(B),
// then the side term (+1 when A is p1); y = 1 when A wins, 0.5 for a draw.
function games(blocks, shape) {
  const out = [];
  for (const b of blocks) {
    if (b.results.some(g => g.error)) continue;
    const fa = shape.features(b.A), fb = shape.features(b.B), d = fa.map((v, i) => v - fb[i]);
    b.games.forEach((g, i) => {
      const w = b.results[i].winner;
      out.push({block: b.id, swap: i < 2 ? 1 : -1, x: [...d, g.p1 === 'A' ? 1 : -1], y: w === null ? 0.5 : w === 'A' ? 1 : 0,
        teams: [g.teamA, g.teamB]});
    });
  }
  return out;
}

const sigmoid = z => 1 / (1 + Math.exp(-z));
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

// Logistic regression by Newton's method with a small ridge (not on the side term).
export function logistic(rows, ridge = 1e-3) {
  const d = rows[0].x.length;
  let beta = new Array(d).fill(0);
  for (let iter = 0; iter < 50; iter++) {
    const g = new Array(d).fill(0), H = Array.from({length: d}, () => new Array(d).fill(0));
    for (const r of rows) {
      const p = sigmoid(dot(beta, r.x)), w = p * (1 - p);
      for (let i = 0; i < d; i++) {
        g[i] += (r.y - p) * r.x[i];
        for (let j = 0; j <= i; j++) H[i][j] += w * r.x[i] * r.x[j];
      }
    }
    for (let i = 0; i < d; i++) {
      for (let j = 0; j < i; j++) H[j][i] = H[i][j];
      if (i < d - 1) { H[i][i] += ridge * rows.length; g[i] -= ridge * rows.length * beta[i]; }
    }
    const step = solve(H, g);
    beta = beta.map((b, i) => b + step[i]);
    if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  return beta;
}

function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c || !M[c][c]) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

const logLoss = (rows, predict) => -rows.reduce((s, r) => {
  const p = Math.min(1 - 1e-12, Math.max(1e-12, predict(r)));
  return s + r.y * Math.log(p) + (1 - r.y) * Math.log(1 - p);
}, 0) / rows.length;

// 5-fold cross-validation by block. Returns the mean log loss and the
// out-of-fold predictions.
export function crossValidate(rows, folds = 5) {
  const fold = r => r.block % folds, oof = new Map();
  for (let f = 0; f < folds; f++) {
    const beta = logistic(rows.filter(r => fold(r) !== f));
    for (const r of rows.filter(r => fold(r) === f)) oof.set(r, sigmoid(dot(beta, r.x)));
  }
  return {logLoss: logLoss(rows, r => oof.get(r)), oof};
}

// Gauss-Hermite nodes and weights for a standard normal (n even), by Newton
// on the orthonormal Hermite polynomials (Numerical Recipes' gauher).
export function hermite(n = 12) {
  const roots = [], weights = [];
  for (let i = 0; i < n / 2; i++) {
    let z = i === 0 ? Math.sqrt(2 * n + 1) - 1.85575 * (2 * n + 1) ** (-1 / 6)
      : i === 1 ? roots[0] - 1.14 * n ** 0.426 / roots[0]
      : i === 2 ? 1.86 * roots[1] - 0.86 * roots[0]
      : i === 3 ? 1.91 * roots[2] - 0.91 * roots[1]
      : 2 * roots[i - 1] - roots[i - 2];
    let pp = 0;
    for (let it = 0; it < 100; it++) {
      let p1 = Math.PI ** -0.25, p2 = 0;
      for (let j = 1; j <= n; j++) { const p3 = p2; p2 = p1; p1 = z * Math.sqrt(2 / j) * p2 - Math.sqrt((j - 1) / j) * p3; }
      pp = Math.sqrt(2 * n) * p2;
      const z1 = z;
      z = z1 - p1 / pp;
      if (Math.abs(z - z1) < 1e-14) break;
    }
    roots.push(z);
    weights.push(2 / (pp * pp));
  }
  // Physicists' nodes x (weight e^-x²) on both sides; a standard normal is z = √2 x with weight w / √π.
  const xs = [...roots, ...roots.map(x => -x)], ws = [...weights, ...weights];
  return {z: xs.map(x => Math.SQRT2 * x), w: ws.map(w => w / Math.sqrt(Math.PI))};
}

// Marginal log likelihood of the blocks with team swing σu and pair swing σv.
function marginalLogLik(blockRows, beta, su, sv, gh) {
  let total = 0;
  for (const rows of blockRows) {
    const eta = rows.map(r => dot(beta, r.x));
    let lik = 0;
    for (let i = 0; i < gh.z.length; i++) for (let j = 0; j < gh.z.length; j++) {
      let l = gh.w[i] * gh.w[j];
      rows.forEach((r, g) => {
        const p = sigmoid(eta[g] + r.swap * su * gh.z[i] + sv * gh.z[j]);
        l *= r.y === 1 ? p : r.y === 0 ? 1 - p : Math.sqrt(p * (1 - p));
      });
      lik += l;
    }
    total += Math.log(lik);
  }
  return total;
}

// Maximum marginal likelihood by BFGS with numeric gradients, from the plain fit.
export function fitSwings(rows, start) {
  const byBlock = new Map();
  for (const r of rows) (byBlock.get(r.block) || byBlock.set(r.block, []).get(r.block)).push(r);
  const blockRows = [...byBlock.values()], gh = hermite(12);
  const unpack = th => ({beta: th.slice(0, -2), su: Math.exp(th.at(-2)), sv: Math.exp(th.at(-1))});
  const f = th => { const {beta, su, sv} = unpack(th); return -marginalLogLik(blockRows, beta, su, sv, gh); };
  const grad = th => th.map((_, i) => { const h = 1e-4, a = th.slice(), b = th.slice(); a[i] += h; b[i] -= h; return (f(a) - f(b)) / (2 * h); });
  let th = [...start, Math.log(0.5), Math.log(0.3)], fx = f(th), g = grad(th);
  const n = th.length;
  let Hinv = Array.from({length: n}, (_, i) => Array.from({length: n}, (_, j) => (i === j ? 1e-3 : 0)));
  for (let iter = 0; iter < 200; iter++) {
    const dir = Hinv.map(row => -dot(row, g));
    let step = 1, next, fn;
    for (let k = 0; k < 30; k++) { next = th.map((v, i) => v + step * dir[i]); fn = f(next); if (fn <= fx + 1e-4 * step * dot(g, dir)) break; step /= 2; }
    const gn = grad(next), s = next.map((v, i) => v - th[i]), y = gn.map((v, i) => v - g[i]), sy = dot(s, y);
    th = next; const improvement = fx - fn; fx = fn; g = gn;
    if (sy > 1e-12) {
      const Hy = Hinv.map(row => dot(row, y)), yHy = dot(y, Hy);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
        Hinv[i][j] += ((sy + yHy) * s[i] * s[j]) / (sy * sy) - (Hy[i] * s[j] + s[i] * Hy[j]) / sy;
    }
    if (improvement < 1e-7 && Math.max(...g.map(Math.abs)) < 1e-3) break;
  }
  return {...unpack(th), negLogLik: fx};
}

// Persistent team quality. Part of the team swing belongs to the team itself
// (a strong team is strong against every opponent), and a trainer keeps the
// team for a whole event, so quick resolve should draw that part once per
// trainer and event. Logistic with a ridge on one coefficient per team, which
// is the mode of a random team effect with SD σq; σq is picked by 5-fold
// cross-validation by block on a grid (Elo), refined by a parabola through the
// best three points. Returns σq in Elo on the plain-logistic scale and the
// cross-validated log loss of each grid point.
export function teamQuality(rows, grid = [0, 20, 40, 60, 80, 100, 120, 140]) {
  const teams = [...new Set(rows.flatMap(r => r.teams))];
  const col = new Map(teams.map((t, i) => [t, i]));
  const d = rows[0].x.length, n = d + teams.length;
  const fitAt = (train, sq) => {
    const lam = sq > 0 ? (ELO / sq) ** 2 : 1e12, ridge = 1e-3 * train.length;
    const beta = new Float64Array(n);
    for (let iter = 0; iter < 50; iter++) {
      const g = new Float64Array(n), H = Array.from({length: n}, () => new Float64Array(n));
      for (const r of train) {
        const ia = d + col.get(r.teams[0]), ib = d + col.get(r.teams[1]);
        const idx = [...r.x.keys(), ia, ib], val = [...r.x, 1, -1];
        let z = 0;
        for (let k = 0; k < idx.length; k++) z += beta[idx[k]] * val[k];
        const p = sigmoid(z), w = p * (1 - p);
        for (let a = 0; a < idx.length; a++) {
          g[idx[a]] += (r.y - p) * val[a];
          for (let b = 0; b < idx.length; b++) H[idx[a]][idx[b]] += w * val[a] * val[b];
        }
      }
      for (let i = 0; i < n; i++) {
        const pen = i < d - 1 ? ridge : i === d - 1 ? 1e-9 : lam;
        H[i][i] += pen; g[i] -= pen * beta[i];
      }
      const step = cholesky(H, g);
      let max = 0;
      for (let i = 0; i < n; i++) { beta[i] += step[i]; max = Math.max(max, Math.abs(step[i])); }
      if (max < 1e-8) break;
    }
    return beta;
  };
  const predict = (beta, r) => {
    let z = dot(Array.from(beta.subarray(0, d)), r.x);
    z += beta[d + col.get(r.teams[0])] - beta[d + col.get(r.teams[1])];
    return sigmoid(z);
  };
  const losses = grid.map(sq => {
    let total = 0;
    for (let f = 0; f < 5; f++) {
      const train = rows.filter(r => r.block % 5 !== f), test = rows.filter(r => r.block % 5 === f);
      // Teams seen only in the test fold keep quality 0.
      const beta = fitAt(train, sq);
      total += logLoss(test, r => predict(beta, r)) * test.length;
    }
    return total / rows.length;
  });
  const i = Math.min(grid.length - 2, Math.max(1, losses.indexOf(Math.min(...losses))));
  const [x0, x1, x2] = grid.slice(i - 1, i + 2), [y0, y1, y2] = losses.slice(i - 1, i + 2);
  const denom = (x0 - x1) * (x0 - x2) * (x1 - x2);
  const a = (x2 * (y1 - y0) + x1 * (y0 - y2) + x0 * (y2 - y1)) / denom;
  const b = (x2 * x2 * (y0 - y1) + x1 * x1 * (y2 - y0) + x0 * x0 * (y1 - y2)) / denom;
  const sq = a > 0 ? Math.min(x2, Math.max(x0, -b / (2 * a))) : grid[losses.indexOf(Math.min(...losses))];
  // Each team's rating at the chosen σq, from every game: the shrunk estimate
  // (a team seen in few games stays near 0).
  const all = fitAt(rows, sq), games = new Map();
  for (const r of rows) for (const t of r.teams) games.set(t, (games.get(t) || 0) + 1);
  const ratings = teams.map(t => ({team: t, elo: +(all[d + col.get(t)] * ELO).toFixed(1), games: games.get(t)}))
    .sort((x, y) => x.team - y.team);
  return {sq, grid: grid.map((g, k) => ({teamQualityElo: g, logLoss: +losses[k].toFixed(5)})), ratings};
}

// Solves A x = b for a symmetric positive definite A.
function cholesky(A, b) {
  const n = b.length, L = A.map(row => Float64Array.from(row));
  for (let j = 0; j < n; j++) {
    const Lj = L[j];
    let s = Lj[j];
    for (let k = 0; k < j; k++) s -= Lj[k] * Lj[k];
    const diag = Math.sqrt(s);
    Lj[j] = diag;
    for (let i = j + 1; i < n; i++) {
      const Li = L[i];
      let t = Li[j];
      for (let k = 0; k < j; k++) t -= Li[k] * Lj[k];
      Li[j] = t / diag;
    }
  }
  const y = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}

// The plain-logistic σq is attenuated by the swings it leaves out; the
// per-game (conditional) scale divides it by about 1/√(1 + π/8 · σ²), where
// σ² is the variance left in the team and pair swings (logits).
export function splitTeamSwing(sqPlain, su, sv) {
  let sq = sqPlain;
  for (let k = 0; k < 20; k++) {
    const rest = Math.max(0, su * su - 2 * sq * sq) + sv * sv;
    sq = Math.min(su / Math.SQRT2, sqPlain * Math.sqrt(1 + Math.PI / 8 * rest));
  }
  return {teamQuality: sq, matchup: Math.sqrt(Math.max(0, su * su - 2 * sq * sq))};
}

// Non-decreasing in rating (pool adjacent violators), then shifted so rating 12 is 0.
export function monotone(values) {
  const blocks = values.map(v => ({sum: v, n: 1}));
  for (let i = 1; i < blocks.length; i++) {
    if (blocks[i - 1].sum / blocks[i - 1].n <= blocks[i].sum / blocks[i].n) continue;
    blocks[i - 1] = {sum: blocks[i - 1].sum + blocks[i].sum, n: blocks[i - 1].n + blocks[i].n, merged: true};
    blocks.splice(i, 1);
    i = Math.max(0, i - 2);
  }
  const out = blocks.flatMap(b => new Array(b.n).fill(b.sum / b.n));
  const at12 = out[11];
  return out.map(v => v - at12);
}

function calibrationBins(rows, oof, bins = 10) {
  const out = Array.from({length: bins}, (_, i) => ({from: i / bins, to: (i + 1) / bins, games: 0, predicted: 0, won: 0}));
  for (const r of rows) {
    // Both orientations, so the bins are symmetric.
    for (const [p, y] of [[oof.get(r), r.y], [1 - oof.get(r), 1 - r.y]]) {
      const b = out[Math.min(bins - 1, Math.floor(p * bins))];
      b.games++; b.predicted += p; b.won += y;
    }
  }
  return out.filter(b => b.games).map(b => ({from: b.from, to: b.to, games: b.games, predicted: +(b.predicted / b.games).toFixed(3), won: +(b.won / b.games).toFixed(3)}));
}

export function fit(blocks) {
  const cv = {};
  for (const [name, shape] of Object.entries(SHAPES)) cv[name] = +crossValidate(games(blocks, shape)).logLoss.toFixed(5);
  // The provisional curves exactly as they were (scale 1, no side term).
  const plain = games(blocks, SHAPES.provisional);
  cv.provisionalUnfitted = +logLoss(plain, r => sigmoid(r.x[0])).toFixed(5);
  cv.coinFlip = +Math.LN2.toFixed(5);
  const best = Object.keys(SHAPES).reduce((a, b) => (cv[a] <= cv[b] ? a : b));
  const shape = SHAPES[best], rows = games(blocks, shape);
  const plainBeta = logistic(rows);
  const swings = fitSwings(rows, plainBeta);
  const curves = Object.fromEntries(BATTLING_ATTRIBUTES.map(k => {
    const raw = RATINGS.map(x => shape.curve(swings.beta, k, x) * ELO);
    return [k, {raw: raw.map(v => Math.round(v)), elo: monotone(raw).map(v => Math.round(v))}];
  }));
  const {oof} = crossValidate(rows);
  const personality = logistic(games(blocks, PERSONALITY_SHAPE));
  const scale = logistic(games(blocks, SHAPES.provisional));
  const team = teamQuality(rows);
  const split = splitTeamSwing(team.sq / ELO, swings.su, swings.sv);
  return {
    teamRatings: team.ratings,
    games: rows.length, blocks: rows.length / 4, shape: best, crossValidatedLogLoss: cv,
    provisionalScale: +scale[0].toFixed(3),
    coefficients: Object.fromEntries(shape.names.map((n, i) => [n, +swings.beta[i].toFixed(4)])),
    sideAdvantageElo: Math.round(swings.beta.at(-1) * ELO),
    teamSwingElo: Math.round(swings.su * ELO), pairSwingElo: Math.round(swings.sv * ELO),
    teamQualityElo: Math.round(split.teamQuality * ELO), teamMatchupElo: Math.round(split.matchup * ELO),
    teamQualityCrossValidation: {plainLogisticElo: Math.round(team.sq), grid: team.grid},
    // What quick resolve draws: σ of a trainer's team quality, once per trainer
    // and event, and σ of the rest of the swing, once per match.
    teamSd: Math.round(split.teamQuality * ELO),
    matchupSd: Math.round(Math.hypot(split.matchup, swings.sv) * ELO),
    totalSwingSd: Math.round(Math.hypot(swings.su, swings.sv) * ELO),
    ratings: RATINGS, curves,
    calibration: calibrationBins(rows, oof),
    personalityEloPerPoint: Object.fromEntries(PERSONALITY_ATTRIBUTES.map((k, i) => [k, +(personality[SHAPES.logLinear.names.length + i] * ELO / 5.5).toFixed(1)])),
  };
}

if (isEntryModule(import.meta.url)) {
  const args = process.argv.slice(2), o = {in: 'reports/circuit-strength.json', out: 'data/circuit/strength-fit.json', teams: 'data/circuit/team-ratings.json'};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i].replace(/^--/, '');
    if (!(k in o) || args[i + 1] === undefined) throw Error('Usage: --in <report or checkpoint> [--out <fit json>] [--teams <team ratings json>]');
    o[k] = args[i + 1];
  }
  const {header, blocks, meta} = readResults(o.in);
  const started = performance.now();
  const {teamRatings, ...result} = fit(blocks);
  // Team ratings by replica team title, for picking AI players' teams
  // (src/circuit/teams.mjs). Teams the games never used are left out.
  writeFileSync(o.teams, JSON.stringify({revision: CIRCUIT_STRENGTH_FIT_REVISION, benchmark: header.revision, seed: header.seed,
    note: 'Elo of each Regulation M-A replica team for the primary AI (shrunk estimates; teamSd in strength-fit.json is the spread of true quality)',
    teams: teamRatings.map(t => ({title: header.teamTitles[t.team], elo: t.elo, games: t.games}))}, null, 0).replace(/},{/g, '},\n{') + '\n');
  const out = {revision: CIRCUIT_STRENGTH_FIT_REVISION,
    benchmark: {revision: header.revision, seed: header.seed, policy: header.policy, format: header.format, sheets: header.sheets,
      blocksPlanned: header.blocks, ...(meta || {})},
    ...result};
  writeFileSync(o.out, JSON.stringify(out, null, 1) + '\n');
  const {curves, calibration, ...short} = out;
  console.log(JSON.stringify({...short, fitSeconds: +((performance.now() - started) / 1000).toFixed(1)}, null, 1));
  for (const [k, c] of Object.entries(curves)) console.log(k.padEnd(22), c.elo.join(' '));
  console.log('calibration', calibration.map(b => `${b.predicted}->${b.won} (${b.games})`).join(', '));
}
