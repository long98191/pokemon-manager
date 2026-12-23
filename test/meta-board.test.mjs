import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CIRCUIT as C, eventFormatId} from '../src/circuit/config.mjs';
import {generateWorld} from '../src/circuit/world.mjs';
import {circuitEngine, playSeason} from '../src/circuit/simulate.mjs';
import {loadTeamRatings, loadCircuitTeams} from '../src/circuit/teams.mjs';
import {createMeta, closeMeta, eventContribution, boardTop, boardOf, buildParts, BOARD_SIZE, HALF_LIFE, GLOBAL,
  RESULT_WEIGHTS} from '../src/circuit/meta-board.mjs';
import {buildKey} from '../src/teams/duel-library.mjs';
import {seasonArchive} from '../src/circuit/archive.mjs';

const ratings = loadTeamRatings();
const pool = loadCircuitTeams();
const titles = pool.map(t => ({title: t.title, sets: t.sets, text: 'team ' + t.title}));
// Real species: build keys name the battle species.
const MON = {a: 'Garchomp', b: 'Kingambit', c: 'Sneasler', x: 'Incineroar', y: 'Whimsicott'};
const set = (species, item = 'Leftovers') => ({species: MON[species] || species, item, ability: 'Pressure', moves: ['Protect', 'Tackle']});
const key = (species, item) => buildKey(set(species, item));

test('a board starts from the pool and fades old results by half every four weeks', () => {
  const meta = createMeta(pool, ['NA', 'EU'], undefined);
  assert.deepEqual(Object.keys(meta.boards), ['NA', 'EU', GLOBAL]);
  const na = meta.boards.NA;
  assert.equal(Object.keys(na.w).length, BOARD_SIZE);
  assert.deepEqual(na.w, meta.boards[GLOBAL].w);
  // Shares are per team and count the pruned tail, so the seed's shares are
  // the pool's own usage of each build.
  const top = boardTop(na, 1)[0];
  const used = pool.filter(t => t.sets.some(s => buildKey(s) === top.key)).length / pool.length;
  assert.ok(Math.abs(top.share - used) < 0.01, `${top.share} vs ${used}`);
  assert.equal(buildParts(top.key).species, JSON.parse(top.key)[0]);

  const empty = createMeta([], ['NA'], undefined);
  const calendar = [{index: 0, region: 'NA', kind: 'regional', week: 2}, {index: 1, region: 'NA', kind: 'regional', week: 2 + HALF_LIFE}];
  closeMeta(empty, calendar, 0, {[key('a')]: 8}, i => i === 0);
  closeMeta(empty, calendar, 1, {[key('b')]: 1}, i => i <= 1);
  assert.deepEqual(empty.boards.NA.w, {[key('a')]: 4, [key('b')]: 1});
  assert.equal(empty.boards.NA.week, 2 + HALF_LIFE);
  assert.deepEqual(empty.boards.NA.history.map(h => h.week), [0, 2, 6]);
  assert.deepEqual(empty.boards[GLOBAL].w, {}, 'Regionals feed their region only');
});

test('contributions apply in calendar order whatever order events close in', () => {
  const calendar = [0, 1, 2, 3].map(i => ({index: i, region: i === 2 ? null : 'NA', kind: i === 2 ? 'international' : 'regional', week: i}));
  const parts = [{[key('a')]: 3}, {[key('b')]: 2}, {[key('c')]: 5}, null];
  const run = order => {
    const meta = createMeta([], ['NA'], undefined), closed = new Set();
    for (const i of order) { closed.add(i); closeMeta(meta, calendar, i, parts[i], j => closed.has(j)); }
    return meta;
  };
  const inOrder = run([0, 1, 2, 3]);
  const shuffled = run([2, 3, 1, 0]);
  assert.deepEqual(shuffled, inOrder);
  assert.equal(inOrder.through, 3);
  assert.deepEqual(inOrder.pending, {});
  assert.deepEqual(Object.keys(inOrder.boards[GLOBAL].w), [key('c')]);
  // Waiting on event 0 holds every later contribution back.
  const waiting = createMeta([], ['NA'], undefined);
  closeMeta(waiting, calendar, 1, parts[1], j => j === 1);
  assert.equal(waiting.through, -1);
  assert.deepEqual(Object.keys(waiting.pending), ['1']);
  assert.equal(boardOf({kind: 'worlds', region: null}), GLOBAL);
  assert.equal(boardOf({kind: 'japanChampionship', region: 'JP'}), 'JP');
});

