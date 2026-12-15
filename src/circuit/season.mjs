// One season of the circuit: the calendar, who enters each event,
// Championship Points, leaderboards, direct invites, the Japan path and
// Worlds.
//
//   const season = createSeason(world, config, {seed});
//   for (let ev; (ev = openEvent(season, world, config)); ) {
//     const t = createTournament({id: ev.id, seed: ev.seed, players: ev.players.map(id => ({id})), format: ev.format});
//     runTournament(t, resolve);       // or drive it with nextMatches / reportMatch
//     closeEvent(season, config, t);
//   }
//   seasonSummary(season, world, config)
//
// runSeason does all of that with quick-resolved matches.
//
// Events run in calendar order. openEvent draws an event's entrants only when
// it opens, so the travel cap and the one-event-a-weekend rule see every
// earlier entry; within a weekend, Internationals and the Japan
// Championships take their players before Regionals, and Regionals before
// Locals. The season is plain data for saves, and every draw is seeded from
// the season seed and the event id, so a season replays identically.
//
// Rules (design doc, "Circuit by region" and "Worlds"):
// - Attendance comes from the player's tier (config.players.tiers). Locals
//   are home only; Regionals and Internationals take foreign players up to
//   the travel cap of foreign events a season. A region-locked region's
//   events take only its residents, but its residents may travel.
// - CP earned anywhere counts on the player's home (residence) leaderboard,
//   with the best finish limits. A region without a leaderboard (Japan)
//   qualifies through its championship instead.
// - Regional winners and International top 4 get direct invites, on top of
//   their region's CP spots unless directInvitesCountAgainstZone is set.
import {rng, hash} from '../util.mjs';
import {championshipPoints, countedPoints} from './config.mjs';
import {eventFormat} from './formats.mjs';
import {ladderQualifiers} from './ladder.mjs';
import {createTournament, runTournament, tournamentPlacements} from './tournament.mjs';
import {attributeStrength, strengthResolver, STRENGTH_MODEL} from './strength.mjs';

export const SEASON_VERSION = 1;
// An event with fewer entrants than this is cancelled.
export const MIN_FIELD = 4;
const PREMIER = new Set(['regional', 'international']);
// Within a weekend, the order events take their players.
const PRIORITY = {international: 0, japanChampionship: 1, regional: 2, local: 3, japanQualifier: 4, worlds: 5};

// Week 0 is the first Saturday of September before the season's year.
export function weekDate(year, week) {
  const first = new Date(Date.UTC(year - 1, 8, 1));
  first.setUTCDate(1 + (6 - first.getUTCDay() + 7) % 7);
  return new Date(first.getTime() + week * 7 * 86400000).toISOString().slice(0, 10);
}

// count events spread evenly over the weeks of span = [first, last], leaving
// out `busy` weeks (the region's own Regionals and Internationals) while any
// week is left.
function spread(count, [from, to], busy) {
  let weeks = [];
  for (let w = from; w <= to; w++) if (!busy.has(w)) weeks.push(w);
  if (!weeks.length) weeks = Array.from({length: to - from + 1}, (_, i) => from + i);
  return Array.from({length: count}, (_, i) => weeks[Math.floor(i * weeks.length / count)]);
}

function eventName(config, e) {
  const region = config.regions[e.region]?.name;
  switch (e.kind) {
    case 'local': return `${region} Local ${e.number}`;
    case 'regional': return `${e.place || region} Regional`;
    case 'international': return `${region} International`;
    case 'japanQualifier': return 'Japan Qualifier';
    case 'japanChampionship': return 'Japan Championships';
    case 'worlds': return 'World Championships';
    default: return `${region} ${e.kind} ${e.number}`;
  }
}

