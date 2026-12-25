import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_CIRCUIT as C, eventFormatId} from '../src/circuit/config.mjs';
import {generateWorld, teamBuildingLevel} from '../src/circuit/world.mjs';
import {createSeason, openEvent, closeEvent, runSeason, teamEdges, eventTeamQuality, pickTeamQuality, teamTieBreak} from '../src/circuit/season.mjs';
import {createTournament, runTournament} from '../src/circuit/tournament.mjs';
import {eventFormat} from '../src/circuit/formats.mjs';
import {checkResult, quickMatch} from '../src/circuit/match.mjs';
import {attributeStrength, STRENGTH_MODEL} from '../src/circuit/strength.mjs';
import {teamPicker, loadTeamRatings, loadCircuitTeams, teamRating} from '../src/circuit/teams.mjs';
import {playTournament, simulationRule, simulateMatch, circuitEngine, playSeason} from '../src/circuit/simulate.mjs';
import {replayArchive, readReplays} from '../src/circuit/replays.mjs';
import {hash} from '../src/util.mjs';
import {REGULATIONS, regulationFormat} from '../src/teams/formats.mjs';

const world = generateWorld(C, {seed: 3});
const ratings = loadTeamRatings();
// Titles and species are all the picker needs; real battles need the team text.
const titles = loadCircuitTeams().map(t => ({title: t.title, sets: t.sets, text: 'team ' + t.title}));
const canon = x => Array.isArray(x) ? x.map(canon)
  : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x;

// A stand-in for the battle engine: p1 wins odd seeds, p2 even ones.
const fakeBattle = calls => async opts => {
  calls?.push(opts);
  const winner = opts.seed % 2 ? opts.a.id : opts.b.id;
  return {winner, turns: 3, log: ['|start', `|win|${winner}`], forfeit: false};
};

test('teamPicker hands out the team whose rating is nearest the target', () => {
  const team = (title, ...species) => ({title, sets: species.map(s => ({species: s}))});
  const fake = {center: 10, species: {garchomp: {elo: 30}, incineroar: {elo: -10}, vivillon: {elo: 15}}, pool: {posteriorSd: 30}};
  const teams = [team('E', 'Incineroar'), team('B', 'Garchomp', 'Incineroar'), team('C', 'Vivillon-Fancy'), team('D', 'Mr. Rime'), team('A', 'Incineroar')];
  // A team is the sum of its species, cosmetic formes as their base species;
  // a species without a rating counts 0, and the center is the pool's mean.
  assert.deepEqual(teams.map(t => teamRating(t, fake)), [-20, 10, 5, -10, -20]);
  const pick = teamPicker(teams, {ratings: fake, teamSd: 50});
  assert.deepEqual(pick.teams.map(t => t.title), ['A', 'E', 'D', 'C', 'B']);
  // Targets aim at a rating spread that leaves true quality at teamSd.
  assert.equal(pick.ratingSd, 40);
  assert.equal(pick(-1000).title, 'A');
  assert.equal(pick(-1000, 0.99).title, 'E', 'teams with the same rating share picks');
  assert.equal(pick(-14).title, 'D');
  assert.equal(pick(0).title, 'C');
  assert.equal(pick(1000).title, 'B');
  assert.throws(() => teamPicker([], {ratings: fake}), /No teams/);
});

test('teams from pastes count extra among teams of the same quality only', () => {
  const team = (title, species, paste) => ({title, sets: [{species}], ...(paste && {paste})});
  const fake = {center: 0, species: {garchomp: {elo: 30}, incineroar: {elo: -10}, kingambit: {elo: 32}}, pool: {posteriorSd: 30}};
  const teams = [team('A', 'Garchomp'), team('B', 'Garchomp', 'id'), team('C', 'Incineroar'), team('D', 'Kingambit')];
  const shareOf = (title, options, target, lean) => {
    const pick = teamPicker(teams, {ratings: fake, teamSd: 50, ...options});
    let n = 0;
    for (let i = 0; i < 1000; i++) if (pick(target, (i + 0.5) / 1000, lean).title === title) n++;
    return n / 1000;
  };
  assert.equal(shareOf('B', {}, 30), 0.5);
  assert.equal(shareOf('B', {pasteWeight: 1.5}, 30), 0.6);
  assert.equal(shareOf('B', {pasteWeight: 1.5}, -10), 0, 'a target elsewhere is not pulled to a pasted team');
  // With copying: 1.5 of 3.5 among the three teams within the window.
  assert.ok(Math.abs(shareOf('B', {pasteWeight: 1.5}, 30, {window: 5, weight: () => 1}) - 1.5 / 3.5) < 0.002);
  assert.throws(() => teamPicker(teams, {ratings: fake, pasteWeight: 0}), /positive/);
  // Teams from a real event's team lists count eventWeight times, a paste among them too.
  const withEvent = [...teams, {title: 'E', sets: [{species: 'Garchomp'}], event: 'lv'}];
  const eventShare = (title, options) => {
    const pick = teamPicker(withEvent, {ratings: fake, teamSd: 50, ...options});
    let n = 0;
    for (let i = 0; i < 1000; i++) if (pick(30, (i + 0.5) / 1000).title === title) n++;
    return n / 1000;
  };
  assert.equal(eventShare('E', {pasteWeight: 1.5, eventWeight: 5}), 0.667);
  assert.equal(eventShare('B', {pasteWeight: 1.5, eventWeight: 5}), 0.2);
  assert.ok(Math.abs(eventShare('E', {}) - 1 / 3) < 0.002);
  assert.throws(() => teamPicker(teams, {ratings: fake, eventWeight: 0}), /positive/);
});

