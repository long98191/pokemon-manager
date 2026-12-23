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
// Nothing reads the boards yet except the Meta page: copying, forecasting and
// the quick-resolve meta fit are the plan's later steps.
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
  const seed = Object.fromEntries(sorted.slice(0, BOARD_SIZE).map(([k, n]) => [k, round(n * scale)]));
  const rest = round(sorted.slice(BOARD_SIZE).reduce((a, [, n]) => a + n * scale, 0));
  const boards = {};
  for (const code of [...regions, GLOBAL]) boards[code] = {week, from: 0, w: {...seed}, rest, history: []};
  for (const b of Object.values(boards)) snapshot(b);
  return {version: META_VERSION, formatId: formatId ?? null, through: -1, pending: {}, boards};
}

// An event's contribution: build key -> weight, from its finished tournament
// t and each entrant's sets (setsOf(id) -> sets, or null when unknown).
export function eventContribution(t, ev, setsOf, formatId) {
  const day2 = new Set(Object.values(t.swiss?.rows || {}).filter(r => r.day2).map(r => r.id));
  const cut = new Set((t.bracket?.seeds || []).filter(Boolean));
  const won = t.bracket?.champion ?? null;
  const out = {};
  for (const id of ev.players) {
    const sets = setsOf(id);
    if (!sets?.length) continue;
    const w = RESULT_WEIGHTS.entered + (day2.has(id) ? RESULT_WEIGHTS.day2 : 0) + (cut.has(id) ? RESULT_WEIGHTS.cut : 0) + (won === id ? RESULT_WEIGHTS.won : 0);
    for (const s of sets) { const k = buildKey(s, formatId); out[k] = (out[k] || 0) + w; }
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
  if (contribution && Object.keys(contribution).length) meta.pending[index] = contribution;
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
    if (!c) continue;
    delete meta.pending[i];
    const ev = calendar[i], board = meta.boards[boardOf(ev)];
    if (board) addToBoard(board, ev.week, c);
  }
}

function addToBoard(board, week, contribution) {
  if (week > board.week) {
    const f = 0.5 ** ((week - board.week) / HALF_LIFE);
    for (const k of Object.keys(board.w)) board.w[k] *= f;
    board.rest *= f;
    board.week = week;
  }
  for (const [k, v] of Object.entries(contribution)) board.w[k] = (board.w[k] || 0) + v;
  const sorted = Object.entries(board.w).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  board.w = Object.fromEntries(sorted.slice(0, BOARD_SIZE).map(([k, v]) => [k, round(v)]));
  board.rest = round(board.rest + sorted.slice(BOARD_SIZE).reduce((a, [, v]) => a + v, 0));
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

function snapshot(board) {
  const top = boardTop(board, HISTORY_SIZE).map(x => [x.key, Math.round(x.share * 1000) / 1000]);
  if (board.history.length > (board.from || 0) && board.history.at(-1).week === board.week) board.history[board.history.length - 1] = {week: board.week, top};
  else board.history.push({week: board.week, top});
}

// A build key as {species, item, ability, moves}.
export function buildParts(key) {
  const [species, item, ability, moves] = JSON.parse(key);
  return {species, item, ability, moves};
}
