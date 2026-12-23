import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_CIRCUIT as C, regulationAt, validateCircuit} from '../src/circuit/config.mjs';
import {generateWorld, addHuman, advanceWorld, worldSummary, displayName, HUMAN_ID} from '../src/circuit/world.mjs';
import {createSeason, openEvent, closeEvent, entryStatus, register, humanEnters, teamEdges, eventResolver, playerStrengths} from '../src/circuit/season.mjs';
import {createTournament, runTournament} from '../src/circuit/tournament.mjs';
import {loadTeamRatings, loadCircuitTeams} from '../src/circuit/teams.mjs';
import {CircuitController} from '../src/circuit/controller.mjs';
import {checkCareer, newCircuitCareer, matchLabel} from '../src/circuit/career.mjs';
import {readReplays} from '../src/circuit/replays.mjs';
import {initLibrary, libraryAction} from '../src/teams/library.mjs';

const ratings = loadTeamRatings();
// Titles and species are all the picker needs; the fake battle never reads a team.
const titles = loadCircuitTeams().map(t => ({title: t.title, sets: t.sets, text: 'team ' + t.title}));
const canon = x => Array.isArray(x) ? x.map(canon)
  : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x;
const same = (x, y) => JSON.stringify(canon(x)) === JSON.stringify(canon(y));
const withoutHuman = w => ({...w, players: w.players.filter(p => !p.human)});

// A stand-in for the battle engine: p1 wins odd seeds, p2 even ones. A manual
// player is asked once per game and wins unless they forfeit.
const fakeBattle = async ({a, b, seed, manualId, onChoice}) => {
  if (manualId) {
    const choice = await onChoice({turn: 1, actions: [{id: 'move 1'}, {id: 'move 2'}], canForfeit: true});
    const other = manualId === a.id ? b.id : a.id;
    return choice === '__forfeit__' ? {winner: other, turns: 1, log: ['|forfeit'], forfeit: true} : {winner: manualId, turns: 2, log: ['|win']};
  }
  const winner = seed % 2 ? a.id : b.id;
  return {winner, turns: 3, log: ['|start', `|win|${winner}`]};
};

function controller(extra = {}) {
  return new CircuitController({battle: fakeBattle, loadTeams: () => titles, ratings, startingTeam: () => 'starting team',
    saveEveryMs: 0, ...extra});
}

// Advances to the human's next event or the season's end, through the stops
// where a new regulation begins.
const advance = async ctrl => {
  do { ctrl.action('advance'); await ctrl.idle(); } while (!ctrl.error && !ctrl.state.active && !ctrl.state.season.complete);
};

const calendarOf = ctrl => ctrl.view().career.calendar;
const first = (ctrl, region, kind) => calendarOf(ctrl).find(e => e.region === region && e.kind === kind);

test('the human joins the world without changing anyone else', () => {
  const plain = generateWorld(C, {seed: 11});
  const world = generateWorld(C, {seed: 11});
  const me = addHuman(world, C, {name: '  Long  ', residence: 'JP'});
  assert.equal(me.id, HUMAN_ID);
  assert.equal(displayName(me), 'Long');
  assert.equal(me.nationality, 'JP');
  assert.ok(Object.values(me.battling).every(v => v === 12));
  assert.throws(() => addHuman(world, C, {name: 'Again', residence: 'NA'}), /already has a human/);
  assert.throws(() => addHuman(generateWorld(C, {seed: 1}), C, {name: 'X', residence: 'XX'}), /Unknown residence/);
  assert.deepEqual(worldSummary(world, C), worldSummary(plain, C));
  // Between seasons the human stays as they are and everyone else changes
  // exactly as in a world without them.
  advanceWorld(plain, C);
  advanceWorld(world, C);
  assert.ok(same(withoutHuman(world), plain));
  assert.equal(world.players.filter(p => p.human).length, 1);
  assert.equal(world.players.find(p => p.human).tier, 'human');
  // Their team edge is 0 and the rest of the pool keeps its edges.
  const edges = teamEdges(world, C), plainEdges = teamEdges(plain, C);
  assert.equal(edges.get(HUMAN_ID), 0);
  for (const p of plain.players.slice(0, 200)) assert.equal(edges.get(p.id), plainEdges.get(p.id));
});

