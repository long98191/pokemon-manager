import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_CIRCUIT as C, regulationAt, validateCircuit} from '../src/circuit/config.mjs';
import {HUMAN_ID} from '../src/circuit/world.mjs';
import {loadCircuitTeams} from '../src/circuit/teams.mjs';
import {addDays} from '../src/circuit/timeline.mjs';
import {fakeBattle, controller, advance, step, first} from './helpers/circuit-career.mjs';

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
    // The pools have different sizes, so a record read with the wrong one shows.
    const pools = {};
    const ctrl = controller({replayDir: dir, validate: (text, format) => validated.push(format),
      loadTeams: f => { loaded.push(f); return (pools[f] = loadCircuitTeams(f)); },
      battle: async opts => { formats.set(opts.formatId, (formats.get(opts.formatId) || 0) + 1); return fakeBattle(opts); }});
    ctrl.action('new', {name: 'Long', residence: 'NA', seed: 7});
    const s = ctrl.state;
    assert.equal(s.formatId, 'gen9championsvgc2026regma');
    assert.deepEqual(ctrl.view().career.regulation, {current: 'M-A', next: {regulation: 'M-B', date: addDays(s.season.calendar.find(e => e.week === 10).date, -5)}, change: null});
    const international = first(ctrl, 'EU', 'international');
    assert.equal(international.regulation, 'M-C');
    ctrl.action('register', {event: international.id});
    // Presses Advance until a regulation begins.
    const toChange = async () => { do await step(ctrl); while (!ctrl.error && !s.regulationChange); };

    await toChange();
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

    await toChange();
    assert.equal(s.formatId, 'gen9championsvgc2026regmc');
    await advance(ctrl);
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
  await advance(old);
  const state = JSON.parse(JSON.stringify(old.state));
  for (const e of [...state.season.calendar, ...state.season.open]) delete e.regulation;
  const ctrl = controller({load: () => state});
  const {calendar, regulation, active} = ctrl.view().career;
  assert.equal(active.event.regulation, 'M-A');
  assert.equal(calendar[0].regulation, 'M-A');
  assert.equal(calendar.at(-1).regulation, 'M-D');
  assert.equal(regulation.next.regulation, 'M-B');
});