test('pool ratings cover the pool; pickTeamQuality is quick resolve\'s team quality when ratings are exact', () => {
  assert.equal(ratings.pool.teams, titles.length, 'rate the pool again after rebuilding it');
  assert.ok(ratings.pool.posteriorSd > 0 && ratings.pool.posteriorSd < STRENGTH_MODEL.teamSd);
  const s = createSeason(world, C, {seed: 5});
  const ev = openEvent(s, world, C);
  const edges = teamEdges(world, C), sd = STRENGTH_MODEL.teamSd;
  for (const id of ev.players.slice(0, 50)) assert.ok(Math.abs(pickTeamQuality(edges, ev, id, C, sd) - eventTeamQuality(edges, ev, id, C)) < 1e-9);
  // Without a Team Building link, picks follow only the event's draw, scaled to the rating spread.
  const none = {...C, quickResolve: {...C.quickResolve, teamBuildingCorrelation: 0}};
  const noEdges = teamEdges(world, none);
  for (const id of ev.players.slice(0, 50)) assert.ok(Math.abs(pickTeamQuality(noEdges, ev, id, none, 40) * sd / 40 - eventTeamQuality(noEdges, ev, id, none)) < 1e-9);
});

for (const regulation of REGULATIONS) test(`better builders bring better teams in ${regulation}: true quality has quick resolve\'s spread and Team Building link`, () => {
  const formatId = regulationFormat(regulation), ratings = loadTeamRatings(formatId), teams = loadCircuitTeams(formatId);
  assert.equal(ratings.format ?? regulationFormat('M-A'), formatId);
  assert.equal(ratings.pool.teams, teams.length, 'rate the pool again after rebuilding it');
  const edges = teamEdges(world, C), pick = teamPicker(teams, {ratings, pasteWeight: C.teamPool.pasteWeight, eventWeight: C.teamPool.eventWeight});
  const mean = xs => xs.reduce((a, b) => a + b) / xs.length;
  const cov = (xs, ys) => { const mx = mean(xs), my = mean(ys); return mean(xs.map((x, i) => (x - mx) * (ys[i] - my))); };
  const skill = [], rated = [], used = new Set(), counts = new Map();
  // Every player of the world, over a few events.
  for (const seed of [11, 12, 13]) for (const p of world.players) {
    const t = pick(pickTeamQuality(edges, {seed}, p.id, C, pick.ratingSd), teamTieBreak({seed}, p.id));
    skill.push(teamBuildingLevel(p, C));
    rated.push(teamRating(t, ratings));
    used.add(t.title);
    counts.set(t.title, (counts.get(t.title) || 0) + 1);
  }
  // A team's true quality is its rating plus an error of the posterior SD.
  const sdTrue = Math.sqrt(cov(rated, rated) + ratings.pool.posteriorSd ** 2);
  const link = cov(skill, rated) / Math.sqrt(cov(skill, skill)) / sdTrue;
  const r = C.quickResolve.teamBuildingCorrelation, sd = STRENGTH_MODEL.teamSd;
  // M-D's pool teams are closer in strength (true SD 44 Elo against 63 in M-B),
  // so its picks run out of very good and very bad teams.
  assert.ok(Math.abs(sdTrue - sd) < (regulation === 'M-D' ? 0.15 : 0.1) * sd, `true quality SD ${sdTrue.toFixed(1)} against ${sd}`);
  assert.ok(Math.abs(link - r) < 0.05, `true-quality Team Building link ${link.toFixed(3)} against ${r}`);
  // The best and worst players share the pool's ends rather than one team.
  assert.ok(Math.max(...counts.values()) < 0.01 * rated.length, 'no team is brought by 1% of players');
  assert.ok(used.size > 1000, `${used.size} different teams`);
  // The engine picks the same way, and a player keeps one team for the event.
  const engine = circuitEngine({world, config: C, teams: loadCircuitTeams, battle: fakeBattle()});
  const ev = {id: 'e', seed: 11, regulation, players: world.players.slice(0, 9).map(p => p.id)};
  const id = ev.players[0];
  assert.equal(engine.teamOf(ev, id).title, pick(pickTeamQuality(edges, ev, id, C, pick.ratingSd), teamTieBreak(ev, id)).title);
  assert.equal(engine.teamOf(ev, id), engine.teamOf(ev, id));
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
    const engine = circuitEngine({world: w, config: small, teams: loadCircuitTeams, battle: fakeBattle(calls), onGame: g => archive.add(g)});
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

for (const week of [0, 40]) test(`a real circuit match in ${week ? 'M-D' : 'M-A'}: pool teams, battler profiles, best-of-1`, async () => {
  const {showdownBattle} = await import('../src/showdown.mjs');
  const engine = circuitEngine({world, config: C, teams: loadCircuitTeams, battle: showdownBattle, fidelity: 'full'});
  const s = createSeason(world, C, {seed: 2});
  s.next = s.calendar.findIndex(e => e.week >= week);
  const ev = openEvent(s, world, C);
  const [a, b] = ev.players;
  assert.ok(engine.teamOf(ev, a).text.includes('Ability:'));
  const byId = new Map(world.players.map(p => [p.id, p]));
  const side = id => ({id, name: id, team: engine.teamOf(ev, id).text, battlerProfile: {battling: byId.get(id).battling, personality: byId.get(id).personality}});
  const games = [];
  const result = await simulateMatch({id: 'real', a, b, bestOf: 1, seed: 9}, {battle: showdownBattle, side, formatId: eventFormatId(ev), sheetMode: ev.format.sheets, onGame: g => games.push(g)});
  assert.equal(games.length, 1);
  assert.ok([a, b, null].includes(result.winner) && result.full);
  assert.ok(games[0].log.some(l => l.startsWith('|turn|')) && games[0].turns > 0);
});
