import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_CIRCUIT as C} from '../src/circuit/config.mjs';
import {generateWorld} from '../src/circuit/world.mjs';
import {createSeason, openEvent, closeEvent, runSeason, teamEdges, eventTeamQuality} from '../src/circuit/season.mjs';
import {createTournament, runTournament} from '../src/circuit/tournament.mjs';
import {eventFormat} from '../src/circuit/formats.mjs';
import {checkResult, quickMatch} from '../src/circuit/match.mjs';
import {attributeStrength} from '../src/circuit/strength.mjs';
import {teamPicker, loadTeamRatings, normalCdf} from '../src/circuit/teams.mjs';
import {playTournament, simulationRule, simulateMatch, circuitEngine, playSeason} from '../src/circuit/simulate.mjs';
import {replayArchive, readReplays} from '../src/circuit/replays.mjs';
import {hash} from '../src/util.mjs';

const world = generateWorld(C, {seed: 3});
const ratings = loadTeamRatings();
// Team titles are all the picker needs; real battles need the team text.
const titles = ratings.teams.map(r => ({title: r.title, text: 'team ' + r.title}));
const canon = x => Array.isArray(x) ? x.map(canon)
  : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x;

// A stand-in for the battle engine: p1 wins odd seeds, p2 even ones.
const fakeBattle = calls => async opts => {
  calls?.push(opts);
  const winner = opts.seed % 2 ? opts.a.id : opts.b.id;
  return {winner, turns: 3, log: ['|start', `|win|${winner}`], forfeit: false};
};

test('teamPicker hands out teams by their rating percentile', () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-9 && Math.abs(normalCdf(1.96) - 0.975) < 1e-4 && Math.abs(normalCdf(-1.96) - 0.025) < 1e-4);
  const pick = teamPicker([{title: 'A'}, {title: 'B'}, {title: 'C'}, {title: 'D'}],
    {ratings: {teams: [{title: 'A', elo: -10}, {title: 'B', elo: 30}, {title: 'C', elo: 5}]}, teamSd: 50});
  assert.deepEqual(pick.teams.map(t => t.title), ['A', 'C', 'B'], 'unrated teams are left out');
  assert.equal(pick(-1000).title, 'A');
  assert.equal(pick(0).title, 'C');
  assert.equal(pick(1000).title, 'B');
  assert.throws(() => teamPicker([{title: 'X'}], {ratings: {teams: [{title: 'A', elo: 0}]}}), /None of the rated teams/);
});

test('stronger players bring better-rated teams', () => {
  const s = createSeason(world, C, {seed: 5});
  const ev = openEvent(s, world, C);
  const edges = teamEdges(world, C), pick = teamPicker(titles, {ratings});
  const elo = new Map(ratings.teams.map(r => [r.title, r.elo]));
  const xs = ev.players.map(id => attributeStrength(world.players.find(p => p.id === id).battling));
  const ys = ev.players.map(id => elo.get(pick(eventTeamQuality(edges, ev, id, C)).title));
  const rank = v => { const order = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = []; order.forEach(([, i], k) => { r[i] = k; }); return r; };
  const [rx, ry] = [rank(xs), rank(ys)], n = xs.length, m = (n - 1) / 2;
  const corr = rx.reduce((t, x, i) => t + (x - m) * (ry[i] - m), 0) / Math.sqrt(rx.reduce((t, x) => t + (x - m) ** 2, 0) * ry.reduce((t, y) => t + (y - m) ** 2, 0));
  // The team's quality follows skill at 0.8; the rough team ratings lose a little.
  assert.ok(corr > 0.6, `rank correlation ${corr}`);
  // A player keeps one team for the event.
  assert.equal(pick(eventTeamQuality(edges, ev, ev.players[0], C)), pick(eventTeamQuality(edges, ev, ev.players[0], C)));
});

