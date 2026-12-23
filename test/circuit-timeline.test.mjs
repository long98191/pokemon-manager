import test from 'node:test';
import assert from 'node:assert/strict';
import {addDays, isDate, seasonStart, metaReportDates, metaMoves, nextStop, INBOX_LIMIT, deliver} from '../src/circuit/timeline.mjs';
import {createSeason, openEvent} from '../src/circuit/season.mjs';
import {DEFAULT_CIRCUIT} from '../src/circuit/config.mjs';
import {HUMAN_ID} from '../src/circuit/world.mjs';
import {same, controller, step, calendarOf, first} from './helpers/circuit-career.mjs';

// Quick fidelity: these tests follow the calendar, not the battles.
const career = (residence = 'NA', extra = {}) => {
  const ctrl = controller({fidelity: 'quick', ...extra});
  ctrl.action('new', {name: 'Long', residence, seed: 7});
  return ctrl;
};
const inbox = ctrl => ctrl.view().career.inbox;
const find = (ctrl, id) => ctrl.state.inbox.find(m => m.id === id);
const weekday = d => new Date(d + 'T00:00:00Z').getUTCDay();

test('days: seasons start on the Monday of the first event week, meta reports on first Mondays', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.ok(isDate('2027-02-28') && !isDate('2027-02-30') && !isDate('soon'));
  assert.equal(seasonStart(2027), '2026-08-31');
  const season = createSeason({year: 2027, players: []}, DEFAULT_CIRCUIT, {seed: 1});
  const days = metaReportDates(season);
  assert.equal(days[0], '2026-10-05');
  assert.ok(days.every(d => weekday(d) === 1 && Number(d.slice(8)) <= 7));
  assert.equal(new Set(days.map(d => d.slice(0, 7))).size, days.length);
});

test('advancing stops at reminders 12 days ahead, and on the day or date asked for', async () => {
  const ctrl = career();
  assert.equal(ctrl.state.today, '2026-08-31');
  // Portland (week 1) is 12 days away when the season starts.
  assert.deepEqual(ctrl.state.inbox.map(m => m.type), ['registration', 'season']);
  assert.equal(find(ctrl, 'registration-2027-1').events[0].id, '2027-NA-regional-1');
  await step(ctrl, {until: 'day'});
  assert.equal(ctrl.state.today, '2026-09-01');
  assert.equal(ctrl.state.season.next, 0, 'no event yet');
  await step(ctrl, {until: 'week'});
  assert.equal(ctrl.state.today, '2026-09-08');
  // Every event before today is over and none after it has started.
  const cal = ctrl.state.season.calendar;
  assert.ok(cal.every(e => !!ctrl.state.season.results[e.index] === (e.date < ctrl.state.today)));
  // The next reminder comes first, even when a later day is asked for.
  await step(ctrl, {until: '2026-12-25'});
  assert.equal(ctrl.state.today, addDays(first(ctrl, 'NA', 'regional').date, 28 - 12));
  assert.equal(ctrl.state.inbox[0].id, 'registration-2027-5');
  for (const until of ['2026-09-01', ctrl.state.today, 'someday', '2027-02-30']) assert.throws(() => ctrl.action('advance', {until}), /later day/);
});

test('a registered event waits for an answer; skipping confirms and moves past it', async () => {
  const ctrl = career();
  const regional = first(ctrl, 'NA', 'regional');
  ctrl.action('register', {event: regional.id});
  await step(ctrl);
  assert.equal(ctrl.state.today, regional.date);
  assert.equal(inbox(ctrl).due.event, regional.id);
  assert.equal(ctrl.state.active, null, 'nothing starts before they answer');
  assert.throws(() => ctrl.action('advance'), /attend or skip it first/);
  ctrl.action('skip');
  assert.equal(inbox(ctrl).due, null);
  assert.equal(find(ctrl, 'event-' + regional.id).answer, 'skipped');
  // Changing their mind the same day asks again.
  ctrl.action('register', {event: regional.id});
  assert.equal(inbox(ctrl).due.event, regional.id);
  assert.equal(find(ctrl, 'event-' + regional.id).answer, null);
  ctrl.action('register', {event: regional.id, enter: false});
  assert.equal(find(ctrl, 'event-' + regional.id).answer, 'skipped');
  assert.throws(() => ctrl.action('attend'), /no event today/);
  await step(ctrl, {until: 'day'});
  const row = calendarOf(ctrl).find(e => e.id === regional.id);
  assert.ok(row.result.field > 100 && row.mine === null);
  assert.equal(ctrl.state.results.length, 0);
});