test('registration follows the circuit rules', () => {
  const world = generateWorld(C, {seed: 12});
  addHuman(world, C, {name: 'Long', residence: 'NA'});
  const s = createSeason(world, C, {seed: 1});
  const find = (region, kind, n = 1) => s.calendar.filter(e => e.region === region && e.kind === kind)[n - 1];
  const status = ev => entryStatus(s, world, C, HUMAN_ID, ev);
  assert.equal(status(find('NA', 'local')).state, 'open');
  assert.equal(status(find('EU', 'local')).reason, 'home-only');
  assert.equal(status(find('JP', 'japanQualifier')).reason, 'region-locked');
  assert.equal(status(find('JP', 'japanChampionship')).reason, 'region-locked');
  assert.throws(() => register(s, world, C, HUMAN_ID, find('EU', 'local').id), /residents of the region only/);
  assert.throws(() => register(s, world, C, 'w1', find('NA', 'local').id), /Only the human/);
  // Travel cap: three foreign Regionals or Internationals.
  for (let n = 1; n <= 3; n++) register(s, world, C, HUMAN_ID, find('EU', 'regional', n).id);
  assert.equal(status(find('EU', 'regional', 4)).reason, 'travel-cap');
  assert.equal(status(find('LA', 'international')).reason, 'travel-cap');
  assert.equal(status(find('NA', 'regional')).state, 'open', 'home events do not count');
  register(s, world, C, HUMAN_ID, find('EU', 'regional', 3).id, false);
  assert.equal(status(find('EU', 'regional', 4)).state, 'open');
  // One event a weekend.
  const eu = find('EU', 'regional', 1);
  const clash = s.calendar.find(e => e.region === 'NA' && e.kind === 'local' && e.week === eu.week);
  assert.ok(clash, 'an NA Local shares the weekend of the first EU Regional');
  assert.equal(status(clash).reason, 'weekend');
  // Worlds by qualification; declining is allowed.
  const worlds = s.calendar.at(-1);
  assert.equal(register(s, world, C, HUMAN_ID, worlds.id, false).registered, false);
  assert.equal(register(s, world, C, HUMAN_ID, worlds.id, true).registered, true);
  assert.equal(humanEnters(s, world, C, HUMAN_ID, worlds), false, 'not qualified yet');
  // A Japan resident may travel but not enter other regions' Locals.
  const jw = generateWorld(C, {seed: 12});
  addHuman(jw, C, {name: 'Aki', residence: 'JP'});
  const js = createSeason(jw, C, {seed: 1});
  assert.equal(entryStatus(js, jw, C, HUMAN_ID, js.calendar.find(e => e.kind === 'japanQualifier')).state, 'open');
  assert.equal(entryStatus(js, jw, C, HUMAN_ID, js.calendar.find(e => e.kind === 'japanChampionship')).state, 'qualification');
  assert.equal(entryStatus(js, jw, C, HUMAN_ID, js.calendar.find(e => e.region === 'NA' && e.kind === 'regional')).state, 'open');
  assert.equal(entryStatus(js, jw, C, HUMAN_ID, js.calendar.find(e => e.region === 'NA' && e.kind === 'local')).reason, 'home-only');
});

