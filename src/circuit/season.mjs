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
// Events open in calendar order. openEvent draws an event's entrants only
// when it opens, so the travel cap and the one-event-a-weekend rule see every
// earlier entry; within a weekend, Internationals and the Japan
// Championships take their players before Regionals, and Regionals before
// Locals. The season is plain data for saves, and every draw is seeded from
// the season seed and the event id, so a season replays identically.
//
// Entries never depend on results, except at the Japan Championships (the
// qualifier's top 128) and Worlds (everything). So openEvent(..., {ahead:
// true}) opens later events while earlier ones are still being played, and
// closeEvent takes events in any order: the season comes out the same
// whatever order they finish in (playSeason uses this to keep the battle
// workers busy with several top cuts at once).
//
// The human (world players with `human: true`) picks their own events:
// register(season, world, config, id, eventId) before the event opens, under
// the same rules as everyone else (entryStatus says which events are open to
// them and why not). They enter the Japan Championships and Worlds by
// qualifying, unless they decline. Nothing is drawn for them, so the other
// players' entries are the same whatever the human does.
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
import {championshipPoints, countedPoints, regulationAt, eventRegulation, eventFormatId} from './config.mjs';
import {eventFormat} from './formats.mjs';
import {closeMeta, metaRead, pruneReads, readSettled, attachRead} from './meta-board.mjs';
import {teamBuildingLevel} from './world.mjs';
import {ladderQualifiers} from './ladder.mjs';
import {createTournament, runTournament, tournamentPlacements} from './tournament.mjs';
import {attributeStrength, strengthResolver, teamQuality, STRENGTH_MODEL} from './strength.mjs';

export const SEASON_VERSION = 3;
// An event with fewer entrants than this is cancelled.
export const MIN_FIELD = 4;
const PREMIER = new Set(['regional', 'international']);
// Events whose entrants come from earlier results: they open only once every
// earlier event has closed.
const FROM_RESULTS = new Set(['japanChampionship', 'worlds']);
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
    name: eventName(config, e), date: weekDate(year, e.week), regulation: regulationAt(config, year, e.week), ...e}));
}

export function createSeason(world, config, {seed} = {}) {
  if (!Number.isInteger(seed)) throw Error('createSeason needs a whole-number seed');
  return {kind: 'season', version: SEASON_VERSION, year: world.year, seed: seed >>> 0,
    // next: the calendar index of the next event to open. open: events opened
    // and not closed yet, in calendar order.
    calendar: seasonCalendar(config, world.year), next: 0, open: [],
    // Per player: the week of their latest entry, foreign premier events
    // entered, events entered, and finishes [calendar index, place, CP] kept
    // when they earned CP or made the cut.
    lastWeek: {}, travel: {}, attended: {}, finishes: {},
    // Direct invites: player -> {event: calendar index, place}.
    invites: {},
    // The human's registrations: player -> {event id: true}. For the Japan
    // Championships and Worlds, false means they decline the place.
    entries: {},
    japan: {qualifiers: null, worlds: null},
    results: [], worlds: null, complete: false};
}

// Opens the next event, drawing its entrants, and returns it:
// {id, index, name, kind, region, week, date, seed, players, format}.
// Returns the earliest open event until it is closed, and null once the
// season is over. With {ahead: true} it opens the next event even while
// others are open, and returns null when that event must wait for the open
// ones to close (Japan Championships, Worlds) or the season has no events
// left to open. limit: a calendar index; events from it on stay closed, and
// null is returned when only they are left.
export function openEvent(season, world, config, {ahead = false, restart = null, limit = Infinity} = {}) {
  if (!ahead && season.open.length) return season.open[0];
  const residence = residences(world);
  while (season.next < season.calendar.length) {
    if (season.next >= limit) return null;
    const ev = season.calendar[season.next];
    if (FROM_RESULTS.has(ev.kind) && season.open.length) return null;
    // With meta boards, an event opens once every event it reads has closed.
    if (season.meta && ahead && !readSettled(season.open, ev.week)) return null;
    let players = ev.kind === 'worlds' ? openWorlds(season, world, config) : entrants(season, world, config, ev);
    if (FROM_RESULTS.has(ev.kind)) players = players.filter(id => season.entries[id]?.[ev.id] !== false);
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
    const open = {id: ev.id, index: ev.index, name: ev.name, kind: ev.kind, region: ev.region, week: ev.week, date: ev.date,
      regulation: eventRegulation(ev), seed: hash(season.seed, 'event', ev.id), players, format: eventFormat(config, ev.kind, players.length)};
    // The meta boards as players saw them when choosing teams (meta-board.mjs);
    // cancelled events are applied first (restart: as for closeEvent).
    if (season.meta) closeMeta(season.meta, season.calendar, ev.index, null, i => !!season.results[i], restart);
    const read = season.meta ? metaRead(season.meta, season.calendar, ev.week, eventFormatId(ev)) : null;
    if (read) attachRead(season.meta, Object.assign(open, {read: read.through}));
    season.open.push(open);
    season.next++;
    if (season.meta) pruneReads(season.meta, Math.min(...season.open.map(o => o.week), season.calendar[season.next]?.week ?? Infinity));
    return open;
  }
  if (!season.open.length) { season.complete = true; pruneReads(season.meta, null); }
  return null;
}

