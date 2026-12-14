// A rating ladder, for the Japan qualifier: 640 players, top 128 qualify.
//
// The ladder runs in sessions. In each session every player plays at most
// one game, if they log on (chance `activity`, rolled per player and session
// from the ladder seed). Players who log on are matched with someone close in
// rating, with a little noise so pairings vary, and never with the opponent
// they just played if another is available. Ratings are Elo.
//
// Standings rank players with at least `minGames` games by rating; players
// below it are listed after them, unranked.
import {rng, hash} from '../util.mjs';
import {checkBestOf, checkResult} from './match.mjs';

// players: [{id, activity}] with activity in [0, 1] (default 1).
export function createLadder({id = 'ladder', players, seed, sessions, bestOf = 1, startRating = 1000, k = 32, minGames = 0, jitter = 40}) {
  if (!Array.isArray(players) || players.length < 2) throw Error('A ladder needs at least 2 players');
  if (!Number.isInteger(sessions) || sessions < 1) throw Error('A ladder needs sessions');
  const rows = {};
  players.forEach((p, i) => {
    if (rows[p.id]) throw Error('Duplicate player on the ladder: ' + p.id);
    const activity = p.activity ?? 1;
    if (!(activity >= 0 && activity <= 1)) throw Error('Activity must be in [0, 1]: ' + p.id);
    rows[p.id] = {id: p.id, seed: i, activity, rating: startRating, games: 0, w: 0, l: 0, d: 0, last: null};
  });
  return {kind: 'ladder', id, seed: seed >>> 0, sessions, session: 0, bestOf: checkBestOf(bestOf), k, minGames, jitter,
    rows, matches: [], complete: false};
}

// The current session's unreported matches, or the next session's. Null when
// the ladder has closed.
export function nextSession(l) {
  const open = l.matches.filter(m => !m.result);
  if (open.length) return open;
  if (l.session >= l.sessions) { l.complete = true; l.matches = []; return null; }
  l.session++;
  const r = rng(hash(l.seed, 'session', l.session));
  const on = Object.values(l.rows).filter(p => r() < p.activity);
  const noise = new Map(on.map(p => [p.id, p.rating + (r() * 2 - 1) * l.jitter]));
  on.sort((x, y) => noise.get(y.id) - noise.get(x.id) || x.seed - y.seed);
  if (on.length % 2) on.splice(Math.floor(r() * on.length), 1); // one player finds no game
  for (let i = 0; i + 1 < on.length; i += 2) {
    // Avoid an immediate rematch by trading partners with the next pair.
    if (on[i].last === on[i + 1].id && i + 2 < on.length) [on[i + 1], on[i + 2]] = [on[i + 2], on[i + 1]];
  }
  l.matches = [];
  for (let i = 0; i + 1 < on.length; i += 2) {
    l.matches.push({id: `${l.id}-s${l.session}-${i / 2}`, session: l.session, a: on[i].id, b: on[i + 1].id,
      bestOf: l.bestOf, seed: hash(l.seed, 'game', l.session, i / 2), result: null});
  }
  return l.matches.slice();
}

export function reportMatch(l, matchId, result) {
  const m = l.matches.find(x => x.id === matchId);
  if (!m) throw Error('Match is not in the current session: ' + matchId);
  if (m.result) throw Error('Match already reported: ' + matchId);
  m.result = checkResult(m, result);
  const a = l.rows[m.a], b = l.rows[m.b];
  const score = m.result.winner === null ? 0.5 : m.result.winner === a.id ? 1 : 0;
  const expected = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
  const delta = l.k * (score - expected);
  a.rating += delta;
  b.rating -= delta;
  for (const [p, s, o] of [[a, score, b], [b, 1 - score, a]]) {
    p.games++;
    p[s === 1 ? 'w' : s === 0 ? 'l' : 'd']++;
    p.last = o.id;
  }
  return m;
}

export function ladderStandings(l) {
  return Object.values(l.rows).map(p => ({id: p.id, rating: p.rating, games: p.games, w: p.w, l: p.l, d: p.d,
    ranked: p.games >= l.minGames}))
    .sort((x, y) => (y.ranked - x.ranked) || (y.rating - x.rating) || (y.games - x.games) || (l.rows[x.id].seed - l.rows[y.id].seed));
}

// The top `count` ranked players, best first.
export function ladderQualifiers(l, count) {
  if (!l.complete) throw Error('Ladder is still open');
  return ladderStandings(l).filter(p => p.ranked).slice(0, count).map(p => p.id);
}
