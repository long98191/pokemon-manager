import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CIRCUIT as C, eventFormatId} from '../src/circuit/config.mjs';
import {generateWorld} from '../src/circuit/world.mjs';
import {circuitEngine, playSeason} from '../src/circuit/simulate.mjs';
import {loadTeamRatings, loadCircuitTeams} from '../src/circuit/teams.mjs';
import {createMeta, closeMeta, eventContribution, boardTop, boardOf, buildParts, BOARD_SIZE, HALF_LIFE, GLOBAL,
  RESULT_WEIGHTS, buildForm, metaRead, readSettled, READ_LAG, FORM_PRIOR} from '../src/circuit/meta-board.mjs';
import {teamPicker, teamRating} from '../src/circuit/teams.mjs';
import {buildKey} from '../src/teams/duel-library.mjs';
import {seasonArchive} from '../src/circuit/archive.mjs';
import {eventResolver} from '../src/circuit/season.mjs';
import {createTeamBuilder} from '../src/teams/team-builder.mjs';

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
  closeMeta(empty, calendar, 0, {w: {[key('a')]: 8}, n: {[key('a')]: 2}}, i => i === 0);
  closeMeta(empty, calendar, 1, {w: {[key('b')]: 1}, n: {[key('b')]: 1}}, i => i <= 1);
  assert.deepEqual(empty.boards.NA.w, {[key('a')]: 4, [key('b')]: 1});
  assert.deepEqual(empty.boards.NA.n, {[key('a')]: 1, [key('b')]: 1}, 'entries fade too');
  assert.equal(empty.boards.NA.week, 2 + HALF_LIFE);
  assert.deepEqual(empty.boards.NA.history.map(h => h.week), [0, 2, 6]);
  assert.deepEqual(empty.boards[GLOBAL].w, {}, 'Regionals feed their region only');
});

