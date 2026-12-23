// What the game keeps about finished events and seasons for its pages (final
// standings, past tournaments, player profiles, usage stats), next to the
// replays and outside the save (like replays.mjs):
//
//   <season dir>/<event id>.field.json.gz   one per closed event (eventRecord)
//   <season dir>/season.json.gz              one per finished season (seasonRecordFile)
//
// An event's record has every entrant's final place, match record, the round
// they dropped after (if they did) and the team they brought: an index into
// the event's regulation's AI team pool (the pool's size is kept to tell pools
// apart), or -1 for
// the human's own team, kept as text. A season's record has its calendar,
// results, CP finishes, invites, the Japan path, Worlds and each region's
// leaderboard, so pages can show it after the next season starts.
import {mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync, gunzipSync} from 'node:zlib';
import {tournamentPlacements} from './tournament.mjs';
import {leaderboard} from './season.mjs';
import {eventRegulation} from './config.mjs';
import {matchLabel, droppedAfter} from './career.mjs';

export const RECORD_VERSION = 1;
// Columns of an event record's players.
// day2: whether they made Day 2 (null when the event has none); older
// records lack it.
export const PLAYER_COLUMNS = Object.freeze(['id', 'place', 'w', 'l', 'd', 'team', 'dropped', 'rating', 'day2']);

const writeGz = (file, value) => {
  mkdirSync(join(file, '..'), {recursive: true});
  writeFileSync(file + '.tmp', gzipSync(JSON.stringify(value)));
  renameSync(file + '.tmp', file);
};
const readGz = file => (existsSync(file) ? JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) : null);

// Every entrant's record in finished tournament t: {id: {w, l, d, dropped,
// rating}}, top cut matches included. dropped: the last round they played
// before dropping, or null (droppedAfter in career.mjs).
export function finalRecords(t) {
  const rec = new Map();
  if (t.ladder) {
    for (const r of Object.values(t.ladder.rows)) rec.set(r.id, {w: r.w, l: r.l, d: r.d, dropped: null, rating: Math.round(r.rating), day2: null});
    return rec;
  }
  const drops = droppedAfter(t.swiss);
  const day2 = !!t.swiss.plan.day2;
  for (const r of Object.values(t.swiss.rows)) rec.set(r.id, {w: r.w, l: r.l, d: r.d, dropped: drops.get(r.id) ?? null, rating: null, day2: day2 ? !!r.day2 : null});
  for (const m of t.bracket?.matches || []) {
    if (!m.result || m.skipped) continue;
    if (m.winner === null) { rec.get(m.a).d++; rec.get(m.b).d++; continue; }
    rec.get(m.winner).w++;
    rec.get(m.loser).l++;
  }
  return rec;
}

// Edited teams (Team builder.4): edits(id) gives the [slot, set] swaps a
// player made to their pool team, or null; records keep them by id under
// `edits` (missing in records made before edits).
const editsOf = (ids, edits) => {
  const out = {};
  for (const id of ids) { const e = edits(id); if (e?.length) out[id] = e; }
  return Object.keys(out).length ? out : null;
};

// The record of finished tournament t of open event ev. team(id) gives the
// pool index of the team a player brought (-1 for the human's own, null if
// unknown); humanTeam: the human's {title, text} if they played.
export function eventRecord(t, ev, {team = () => null, edits = () => null, poolSize = null, humanTeam = null} = {}) {
  const rec = finalRecords(t);
  const players = tournamentPlacements(t).map(({id, place}) => {
    const r = rec.get(id);
    return [id, place, r.w, r.l, r.d, team(id) ?? null, r.dropped, r.rating, r.day2];
  });
  const bracket = t.bracket && {type: t.bracket.type, size: t.bracket.size, matches: t.bracket.matches.filter(m => m.a !== null && !m.skipped && m.result)
    .map(m => ({label: matchLabel(t, m), bracket: m.bracket, round: m.round, a: m.a, b: m.b, winner: m.winner, games: m.result.games ?? null}))};
  return {version: RECORD_VERSION, event: ev.id, kind: ev.kind, field: ev.players.length, format: ev.format, regulation: eventRegulation(ev), pool: poolSize,
    columns: PLAYER_COLUMNS, players, bracket: bracket || null, humanTeam, edits: editsOf(ev.players, edits)};
}

