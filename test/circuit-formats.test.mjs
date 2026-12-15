import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CIRCUIT, CP_TABLES, validateCircuit, championshipPoints, countedPoints} from '../src/circuit/config.mjs';
import {swissPlan, eventFormat} from '../src/circuit/formats.mjs';
import {matchScore, playMatch, quickMatch, matchWinProbability, checkResult} from '../src/circuit/match.mjs';
import {createSwiss, nextRound, reportMatch as reportSwiss, swissStandings, swissCut} from '../src/circuit/swiss.mjs';
import {bracketOrder, createBracket, pendingMatches, reportMatch as reportBracket, bracketPlacements} from '../src/circuit/bracket.mjs';
import {createLadder, nextSession, reportMatch as reportLadder, ladderQualifiers, ladderStandings} from '../src/circuit/ladder.mjs';
import {createTournament, runTournament, quickResolver, nextMatches} from '../src/circuit/tournament.mjs';
import {rng} from '../src/util.mjs';

// Circuit step 1: tournament formats as pure functions over plain data.
const field = (n, seed = 1, spread = 400) => {
  const r = rng(seed);
  return Array.from({length: n}, (_, i) => ({id: 'p' + i, rating: Math.round(1500 + (r() - 0.5) * spread)}));
};
const strengthOf = players => { const m = new Map(players.map(p => [p.id, p.rating])); return id => m.get(id); };
const higherSeedWins = order => m => ({winner: order.indexOf(m.a) < order.indexOf(m.b) ? m.a : m.b});

test('the default circuit is valid and follows the brief', () => {
  validateCircuit(DEFAULT_CIRCUIT);
  const {regions: r} = DEFAULT_CIRCUIT;
  assert.deepEqual(Object.keys(r), ['NA', 'EU', 'LA', 'JP']);
  assert.deepEqual([r.NA.worlds.spots, r.EU.worlds.spots, r.LA.worlds.spots, r.JP.worlds.spots], [90, 90, 60, 64]);
  assert.deepEqual([r.NA.events.regional.count, r.LA.events.regional.field, r.LA.events.international.field], [9, 375, 650]);
  assert.equal(r.JP.regionLocked, true);
  assert.deepEqual(DEFAULT_CIRCUIT.bestFinishLimits, {premier: 3, local: 6});
  assert.equal(DEFAULT_CIRCUIT.travelCap, 3);
  assert.ok(Object.isFrozen(DEFAULT_CIRCUIT.championshipPoints.regional[0]));
  const broken = structuredClone(DEFAULT_CIRCUIT);
  broken.championshipPoints.regional[3].points = 999;
  assert.throws(() => validateCircuit(broken), /points falling/);
  const badKind = structuredClone(DEFAULT_CIRCUIT);
  badKind.regions.LA.events.major = {count: 1, field: 100};
  assert.throws(() => validateCircuit(badKind), /unknown event kind/);
});

test('Championship Points follow the 2026 tables, kickers and the best finish limits', () => {
  const reg = CP_TABLES.regional;
  assert.deepEqual([1, 2, 3, 4, 5, 8, 9, 16, 17, 64].map(p => championshipPoints(reg, p, 1000)), [350, 325, 300, 300, 280, 280, 200, 200, 160, 120]);
  assert.equal(championshipPoints(reg, 256, 1000), 60);
  assert.equal(championshipPoints(reg, 300, 1000), 0, '257-512 needs 1,025 players');
  assert.equal(championshipPoints(reg, 300, 1100), 40);
  assert.equal(championshipPoints(reg, 100, 256), 0, '65-128 needs 257 players');
  assert.equal(championshipPoints(CP_TABLES.international, 1, 30), 500);
  assert.equal(championshipPoints(CP_TABLES.local, 20, 99), 0);
  assert.equal(championshipPoints(CP_TABLES.local, 20, 100), 4);
  assert.equal(championshipPoints(CP_TABLES.local, 33, 100), 0);
  const finishes = [350, 60, 200, 120].map(points => ({kind: 'regional', points}))
    .concat({kind: 'international', points: 300}, ...[30, 4, 4, 8, 12, 16, 6].map(points => ({kind: 'local', points})), {kind: 'worlds', points: 999});
  assert.deepEqual(countedPoints(DEFAULT_CIRCUIT, finishes), {total: 350 + 300 + 200 + (30 + 16 + 12 + 8 + 6 + 4), byLimit: {premier: 850, local: 76}});
});