test('contributions apply in calendar order whatever order events close in', () => {
  const calendar = [0, 1, 2, 3].map(i => ({index: i, region: i === 2 ? null : 'NA', kind: i === 2 ? 'international' : 'regional', week: i}));
  const part = (k, w) => ({w: {[key(k)]: w}, n: {[key(k)]: 1}});
  const parts = [part('a', 3), part('b', 2), part('c', 5), null];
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
  for (const [i, part] of [[0, {w: {[key('a')]: 6}, n: {[key('a')]: 1}}], [1, {w: {[key('b')]: 1}, n: {[key('b')]: 1}}], [2, null]]) {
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

test('form is results per entry against the board, shrunk for builds seldom seen', () => {
  const board = {w: {a: 30, b: 10, c: 9}, n: {a: 10, b: 10, c: 1}, rest: 0, restN: 0};
  const avg = 49 / 21;
  assert.ok(Math.abs(buildForm(board, 'a') - Math.log((30 + FORM_PRIOR * avg) / (10 + FORM_PRIOR) / avg)) < 1e-12);
  assert.ok(buildForm(board, 'a') > 0 && buildForm(board, 'b') < 0);
  assert.ok(buildForm(board, 'c') < Math.log(9 / avg) / 5, 'a single title is shrunk towards average');
  assert.equal(buildForm(board, 'missing'), 0);
});

test('an event reads the boards as they stood a week before it, however events close', () => {
  // Weeks 0, 0, 1, 2, 3: an event in week 3 reads every event before week 2.
  const calendar = [0, 0, 1, 2, 3].map((week, index) => ({index, region: 'NA', kind: 'regional', week}));
  const parts = [0, 1, 2, 3, 4].map(i => ({w: {[key(['a', 'b', 'c', 'x', 'y'][i])]: 1 + 2 * i}, n: {[key(['a', 'b', 'c', 'x', 'y'][i])]: 1}}));
  const formatId = eventFormatId(calendar[0]);
  const run = order => {
    const meta = createMeta([{sets: [set('a'), set('b')]}], ['NA'], formatId), closed = new Set();
    for (const i of order) { closed.add(i); closeMeta(meta, calendar, i, parts[i], j => closed.has(j)); }
    return meta;
  };
  const a = run([0, 1, 2, 3]), b = run([3, 2, 0, 1]);
  const ra = metaRead(a, calendar, 3, formatId), rb = metaRead(b, calendar, 3, formatId);
  assert.ok(ra && rb);
  assert.deepEqual(ra, rb);
  assert.equal(ra.through, 2, 'events 0-2 (weeks 0 and 1) and not week 2');
  assert.equal(metaRead(a, calendar, 3, 'gen9championsvgc2026regmd'), null, 'another regulation reads nothing');
  // While a week-1 event is open, a week-3 event must wait.
  assert.equal(READ_LAG, 1);
  assert.equal(readSettled([{week: 1}], 3), false);
  assert.equal(readSettled([{week: 2}], 3), true);
});

test('copying leans a pick among the teams near its target', () => {
  const pick = teamPicker(pool, {ratings});
  const rated = pick.teams.map(t => teamRating(t, ratings));
  const target = rated[Math.floor(rated.length / 2)];
  // Without a lean the pick is the nearest team, as before.
  assert.equal(pick(target, 0.3, null), pick(target, 0.3));
  const near = pick.teams.filter((t, i) => Math.abs(rated[i] - target) <= 10);
  assert.ok(near.length > 20);
  const favourite = near[7];
  const picked = new Set();
  for (let u = 0; u < 1; u += 0.01) picked.add(pick(target, u, {window: 10, weight: t => (t === favourite ? 1e6 : 1)}));
  assert.ok(picked.has(favourite));
  assert.ok([...picked].every(t => near.includes(t)), 'picks stay within the window');
  assert.ok(picked.size < 5, 'the favourite takes almost every draw');
});

test('an entrant adds weight for entering, Day 2, the top cut and the title', () => {
  const t = {swiss: {rows: {a: {id: 'a', day2: true}, b: {id: 'b', day2: true}, c: {id: 'c', day2: false}}},
    bracket: {seeds: ['a', 'b'], champion: 'a'}};
  const sets = {a: [set('x')], b: [set('x'), set('y')], c: [set('y')], d: null};
  const c = eventContribution(t, {players: ['a', 'b', 'c', 'd']}, id => sets[id], undefined);
  const W = RESULT_WEIGHTS;
  assert.deepEqual(c, {w: {
    [key('x')]: (W.entered + W.day2 + W.cut + W.won) + (W.entered + W.day2 + W.cut),
    [key('y')]: (W.entered + W.day2 + W.cut) + W.entered,
  }, n: {[key('x')]: 2, [key('y')]: 2}});
});

// A fake battle: p1 wins odd seeds.
const fakeBattle = async ({a, b, seed}) => ({winner: seed % 2 ? a.id : b.id, turns: 3, log: ['|start']});

test('a season keeps one board per region however many events run at once', async () => {
  const small = structuredClone(C);
  for (const r of Object.values(small.regions)) r.pool = Math.round(r.pool / 25);
  const world = generateWorld(small, {seed: 4});
  const season = async concurrency => {
    const engine = circuitEngine({world, config: small, teams: f => loadCircuitTeams(f), battle: fakeBattle});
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
  // Events read the boards: some picks lean away from the nearest team.
  const plain = circuitEngine({world, config: {...small, meta: {copy: {...small.meta.copy, strength: 0}}}, teams: f => loadCircuitTeams(f), battle: fakeBattle});
  let read = 0, moved = 0;
  for (const ev of events.values()) {
    if (!ev.meta) continue;
    read++;
    for (const id of ev.players.slice(0, 50)) if (engine.teamOf(ev, id) !== plain.teamOf(ev, id)) moved++;
  }
  assert.ok(read > 20 && moved > 50, `${read} events read the boards, ${moved} picks moved`);
  // Reads carry each board's top builds for forecasting edits.
  const anyRead = [...events.values()].find(ev => ev.meta);
  assert.ok(Object.values(anyRead.meta.top).every(list => list.length > 6 && list.every(([k, share]) => typeof k === 'string' && share > 0)));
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
  assert.deepEqual(Object.keys(part.w).sort(), [...new Set(sets.map(x => buildKey(x, eventFormatId(worlds))))].sort());
  assert.ok(sets.some(x => !engine.teamOf(worlds, edited).sets.some(y => buildKey(y) === buildKey(x))), 'the edit brought a new build');
  // The season's archive keeps each board's weekly top builds.
  const archived = seasonArchive(one, world, small).meta;
  assert.deepEqual(Object.keys(archived), Object.keys(meta.boards));
  assert.deepEqual(archived.NA, meta.boards.NA.history);
});

test('meta fit: teams that beat the builds the boards forecast gain strength in quick resolve', () => {
  const small = structuredClone(C);
  for (const r of Object.values(small.regions)) r.pool = Math.round(r.pool / 25);
  const world = generateWorld(small, {seed: 4});
  const engine = circuitEngine({world, config: small, teams: f => loadCircuitTeams(f), battle: fakeBattle});
  const players = world.players.filter(p => p.residence === 'NA').slice(0, 150).map(p => p.id);
  // The pool's most used build fills every team on the NA board.
  const counts = new Map();
  for (const t of pool) for (const x of t.sets) counts.set(buildKey(x), (counts.get(buildKey(x)) || 0) + 1);
  const [top] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const ev = (id, read) => Object.defineProperty({id, seed: 77, players}, 'meta', {value: read, enumerable: false});
  const hot = ev('hot', {top: {NA: [[top, 1]], [GLOBAL]: [[top, 1]]}, hot: {}});
  const fit = engine.metaFit(hot);
  assert.equal(fit.size, players.length);
  assert.deepEqual(engine.metaFit(hot), fit, 'kept per event');
  // The fit follows how a team does against that build: the mean of its two best duels against it.
  const lib = createTeamBuilder();
  const target = pool.flatMap(t => t.sets).find(x => buildKey(x) === top);
  const answer = id => { const v = engine.teamOf(hot, id).sets.map(x => lib.value(x, target, '')).sort((a, b) => b - a); return (v[0] + v[1]) / 2; };
  const xs = players.map(answer), ys = players.map(id => fit.get(id));
  const m = a => a.reduce((s, v) => s + v, 0) / a.length, cov = (a, b) => m(a.map((v, i) => (v - m(a)) * (b[i] - m(b))));
  assert.ok(cov(xs, ys) / Math.sqrt(cov(xs, xs) * cov(ys, ys)) > 0.5, 'fit follows the answers to the hot build');
  assert.ok(Math.max(...ys) - Math.min(...ys) > 10, 'the fit spreads teams by Elo');
  // A board with no builds forecasts the pool itself: no fit. No read, or no shrink: no term.
  assert.ok([...engine.metaFit(ev('flat', {top: {}, hot: {}})).values()].every(v => v === 0));
  assert.equal(engine.metaFit({id: 'unread', seed: 1, players}), null);
  const off = circuitEngine({world, config: {...small, meta: {...small.meta, fit: {...small.meta.fit, shrink: 0}}}, teams: f => loadCircuitTeams(f), battle: fakeBattle});
  assert.equal(off.metaFit(hot), null);
  // Quick resolve adds the fit to each player's strength.
  const [a, b] = [...fit].sort((x, y) => y[1] - x[1]).map(x => x[0]).filter((_, i, all) => i === 0 || i === all.length - 1);
  const p = fitMap => eventResolver(new Map([[a, 0], [b, 0]]), {seed: 5}, {...small, quickResolve: {teamBuildingCorrelation: 1}}, fitMap);
  const wins = fitMap => { let n = 0; for (let s = 0; s < 400; s++) n += p(fitMap)({a, b, bestOf: 1, seed: s}).winner === a; return n; };
  assert.ok(wins(fit) > wins(null), 'the better fit wins more often');
});