const eventFile = (dir, eventId) => join(dir, `${eventId}.field.json.gz`);
export const writeEventRecord = (dir, record) => writeGz(eventFile(dir, record.event), record);
export const readEventRecord = (dir, eventId) => readGz(eventFile(dir, eventId));

// The event in progress as a usage record (usage.mjs): every entrant and
// their team, who made Day 2 and who is in the top cut so far. live.day2 and
// live.cut say whether those stages have started.
export function liveEventRecord(t, ev, {team = () => null, edits = () => null, poolSize = null, humanTeam = null} = {}) {
  const swiss = t.swiss, rows = swiss?.rows || {};
  const day2Started = !!swiss?.plan.day2 && (swiss.phase === 'day2' || !!t.bracket);
  const cutIds = new Set((t.bracket?.seeds || []).filter(Boolean));
  const players = ev.players.map(id => [id, null, null, null, null, team(id) ?? null, null, null,
    swiss?.plan.day2 ? (day2Started ? !!rows[id]?.day2 : null) : null, cutIds.has(id)]);
  return {version: RECORD_VERSION, event: ev.id, kind: ev.kind, field: ev.players.length, format: ev.format, regulation: eventRegulation(ev), pool: poolSize,
    columns: [...PLAYER_COLUMNS, 'cut'], players, bracket: null, humanTeam, edits: editsOf(ev.players, edits), live: {day2: day2Started, cut: cutIds.size > 0}};
}

// Rows of an event record as objects.
export const recordRows = record => record.players.map(row => Object.fromEntries(record.columns.map((k, i) => [k, row[i]])));

// player id -> [{event, kind, field, place, w, l, d, team, pool, edits}] over
// every event record in a season's directory (events closed before records
// were kept are missing). The human's own team adds teamTitle and teamText.
export function playerEvents(dir) {
  const out = new Map();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.field.json.gz')) continue;
    const r = readGz(join(dir, f));
    if (!r) continue;
    for (const row of r.players) {
      const [id, place, w, l, d, team] = row;
      if (!out.has(id)) out.set(id, []);
      out.get(id).push({event: r.event, kind: r.kind, field: r.field, place, w, l, d, team, pool: r.pool, regulation: eventRegulation(r), edits: r.edits?.[id] ?? null,
        ...(team === -1 ? {teamTitle: r.humanTeam?.title ?? null, teamText: r.humanTeam?.text ?? ''} : {})});
    }
  }
  return out;
}

// ---- Seasons ----

// A finished season for the archive: what the pages show of it later.
export function seasonArchive(season, world, config) {
  const leaderboards = {};
  for (const [code, r] of Object.entries(config.regions)) {
    if (r.worlds.from === 'leaderboard') leaderboards[code] = leaderboard(season, world, config, code).map(x => [x.id, x.cp]);
  }
  return {version: RECORD_VERSION, year: season.year,
    calendar: season.calendar.map(e => ({index: e.index, id: e.id, name: e.name, kind: e.kind, region: e.region, date: e.date, regulation: eventRegulation(e), online: !!e.online})),
    results: season.results, finishes: season.finishes, invites: season.invites, japan: season.japan, worlds: season.worlds, leaderboards,
    // The meta boards' weekly top builds (meta-board.mjs), when the season kept them.
    meta: season.meta ? Object.fromEntries(Object.entries(season.meta.boards).map(([code, b]) => [code, b.history])) : null};
}

const seasonFile = dir => join(dir, 'season.json.gz');
export const writeSeasonArchive = (dir, archive) => writeGz(seasonFile(dir), archive);
export const readSeasonArchive = dir => readGz(seasonFile(dir));
