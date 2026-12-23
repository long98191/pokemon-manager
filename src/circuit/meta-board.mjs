// The meta board (evolving meta, step 1): which Pokémon builds have been
// winning lately, per region. Long decided (23 Dec) to track builds
// (species, item, ability, moves; buildKey in src/teams/duel-library.mjs)
// rather than teams, which almost never repeat; one board per region and a
// global one fed by Internationals and Worlds, Japan apart like its path to
// Worlds; the human's results count like anyone's; a new regulation starts
// the board again from its pool.
//
// When an event closes, each entrant adds weight to the six builds they
// brought (edited teams as edited): RESULT_WEIGHTS.entered, plus more for
// Day 2, the top cut and the title. Older weight halves every HALF_LIFE
// weeks, and each board keeps its BOARD_SIZE heaviest builds (the weight of
// the rest is kept as one number, for shares). A season's
// boards start from the pool's own usage.
//
// Events can close in any order (playSeason keeps several in flight), so a
// closed event's contribution waits in `pending` until every earlier event
// in the calendar has closed or been cancelled, and contributions are applied
// in calendar order: the boards come out the same however events overlap.
//
// Each board also counts entries (`n`, decaying the same way), so a build's
// form is its weight per entry against the board's: copying (Evolving
// meta.2) leans picks towards builds in form, and as weaker players copy a
// build its form falls back, which keeps any build from taking over.
// Forecasting and the quick-resolve meta fit are the plan's later steps.
import {buildKey} from '../teams/duel-library.mjs';
import {eventFormatId} from './config.mjs';

export const META_VERSION = 1;
export const HALF_LIFE = 4;
export const RESULT_WEIGHTS = Object.freeze({entered: 1, day2: 1, cut: 2, won: 4});
export const BOARD_SIZE = 200;
// The pool's usage at the start of a season weighs as much as this many
// entrants' teams.
export const SEED_ENTRANTS = 500;
// Top builds kept per week in a board's history, for the Meta page.
export const HISTORY_SIZE = 12;
// Top Pokémon kept per week in a board's history, for the Meta page's change.
export const SPECIES_HISTORY_SIZE = 40;
// The pool's starting entries weigh this much each: about what an entrant
// earns on average (1.1 at Regionals and Internationals, 1.2 at Locals and
// Worlds in a 2027 season), so the seed is in
// average form.
export const SEED_FORM = 1.15;
// Form is shrunk towards average by this many entries of average form, so a
// build seen on a few teams is not read as in great form.
export const FORM_PRIOR = 30;
export const GLOBAL = 'global';

const round = x => Math.round(x * 1000) / 1000;

// The board an event feeds: Internationals and Worlds feed the global one,
// every other event its region's.
export const boardOf = ev => (ev.kind === 'international' || ev.kind === 'worlds' || !ev.region ? GLOBAL : ev.region);

// A season's meta, from a regulation's pool teams ({sets}) and the regions'
// codes, starting at `week` (a new regulation's boards start at its first
// event).
export function createMeta(poolTeams, regions, formatId, week = 0) {
  const counts = new Map();
  for (const t of poolTeams) for (const s of t.sets) { const k = buildKey(s, formatId); counts.set(k, (counts.get(k) || 0) + 1); }
  const scale = SEED_ENTRANTS / Math.max(1, poolTeams.length);
  const sorted = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const kept = sorted.slice(0, BOARD_SIZE), tail = sorted.slice(BOARD_SIZE).reduce((a, [, n]) => a + n * scale, 0);
  const n = Object.fromEntries(kept.map(([k, c]) => [k, round(c * scale)]));
  const w = Object.fromEntries(kept.map(([k, c]) => [k, round(c * scale * SEED_FORM)]));
  const boards = {};
  for (const code of [...regions, GLOBAL]) boards[code] = {week, from: 0, w: {...w}, n: {...n}, rest: round(tail * SEED_FORM), restN: round(tail), history: []};
  for (const b of Object.values(boards)) snapshot(b);
  return {version: META_VERSION, formatId: formatId ?? null, through: -1, pending: {}, boards, reads: []};
}

// An event's contribution: {w: build key -> weight, n: build key -> entries},
// from its finished tournament t and each entrant's sets (setsOf(id) -> sets,
// or null when unknown).
export function eventContribution(t, ev, setsOf, formatId) {
  const day2 = new Set(Object.values(t.swiss?.rows || {}).filter(r => r.day2).map(r => r.id));
  const cut = new Set((t.bracket?.seeds || []).filter(Boolean));
  const won = t.bracket?.champion ?? null;
  const out = {w: {}, n: {}};
  for (const id of ev.players) {
    const sets = setsOf(id);
    if (!sets?.length) continue;
    const w = RESULT_WEIGHTS.entered + (day2.has(id) ? RESULT_WEIGHTS.day2 : 0) + (cut.has(id) ? RESULT_WEIGHTS.cut : 0) + (won === id ? RESULT_WEIGHTS.won : 0);
    for (const s of sets) { const k = buildKey(s, formatId); out.w[k] = (out.w[k] || 0) + w; out.n[k] = (out.n[k] || 0) + 1; }
  }
  return out;
}