test('a new regulation starts every board again from its pool', () => {
  const calendar = [{index: 0, region: 'NA', kind: 'regional', week: 1, regulation: 'M-A'},
    {index: 1, region: 'NA', kind: 'regional', week: 12, regulation: 'M-B'}, {index: 2, region: 'NA', kind: 'regional', week: 13, regulation: 'M-B'}];
  const fresh = [];
  const restart = (formatId, week) => { fresh.push([formatId, week]); return createMeta([{sets: [set('x')]}], ['NA'], formatId, week); };
  const meta = createMeta([], ['NA'], eventFormatId(calendar[0]));
  const closed = new Set();
  for (const [i, part] of [[0, {[key('a')]: 6}], [1, {[key('b')]: 1}], [2, null]]) {
    closed.add(i);
    closeMeta(meta, calendar, i, part, j => closed.has(j), restart);
  }
  assert.deepEqual(fresh, [[eventFormatId(calendar[1]), 12]], 'one restart, at the first M-B event');
  assert.equal(meta.formatId, eventFormatId(calendar[1]));
  const na = meta.boards.NA;
  assert.deepEqual(Object.keys(na.w).sort(), [key('b'), key('x')].sort(), 'M-A weight is gone');
  // The history keeps the M-A weeks; the board's own part starts at `from`.
  assert.deepEqual(na.history.map(h => h.week), [0, 1, 12]);
  assert.equal(na.from, 2);
  assert.equal(na.history[1].top[0][0], key('a'));
});

test('an entrant adds weight for entering, Day 2, the top cut and the title', () => {
  const t = {swiss: {rows: {a: {id: 'a', day2: true}, b: {id: 'b', day2: true}, c: {id: 'c', day2: false}}},
    bracket: {seeds: ['a', 'b'], champion: 'a'}};
  const sets = {a: [set('x')], b: [set('x'), set('y')], c: [set('y')], d: null};
  const c = eventContribution(t, {players: ['a', 'b', 'c', 'd']}, id => sets[id], undefined);
  const W = RESULT_WEIGHTS;
  assert.deepEqual(c, {
    [key('x')]: (W.entered + W.day2 + W.cut + W.won) + (W.entered + W.day2 + W.cut),
    [key('y')]: (W.entered + W.day2 + W.cut) + W.entered,
  });
});

// A fake battle: p1 wins odd seeds.
const fakeBattle = async ({a, b, seed}) => ({winner: seed % 2 ? a.id : b.id, turns: 3, log: ['|start']});

test('a season keeps one board per region however many events run at once', async () => {
  const small = structuredClone(C);
  for (const r of Object.values(small.regions)) r.pool = Math.round(r.pool / 25);
  const world = generateWorld(small, {seed: 4});
  const season = async concurrency => {
    const engine = circuitEngine({world, config: small, teams: titles, ratings, battle: fakeBattle});
    const late = ev => engine.playEvent(ev).then(t => new Promise(r => setTimeout(() => r(t), (ev.index * 7919) % 13)));
    const events = new Map();
    const s = await playSeason(world, small, {seed: 4, playEvent: late, concurrency, meta: engine.newMeta, contribution: engine.metaContribution,
      onClose: ev => events.set(ev.id, ev)});
    return {s, engine, events};
  };
  const {s: one, engine, events} = await season(1);
  const {s: many} = await season(6);
  assert.deepEqual(many.meta, one.meta);
  const meta = one.meta;
  assert.equal(meta.through, one.calendar.length - 1);
  assert.deepEqual(meta.pending, {});
  assert.ok(engine.stats.edits > 0, 'some teams were edited');
  // The season changed regulation, and the boards started again each time.
  assert.equal(meta.formatId, eventFormatId(one.calendar.at(-1)));
  assert.ok(Object.values(meta.boards).every(b => b.from > 0 && b.history[b.from].week >= 10));
  // Every board moved on from the pool's usage, and the global one was fed
  // by the Internationals and Worlds.
  for (const [code, b] of Object.entries(meta.boards)) {
    const last = one.calendar.filter(ev => boardOf(ev) === code && !one.results[ev.index].cancelled).at(-1);
    assert.equal(b.week, last.week, code);
    assert.ok(b.history.length > 1 && Object.keys(b.w).length <= BOARD_SIZE, code);
  }
  // The edited builds count: an edited player's contribution is their edit.
  const worlds = events.get(one.calendar.find(ev => ev.kind === 'worlds').id);
  const edited = worlds.players.find(id => engine.editOf(worlds, id)?.edits.length);
  assert.ok(edited, 'someone at Worlds edited their team');
  const sets = engine.editOf(worlds, edited).sets;
  const part = engine.metaContribution({...worlds, players: [edited]}, {});
  assert.deepEqual(Object.keys(part).sort(), [...new Set(sets.map(x => buildKey(x)))].sort());
  assert.ok(sets.some(x => !engine.teamOf(worlds, edited).sets.some(y => buildKey(y) === buildKey(x))), 'the edit brought a new build');
  // The season's archive keeps each board's weekly top builds.
  const archived = seasonArchive(one, world, small).meta;
  assert.deepEqual(Object.keys(archived), Object.keys(meta.boards));
  assert.deepEqual(archived.NA, meta.boards.NA.history);
});
