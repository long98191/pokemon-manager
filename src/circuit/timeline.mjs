// The career's timeline and Inbox: what day it is, where advancing stops and
// the messages waiting there (Long, 23 December: play on a timeline, as in
// Football Manager).
//
//   state.today   the career's date (YYYY-MM-DD). Every event dated before it
//                 has closed; an event dated on it may still be entered.
//   state.inbox   messages, newest first: {id, type, date, read, answer?, ...}.
//
// Advancing (CircuitController.advance) plays every event dated before the
// next stop, moves `today` there and delivers that day's messages. Stops are
// known before time moves (nextStop), never found while events are being
// played: so events up to a stop can be simulated side by side, and none past
// it has taken its players when the human decides what to do.
//
// Days that are stops (config.events are all on Saturdays):
// - the day of an event the human enters: an 'event' message asks them to
//   attend or skip it, and time does not move on until they answer;
// - the Monday REMINDER_DAYS before a weekend with an event worth a reminder
//   (a home Regional, International or qualifier ladder, or any
//   International), or before the Japan Championships or Worlds, which are
//   entered by qualifying: a 'registration' or 'qualification' message;
// - the Monday of a new regulation's first week;
// - the first Monday of each month, for a report on the meta.
// A stop without a message (nothing to register for, a quiet meta) does not
// end the advance.
//
// Messages hold only what cannot be worked out later; inboxView adds what
// follows from the season (which events can still be entered, results).
import {HUMAN_ID} from './world.mjs';
import {eventFormatId, eventRegulation} from './config.mjs';
import {entryStatus, humanEnters, weekDate} from './season.mjs';

export const INBOX_LIMIT = 120;
export const REMINDER_DAYS = 12;
// Days from a week's Monday to its Saturday, when events are played.
const WEEKDAYS = 5;
// A meta report is worth a message when a Pokémon's share of teams moved this
// much in a month, or another one leads.
export const META_MOVE = 0.03;

const PREMIER = new Set(['regional', 'international']);
const QUALIFYING = new Set(['japanChampionship', 'worlds']);

export const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const isDate = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x + 'T00:00:00Z')) && addDays(x, 0) === x;
export const seasonStart = year => addDays(weekDate(year, 0), -WEEKDAYS);
// The Monday a new regulation begins, from its first event.
export const regulationStart = ev => addDays(ev.date, -WEEKDAYS);

const home = state => state.world.players.find(p => p.id === HUMAN_ID).residence;

// Whether the human's region or an International makes an event's weekend
// worth a registration message.
const worthReminder = (ev, residence) => ev.kind === 'international' || (ev.region === residence && (ev.kind === 'regional' || ev.kind === 'japanQualifier'));
// The Japan Championships concern only Japan's residents.
const canQualify = (ev, residence) => ev.kind === 'worlds' || (ev.kind === 'japanChampionship' && ev.region === residence);

// The first event of the season's next regulation, if one is still to come.
const nextRegulation = state => state.season.calendar.find(e => e.index >= state.season.next && eventFormatId(e) !== state.formatId) ?? null;

// The first Monday of each month, once the season is four weeks old.
export function metaReportDates(season) {
  const out = [], start = seasonStart(season.year), last = season.calendar.at(-1).date;
  for (let d = addDays(start, 28); d <= last; d = addDays(d, 7)) if (Number(d.slice(8)) <= 7) out.push(d);
  return out;
}

// Careers saved before the timeline join it where they stand: on the day of
// their event, or the Monday of the next event's week if none of that week's
// has started.
export function ensureTimeline(state) {
  const {season} = state;
  state.inbox ??= [];
  if (state.today) return state;
  const next = season.calendar[season.next], open = season.open[0];
  const started = next && season.calendar.some(e => e.index < next.index && e.week === next.week);
  state.today = open ? open.date : !next ? season.calendar.at(-1).date : started ? next.date : addDays(next.date, -WEEKDAYS);
  return state;
}

// ---- Stops ----

// The next day after today that advancing must look at, or null when none is
// left this season. limit: a day to stop at whatever happens.
export function nextStop(state, limit = null) {
  const {season, today} = state;
  const residence = home(state);
  const days = limit ? [limit] : [];
  for (const ev of season.calendar) {
    if (ev.index < season.next) continue;
    const mine = season.entries[HUMAN_ID]?.[ev.id];
    if (canQualify(ev, residence)) days.push(addDays(ev.date, -REMINDER_DAYS), ev.date);
    else if (worthReminder(ev, residence)) days.push(addDays(ev.date, -REMINDER_DAYS));
    if (mine === true && !QUALIFYING.has(ev.kind)) days.push(ev.date);
  }
  const change = nextRegulation(state);
  if (change) days.push(regulationStart(change));
  days.push(...metaReportDates(season));
  const ahead = days.filter(d => d > today).sort();
  // Events still in flight from an advance that was cut short are played
  // through first.
  const open = season.open.at(-1)?.date;
  return open ? ahead.find(d => d > open) ?? null : ahead[0] ?? null;
}

// The event the human is entered in today and has not started: time waits
// for them to attend or skip it.
export function dueEvent(state, config) {
  const {season, world, today, active} = state;
  if (active || season.complete) return null;
  return season.calendar.find(e => e.index >= season.next && e.date === today && humanEnters(season, world, config, HUMAN_ID, e)) ?? null;
}

