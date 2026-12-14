// One event from registration to final placements: Swiss rounds, then a top
// cut bracket (single or double elimination), or a ladder (Japan qualifier).
//
//   const t = createTournament({id, seed, players, format: eventFormat(config, kind, players.length)});
//   for (let ms; (ms = nextMatches(t)); ) for (const m of ms) reportMatch(t, m.id, await play(m));
//   tournamentPlacements(t)  // [{id, place, band}], everyone once
//
// nextMatches() returns the matches that can be played now: a Swiss round, a
// wave of the bracket or a ladder session. Play them all (in parallel if you
// like), report every result, then ask again. Matches carry their own best-of
// and seed.
import * as swiss from './swiss.mjs';
import * as bracket from './bracket.mjs';
import * as ladder from './ladder.mjs';
import {quickMatch} from './match.mjs';

export function createTournament({id, seed, players, format, keep = []}) {
  const t = {kind: 'tournament', id, seed: seed >>> 0, format, phase: format.format === 'ladder' ? 'ladder' : 'swiss',
    swiss: null, bracket: null, ladder: null, complete: false};
  if (t.phase === 'ladder') {
    t.ladder = ladder.createLadder({id, players, seed, sessions: format.sessions, bestOf: format.bestOf, minGames: format.minGames});
  } else {
    t.swiss = swiss.createSwiss({id, players, seed, plan: format.swiss, bestOf: format.bestOf, keep});
  }
  return t;
}

export function nextMatches(t) {
  if (t.complete) return null;
  if (t.phase === 'ladder') {
    const ms = ladder.nextSession(t.ladder);
    if (!ms) t.complete = true;
    return ms;
  }
  if (t.phase === 'swiss') {
    const ms = swiss.nextRound(t.swiss);
    if (ms) return ms;
    const {cut} = t.format;
    if (!cut || cut.size < 2) { t.complete = true; return null; }
    t.phase = 'cut';
    t.bracket = bracket.createBracket({id: `${t.id}-cut`, seeds: swiss.swissCut(t.swiss, cut.size), kind: cut.kind,
      bestOf: cut.bestOf, bestOfFrom: cut.bestOfFrom, seed: t.seed});
  }
  const ms = bracket.pendingMatches(t.bracket);
  if (ms.length) return ms;
  t.complete = true;
  return null;
}

export function reportMatch(t, matchId, result) {
  if (t.phase === 'ladder') return ladder.reportMatch(t.ladder, matchId, result);
  if (t.phase === 'swiss') return swiss.reportMatch(t.swiss, matchId, result);
  return bracket.reportMatch(t.bracket, matchId, result);
}

// Final placements: the bracket first, then everyone else in Swiss standings
// order. For a ladder, its standings.
export function tournamentPlacements(t) {
  if (!t.complete) throw Error('Event is not finished');
  if (t.ladder) return ladder.ladderStandings(t.ladder).map((p, i) => ({id: p.id, place: i + 1, band: [i + 1, i + 1]}));
  const rows = t.bracket ? bracket.bracketPlacements(t.bracket) : [];
  const placed = new Set(rows.map(r => r.id));
  for (const s of swiss.swissStandings(t.swiss)) {
    if (placed.has(s.id)) continue;
    const place = rows.length + 1;
    rows.push({id: s.id, place, band: [place, place]});
  }
  return rows;
}

// Plays a whole event synchronously with `resolve(match)` giving each result.
// For quick-resolved events and tests.
export function runTournament(t, resolve) {
  for (let ms; (ms = nextMatches(t)); ) for (const m of ms) reportMatch(t, m.id, resolve(m));
  return tournamentPlacements(t);
}

// A resolver for runTournament: each game goes to the player with the higher
// strength by the logistic (Elo-scale) win chance. strength: id -> number.
export function quickResolver(strength, scale = 400) {
  return m => quickMatch({a: m.a, b: m.b, bestOf: m.bestOf, seed: m.seed,
    p: 1 / (1 + 10 ** ((strength(m.b) - strength(m.a)) / scale))});
}