// Every event of the season in the order they run.
export function seasonCalendar(config, year) {
  const regionOrder = Object.keys(config.regions);
  const events = [];
  for (const [region, r] of Object.entries(config.regions)) {
    const premierWeeks = new Set(Object.entries(r.events).filter(([kind]) => PREMIER.has(kind)).flatMap(([, e]) => e.weeks || []));
    for (const [kind, e] of Object.entries(r.events)) {
      const weeks = e.weeks || spread(e.count, e.span, premierWeeks);
      weeks.forEach((week, i) => events.push({region, kind, number: i + 1, week, place: e.places?.[i] ?? null, online: !!e.online}));
    }
  }
  events.push({region: null, kind: 'worlds', number: 1, week: config.worlds.week, place: null, online: false});
  events.sort((a, b) => a.week - b.week || PRIORITY[a.kind] - PRIORITY[b.kind]
    || regionOrder.indexOf(a.region) - regionOrder.indexOf(b.region) || a.number - b.number);
  return events.map((e, index) => ({index, id: e.region ? `${year}-${e.region}-${e.kind}-${e.number}` : `${year}-${e.kind}`,
    name: eventName(config, e), date: weekDate(year, e.week), ...e}));
}

export function createSeason(world, config, {seed} = {}) {
  if (!Number.isInteger(seed)) throw Error('createSeason needs a whole-number seed');
  return {kind: 'season', version: SEASON_VERSION, year: world.year, seed: seed >>> 0,
    calendar: seasonCalendar(config, world.year), next: 0, open: null,
    // Per player: the week of their latest entry, foreign premier events
    // entered, events entered, and finishes [calendar index, place, CP] kept
    // when they earned CP or made the cut.
    lastWeek: {}, travel: {}, attended: {}, finishes: {},
    // Direct invites: player -> {event: calendar index, place}.
    invites: {},
    japan: {qualifiers: null, worlds: null},
    results: [], worlds: null, complete: false};
}

// Opens the next event, drawing its entrants, and returns it:
// {id, index, name, kind, region, week, date, seed, players, format}.
// Returns the same event until it is closed, and null once the season is over.
export function openEvent(season, world, config) {
  if (season.open) return season.open;
  const residence = residences(world);
  while (season.next < season.calendar.length) {
    const ev = season.calendar[season.next];
    const players = ev.kind === 'worlds' ? openWorlds(season, world, config) : entrants(season, world, config, ev);
    // Registration order is the last Swiss tiebreak, so it is drawn at random
    // (Japan Championships players keep their qualifier ranking).
    if (ev.kind !== 'japanChampionship') shuffle(players, rng(hash(season.seed, 'order', ev.id)));
    if (players.length < MIN_FIELD) {
      season.results[ev.index] = {field: players.length, cancelled: true};
      season.next++;
      continue;
    }
    for (const id of players) {
      if (!ev.online) season.lastWeek[id] = ev.week;
      season.attended[id] = (season.attended[id] || 0) + 1;
      if (PREMIER.has(ev.kind) && residence.get(id) !== ev.region) season.travel[id] = (season.travel[id] || 0) + 1;
    }
    season.open = {id: ev.id, index: ev.index, name: ev.name, kind: ev.kind, region: ev.region, week: ev.week, date: ev.date,
      seed: hash(season.seed, 'event', ev.id), players, format: eventFormat(config, ev.kind, players.length)};
    return season.open;
  }
  season.complete = true;
  return null;
}

function entrants(season, world, config, ev) {
  const free = id => ev.online || season.lastWeek[id] !== ev.week;
  if (ev.kind === 'japanChampionship') return (season.japan.qualifiers || []).filter(free);
  const host = config.regions[ev.region];
  const r = rng(hash(season.seed, 'entry', ev.id));
  const out = [];
  for (const p of world.players) {
    const home = p.residence === ev.region;
    if (!home && (host.regionLocked || ev.kind === 'local' || ev.kind === 'japanQualifier')) continue;
    const a = config.players.tiers[p.tier].attendance;
    const chance = ev.kind === 'local' ? a.localsPerSeason / host.events.local.count
      : ev.kind === 'regional' ? (home ? a.homeRegional : a.foreignRegional)
      : ev.kind === 'international' ? (home ? a.homeInternational : a.foreignInternational)
      : ev.kind === 'japanQualifier' ? a.japanQualifier
      : 0;
    if (!(r() < chance) || !free(p.id)) continue;
    if (!home && (season.travel[p.id] || 0) >= config.travelCap) continue;
    out.push(p.id);
  }
  return out;
}