test('an illegal team stops them attending, and the event still waits', async () => {
  let legal = true;
  const ctrl = career('NA', {validate: () => { if (!legal) throw Error('Banned Pokémon'); }});
  const local = first(ctrl, 'NA', 'local');
  ctrl.action('register', {event: local.id});
  await step(ctrl);
  legal = false;
  assert.throws(() => ctrl.action('attend'), /not legal for North America Local 1/);
  assert.equal(inbox(ctrl).due.event, local.id);
  legal = true;
  ctrl.action('attend'); await ctrl.idle();
  assert.equal(ctrl.state.active.event, local.id);
  assert.equal(find(ctrl, 'event-' + local.id).answer, 'attended');
  ctrl.action('event'); await ctrl.idle();
  assert.equal(ctrl.state.inbox[0].id, 'result-' + local.id);
});

test('the season comes out the same whatever steps time moves in', async () => {
  const a = career('EU'), b = career('EU');
  while (!a.state.season.complete && !a.error) await step(a);
  for (let i = 0; !b.state.season.complete && !b.error; i++) await step(b, {until: i % 3 ? 'week' : 'day'});
  assert.equal(a.error + b.error, '');
  assert.ok(same(a.state.season, b.state.season));
  // Both got the same messages, on the same days.
  assert.deepEqual(a.state.inbox, b.state.inbox);
  const types = a.state.inbox.map(m => m.type);
  assert.equal(types.filter(t => t === 'regulation').length, 3);
  assert.equal(types[0], 'season-over');
  assert.equal(find(a, 'qualification-2027-worlds').qualified, false);
  // EU: its nine Regionals and the three Internationals.
  assert.equal(types.filter(t => t === 'registration').length, 12);
  a.action('season');
  assert.equal(a.state.today, seasonStart(2028));
  assert.ok(find(a, 'season-2028'));
});

test('a save from before the timeline joins it at its week', async () => {
  const ctrl = career();
  await step(ctrl, {until: 'week'});
  const old = JSON.parse(JSON.stringify(ctrl.state));
  delete old.today; delete old.inbox;
  const back = controller({fidelity: 'quick', load: () => old});
  // Week 0 is over: the Monday of week 1, with its Regional's reminder.
  assert.equal(back.state.today, '2026-09-07');
  assert.deepEqual(back.state.inbox.map(m => m.id), ['registration-2027-1']);
  await step(back);
  assert.equal(back.error, '');
});

test('openEvent with a limit never opens an event past it, even after a cancelled one', () => {
  const ctrl = career();
  const {world} = ctrl.state;
  // Nobody enters: every event is cancelled up to the limit.
  const empty = {...world, players: world.players.filter(p => p.id === HUMAN_ID)};
  const season = createSeason(empty, DEFAULT_CIRCUIT, {seed: 3});
  assert.equal(openEvent(season, empty, DEFAULT_CIRCUIT, {ahead: true, limit: 5}), null);
  assert.equal(season.next, 5);
  assert.equal(season.complete, false);
});

test('meta moves worth a message', () => {
  const row = (species, share, before) => ({species, share, before});
  const board = rows => ({week: 8, beforeWeek: 4, rows});
  assert.equal(metaMoves(board([row('A', 0.4, 0.39), row('B', 0.3, 0.31)])), null, 'a quiet month');
  assert.deepEqual(metaMoves(board([row('A', 0.4, 0.33), row('B', 0.3, 0.31), row('C', 0.2, null)])),
    {leader: 'A', was: 'A', movers: [row('A', 0.4, 0.33), row('B', 0.3, 0.31)]});
  assert.equal(metaMoves(board([row('B', 0.33, 0.31), row('A', 0.32, 0.33)])).was, 'A', 'a new leader');
  assert.equal(metaMoves({...board([row('A', 0.4, 0.2)]), beforeWeek: 7}), null, 'too soon after a new regulation');
});

test('the inbox keeps the newest messages, and reading marks them', async () => {
  const ctrl = career();
  assert.equal(inbox(ctrl).unread, 2);
  ctrl.action('read', {id: 'season-2027'});
  assert.equal(inbox(ctrl).unread, 1);
  ctrl.action('read');
  assert.equal(inbox(ctrl).unread, 0);
  for (let i = 0; i < INBOX_LIMIT + 5; i++) deliver(ctrl.state, {id: 'x' + i, type: 'season', year: 2027});
  assert.equal(ctrl.state.inbox.length, INBOX_LIMIT);
  assert.equal(ctrl.state.inbox[0].id, 'x' + (INBOX_LIMIT + 4));
  assert.equal(deliver(ctrl.state, {id: 'x20', type: 'season'}), null, 'once each');
  assert.ok(nextStop(ctrl.state, '2026-09-01') === '2026-09-01');
});