test('the human enters only what they registered for, and nobody else changes', () => {
  const plain = generateWorld(C, {seed: 13});
  const world = generateWorld(C, {seed: 13});
  addHuman(world, C, {name: 'Long', residence: 'EU'});
  const a = createSeason(plain, C, {seed: 2}), b = createSeason(world, C, {seed: 2});
  const regional = b.calendar.find(e => e.region === 'EU' && e.kind === 'regional');
  register(b, world, C, HUMAN_ID, regional.id);
  const strengthA = playerStrengths(plain, C), strengthB = playerStrengths(world, C);
  for (let i = 0; i < 12; i++) {
    const x = openEvent(a, plain, C), y = openEvent(b, world, C);
    assert.equal(x.id, y.id);
    const mine = y.players.includes(HUMAN_ID);
    assert.equal(mine, y.id === regional.id);
    assert.deepEqual([...y.players].filter(id => id !== HUMAN_ID).sort(), [...x.players].sort());
    if (!mine) assert.deepEqual(y.players, x.players);
    for (const [s, ev, w, st] of [[a, x, plain, strengthA], [b, y, world, strengthB]]) {
      const t = createTournament({id: ev.id, seed: ev.seed, players: ev.players.map(id => ({id})), format: ev.format});
      runTournament(t, eventResolver(st, ev, C));
      closeEvent(s, C, t);
    }
  }
  assert.ok(b.results[regional.index].field === a.results[regional.index].field + 1);
});