test('the general rule matches the Swiss doc table', () => {
  const row = n => { const p = swissPlan(n); return [p.rounds, p.day2?.advanceWins ?? null, p.day2?.rounds ?? 0, p.cut]; };
  assert.deepEqual(row(100), [7, null, 0, 4]);
  assert.deepEqual(row(160), [8, null, 0, 4]);
  assert.deepEqual(row(200), [8, null, 0, 8]);
  assert.deepEqual(row(375), [8, 6, 4, 8]);
  assert.deepEqual(row(500), [8, 6, 4, 8]);
  assert.deepEqual(row(1000), [9, 7, 4, 8]);
  assert.deepEqual(row(1500), [10, 8, 4, 8]);
  assert.deepEqual(row(5000), [10, 8, 4, 8]);
  assert.deepEqual(row(3), [2, null, 0, 2]);
  assert.deepEqual(swissPlan(1000).drop, {day1: 3, day2: 3});
  assert.deepEqual(swissPlan(100).drop, {day1: 2, day2: null});
  const jc = eventFormat(DEFAULT_CIRCUIT, 'japanChampionship', 128);
  assert.deepEqual([jc.bestOf, jc.swiss.rounds, jc.swiss.day2, jc.swiss.drop, jc.cut.kind, jc.cut.size, jc.cut.bestOfFrom], [1, 7, null, null, 'double', 64, {remaining: 8, bestOf: 3}]);
  const reg = eventFormat(DEFAULT_CIRCUIT, 'regional', 1000);
  assert.deepEqual([reg.bestOf, reg.swiss.rounds, reg.cut.kind, reg.cut.size, reg.cut.bestOf], [3, 9, 'single', 8, 3]);
  assert.equal(eventFormat(DEFAULT_CIRCUIT, 'local', 6).cut.size, 4);
  // Locals cut to top 8 (Long, 15 December); players drop at 3 losses.
  for (const [n, rounds] of [[100, 7], [60, 6]]) {
    const local = eventFormat(DEFAULT_CIRCUIT, 'local', n);
    assert.deepEqual([local.swiss.rounds, local.swiss.day2, local.cut.size, local.swiss.drop, local.cut.bestOf], [rounds, null, 8, {day1: 3, day2: null}, 3]);
  }
  assert.equal(eventFormat(DEFAULT_CIRCUIT, 'japanQualifier', 640).qualify, 128);
});

test('matches are scored game by game; Bo3 ends at two wins', async () => {
  assert.deepEqual(matchScore('a', 'b', ['a'], 1), {a: 1, b: 0, decided: true, winner: 'a'});
  assert.equal(matchScore('a', 'b', ['a', 'b'], 3).decided, false);
  assert.equal(matchScore('a', 'b', ['a', 'a'], 3).winner, 'a');
  assert.equal(matchScore('a', 'b', ['a', null, 'b'], 3).winner, null, 'a tied game can leave the match drawn');
  assert.throws(() => matchScore('a', 'b', ['c'], 3));
  assert.ok(Math.abs(matchWinProbability(0.6, 3) - 0.648) < 1e-12);
  assert.equal(matchWinProbability(0.6, 1), 0.6);
  assert.ok(Math.abs(matchWinProbability(0.5, 5) - 0.5) < 1e-12);
  const calls = [];
  const out = await playMatch({a: 'a', b: 'b', bestOf: 3, seed: 9, playGame: async g => { calls.push(g.seed); return g.game === 1 ? 'b' : 'a'; }});
  assert.deepEqual([out.winner, out.games, out.score, calls.length, new Set(calls).size], ['a', ['a', 'b', 'a'], [2, 1], 3, 3]);
  // Quick resolve: seeded, and a's match rate follows p^2 (3 - 2p).
  assert.deepEqual(quickMatch({a: 'a', b: 'b', bestOf: 3, seed: 5, p: 0.6}), quickMatch({a: 'a', b: 'b', bestOf: 3, seed: 5, p: 0.6}));
  let wins = 0, games = 0;
  for (let s = 0; s < 4000; s++) { const m = quickMatch({a: 'a', b: 'b', bestOf: 3, seed: s, p: 0.6}); wins += m.winner === 'a'; games += m.games.length; }
  assert.ok(Math.abs(wins / 4000 - 0.648) < 0.025, `Bo3 win rate ${wins / 4000}`);
  assert.ok(games / 4000 > 2.3 && games / 4000 < 2.6, 'a Bo3 averages about 2.5 games');
  const m = {id: 'x', a: 'a', b: 'b', bestOf: 3};
  assert.throws(() => checkResult(m, {winner: 'c'}), /not in match/);
  assert.throws(() => checkResult(m, {winner: 'a', games: ['a', 'b']}), /do not add up/);
  assert.deepEqual(checkResult(m, {winner: 'b', games: ['a', 'b', 'b']}), {winner: 'b', games: ['a', 'b', 'b']});
});

