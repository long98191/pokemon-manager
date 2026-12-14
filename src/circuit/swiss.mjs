// Swiss rounds with an optional Day 2, drops and Play! Pokémon tiebreaks.
//
// State is plain data (it goes into saves) and every random choice is seeded
// from the event seed and the round, so an event replays identically.
//
//   const t = createSwiss({players, seed, plan, bestOf});
//   for (let ms; (ms = nextRound(t)); ) for (const m of ms) reportMatch(t, m.id, result);
//   swissStandings(t)  // sorted rows with record, OWP and OOWP
//
// Scoring: win 3 match points, draw 1, loss 0. A bye is a win and counts in
// the record, but not as an opponent in anyone's tiebreaks.
// Tiebreaks: Opponents' Win % (each opponent's match-win %, at least 25%),
// then Opponents' Opponents' Win %, then registration seed (rating order).
import {rng, hash} from '../util.mjs';
import {checkBestOf, checkResult} from './match.mjs';

const MW_FLOOR = 0.25;
// How far back a rematch looks for a pair to swap with.
const REPAIR_WINDOW = 40;

// players: [{id, rating}]. plan: from swissPlan(). keep: ids that never drop
// (the human player may play on for points).
export function createSwiss({id = 'swiss', players, seed, plan, bestOf = 3, keep = []}) {
  if (!Array.isArray(players) || players.length < 2) throw Error('A Swiss event needs at least 2 players');
  if (!(plan?.rounds >= 1)) throw Error('Swiss plan needs rounds');
  const ids = players.map(p => p.id);
  if (new Set(ids).size !== ids.length) throw Error('Duplicate player in Swiss registration');
  const order = players.map((p, i) => ({id: p.id, rating: p.rating ?? 0, i}))
    .sort((a, b) => b.rating - a.rating || a.i - b.i).map(p => p.id);
  const rows = {};
  order.forEach((pid, seedIndex) => {
    rows[pid] = {id: pid, seed: seedIndex, mp: 0, w: 0, l: 0, d: 0, byes: 0, opponents: [], dropped: false, day2: false};
  });
  return {kind: 'swiss', id, seed: seed >>> 0, plan, bestOf: checkBestOf(bestOf), keep: [...keep],
    phase: 'day1', round: 0, phaseRound: 0, rows, matches: [], log: [], complete: false};
}

// The current round's unreported matches, or the next round's pairings once
// every match is in. Null when the Swiss is over. A round may be empty when a
// single player is left and takes a bye.
export function nextRound(t) {
  const open = t.matches.filter(m => !m.result);
  if (open.length) return open;
  if (t.complete) return null;
  applyDrops(t);
  if (t.phase === 'day1' && t.phaseRound >= t.plan.rounds) {
    if (!t.plan.day2) return finish(t);
    t.phase = 'day2';
    t.phaseRound = 0;
    for (const r of Object.values(t.rows)) r.day2 = !r.dropped && r.mp >= 3 * t.plan.day2.advanceWins;
  }
  if (t.phase === 'day2' && t.phaseRound >= t.plan.day2.rounds) return finish(t);
  const active = Object.values(t.rows).filter(r => !r.dropped && (t.phase === 'day1' || r.day2));
  if (!active.length) return finish(t);
  t.round++;
  t.phaseRound++;
  const {pairs, bye} = pair(t, active);
  if (bye) {
    bye.byes++; bye.w++; bye.mp += 3;
    t.log.push([t.round, bye.id, null, bye.id]);
  }
  t.matches = pairs.map(([a, b], i) => ({id: `${t.id}-r${t.round}-${i}`, round: t.round, phase: t.phase, table: i + 1,
    a: a.id, b: b.id, bestOf: t.bestOf, seed: hash(t.seed, 'swiss', t.round, i), result: null}));
  return t.matches.slice();
}