test('a career: register, advance, play manual and auto, results, replays, next season', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'circuit-career-'));
  try {
    const saves = [];
    const ctrl = controller({replayDir: dir, save: s => saves.push(s)});
    assert.throws(() => ctrl.action('advance'), /Start a career first/);
    ctrl.action('new', {name: 'Long', residence: 'NA', seed: 7});
    checkCareer(saves.at(-1));
    const local = first(ctrl, 'NA', 'local'), regional = first(ctrl, 'NA', 'regional');
    ctrl.action('register', {event: local.id});
    ctrl.action('register', {event: regional.id});
    assert.equal(calendarOf(ctrl).find(e => e.id === local.id).entry.registered, true);

    ctrl.action('advance');
    assert.throws(() => ctrl.action('register', {event: regional.id}), /Simulation is running/);
    await ctrl.idle();
    assert.equal(ctrl.error, '');
    let view = ctrl.view().career;
    assert.equal(view.active.event.id, local.id);
    assert.equal(ctrl.state.season.open.length, 1, 'nothing else is open during the human\'s event');
    assert.throws(() => ctrl.action('advance'), /Play your event first/);
    assert.throws(() => ctrl.action('library-register', {id: ctrl.state.teamLibrary.activeId}), /locked/);

    // Round 1 by hand: win both games. Each game ends on its final board
    // until the human continues.
    const ends = [];
    const answer = async onBattle => {
      while (ctrl.busy) {
        await new Promise(r => setTimeout(r, 2));
        const b = ctrl.view().battle;
        if (b?.ended) { ends.push(b.result); ctrl.action('choice', {token: b.token, choice: 'continue'}); }
        else if (b) onBattle(b);
      }
      await ctrl.idle();
    };
    ctrl.action('round', {manual: true});
    let asked = 0;
    await answer(b => {
      assert.equal(b.event, local.name);
      assert.equal(b.label, 'Round 1');
      assert.match(b.match, new RegExp(`Round 1 · game ${asked + 1} \\(${asked}–0\\)`));
      asked++;
      // In-game reports: the battle's recipe and the choices so far.
      const rep = ctrl.battleReport({note: 'Odd target', category: 'bug'});
      assert.equal(rep.kind, 'live');assert.equal(rep.category, 'bug');assert.equal(rep.recipe.manualId, HUMAN_ID);
      assert.ok(Number.isInteger(rep.recipe.seed));assert.equal(rep.choices.length, 0);assert.equal(rep.context.label, 'Round 1');assert.equal(rep.context.game, asked);
      assert.equal(b.canReport, true);
      assert.throws(() => ctrl.action('choice', {token: b.token, choice: 'move 9'}), /not available/);
      ctrl.action('choice', {token: b.token, choice: 'move 1'});
    });
    assert.equal(ctrl.error, '');
    assert.equal(asked, 2);
    assert.deepEqual(ends.map(e => [e.winner, e.matchOver]), [['you', false], ['you', true]]);
    const [m1] = ctrl.state.matches;
    assert.equal(m1.winner, HUMAN_ID);
    assert.deepEqual(m1.games, [HUMAN_ID, HUMAN_ID]);
    view = ctrl.view().career;
    assert.equal(view.active.me.w, 1);
    assert.equal(view.active.round, 1);
    // Round 2: forfeiting concedes the match.
    ctrl.action('round', {manual: true});
    asked = 0;
    await answer(b => { asked++; ctrl.action('forfeit', {token: b.token}); });
    const m2 = ctrl.state.matches[1];
    assert.equal(asked, 1);
    assert.deepEqual(m2.games, [m2.opponent, m2.opponent]);
    assert.equal(ctrl.view().career.active.me.l, 1);
    // A wave's replays are written as a part until the event closes.
    assert.ok(readdirSync(join(dir, ctrl.state.id, '2027')).some(f => f.startsWith(local.id + '.w1')));

    ctrl.action('event');
    await ctrl.idle();
    assert.equal(ctrl.error, '');
    assert.equal(ctrl.state.active, null);
    const finish = ctrl.state.results[0];
    assert.equal(finish.event, local.id);
    assert.ok(finish.place >= 1 && finish.place <= finish.field);
    const games = readReplays(join(dir, ctrl.state.id, '2027', local.id + '.jsonl.gz'));
    assert.ok(games.some(g => g.match === m1.id && g.game === 0));
    assert.ok(!readdirSync(join(dir, ctrl.state.id, '2027')).some(f => f.includes('.w')), 'parts merged');
    assert.equal(ctrl.replay(local.id, m1.id, 1).winner, HUMAN_ID);
    // The person's choices are kept with their games (not shown in replays),
    // so a report from the replay viewer can play the game again.
    assert.deepEqual(games.find(g => g.match === m1.id && g.game === 0).choices, [{turn: 1, choice: 'move 1'}]);
    assert.equal(ctrl.replay(local.id, m1.id, 0).choices, undefined);
    const fromReplay = ctrl.replayReport({event: local.id, match: m1.id, game: 0, note: 'Why this lead?', turn: 1});
    assert.equal(fromReplay.kind, 'replay');assert.equal(fromReplay.recipe.manualId, HUMAN_ID);assert.equal(fromReplay.choices.length, 1);
    assert.equal(fromReplay.context.game, 1);assert.equal(fromReplay.context.label, 'Round 1');assert.deepEqual(fromReplay.log, ['|win']);
    assert.match(ctrl.replay(local.id, m2.id, 1).log[0], /conceded the match/);
    const listed = ctrl.event(local.id).games;
    assert.ok(listed.length >= 3 && listed.every(g => !g.log && g.names[g.p1] && g.names[g.p2]));
    assert.equal(listed.find(g => g.match === m1.id).label, 'Round 1');
    assert.ok(listed.some(g => /final/i.test(g.label)), 'the top cut is labelled');

    // On to the Regional, played automatically.
    ctrl.action('advance');
    await ctrl.idle();
    assert.equal(ctrl.state.active.event, regional.id);
    assert.ok(ctrl.state.season.results[local.index].field > 0);
    const before = ctrl.state.matches.length;
    ctrl.action('event', {manual: false});
    await ctrl.idle();
    assert.equal(ctrl.error, '');
    const mine = ctrl.state.matches.slice(before);
    assert.ok(mine.length >= 3 && mine.every(m => m.event === regional.id && m.full));
    assert.equal(ctrl.state.results.length, 2);

    // The rest of the season.
    await advance(ctrl);
    assert.equal(ctrl.error, '');
    assert.equal(ctrl.state.season.complete, true);
    assert.equal(ctrl.state.active, null);
    assert.throws(() => ctrl.action('advance'), /season is over/);
    view = ctrl.view().career;
    assert.equal(view.qualification.path, 'leaderboard');
    assert.equal(view.qualification.cp, ctrl.leaderboard('NA').me?.cp ?? 0);
    assert.ok(view.news.some(n => n.includes('wins World Championships')));
    assert.ok(JSON.stringify(ctrl.view()).length < 120000, 'the view stays small');

    ctrl.action('season');
    assert.equal(ctrl.state.season.year, 2028);
    assert.equal(ctrl.state.seasons[0].year, 2027);
    assert.ok(ctrl.state.world.players.some(p => p.id === HUMAN_ID));
    assert.deepEqual(ctrl.state.season.entries, {});
    assert.ok(saves.length > 10);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('a saved career picks up where it stopped, mid-event and mid-advance', async () => {
  // Uninterrupted.
  const plan = ctrl => {
    ctrl.action('new', {name: 'Long', residence: 'EU', seed: 21});
    ctrl.action('register', {event: first(ctrl, 'EU', 'regional').id});
  };
  const a = controller();
  plan(a);
  a.action('advance'); await a.idle();
  a.action('event'); await a.idle();
  a.action('advance'); await a.idle();
  assert.equal(a.error, '');

  // Mid-event: reload after two rounds. The last save is the live state once
  // the controller is idle, so it is copied only when loaded.
  let saved = null, midWave = null;
  const b = controller({save: s => {
    saved = s;
    if (!midWave && s.active?.wave && Object.keys(s.active.results).length >= 2) midWave = JSON.stringify(s);
  }});
  plan(b);
  b.action('advance'); await b.idle();
  b.action('round'); await b.idle();
  b.action('round'); await b.idle();
  const c = controller({load: () => JSON.parse(JSON.stringify(saved)), save: s => { saved = s; }});
  c.action('event'); await c.idle();
  // Mid-advance: keep a save made while events were in flight and play on
  // from it.
  let inFlight = null;
  const d = controller({load: () => JSON.parse(JSON.stringify(saved)), save: s => {
    if (!inFlight && s.season.open.length > 2) inFlight = JSON.stringify(s);
  }});
  d.action('advance'); await d.idle();
  assert.ok(inFlight, 'a save with events in flight');
  const e = controller({load: () => JSON.parse(inFlight)});
  e.action('advance'); await e.idle();
  assert.equal(e.error, '');
  // Mid-wave: some of the round's simulated matches had finished.
  assert.ok(midWave, 'a save in the middle of a round');
  const f = controller({load: () => JSON.parse(midWave)});
  f.action('event'); await f.idle();
  f.action('advance'); await f.idle();
  for (const x of [d, e, f]) {
    assert.ok(same(x.state.season, a.state.season));
    assert.ok(same(x.state.results, a.state.results));
    assert.ok(same(x.state.matches, a.state.matches));
  }
});

test('dropping, quick fidelity and the Japan path', async () => {
  const ctrl = controller({fidelity: 'quick'});
  ctrl.action('new', {name: 'Aki', residence: 'JP', seed: 13});
  const view = ctrl.view().career;
  assert.equal(view.leaderboard, null);
  assert.equal(view.qualification.path, 'japan');
  const naRegional = first(ctrl, 'NA', 'regional');
  ctrl.action('register', {event: naRegional.id});
  ctrl.action('register', {event: first(ctrl, 'JP', 'japanQualifier').id});
  ctrl.action('advance'); await ctrl.idle();
  assert.equal(ctrl.state.active.event, naRegional.id);
  ctrl.action('round'); await ctrl.idle();
  ctrl.action('drop');
  assert.equal(ctrl.state.active.tournament.swiss.rows[HUMAN_ID].dropped, true);
  assert.throws(() => ctrl.action('drop'), /already dropped/);
  ctrl.action('event'); await ctrl.idle();
  const r = ctrl.state.results[0];
  assert.equal(r.record.w + r.record.l + r.record.d, 1, 'one round played before dropping');
  await advance(ctrl);
  assert.equal(ctrl.state.active.tournament.phase, 'ladder');
  assert.equal(matchLabel(ctrl.state.active.tournament, {session: 4}), 'Session 4');
  ctrl.action('event'); await ctrl.idle();
  assert.equal(ctrl.error, '');
  const ladder = ctrl.state.results.at(-1);
  assert.equal(ladder.kind, 'japanQualifier');
  assert.ok(ladder.record.w + ladder.record.l >= 20, 'the human plays every session they are paired');
  const q = ctrl.view().career.qualification;
  assert.equal(q.qualifier, ctrl.state.season.japan.qualifiers.includes(HUMAN_ID));
  ctrl.action('advance'); await ctrl.idle();
  // Qualified for the Japan Championships: it is their next event.
  assert.equal(q.qualifier, true, 'with this seed the stand-in makes the top 128');
  assert.equal(ctrl.state.active?.event, ctrl.state.season.calendar.find(e => e.kind === 'japanChampionship').id);
});

test('team library and save checks for the circuit career', () => {
  const s = newCircuitCareer({name: 'Long', residence: 'LA', seed: 3, team: 'starting team'});
  initLibrary(s);
  assert.equal(s.teamLibrary.entries[0].text, 'starting team');
  const copy = libraryAction(s, 'library-copy', {id: s.teamLibrary.activeId, name: 'Rain'}, () => {});
  libraryAction(s, 'library-save', {id: copy.id, text: 'rain team'}, () => {});
  libraryAction(s, 'library-register', {id: copy.id}, () => {});
  assert.equal(s.human.team, 'rain team');
  assert.throws(() => checkCareer({...s, version: 1}), /incompatible/);
  assert.throws(() => checkCareer({...s, circuit: 99}), /another circuit config/);
  assert.throws(() => new CircuitController({load: () => ({version: 1, mode: 'showdown', trainers: []})}), /incompatible/);
  // A save made before Team Building gets the same ratings on load.
  const old = structuredClone(s);
  for (const p of old.world.players) { delete p.building; delete p.buildAptitude; }
  assert.deepEqual(checkCareer(old).world, s.world);
});

test('regulations change on the real schedule, then stay on the last one', () => {
  const at = (year, weeks) => weeks.map(w => regulationAt(C, year, w));
  assert.deepEqual(at(2027, [0, 9, 10, 21, 22, 33, 34, 50]), ['M-A', 'M-A', 'M-B', 'M-B', 'M-C', 'M-C', 'M-D', 'M-D']);
  assert.deepEqual(at(2028, [0, 50]), ['M-D', 'M-D']);
  assert.equal(regulationAt({}, 2027, 40), 'M-A');
  const bad = changes => () => validateCircuit({...C, regulations: {firstYear: 2027, changes}});
  assert.throws(bad([{from: 1, regulation: 'M-A'}]), /start in week 0/);
  assert.throws(bad([{from: 0, regulation: 'M-Z'}]), /unknown regulation/);
  assert.throws(bad([{from: 0, regulation: 'M-A'}, {from: 0, regulation: 'M-B'}]), /in order/);
});

test('a career stops at each new regulation, and its events use that regulation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'circuit-regulations-'));
  try {
    const formats = new Map(), loaded = [], validated = [];
    // Pools of different sizes, so a record read with the wrong pool shows.
    const pools = {};
    const ctrl = controller({replayDir: dir, validate: (text, format) => validated.push(format),
      loadTeams: f => { loaded.push(f); return (pools[f] = titles.slice(0, 1000 + loaded.length)); },
      battle: async opts => { formats.set(opts.formatId, (formats.get(opts.formatId) || 0) + 1); return fakeBattle(opts); }});
    ctrl.action('new', {name: 'Long', residence: 'NA', seed: 7});
    const s = ctrl.state;
    assert.equal(s.formatId, 'gen9championsvgc2026regma');
    assert.deepEqual(ctrl.view().career.regulation, {current: 'M-A', next: {regulation: 'M-B', date: s.season.calendar.find(e => e.week === 10).date}, change: null});
    const international = first(ctrl, 'EU', 'international');
    assert.equal(international.regulation, 'M-C');
    ctrl.action('register', {event: international.id});

    ctrl.action('advance'); await ctrl.idle();
    assert.equal(ctrl.error, '');
    assert.equal(s.active, null);
    assert.equal(s.season.open.length, 0);
    assert.equal(s.season.calendar[s.season.next].week, 10);
    let {regulation, library} = ctrl.view().career;
    assert.equal(regulation.current, 'M-B');
    assert.deepEqual([regulation.change.from, regulation.change.to, regulation.change.updated], ['M-A', 'M-B', false]);
    assert.ok(regulation.change.added.includes('Metagross') && !regulation.change.added.includes('Garchomp'));
    assert.deepEqual([...formats.keys()], ['gen9championsvgc2026regma']);
    // Registering a team brings it over to the new regulation.
    ctrl.action('library-register', {id: library.activeId});
    assert.equal(validated.at(-1), 'gen9championsvgc2026regmb');
    ({regulation} = ctrl.view().career);
    assert.equal(regulation.change.updated, true);

    ctrl.action('advance'); await ctrl.idle();
    assert.equal(s.formatId, 'gen9championsvgc2026regmc');
    ctrl.action('advance'); await ctrl.idle();
    assert.equal(s.active.event, international.id);
    assert.equal(s.regulationChange, null);
    assert.equal(validated.at(-1), 'gen9championsvgc2026regmc');
    formats.clear();
    ctrl.action('round'); await ctrl.idle();
    assert.deepEqual([...formats.keys()], ['gen9championsvgc2026regmc']);
    ctrl.action('event'); await ctrl.idle();
    await advance(ctrl);
    assert.equal(ctrl.error, '');
    assert.equal(s.season.complete, true);
    assert.equal(s.formatId, 'gen9championsvgc2026regmd');
    assert.deepEqual(loaded.sort(), Object.keys(pools).sort(), 'each pool is loaded once');
    assert.equal(loaded.length, 4);
    // Closed events are read with their own regulation's pool.
    for (const [id, regulation] of [['2027-NA-regional-1', 'M-A'], [international.id, 'M-C'], ['2027-worlds', 'M-D']]) {
      assert.equal(ctrl.event(id).event.regulation, regulation);
      const usage = ctrl.usage(id);
      assert.ok(usage.teams >= usage.field - 1 && usage.unknown <= 1, id);
      assert.ok(ctrl.finalStandings(id).rows.every(r => r.id === HUMAN_ID || r.species?.length === 6), id);
    }
    const game = ctrl.event(international.id).games[0];
    assert.equal(ctrl.replayReport({event: international.id, match: game.match, game: game.game}).recipe.formatId, 'gen9championsvgc2026regmc');
    // Later seasons stay in M-D, without another stop.
    ctrl.action('season');
    assert.deepEqual(ctrl.view().career.regulation, {current: 'M-D', next: null, change: null});
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('a career saved before regulations changed joins the schedule where it stands', async () => {
  const old = controller();
  old.action('new', {name: 'Long', residence: 'NA', seed: 7});
  const local = first(old, 'NA', 'local');
  old.action('register', {event: local.id});
  old.action('advance'); await old.idle();
  const state = JSON.parse(JSON.stringify(old.state));
  for (const e of [...state.season.calendar, ...state.season.open]) delete e.regulation;
  const ctrl = controller({load: () => state});
  const {calendar, regulation, active} = ctrl.view().career;
  assert.equal(active.event.regulation, 'M-A');
  assert.equal(calendar[0].regulation, 'M-A');
  assert.equal(calendar.at(-1).regulation, 'M-D');
  assert.equal(regulation.next.regulation, 'M-B');
});