test('a 1,000-player Swiss pairs each player once a round, without rematches, and drops the eliminated', () => {
  const players = field(1000);
  const t = createSwiss({id: 'reg', players, seed: 11, plan: swissPlan(1000), bestOf: 3, keep: ['p999']});
  const resolve = quickResolver(strengthOf(players));
  const seen = new Set();
  let rounds = 0, rematches = 0, matches = 0;
  for (let ms; (ms = nextRound(t)); ) {
    rounds++;
    const ids = ms.flatMap(m => [m.a, m.b]);
    assert.equal(new Set(ids).size, ids.length, 'nobody plays twice in a round');
    for (const m of ms) {
      const key = [m.a, m.b].sort().join('|');
      if (seen.has(key)) rematches++;
      seen.add(key);
      assert.ok(!t.rows[m.a].dropped || m.a === 'p999');
      reportSwiss(t, m.id, resolve(m));
      matches++;
    }
  }
  assert.equal(rounds, 13);
  assert.equal(rematches, 0);
  assert.ok(matches > 2500 && matches < 3500, `about 3,000 matches with drops: ${matches}`);
  const rows = Object.values(t.rows);
  assert.ok(rows.every(r => r.byes <= 1));
  const day2 = rows.filter(r => r.day2);
  assert.ok(day2.length > 60 && day2.length < 120, `Day 2: ${day2.length}`);
  assert.ok(day2.every(r => r.mp >= 21), 'Day 2 takes 7-2 or better');
  assert.ok(t.rows.p999.w + t.rows.p999.l + t.rows.p999.d >= 9, 'a kept player plays every Day 1 round');
  const standings = swissStandings(t);
  assert.ok(standings.slice(0, day2.length).every(r => r.day2));
  assert.deepEqual(swissCut(t), standings.slice(0, 8).map(r => r.id));
  for (let i = 1; i < standings.length; i++) {
    const [x, y] = [standings[i - 1], standings[i]];
    if (x.day2 === y.day2) assert.ok(x.mp > y.mp || (x.mp === y.mp && x.owp >= y.owp), 'sorted by points, then OWP');
  }
  // Same seed, same event.
  const again = createSwiss({id: 'reg', players, seed: 11, plan: swissPlan(1000), bestOf: 3, keep: ['p999']});
  for (let ms; (ms = nextRound(again)); ) for (const m of ms) reportSwiss(again, m.id, resolve(m));
  assert.deepEqual(swissStandings(again), standings);
});