// The regulation that begins by today, as its first event, or null.
export function dueRegulation(state) {
  const ev = nextRegulation(state);
  return ev && regulationStart(ev) <= state.today ? ev : null;
}

// ---- Messages ----

export const message = (state, id) => state.inbox.find(m => m.id === id) ?? null;

// Adds a message dated today unless its id is there already. Returns it when
// it is new, else null.
export function deliver(state, m) {
  if (message(state, m.id)) return null;
  const out = {date: state.today, read: false, ...m};
  state.inbox.unshift(out);
  if (state.inbox.length > INBOX_LIMIT) state.inbox.length = INBOX_LIMIT;
  return out;
}

// Today's messages that follow from the calendar: reminders and the event due
// today. catchUp also delivers reminders whose day has passed (a new career, a
// season's start, a save from before the timeline). Returns the new ones.
export function deliverToday(state, config, {catchUp = false} = {}) {
  const {season, world, today} = state;
  const residence = home(state);
  const out = [];
  const remind = ev => { const on = addDays(ev.date, -REMINDER_DAYS); return on === today || (catchUp && on < today && ev.date > today); };
  const weeks = new Set();
  for (const ev of season.calendar) {
    if (ev.index < season.next || !remind(ev)) continue;
    if (canQualify(ev, residence)) {
      const qualified = humanEnters(season, world, config, HUMAN_ID, ev) || season.entries[HUMAN_ID]?.[ev.id] === false;
      out.push(deliver(state, {id: 'qualification-' + ev.id, type: 'qualification', event: ev.id, name: ev.name, on: ev.date, qualified}));
    } else if (worthReminder(ev, residence) && !weeks.has(ev.week)) {
      weeks.add(ev.week);
      const events = openings(state, config, ev.date);
      // Nothing to say when the human has already registered that weekend.
      if (events.some(e => worthReminder(e, residence))) out.push(deliver(state, {id: `registration-${season.year}-${ev.week}`, type: 'registration', on: ev.date, events: events.map(e => ({id: e.id, name: e.name}))}));
    }
  }
  const due = dueEvent(state, config);
  if (due) {
    const id = 'event-' + due.id, old = message(state, id);
    // Registering again after skipping asks again.
    if (old) { if (old.answer === 'skipped') Object.assign(old, {answer: null, read: false}); }
    else out.push(deliver(state, {id, type: 'event', event: due.id, name: due.name, answer: null}));
  }
  return out.filter(Boolean);
}

// Events on a date the human could register for, the most important first.
function openings(state, config, date) {
  const {season, world} = state, residence = home(state);
  const rank = e => (e.region === residence ? 0 : 1) + (PREMIER.has(e.kind) || e.kind === 'japanQualifier' ? 0 : 2);
  return season.calendar.filter(e => e.date === date && !QUALIFYING.has(e.kind))
    .filter(e => { const s = entryStatus(season, world, config, HUMAN_ID, e); return s.state === 'open' && !s.registered; })
    .sort((a, b) => rank(a) - rank(b) || a.index - b.index);
}

// The human's answer to an event's message ('attended' or 'skipped'), given
// there or by withdrawing in the calendar.
export function answerEvent(state, eventId, answer) {
  const m = message(state, 'event-' + eventId);
  if (m) Object.assign(m, {answer, read: true});
}

// A month's meta moves worth a message, from the Meta page's board
// (CircuitController.metaBoard), or null: {leader, was, movers: [{species,
// share, before}]}, the biggest moves first.
export function metaMoves(board) {
  // Boards that started again lately (a new regulation) say little yet.
  if (board.week - board.beforeWeek < 2) return null;
  const rows = board.rows, moved = rows.filter(r => r.before != null).map(r => ({species: r.species, share: r.share, before: r.before}));
  const was = [...moved].sort((a, b) => b.before - a.before)[0]?.species ?? null;
  const leader = rows[0]?.species ?? null;
  const movers = moved.filter(r => Math.abs(r.share - r.before) >= 0.01).sort((a, b) => Math.abs(b.share - b.before) - Math.abs(a.share - a.before)).slice(0, 6);
  if (!movers.length || (leader === was && Math.abs(movers[0].share - movers[0].before) < META_MOVE)) return null;
  return {leader, was, movers};
}

// ---- Views ----

// Days the calendar marks besides events: this season's regulation changes
// and the meta reports so far.
export function calendarMarks(state) {
  const {calendar} = state.season;
  const marks = calendar.filter((ev, i) => i && eventRegulation(ev) !== eventRegulation(calendar[i - 1]))
    .map(ev => ({date: regulationStart(ev), type: 'regulation', label: `Regulation ${eventRegulation(ev)} begins`,
      message: message(state, `regulation-${state.season.year}-${eventRegulation(ev)}`)?.id ?? null}));
  for (const m of state.inbox) if (m.type === 'meta' && m.date >= seasonStart(state.season.year)) marks.push({date: m.date, type: 'meta', label: 'Meta report', message: m.id});
  return marks;
}

// The Inbox: messages, newest first; the unread count; and the event that
// waits for an answer today, if any. The page looks events up in the calendar
// by id; messages carry their names too, for past seasons.
export function inboxView(state, config) {
  const due = dueEvent(state, config);
  return {messages: state.inbox, unread: state.inbox.filter(m => !m.read).length, due: due ? {event: due.id, name: due.name, message: 'event-' + due.id} : null};
}