// Records a finished event (the tournament made from openEvent's event).
export function closeEvent(season, config, t) {
  const open = season.open;
  if (!open || t.id !== open.id) throw Error('closeEvent needs the tournament of the open event');
  const placements = tournamentPlacements(t);
  const kind = config.eventKinds[open.kind];
  const field = open.players.length;
  const table = kind.points ? config.championshipPoints[kind.points] : null;
  const cut = open.format.cut?.size || 0;
  for (const {id, place} of placements) {
    const points = table ? championshipPoints(table, place, field) : 0;
    if (points > 0 || place <= cut) (season.finishes[id] ??= []).push([open.index, place, points]);
  }
  for (const {id, place} of placements)
    if (place <= (kind.directInvites || 0) && !season.invites[id]) season.invites[id] = {event: open.index, place};
  if (open.kind === 'japanQualifier') season.japan.qualifiers = ladderQualifiers(t.ladder, open.format.qualify);
  if (open.kind === 'japanChampionship') season.japan.worlds = placements.slice(0, config.regions[open.region].worlds.spots).map(p => p.id);
  const result = {field, winner: placements[0].id, top: placements.slice(0, 8).map(p => p.id)};
  if (open.kind === 'worlds') Object.assign(season.worlds, {champion: result.winner, top: result.top});
  season.results[open.index] = result;
  season.open = null;
  season.next++;
  return result;
}

// A region's CP leaderboard: residents with CP, best first. Ties go to the
// better single finish, then to a seeded draw.
export function leaderboard(season, world, config, region) {
  const rows = [];
  for (const p of world.players) {
    const f = season.finishes[p.id];
    if (p.residence !== region || !f) continue;
    const {total} = countedPoints(config, f.map(([index, , points]) => ({kind: season.calendar[index].kind, points})));
    if (total > 0) rows.push({id: p.id, cp: total, best: Math.max(...f.map(x => x[2]))});
  }
  return rows.sort((a, b) => b.cp - a.cp || b.best - a.best || hash(season.seed, 'tie', a.id) - hash(season.seed, 'tie', b.id));
}

// Who qualifies for Worlds as things stand: [{id, path, region, cp?}] with
// path 'japan' (championship spots), 'invite' (direct invite) or 'cp'.
export function worldsField(season, world, config) {
  const residence = residences(world);
  const field = new Map();
  for (const [code, r] of Object.entries(config.regions))
    if (r.worlds.from === 'japanChampionship') for (const id of season.japan.worlds || []) field.set(id, {id, path: 'japan', region: code});
  const invites = Object.entries(season.invites).sort((a, b) => a[1].event - b[1].event || a[1].place - b[1].place);
  for (const [id] of invites) if (!field.has(id)) field.set(id, {id, path: 'invite', region: residence.get(id)});
  for (const [code, r] of Object.entries(config.regions)) {
    if (r.worlds.from !== 'leaderboard') continue;
    let taken = config.directInvitesCountAgainstZone
      ? [...field.values()].filter(e => e.path === 'invite' && e.region === code).length : 0;
    for (const row of leaderboard(season, world, config, code)) {
      if (taken >= r.worlds.spots) break;
      if (field.has(row.id)) continue;
      field.set(row.id, {id: row.id, path: 'cp', region: code, cp: row.cp});
      taken++;
    }
  }
  return [...field.values()];
}

function openWorlds(season, world, config) {
  const field = worldsField(season, world, config);
  season.worlds = {field, champion: null, top: null};
  return field.map(e => e.id);
}

const residences = world => new Map(world.players.map(p => [p.id, p.residence]));