export function reportMatch(t, matchId, result) {
  const m = t.matches.find(x => x.id === matchId);
  if (!m) throw Error('Match is not in the current round: ' + matchId);
  if (m.result) throw Error('Match already reported: ' + matchId);
  m.result = checkResult(m, result);
  const a = t.rows[m.a], b = t.rows[m.b], w = m.result.winner;
  if (w === null) { a.d++; b.d++; a.mp++; b.mp++; }
  else { const [win, lose] = w === a.id ? [a, b] : [b, a]; win.w++; win.mp += 3; lose.l++; }
  a.opponents.push(b.id);
  b.opponents.push(a.id);
  t.log.push([m.round, m.a, m.b, w]);
  return m;
}

export const roundComplete = t => t.matches.every(m => m.result);

// Every player, best first: Day 2 players ahead of the rest, then match
// points, OWP, OOWP and seed.
export function swissStandings(t) {
  const rows = Object.values(t.rows);
  const mwp = new Map(rows.map(r => {
    const played = r.w + r.l + r.d - r.byes;
    return [r.id, played > 0 ? Math.max(MW_FLOOR, (r.mp - 3 * r.byes) / (3 * played)) : MW_FLOOR];
  }));
  const mean = (ids, value) => ids.length ? ids.reduce((s, id) => s + value.get(id), 0) / ids.length : 0;
  const owp = new Map(rows.map(r => [r.id, mean(r.opponents, mwp)]));
  const oowp = new Map(rows.map(r => [r.id, mean(r.opponents, owp)]));
  return rows.map(r => ({id: r.id, seed: r.seed, mp: r.mp, w: r.w, l: r.l, d: r.d, byes: r.byes, dropped: r.dropped,
    day2: r.day2, mwp: mwp.get(r.id), owp: owp.get(r.id), oowp: oowp.get(r.id)}))
    .sort((x, y) => (y.day2 - x.day2) || (y.mp - x.mp) || (y.owp - x.owp) || (y.oowp - x.oowp) || (x.seed - y.seed));
}

// Top `size` of the final standings, in seed order for the bracket.
export function swissCut(t, size = t.plan.cut) {
  if (!t.complete) throw Error('Swiss is not finished');
  return swissStandings(t).slice(0, size).map(r => r.id);
}

function finish(t) {
  t.complete = true;
  t.matches = [];
  return null;
}

function applyDrops(t) {
  const {drop} = t.plan;
  if (!drop) return;
  for (const r of Object.values(t.rows)) {
    if (r.dropped || t.keep.includes(r.id)) continue;
    if (t.phase === 'day1' && drop.day1 && r.l >= drop.day1) r.dropped = true;
    if (t.phase === 'day2' && r.day2 && drop.day2 && r.l >= drop.day2) r.dropped = true;
  }
}

// Pairs within score groups, in random order inside a group, avoiding
// rematches: the top unpaired player meets the next player they have not
// played, floating down if they must. A rematch left at the end is swapped
// with an earlier pair when that removes it.
function pair(t, active) {
  const r = rng(hash(t.seed, 'pair', t.round));
  const tie = new Map(active.map(row => [row.id, r()]));
  const order = active.slice().sort((x, y) => (y.mp - x.mp) || (tie.get(x.id) - tie.get(y.id)));
  let bye = null;
  if (order.length % 2) {
    // The lowest-ranked player who has not had a bye yet.
    let i = order.length - 1;
    while (i > 0 && order[i].byes) i--;
    if (order[i].byes) i = order.length - 1;
    bye = order.splice(i, 1)[0];
  }
  const played = (x, y) => x.opponents.includes(y.id);
  const pairs = [];
  while (order.length) {
    const a = order.shift();
    let j = order.findIndex(b => !played(a, b));
    if (j < 0) j = 0;
    pairs.push([a, order.splice(j, 1)[0]]);
  }
  for (let i = 0; i < pairs.length; i++) {
    const [a, b] = pairs[i];
    if (!played(a, b)) continue;
    for (let j = i - 1; j >= Math.max(0, i - REPAIR_WINDOW); j--) {
      const [c, d] = pairs[j];
      if (!played(a, c) && !played(b, d)) { pairs[i] = [a, c]; pairs[j] = [b, d]; break; }
      if (!played(a, d) && !played(b, c)) { pairs[i] = [a, d]; pairs[j] = [b, c]; break; }
    }
  }
  return {pairs, bye};
}