// Records closed event `index`'s contribution (or none) and applies every
// contribution whose earlier events have all finished. done(i) says whether
// calendar event i has closed or been cancelled. restart(formatId, week)
// gives a new regulation's fresh meta (createMeta): the first event of a new
// regulation starts every board again from its pool, keeping the history
// (`from` is where the board's current regulation starts in it).
export function closeMeta(meta, calendar, index, contribution, done, restart = null) {
  if (contribution && Object.keys(contribution.w ?? contribution).length) meta.pending[index] = contribution;
  keepRead(meta, calendar);
  while (meta.through + 1 < calendar.length && done(meta.through + 1)) {
    const i = ++meta.through, c = meta.pending[i];
    const formatId = eventFormatId(calendar[i]);
    if (restart && formatId !== meta.formatId) {
      const fresh = restart(formatId, calendar[i].week);
      for (const [code, b] of Object.entries(fresh.boards)) {
        const old = meta.boards[code]?.history || [];
        b.from = old.length;
        b.history = [...old, ...b.history];
      }
      meta.boards = fresh.boards;
      meta.formatId = formatId;
    }
    if (c) {
      delete meta.pending[i];
      const ev = calendar[i], board = meta.boards[boardOf(ev)];
      if (board) addToBoard(board, ev.week, c);
    }
    keepRead(meta, calendar);
  }
}

// ---- Reading the boards (copying, Evolving meta.2) ----
//
// Players choose their team a week before an event, from the results known
// by then: an event in week w reads the boards as they stood after every
// event before week w - 1 (READ_LAG weeks) and none after. Events close in
// any order, so the boards are kept at each week boundary they pass
// (`reads`) and openEvent hands each event its read; openEvent opens an
// event only once every event it reads has closed.
export const READ_LAG = 1;
// Builds whose form is within this of average are left out of a read, to
// keep reads small in the save (a grinder's pick moves by at most 27% for a
// build left out).
const READ_MIN = 0.03;
// The builds a read keeps per board for forecasting (Evolving meta.3): the
// heaviest, with their share of the board's weight.
export const READ_TOP = 40;

// A build's form on a board: the log of its weight per entry over the
// board's, shrunk towards 0 by FORM_PRIOR entries. 0 for builds not on it.
export function buildForm(board, key) {
  const n = board.n?.[key];
  if (!n) return 0;
  const W = Object.values(board.w).reduce((a, b) => a + b, 0) + (board.rest || 0);
  const N = Object.values(board.n).reduce((a, b) => a + b, 0) + (board.restN || 0);
  const avg = W / N;
  return Math.log((board.w[key] + FORM_PRIOR * avg) / (n + FORM_PRIOR) / avg);
}

// When the boards hold every event up to a week boundary (the next event to
// apply is in a later week), keeps what they say: each board's builds out of
// average form, with their form (buildForm).
function keepRead(meta, calendar) {
  if (!Object.values(meta.boards).every(b => b.n)) return; // boards saved before Evolving meta.2 are not read
  meta.reads ??= [];
  const j = meta.through, next = calendar[j + 1];
  const after = j >= 0 ? calendar[j].week : -1, until = next ? next.week : null;
  if (until !== null && until <= after) return;
  if (meta.reads.some(r => r.through === j)) return;
  const hot = {}, top = {};
  for (const [code, b] of Object.entries(meta.boards)) {
    const d = {};
    for (const k of Object.keys(b.w)) { const x = Math.round(buildForm(b, k) * 100) / 100; if (Math.abs(x) >= READ_MIN) d[k] = x; }
    hot[code] = d;
    top[code] = boardTop(b, READ_TOP).map(x => [x.key, Math.round(x.share * 1000) / 1000]);
  }
  meta.reads.push({through: j, after, until, formatId: meta.formatId, hot, top});
}

// The read for an event in week `week` of regulation formatId, or null when
// the boards hold another regulation or that week is not settled yet:
// {through, formatId, hot: {board: {build key: form}}, top: {board: [[build
// key, share]]}} (through names the read for readOf; reads kept before
// Evolving meta.3 have no top).
export const readOf = (meta, through) => (meta?.reads || []).find(r => r.through === through) ?? null;

export function metaRead(meta, calendar, week, formatId) {
  if (!meta) return null;
  keepRead(meta, calendar);
  const at = week - READ_LAG;
  const r = (meta.reads || []).find(x => x.after < at && (x.until === null || at <= x.until));
  return r && r.formatId === formatId ? r : null;
}