test('simulationRule: which matches of an event are fully simulated', async () => {
  const players = world.players.slice(0, 300).map(p => p.id);
  const ev = {id: 'test-regional', kind: 'regional', seed: 77, players, format: eventFormat(C, 'regional', players.length)};
  assert.ok(ev.format.swiss.day2, 'a 300-player event has a Day 2');
  const quick = m => quickMatch({a: m.a, b: m.b, bestOf: m.bestOf, seed: m.seed, p: 0.5});
  const run = async options => {
    const t = createTournament({id: ev.id, seed: ev.seed, players: players.map(id => ({id})), format: ev.format});
    const rule = simulationRule(t, ev, options), seen = [];
    await playTournament(t, {resolve: quick, play: async m => ({...quick(m), full: true}),
      full: m => { const f = rule(m); seen.push({f, phase: t.phase, day: t.swiss.phase, m}); return f; }});
    return {t, seen};
  };
  const skipped = await run({rule: 'skipped'});
  assert.equal(skipped.seen.filter(x => x.f).length, 7, 'a skipped event simulates its top 8 cut');
  assert.ok(skipped.seen.every(x => x.f === (x.phase === 'cut')));
  assert.ok(skipped.t.bracket.matches.every(m => m.result.full) && skipped.t.swiss.matches.every(m => !m.result.full));
  const me = players[123], featured = new Set(players.slice(0, 15));
  const entered = await run({rule: 'entered', followed: [me], featured});
  for (const {f, phase, day, m} of entered.seen) {
    const expected = m.a === me || m.b === me || phase === 'cut' || day === 'day2' || featured.has(m.a) || featured.has(m.b);
    assert.equal(f, expected, `${phase} ${day} ${m.id}`);
  }
  assert.ok(entered.seen.some(x => x.f && x.day === 'day1') && entered.seen.some(x => !x.f));
  const local = {...ev, kind: 'local'};
  assert.equal(simulationRule(createTournament({id: 'l', seed: 1, players: players.map(id => ({id})), format: ev.format}), local, {rule: 'skipped'})({}), false);
  assert.throws(() => simulationRule({}, ev, {rule: 'sometimes'}), /Unknown simulation rule/);
});

test('simulateMatch plays a best-of-3 with real games, swapping sides', async () => {
  const calls = [], games = [];
  const side = id => ({id, name: id, team: 'team of ' + id, battlerProfile: {}});
  // p1 always wins, so the sides swapping takes the match to game 3.
  const p1Wins = async opts => { calls.push(opts); return {winner: opts.a.id, turns: 3, log: ['|start', `|win|${opts.a.id}`]}; };
  const m = {id: 'm1', a: 'x', b: 'y', bestOf: 3, seed: 5};
  const result = await simulateMatch(m, {battle: p1Wins, side, sheetMode: 'closed', onGame: g => games.push(g)});
  assert.deepEqual(calls.map(c => c.a.id), ['x', 'y', 'x'], 'players swap sides each game');
  assert.ok(calls.every(c => c.sheetMode === 'closed' && c.formatId && c.b.team === 'team of ' + c.b.id));
  assert.equal(games.length, 3);
  assert.deepEqual(games.map(g => g.game), [0, 1, 2]);
  assert.ok(games.every(g => g.log.length === 2 && g.match === 'm1'));
  assert.deepEqual(result.games, ['x', 'y', 'x']);
  assert.equal(result.winner, 'x');
  assert.equal(result.full, true);
  assert.deepEqual(checkResult(m, result), {winner: 'x', games: ['x', 'y', 'x'], full: true});
  assert.deepEqual(games.map(g => g.seed), [0, 1, 2].map(g => hash(5, 'game', g)), 'each game is seeded from the match');
});