function shuffle(xs, r) {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

// Elo strength of every player, for quick resolve: their battling attributes,
// plus the part of their team quality that follows skill. With the config's
// team skill correlation r, a player whose attribute strength is z standard
// deviations above the pool's mean brings teams r·z team-quality SDs better
// on average (none without a config).
export function playerStrengths(world, config) {
  const strength = new Map(world.players.map(p => [p.id, attributeStrength(p.battling)]));
  const r = teamSkillCorrelation(config);
  if (!r || !STRENGTH_MODEL.teamSd || !strength.size) return strength;
  const xs = [...strength.values()];
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length) || 1;
  for (const [id, s] of strength) strength.set(id, s + r * STRENGTH_MODEL.teamSd * (s - mean) / sd);
  return strength;
}

const teamSkillCorrelation = config => config?.quickResolve?.teamSkillCorrelation ?? 0;

// Quick resolve for one event: strength is playerStrengths(world, config).
// The rest of each player's team quality is drawn once for the event, from its
// seed.
export function eventResolver(strength, ev, config) {
  const r = teamSkillCorrelation(config);
  return strengthResolver(id => strength.get(id), {event: ev.seed, teamSd: STRENGTH_MODEL.teamSd * Math.sqrt(1 - r * r)});
}

// Plays a whole season with quick-resolved matches (eventResolver), or with
// resolve(match) for every event when it is given.
export function runSeason(world, config, {seed, resolve} = {}) {
  const season = createSeason(world, config, {seed});
  const strength = resolve ? null : playerStrengths(world, config);
  for (let ev; (ev = openEvent(season, world, config)); ) {
    const t = createTournament({id: ev.id, seed: ev.seed, players: ev.players.map(id => ({id})), format: ev.format});
    runTournament(t, resolve || eventResolver(strength, ev, config));
    closeEvent(season, config, t);
  }
  return season;
}

// What the season looked like: fields against their targets, the CP needed
// for a Worlds spot, the Worlds field by path and region, and the champions.
export function seasonSummary(season, world, config) {
  const byId = new Map(world.players.map(p => [p.id, p]));
  const fields = {};
  for (const ev of season.calendar) {
    const res = season.results[ev.index];
    if (!res) continue;
    const key = ev.region ? `${ev.region} ${ev.kind}` : ev.kind;
    const f = (fields[key] ??= {events: 0, cancelled: 0, total: 0, min: Infinity, max: 0,
      target: ev.region ? config.regions[ev.region].events[ev.kind].field : null});
    if (res.cancelled) { f.cancelled++; continue; }
    f.events++;
    f.total += res.field;
    f.min = Math.min(f.min, res.field);
    f.max = Math.max(f.max, res.field);
  }
  for (const f of Object.values(fields)) { f.mean = f.events ? Math.round(f.total / f.events) : 0; delete f.total; }
  const field = season.worlds?.field || worldsField(season, world, config);
  const regions = {};
  for (const [code, r] of Object.entries(config.regions)) {
    const mine = field.filter(e => e.region === code);
    const cp = mine.filter(e => e.path === 'cp');
    const tierShare = tier => cp.length ? cp.filter(e => byId.get(e.id)?.tier === tier).length / cp.length : null;
    regions[code] = {worlds: mine.length, byPath: count(mine.map(e => e.path)),
      lastSpotCP: cp.length ? Math.min(...cp.map(e => e.cp)) : null,
      cpQualifiersGrinders: tierShare('grinder'), cpQualifiersRegulars: tierShare('regular'),
      leaderboard: r.worlds.from === 'leaderboard' ? leaderboard(season, world, config, code).length : null};
  }
  const travel = Object.values(season.travel);
  return {year: season.year, complete: season.complete, fields, regions,
    worlds: {size: field.length, byPath: count(field.map(e => e.path)), champion: season.worlds?.champion ?? null, top: season.worlds?.top ?? null},
    travellers: travel.length, atTravelCap: travel.filter(n => n >= config.travelCap).length,
    attended: Object.keys(season.attended).length};
}

const count = xs => xs.reduce((m, x) => (m[x] = (m[x] || 0) + 1, m), {});
