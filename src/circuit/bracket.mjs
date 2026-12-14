// Single and double elimination brackets.
//
// A bracket is a fixed graph of matches built up front: each match takes its
// two players from a seed or from the winner or loser of an earlier match.
// pendingMatches() hands out every match whose players are known and that has
// not been played; report them all, then ask again (one "wave" at a time, the
// way a tournament round runs on the worker pool).
//
// Seeding follows the standard order (1v8, 4v5, 2v7, 3v6 for eight), so the
// top seeds meet as late as possible. A drawn match advances the higher seed.
//
// Double elimination: losers drop into a losers bracket; a player is out after
// two losses. The grand final pits the winners bracket champion against the
// losers bracket champion, and if the latter wins, the bracket resets and they
// play once more. Losers dropping in come in reversed or half-swapped order on
// alternate rounds, so nobody meets the player who just beat them; with 8 or
// more players the first drop-in round has no rematches at all.
//
// bestOfFrom: {remaining, bestOf} switches matches to that best-of once at
// most `remaining` players are still in when the match is handed out (Japan:
// Bo1 until 8 remain, then Bo3).
import {hash} from '../util.mjs';
import {checkBestOf, checkResult} from './match.mjs';

// Seed numbers (1-based) in bracket position order.
export function bracketOrder(n) {
  checkSize(n, 2);
  let order = [1];
  while (order.length < n) {
    const m = order.length * 2;
    order = order.flatMap(s => [s, m + 1 - s]);
  }
  return order;
}

// seeds: player ids, best seed first; length a power of two.
export function createBracket({id = 'cut', seeds, kind = 'single', bestOf = 3, bestOfFrom = null, seed = 0}) {
  if (!['single', 'double'].includes(kind)) throw Error('Unknown bracket kind: ' + kind);
  const n = seeds.length;
  checkSize(n, kind === 'double' ? 4 : 2);
  if (new Set(seeds).size !== n) throw Error('Duplicate player in bracket seeds');
  checkBestOf(bestOf);
  if (bestOfFrom) checkBestOf(bestOfFrom.bestOf);
  const b = {kind: 'bracket', type: kind, id, seed: seed >>> 0, size: n, seeds: [...seeds], bestOf, bestOfFrom,
    matches: [], complete: false, champion: null};
  const add = (bracket, round, index, from, extra = {}) => {
    const m = {id: `${id}-${bracket}${round}-${index}`, bracket, round, index, from, a: null, b: null,
      bestOf: null, seed: hash(b.seed, bracket, round, index), result: null, winner: null, loser: null, ...extra};
    b.matches.push(m);
    return m.id;
  };
  const won = match => ({match, take: 'winner'});
  const lost = match => ({match, take: 'loser'});

  // Winners bracket.
  const k = Math.log2(n);
  const order = bracketOrder(n);
  let prev = [];
  for (let i = 0; i < n / 2; i++) prev.push(add('W', 1, i, [{seed: order[2 * i] - 1}, {seed: order[2 * i + 1] - 1}]));
  const W = [null, prev];
  for (let r = 2; r <= k; r++) {
    const cur = [];
    for (let i = 0; i < prev.length / 2; i++) cur.push(add('W', r, i, [won(prev[2 * i]), won(prev[2 * i + 1])]));
    W.push(prev = cur);
  }
  if (kind === 'single') return b;

  // Losers bracket: L1 pairs the W1 losers; each even round takes the losers
  // of the next winners round; each odd round halves.
  let L = [];
  for (let i = 0; i < n / 4; i++) L.push(add('L', 1, i, [lost(W[1][2 * i]), lost(W[1][2 * i + 1])]));
  let lr = 1;
  for (let d = 1; d <= k - 1; d++) {
    const drops = W[d + 1], c = drops.length;
    const perm = i => d % 2 ? c - 1 - i : (i + c / 2) % c;
    lr++;
    L = L.map((m, i) => add('L', lr, i, [won(m), lost(drops[c === 1 ? 0 : perm(i)])]));
    if (d < k - 1) {
      lr++;
      const next = [];
      for (let i = 0; i < L.length / 2; i++) next.push(add('L', lr, i, [won(L[2 * i]), won(L[2 * i + 1])]));
      L = next;
    }
  }
  const final = add('F', 1, 0, [won(W[k][0]), won(L[0])]);
  add('F', 2, 0, [won(final), lost(final)], {reset: true});
  return b;
}