test('Swiss tiebreaks use opponents\' win % with a 25% floor, then OOWP; byes count as wins only', () => {
  const t = createSwiss({players: ['a', 'b', 'c'].map((id, i) => ({id, rating: 3 - i})), seed: 1, plan: {rounds: 2, day2: null, cut: 2, drop: null}, bestOf: 1});
  for (let ms; (ms = nextRound(t)); ) for (const m of ms) reportSwiss(t, m.id, {winner: [m.a, m.b].includes('a') ? 'a' : 'b'});
  const s = Object.fromEntries(swissStandings(t).map(r => [r.id, r]));
  assert.equal(s.a.w + s.b.w + s.c.w, 4, 'two matches and two byes');
  assert.deepEqual(Object.values(s).map(r => r.byes).sort(), [0, 1, 1], 'nobody gets a second bye');
  for (const r of Object.values(s)) {
    const played = r.w + r.l + r.d - r.byes;
    assert.equal(r.mwp, Math.max(0.25, (r.mp - 3 * r.byes) / (3 * played)));
  }
  const owp = id => t.rows[id].opponents.reduce((n, o) => n + s[o].mwp, 0) / t.rows[id].opponents.length;
  for (const id of ['a', 'b', 'c']) assert.equal(s[id].owp, owp(id));
  for (const id of ['a', 'b', 'c']) assert.equal(s[id].oowp, t.rows[id].opponents.reduce((n, o) => n + s[o].owp, 0) / t.rows[id].opponents.length);
  assert.ok(Object.values(s).some(r => r.mwp === 0.25), 'a player with no wins is floored at 25%');
});

test('bracket seeding keeps the top seeds apart, and single elimination places 1, 2, 3-4, 5-8', () => {
  assert.deepEqual(bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual(bracketOrder(4), [1, 4, 2, 3]);
  assert.throws(() => bracketOrder(6));
  const seeds = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];
  const b = createBracket({seeds, kind: 'single', bestOf: 3});
  const first = pendingMatches(b).map(m => [m.a, m.b]);
  assert.deepEqual(first, [['s1', 's8'], ['s4', 's5'], ['s2', 's7'], ['s3', 's6']]);
  for (let ms; (ms = pendingMatches(b)).length; ) for (const m of ms) reportBracket(b, m.id, m.a === 's6' || m.b === 's6' ? {winner: 's6'} : higherSeedWins(seeds)(m));
  assert.equal(b.matches.length, 7);
  assert.equal(b.champion, 's6');
  assert.deepEqual(bracketPlacements(b).map(r => [r.id, ...r.band]),
    [['s6', 1, 1], ['s1', 2, 2], ['s2', 3, 4], ['s4', 3, 4], ['s5', 5, 8], ['s7', 5, 8], ['s8', 5, 8], ['s3', 5, 8]].sort((x, y) => x[1] - y[1] || seeds.indexOf(x[0]) - seeds.indexOf(y[0])));
  // A drawn knockout match advances the higher seed.
  const d = createBracket({seeds: ['x', 'y'], kind: 'single', bestOf: 1});
  reportBracket(d, pendingMatches(d)[0].id, {winner: null});
  pendingMatches(d);
  assert.equal(d.champion, 'x');
});