// Drops the reads no event can still need: week is the earliest week of an
// open event or one still to open (null once the season is over).
export function pruneReads(meta, week) {
  if (!meta?.reads) return;
  meta.reads = week === null ? [] : meta.reads.filter(r => r.until === null || r.until >= week - READ_LAG);
}

// Hands an open event its read (ev.meta, kept out of saves: the save keeps
// ev.read, which names it among meta.reads).
export function attachRead(meta, ev) {
  const r = ev.read != null ? readOf(meta, ev.read) : null;
  if (r) Object.defineProperty(ev, 'meta', {value: r, enumerable: false, configurable: true, writable: true});
  return ev;
}

// Whether an event in week `week` may open: every event it reads has closed.
// open: the open events.
export const readSettled = (open, week) => open.every(o => o.week >= week - READ_LAG);

function addToBoard(board, week, contribution) {
  // Contributions saved before Evolving meta.2 are weights alone.
  const cw = contribution.w ?? contribution, cn = contribution.w ? contribution.n : null;
  if (board.n && !cn) { delete board.n; delete board.restN; }
  if (week > board.week) {
    const f = 0.5 ** ((week - board.week) / HALF_LIFE);
    for (const k of Object.keys(board.w)) board.w[k] *= f;
    board.rest *= f;
    if (board.n) { for (const k of Object.keys(board.n)) board.n[k] *= f; board.restN *= f; }
    board.week = week;
  }
  for (const [k, v] of Object.entries(cw)) board.w[k] = (board.w[k] || 0) + v;
  if (board.n) for (const [k, v] of Object.entries(cn)) board.n[k] = (board.n[k] || 0) + v;
  const sorted = Object.entries(board.w).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const kept = sorted.slice(0, BOARD_SIZE), dropped = sorted.slice(BOARD_SIZE);
  board.w = Object.fromEntries(kept.map(([k, v]) => [k, round(v)]));
  board.rest = round(board.rest + dropped.reduce((a, [, v]) => a + v, 0));
  if (board.n) {
    board.restN = round(board.restN + dropped.reduce((a, [k]) => a + (board.n[k] || 0), 0));
    board.n = Object.fromEntries(kept.map(([k]) => [k, round(board.n[k] || 0)]));
  }
  snapshot(board);
}

// The board's builds, heaviest first, with their share per team: a build's
// weight over the weight of a whole team (total / 6), so a build on every
// team has share 1. The total counts the weight of builds that fell off the
// board (`rest`), so shares do not grow as the tail is pruned.
export function boardTop(board, n = BOARD_SIZE) {
  const total = Object.values(board.w).reduce((a, b) => a + b, 0) + (board.rest || 0) || 1;
  return Object.entries(board.w).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n)
    .map(([key, weight]) => ({key, weight, share: Math.min(1, 6 * weight / total)}));
}

// The board's builds grouped by Pokémon, most weight first: {species (the
// build key's), weight, n, keys (its builds, most weight first), share (of
// teams, as boardTop's)}. A team holds one build of a Pokémon, so a
// Pokémon's share is the sum of its builds'.
export function speciesTop(board, n = Infinity) {
  const total = Object.values(board.w).reduce((a, b) => a + b, 0) + (board.rest || 0) || 1;
  const by = new Map();
  for (const [key, weight] of Object.entries(board.w).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const species = JSON.parse(key)[0];
    if (!by.has(species)) by.set(species, {species, weight: 0, n: 0, keys: []});
    const e = by.get(species);
    e.weight += weight;
    e.n += board.n?.[key] || 0;
    e.keys.push(key);
  }
  return [...by.values()].sort((a, b) => b.weight - a.weight || (a.species < b.species ? -1 : 1)).slice(0, n)
    .map(e => ({...e, share: Math.min(1, 6 * e.weight / total)}));
}

// A Pokémon's form over all its builds (as buildForm): e from speciesTop.
export function speciesForm(board, e) {
  if (!e.n) return 0;
  const W = Object.values(board.w).reduce((a, b) => a + b, 0) + (board.rest || 0);
  const N = Object.values(board.n).reduce((a, b) => a + b, 0) + (board.restN || 0);
  const avg = W / N;
  return Math.log((e.weight + FORM_PRIOR * avg) / (e.n + FORM_PRIOR) / avg);
}

function snapshot(board) {
  const top = boardTop(board, HISTORY_SIZE).map(x => [x.key, Math.round(x.share * 1000) / 1000]);
  const species = speciesTop(board, SPECIES_HISTORY_SIZE).map(x => [x.species, Math.round(x.share * 1000) / 1000]);
  const entry = {week: board.week, top, species};
  if (board.history.length > (board.from || 0) && board.history.at(-1).week === board.week) board.history[board.history.length - 1] = entry;
  else board.history.push(entry);
}

// A build key as {species, item, ability, moves}.
export function buildParts(key) {
  const [species, item, ability, moves] = JSON.parse(key);
  return {species, item, ability, moves};
}