function entrants(season, world, config, ev) {
  const free = id => ev.online || season.lastWeek[id] !== ev.week;
  if (ev.kind === 'japanChampionship') return (season.japan.qualifiers || []).filter(free);
  const host = config.regions[ev.region];
  const r = rng(hash(season.seed, 'entry', ev.id));
  const out = [];
  for (const p of world.players) {
    // The human enters what they registered for, if the rules still allow it.
    if (p.human) {
      if (season.entries[p.id]?.[ev.id] === true && !entryBlock(season, config, p, ev)) out.push(p.id);
      continue;
    }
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

// Why player p may not enter calendar event ev, or null if they may: the
// region lock, home-only events (Locals, the Japan qualifier), a weekend
// already taken (one event a weekend; online events take none) and the travel
// cap. With `planned`, the player's registrations for events not yet open
// count too, so registering never promises more than the rules allow later.
function entryBlock(season, config, p, ev, {planned = false} = {}) {
  const host = config.regions[ev.region];
  const home = p.residence === ev.region;
  if (!home && host.regionLocked) return 'region-locked';
  if (!home && (ev.kind === 'local' || ev.kind === 'japanQualifier')) return 'home-only';
  const mine = planned ? registeredAhead(season, p.id).filter(e => e.id !== ev.id) : [];
  if (!ev.online && (season.lastWeek[p.id] === ev.week || mine.some(e => !e.online && e.week === ev.week))) return 'weekend';
  if (PREMIER.has(ev.kind) && !home) {
    const travel = (season.travel[p.id] || 0) + mine.filter(e => PREMIER.has(e.kind) && e.region !== p.residence).length;
    if (travel >= config.travelCap) return 'travel-cap';
  }
  return null;
}

// Calendar events not yet open that player id has registered for.
function registeredAhead(season, id) {
  const mine = season.entries[id] || {};
  return season.calendar.filter(e => e.index >= season.next && mine[e.id] === true && !FROM_RESULTS.has(e.kind));
}

// Whether player id (the human) can register for calendar event ev:
// {state, registered, reason}. state is 'open' (they may register or
// withdraw), 'blocked' (reason: 'region-locked', 'home-only', 'weekend' or
// 'travel-cap'), 'qualification' (Japan Championships and Worlds: entered by
// qualifying; registered false means they declined) or 'closed' (the event
// has opened or is over; registered says whether they asked to enter).
export function entryStatus(season, world, config, id, ev) {
  const p = world.players.find(x => x.id === id);
  if (!p) throw Error('Unknown player: ' + id);
  const mine = season.entries[id]?.[ev.id];
  if (FROM_RESULTS.has(ev.kind)) {
    // Only a region-locked region's residents can qualify for its championship.
    const host = ev.region && config.regions[ev.region];
    if (host && host.regionLocked && p.residence !== ev.region) return {state: 'blocked', registered: false, reason: 'region-locked'};
    return {state: ev.index < season.next ? 'closed' : 'qualification', registered: mine !== false, reason: null};
  }
  if (ev.index < season.next) return {state: 'closed', registered: mine === true, reason: null};
  const reason = entryBlock(season, config, p, ev, {planned: true});
  return {state: reason && mine !== true ? 'blocked' : 'open', registered: mine === true, reason};
}

// Registers player id (the human) for an event that has not opened, or
// withdraws them (enter false). For the Japan Championships and Worlds, enter
// false declines a place they qualify for and enter true takes it back.
export function register(season, world, config, id, eventId, enter = true) {
  const ev = season.calendar.find(e => e.id === eventId);
  if (!ev) throw Error('Unknown event: ' + eventId);
  const p = world.players.find(x => x.id === id);
  if (!p?.human) throw Error('Only the human player registers for events');
  const status = entryStatus(season, world, config, id, ev);
  if (status.state === 'closed') throw Error(`${ev.name} has already started`);
  const mine = (season.entries[id] ??= {});
  if (status.state === 'qualification') {
    if (enter) delete mine[ev.id]; else mine[ev.id] = false;
    return entryStatus(season, world, config, id, ev);
  }
  if (!enter) { delete mine[ev.id]; return entryStatus(season, world, config, id, ev); }
  if (status.reason) throw Error(`Cannot enter ${ev.name}: ${BLOCK_REASONS[status.reason]}`);
  mine[ev.id] = true;
  return entryStatus(season, world, config, id, ev);
}

export const BLOCK_REASONS = Object.freeze({
  'region-locked': 'the region\'s events are for its residents only',
  'home-only': 'this event is for residents of the region only',
  'weekend': 'you already have an event that weekend',
  'travel-cap': 'you have reached the cap on Regionals and Internationals outside your region',
});

// Whether the human will enter calendar event ev when it opens, as far as is
// known before it opens: registered (and still allowed), or qualified for the
// Japan Championships or Worlds (not declined). Qualification for those is
// known only once every earlier event has closed.
export function humanEnters(season, world, config, id, ev) {
  const p = world.players.find(x => x.id === id);
  const mine = season.entries[id]?.[ev.id];
  if (ev.kind === 'japanChampionship') return mine !== false && (season.japan.qualifiers || []).includes(id);
  if (ev.kind === 'worlds') return mine !== false && worldsField(season, world, config).some(e => e.id === id);
  return mine === true && !entryBlock(season, config, p, ev);
}

// Records a finished event (the tournament made from an open event), in
// any order.
// contribution: the event's meta board contribution (eventContribution in
// meta-board.mjs), for seasons that keep a meta (season.meta).
export function closeEvent(season, config, t, {contribution = null, restart = null} = {}) {
  const at = season.open.findIndex(e => e.id === t.id);
  if (at < 0) throw Error('closeEvent needs the tournament of an open event');
  const open = season.open[at];
  const placements = tournamentPlacements(t);
  const kind = config.eventKinds[open.kind];
  const field = open.players.length;
  const table = kind.points ? config.championshipPoints[kind.points] : null;
  const cut = open.format.cut?.size || 0;
  // Finishes stay in calendar order and a player keeps the invite of their
  // earliest event, whatever order events close in.
  for (const {id, place} of placements) {
    const points = table ? championshipPoints(table, place, field) : 0;
    if (!(points > 0 || place <= cut)) continue;
    const list = (season.finishes[id] ??= []);
    list.push([open.index, place, points]);
    if (list.length > 1 && list.at(-2)[0] > open.index) list.sort((x, y) => x[0] - y[0]);
  }
  for (const {id, place} of placements)
    if (place <= (kind.directInvites || 0) && !(season.invites[id]?.event < open.index)) season.invites[id] = {event: open.index, place};
  if (open.kind === 'japanQualifier') season.japan.qualifiers = ladderQualifiers(t.ladder, open.format.qualify);
  if (open.kind === 'japanChampionship') season.japan.worlds = placements.slice(0, config.regions[open.region].worlds.spots).map(p => p.id);
  const result = {field, winner: placements[0].id, top: placements.slice(0, 8).map(p => p.id)};
  if (open.kind === 'worlds') Object.assign(season.worlds, {champion: result.winner, top: result.top});
  season.results[open.index] = result;
  season.open.splice(at, 1);
  if (season.meta) closeMeta(season.meta, season.calendar, open.index, contribution, i => !!season.results[i], restart);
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

// The part of each player's team quality that follows their Team Building
// rating (Elo). With the config's team building correlation r, a player whose
// Team Building level (teamBuildingLevel in world.mjs: the log of the rating
// before rounding, so about normal) is z standard deviations above the pool's
// mean brings teams r·z team-quality SDs better on average (none without a
// config).
// The human brings their own team, so their edge is 0 and they are left out of
// the pool's mean and spread.
export function teamEdges(world, config) {
  const r = teamBuildingCorrelation(config);
  const skill = r ? new Map(world.players.filter(p => !p.human).map(p => [p.id, teamBuildingLevel(p, config)])) : new Map();
  if (!r || !STRENGTH_MODEL.teamSd || !skill.size) return new Map(world.players.map(p => [p.id, 0]));
  const xs = [...skill.values()];
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length) || 1;
  return new Map(world.players.map(p => [p.id, p.human ? 0 : r * STRENGTH_MODEL.teamSd * (skill.get(p.id) - mean) / sd]));
}

// Elo strength of every player, for quick resolve: their battling attributes
// plus their team edge (teamEdges).
// The config's quickResolve skillScale and teamScale weigh the two parts;
// regulation picks its own team scale, if it has one (eventResolver needs the
// strengths for its event's regulation).
export function playerStrengths(world, config, regulation = null) {
  const edges = teamEdges(world, config), {skillScale, teamScale} = resultWeights(config, regulation);
  return new Map(world.players.map(p => [p.id, skillScale * attributeStrength(p.battling) + teamScale * edges.get(p.id)]));
}

// How much battling skill and team quality count in quick resolve, against
// the strength fit from AI games (config quickResolve; 1 and 1 leave the fit
// as it is). Set on real results (Circuit.9 on M-C, Circuit.10 on M-A, which
// has a team scale of its own in quickResolve.regulations).
export const resultWeights = (config, regulation = null) => {
  const q = config?.quickResolve || {};
  return {skillScale: q.skillScale ?? 1, teamScale: q.regulations?.[regulation]?.teamScale ?? q.teamScale ?? 1};
};

const teamBuildingCorrelation = config => config?.quickResolve?.teamBuildingCorrelation ?? 0;
// SD of the part of team quality drawn afresh each event.
const eventTeamSd = config => STRENGTH_MODEL.teamSd * Math.sqrt(1 - teamBuildingCorrelation(config) ** 2);

// Quick resolve for one event: strength is playerStrengths(world, config).
// The rest of each player's team quality is drawn once for the event, from its
// seed.
// fit: each player's meta fit in the event (Elo, circuitEngine's metaFit), if any.
// strength must be playerStrengths for the event's regulation.
export function eventResolver(strength, ev, config, fit = null) {
  const {teamScale} = resultWeights(config, eventRegulation(ev));
  return strengthResolver(fit ? id => strength.get(id) + teamScale * (fit.get(id) || 0) : id => strength.get(id),
    {event: ev.seed, teamSd: teamScale * eventTeamSd(config)});
}

// The whole quality (Elo) of the team a player brings to an event, as quick
// resolve sees it: their team edge plus the event's draw. Fully simulated
// matches pick a real team to match it (src/circuit/teams.mjs).
export function eventTeamQuality(edges, ev, id, config) {
  return edges.get(id) + teamQuality(ev.seed, id, eventTeamSd(config));
}

// The team rating a fully simulated match picks a player's team by
// (teamPicker in teams.mjs). Team ratings are estimates: a team's true quality
// spreads around its rating by the ratings' posterior SD v. So targets have SD
// s = √(teamSd² - v²) (the picker's ratingSd) and follow Team Building at r·teamSd/s
// (at most 1), which gives the picked teams' true quality quick resolve's SD
// teamSd and Team Building link r. It uses the same rating and event draw as
// eventTeamQuality, so the two agree on who brings the better team; with exact
// ratings (s = teamSd) it is eventTeamQuality.
export function pickTeamQuality(edges, ev, id, config, ratingSd = STRENGTH_MODEL.teamSd) {
  const sd = STRENGTH_MODEL.teamSd, r = teamBuildingCorrelation(config), s = Math.min(sd, ratingSd);
  if (!(s > 0)) return 0;
  const sharp = Math.min(1, r * sd / s), z = r ? edges.get(id) / (r * sd) : 0;
  return s * (sharp * z + Math.sqrt(1 - sharp * sharp) * teamQuality(ev.seed, id, 1));
}

// Which of the teams with the same rating a player brings (teamPicker's u).
export const teamTieBreak = (ev, id) => rng(hash(ev.seed, 'team-pick', id))();

// Plays a whole season with quick-resolved matches (eventResolver), or with
// resolve(match) for every event when it is given.
export function runSeason(world, config, {seed, resolve} = {}) {
  const season = createSeason(world, config, {seed});
  const strengths = new Map(), strength = reg => {
    if (!strengths.has(reg)) strengths.set(reg, playerStrengths(world, config, reg));
    return strengths.get(reg);
  };
  for (let ev; (ev = openEvent(season, world, config)); ) {
    const t = createTournament({id: ev.id, seed: ev.seed, players: ev.players.map(id => ({id})), format: ev.format});
    runTournament(t, resolve || eventResolver(strength(eventRegulation(ev)), ev, config));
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