test('a season played several events at a time is the same season', async () => {
  const sequential = runSeason(world, C, {seed: 11});
  const engine = circuitEngine({world, config: C, fidelity: 'quick'});
  // Events finish out of calendar order.
  const late = ev => engine.playEvent(ev).then(t => new Promise(r => setTimeout(() => r(t), (ev.index * 7919) % 13)));
  const pipelined = await playSeason(world, C, {seed: 11, playEvent: late, concurrency: 6});
  assert.equal(JSON.stringify(canon(pipelined)), JSON.stringify(canon(sequential)));
  assert.ok(pipelined.complete && engine.stats.events === sequential.results.filter(r => !r.cancelled).length);
  // The Japan Championships and Worlds wait for every earlier event to close.
  const s = createSeason(world, C, {seed: 11});
  const opened = [];
  for (let ev; (ev = openEvent(s, world, C, {ahead: true})); ) opened.push(ev);
  assert.equal(s.calendar[s.next].kind, 'japanChampionship');
  assert.ok(opened.every(ev => ev.kind !== 'japanChampionship' && ev.kind !== 'worlds'));
  assert.equal(openEvent(s, world, C), opened[0], 'without ahead, the earliest open event');
  assert.throws(() => closeEvent(s, C, {id: 'nope'}), /open event/);
  const last = opened.at(-1);
  const t = createTournament({id: last.id, seed: last.seed, players: last.players.map(id => ({id})), format: last.format});
  runTournament(t, m => quickMatch({a: m.a, b: m.b, bestOf: m.bestOf, seed: m.seed, p: 0.5}));
  closeEvent(s, C, t);
  assert.equal(s.open.length, opened.length - 1);
  assert.equal(openEvent(s, world, C, {ahead: true}), null, 'still waiting on earlier events');
});

test('a hybrid season simulates the top cuts and keeps their replays', async () => {
  const small = structuredClone(C);
  for (const r of Object.values(small.regions)) r.pool = Math.round(r.pool / 25);
  const w = generateWorld(small, {seed: 4});
  const dir = mkdtempSync(join(tmpdir(), 'circuit-replays-'));
  try {
    const archive = replayArchive(dir), calls = [];
    const engine = circuitEngine({world: w, config: small, teams: titles, ratings, battle: fakeBattle(calls), onGame: g => archive.add(g)});
    const written = new Map();
    const season = await playSeason(w, small, {seed: 4, playEvent: engine.playEvent, concurrency: 4,
      onClose: ev => { const f = archive.flush(ev.id); if (f.file) written.set(ev.id, f.games); }});
    assert.ok(season.complete && season.worlds.champion);
    const st = engine.stats;
    assert.ok(st.fullMatches > 0 && st.games >= st.fullMatches && st.errors.length === 0);
    assert.equal(calls.length, st.games);
    const files = readdirSync(dir);
    assert.equal(files.length, written.size);
    assert.ok(files.every(f => !/-local-|japanQualifier/.test(f)), 'Locals and the qualifier are quick-resolved');
    assert.ok(files.some(f => f.includes('worlds')));
    let total = 0;
    for (const f of files) {
      const games = readReplays(join(dir, f));
      total += games.length;
      assert.equal(games.length, written.get(f.replace('.jsonl.gz', '')));
      const order = games.map(g => [g.wave, g.index, g.game]);
      assert.deepEqual(order, [...order].sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]), 'games in play order');
      assert.ok(games.every(g => g.log.length && g.teams[g.p1] && g.teams[g.p2]));
    }
    assert.equal(total, st.games);
    // The results of the hybrid season come from the battles only in top cuts.
    const sameSeeds = runSeason(w, small, {seed: 4});
    assert.equal(sameSeeds.results.length, season.results.length);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('a real circuit match: replica teams, battler profiles, best-of-1', async () => {
  const {loadReplicaTeams} = await import('../src/teams/replica-teams.mjs');
  const {showdownBattle} = await import('../src/showdown.mjs');
  const {teams} = loadReplicaTeams();
  const engine = circuitEngine({world, config: C, teams, battle: showdownBattle, fidelity: 'full'});
  const s = createSeason(world, C, {seed: 2});
  const ev = openEvent(s, world, C);
  const [a, b] = ev.players;
  assert.ok(engine.teamOf(ev, a).text.includes('Ability:'));
  const byId = new Map(world.players.map(p => [p.id, p]));
  const side = id => ({id, name: id, team: engine.teamOf(ev, id).text, battlerProfile: {battling: byId.get(id).battling, personality: byId.get(id).personality}});
  const games = [];
  const result = await simulateMatch({id: 'real', a, b, bestOf: 1, seed: 9}, {battle: showdownBattle, side, sheetMode: ev.format.sheets, onGame: g => games.push(g)});
  assert.equal(games.length, 1);
  assert.ok([a, b, null].includes(result.winner) && result.full);
  assert.ok(games[0].log.some(l => l.startsWith('|turn|')) && games[0].turns > 0);
});