test('64-player double elimination: 126 matches, a reset when the losers side wins the final, Bo3 once 8 remain', () => {
  const seeds = Array.from({length: 64}, (_, i) => 's' + (i + 1));
  for (const [label, finalWinner] of [['no reset', 'winners'], ['reset', 'losers']]) {
    const b = createBracket({seeds, kind: 'double', bestOf: 1, bestOfFrom: {remaining: 8, bestOf: 3}, seed: 3});
    const r = rng(label === 'reset' ? 2 : 1);
    const losses = new Map(), firstDrop = [];
    let waves = 0;
    for (let ms; (ms = pendingMatches(b)).length; ) {
      waves++;
      for (const m of ms) {
        if (m.round === 2 && m.bracket === 'L') firstDrop.push(m);
        let winner = r() < 0.5 ? m.a : m.b;
        if (m.bracket === 'F' && m.round === 1) winner = finalWinner === 'winners' ? m.a : m.b;
        reportBracket(b, m.id, {winner});
        losses.set(m.loser, (losses.get(m.loser) || 0) + 1);
      }
    }
    const played = b.matches.filter(m => m.result);
    assert.equal(played.length, label === 'reset' ? 127 : 126, label);
    assert.ok(b.complete && b.champion);
    for (const id of seeds) assert.equal(losses.get(id) || 0, id === b.champion ? (label === 'reset' ? 1 : 0) : 2, `${label}: ${id} is out after two losses`);
    // The first drop-in round never pairs a player with the one who just beat them.
    const beat = new Set(b.matches.filter(m => m.bracket === 'W' && m.round === 1).map(m => m.winner + '|' + m.loser));
    for (const m of firstDrop) assert.ok(!beat.has(m.b + '|' + m.a) && !beat.has(m.a + '|' + m.b), 'no rematch in the first drop-in round');
    const bo3 = played.filter(m => m.bestOf === 3);
    assert.deepEqual(bo3.map(m => m.bracket + m.round), ['L7', 'L7', 'L8', 'L8', 'L9', 'L10', 'F1', ...(label === 'reset' ? ['F2'] : [])]);
    const places = bracketPlacements(b);
    assert.equal(places.length, 64);
    assert.deepEqual(places.slice(0, 4).map(p => p.band), [[1, 1], [2, 2], [3, 3], [4, 4]]);
    assert.deepEqual(places.at(-1).band, [49, 64]);
    assert.equal(new Set(places.map(p => p.id)).size, 64);
  }
});

test('the ladder plays one game per active player a session, conserves rating and rewards strength', () => {
  const players = field(640, 4, 600).map(p => ({...p, activity: 0.9}));
  const strength = strengthOf(players);
  const l = createLadder({id: 'jpq', players, seed: 8, sessions: 30, minGames: 10});
  const resolve = quickResolver(strength);
  let games = 0;
  for (let ms; (ms = nextSession(l)); ) {
    const ids = ms.flatMap(m => [m.a, m.b]);
    assert.equal(new Set(ids).size, ids.length);
    for (const m of ms) { reportLadder(l, m.id, resolve(m)); games++; }
  }
  assert.ok(games > 7800 && games < 8700, `about 0.9 x 640 x 30 / 2 games: ${games}`);
  const rows = Object.values(l.rows);
  assert.ok(Math.abs(rows.reduce((s, p) => s + p.rating, 0) - 640 * 1000) < 1e-6, 'Elo is zero-sum');
  assert.ok(rows.every(p => p.games <= 30));
  const q = ladderQualifiers(l, 128);
  assert.equal(q.length, 128);
  assert.ok(q.every(id => l.rows[id].games >= 10));
  const meanStrength = ids => ids.reduce((s, id) => s + strength(id), 0) / ids.length;
  assert.ok(meanStrength(q) > meanStrength(players.map(p => p.id)) + 100, 'qualifiers are stronger than the field');
  assert.equal(ladderStandings(l).length, 640);
});

test('whole events place everyone once: a Regional, a Local and the Japan Championships', () => {
  for (const [kind, n] of [['regional', 1000], ['local', 100], ['japanChampionship', 128], ['japanQualifier', 64]]) {
    const players = field(n, n);
    const t = createTournament({id: kind, seed: 21, players, format: eventFormat(DEFAULT_CIRCUIT, kind, n)});
    const places = runTournament(t, quickResolver(strengthOf(players)));
    assert.equal(places.length, n, kind);
    assert.deepEqual(places.map(p => p.place), Array.from({length: n}, (_, i) => i + 1), kind);
    assert.equal(new Set(places.map(p => p.id)).size, n, kind);
    assert.equal(nextMatches(t), null);
    if (t.bracket) assert.equal(places[0].id, t.bracket.champion);
  }
  const jc = createTournament({id: 'jc', seed: 5, players: field(128, 9), format: eventFormat(DEFAULT_CIRCUIT, 'japanChampionship', 128)});
  runTournament(jc, quickResolver(strengthOf(field(128, 9))));
  assert.equal(jc.swiss.round, 7);
  assert.ok(jc.bracket.matches.filter(m => m.result && m.bracket !== 'F').every(m => m.bestOf === 1 || m.bracket === 'L'));
});