// Matches ready to play. Fills in players and best-of as matches become
// ready, and closes the bracket when nothing is left.
export function pendingMatches(b) {
  if (b.complete) return [];
  const byId = new Map(b.matches.map(m => [m.id, m]));
  const resolve = src => {
    if (src.seed !== undefined) return b.seeds[src.seed];
    const m = byId.get(src.match);
    return m.result ? m[src.take] : null;
  };
  const alive = b.size - eliminated(b).size;
  const ready = [];
  for (const m of b.matches) {
    if (m.result || m.skipped) continue;
    if (m.a === null) {
      const [a, c] = m.from.map(resolve);
      if (a === null || c === null) continue;
      if (m.reset) {
        // The reset is played only if the losers bracket champion won the final.
        const final = byId.get(m.from[0].match);
        if (final.winner === final.a) { m.skipped = true; continue; }
      }
      m.a = a;
      m.b = c;
      m.bestOf = b.bestOfFrom && alive <= b.bestOfFrom.remaining ? b.bestOfFrom.bestOf : b.bestOf;
    }
    ready.push(m);
  }
  if (!ready.length) finish(b, byId);
  return ready;
}

export function reportMatch(b, matchId, result) {
  const m = b.matches.find(x => x.id === matchId);
  if (!m || m.a === null) throw Error('Match is not ready: ' + matchId);
  if (m.result) throw Error('Match already reported: ' + matchId);
  m.result = checkResult(m, result);
  const higher = b.seeds.indexOf(m.a) < b.seeds.indexOf(m.b) ? m.a : m.b;
  m.winner = m.result.winner ?? higher;
  m.loser = m.winner === m.a ? m.b : m.a;
  return m;
}

// Final placements once complete: [{id, place, band: [from, to]}]. Players
// knocked out in the same round share a band; within it the higher seed is
// listed first.
export function bracketPlacements(b) {
  if (!b.complete) throw Error('Bracket is not finished');
  const out = eliminated(b);
  const stage = m => m.bracket === 'F' ? 1000 + m.round : m.bracket === 'L' ? m.round : (b.type === 'single' ? m.round : 0);
  const groups = new Map();
  for (const [player, m] of out) {
    const s = stage(m);
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s).push(player);
  }
  const rows = [{id: b.champion, place: 1, band: [1, 1]}];
  for (const s of [...groups.keys()].sort((x, y) => y - x)) {
    const players = groups.get(s).sort((x, y) => b.seeds.indexOf(x) - b.seeds.indexOf(y));
    const from = rows.length + 1, to = rows.length + players.length;
    for (const id of players) rows.push({id, place: rows.length + 1, band: [from, to]});
  }
  return rows;
}

// Map of eliminated player -> the match that knocked them out.
function eliminated(b) {
  const lives = b.type === 'double' ? 2 : 1;
  const losses = new Map(), out = new Map();
  for (const m of b.matches) {
    if (!m.result) continue;
    const n = (losses.get(m.loser) || 0) + 1;
    losses.set(m.loser, n);
    if (n >= lives) out.set(m.loser, m);
  }
  return out;
}

function finish(b, byId) {
  b.complete = true;
  const last = b.type === 'single' ? b.matches.at(-1)
    : [byId.get(`${b.id}-F2-0`), byId.get(`${b.id}-F1-0`)].find(m => m.result);
  b.champion = last.winner;
}

function checkSize(n, min) {
  if (!Number.isInteger(n) || n < min || (n & (n - 1))) throw Error(`Bracket size must be a power of two, at least ${min}: ${n}`);
}
