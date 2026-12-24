// The circuit career (save version 2): the human as one more player in the
// generated circuit (circuit build step 6).
//
//   const state = newCircuitCareer({name, residence: 'NA', seed, team});
//   careerView(state, config)  // what the game shows
//
// The state is plain data for the save file: the world (every player, the
// human included), the current season, the human's event in progress
// (`active`: its tournament, the wave being played and its finished results),
// the human's own matches and finishes, past seasons and the news. Replays of
// fully simulated games are kept outside it (replays.mjs), under the career's
// id. CircuitController (controller.mjs) plays the career; this module holds
// the state and the views the game shows.
import {hash} from '../util.mjs';
import {DEVELOPMENT_FORMAT, getFormat, regulationFormat} from '../teams/formats.mjs';
import {championsEngine} from '../teams/champions-engine.mjs';
import {catalog} from '../teams/catalog.mjs';
import {initLibrary} from '../teams/library.mjs';
import {DEFAULT_CIRCUIT, championshipPoints, eventRegulation, regulationAt} from './config.mjs';
import {generateWorld, addHuman, addTeamBuilding, displayName, flag, HUMAN_ID} from './world.mjs';
import {createSeason, entryStatus, leaderboard, worldsField, BLOCK_REASONS} from './season.mjs';
import {tournamentPlacements} from './tournament.mjs';
import {swissStandings} from './swiss.mjs';
import {ladderStandings} from './ladder.mjs';
import {seasonStart, regulationStart, calendarMarks, inboxView} from './timeline.mjs';

export const CAREER_KIND = 'circuit-career';
export const CAREER_VERSION = 2;
export const START_YEAR = 2027;
export const NEWS_LIMIT = 50;

export const seasonSeed = (seed, year) => hash(seed, 'season', year);

// A new career: the world generated from `seed` with the human added, and the
// first season. team: the human's starting team (Showdown export text).
export function newCircuitCareer({name, residence, nationality, seed, team = '', config = DEFAULT_CIRCUIT,
  formatId = DEVELOPMENT_FORMAT, id} = {}) {
  if (!Number.isInteger(seed)) throw Error('A new career needs a whole-number seed');
  seed >>>= 0;
  const world = generateWorld(config, {seed, year: START_YEAR});
  const me = addHuman(world, config, {name, residence, nationality});
  const season = createSeason(world, config, {seed: seasonSeed(seed, world.year)});
  const state = {kind: CAREER_KIND, version: CAREER_VERSION, id: id ?? `career-${seed.toString(36)}`,
    circuit: config.version, formatId, seed,
    // The human's registered team, as the team library expects it.
    human: {id: HUMAN_ID, team: String(team).trim(), style: 'Custom'},
    world, season, today: seasonStart(world.year), inbox: [], active: null, matches: [], results: [], seasons: [],
    news: [`${displayName(me)} joins the ${config.regions[residence].name} circuit for the ${world.year} season.`]};
  initLibrary(state);
  return state;
}

// Throws unless state is a circuit career this engine can play. Players in
// saves made before Team Building get their rating here (addTeamBuilding).
export function checkCareer(state, config = DEFAULT_CIRCUIT) {
  if (state?.kind !== CAREER_KIND || state.version !== CAREER_VERSION) throw Error('Save is incompatible with this engine.');
  if (state.circuit !== config.version) throw Error('Save was made with another circuit config version.');
  addTeamBuilding(state.world, config);
  return state;
}

// Careers saved before regulations changed (Regulations.4) have events without
// one: those already opened were M-A, and the rest follow the schedule.
export function scheduleRegulations(state, config = DEFAULT_CIRCUIT) {
  const {season} = state;
  for (const ev of season.calendar) {
    if (!ev.regulation && ev.index >= season.next) ev.regulation = regulationAt(config, season.year, ev.week);
  }
  return state;
}

export const addNews = (state, line) => {
  state.news.unshift(line);
  if (state.news.length > NEWS_LIMIT) state.news.length = NEWS_LIMIT;
};

export const isHumanMatch = m => m.a === HUMAN_ID || m.b === HUMAN_ID;

// The match objects of a wave, by id, in the tournament's current phase.
export function waveMatches(t, ids) {
  const list = t.phase === 'ladder' ? t.ladder.matches : t.phase === 'cut' ? t.bracket.matches : t.swiss.matches;
  const byId = new Map(list.map(m => [m.id, m]));
  return ids.map(id => {
    const m = byId.get(id);
    if (!m) throw Error('Match is not in the current wave: ' + id);
    return m;
  });
}

// A short name for a match: "Round 3", "Quarterfinal", "Losers round 2"...
export function matchLabel(t, m) {
  if (m.session !== undefined) return `Session ${m.session}`;
  if (m.bracket) {
    if (m.bracket === 'F') return m.reset ? 'Grand final reset' : 'Grand final';
    if (m.bracket === 'L') return `Losers round ${m.round}`;
    const left = t.bracket.size / 2 ** (m.round - 1);
    const name = left === 2 ? 'Final' : left === 4 ? 'Semifinal' : left === 8 ? 'Quarterfinal' : `Top ${left}`;
    return t.bracket.type === 'double' ? `Winners ${name.toLowerCase()}` : name;
  }
  return m.phase === 'day2' ? `Round ${m.round} (Day 2)` : `Round ${m.round}`;
}

// The same label from a match id alone, for replays of closed events: Swiss
// '<event>-r3-12', bracket '<event>-cut-W2-0', ladder '<event>-s4-7',
// open ladder '2027-ladder-12'. cut is
// the event's top cut ({size, kind}), from its format.
export function labelFromId(matchId, cut) {
  const bracket = /-cut-([WLF])(\d+)-\d+$/.exec(matchId);
  if (bracket) {
    const [, side, round] = bracket;
    return matchLabel({bracket: {size: cut?.size || 8, type: cut?.kind || 'single'}},
      {bracket: side, round: Number(round), reset: side === 'F' && round === '2'});
  }
  const session = /-s(\d+)-\d+$/.exec(matchId);
  if (session) return `Session ${session[1]}`;
  const ladder = /-ladder-(\d+)$/.exec(matchId);
  if (ladder) return `Game ${ladder[1]}`;
  const round = /-r(\d+)-\d+$/.exec(matchId);
  return round ? `Round ${round[1]}` : matchId;
}

// Records the human's match once it is reported.
export function recordHumanMatch(state, ev, t, m, result) {
  const opponent = m.a === HUMAN_ID ? m.b : m.a;
  state.matches.push({id: m.id, event: ev.id, eventName: ev.name, year: state.season.year, phase: t.phase,
    label: matchLabel(t, m), opponent, bestOf: m.bestOf, games: result.games ?? null, winner: result.winner,
    full: !!result.full});
}

// The human's finish in a closed event: place, field, CP and match record.
export function humanFinish(state, config, ev, t) {
  const mine = tournamentPlacements(t).find(p => p.id === HUMAN_ID);
  const kind = config.eventKinds[ev.kind];
  const table = kind.points ? config.championshipPoints[kind.points] : null;
  const field = ev.players.length;
  const row = t.swiss?.rows[HUMAN_ID] || t.ladder?.rows[HUMAN_ID];
  const record = {w: row?.w || 0, l: row?.l || 0, d: row?.d || 0};
  for (const m of state.matches) {
    if (m.event !== ev.id || m.phase !== 'cut') continue;
    if (m.winner === HUMAN_ID) record.w++; else if (m.winner === null) record.d++; else record.l++;
  }
  return {year: state.season.year, event: ev.id, name: ev.name, kind: ev.kind, region: ev.region, date: ev.date,
    field, place: mine.place, cp: table ? championshipPoints(table, mine.place, field) : 0, record,
    cut: !!t.bracket?.seeds.includes(HUMAN_ID)};
}

export const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

// ---- Views ----

const playerIndex = world => new Map(world.players.map(p => [p.id, p]));

function person(byId, id) {
  const p = byId.get(id);
  if (!p) return {id, name: id, nationality: null, flag: '', region: null};
  return {id, name: displayName(p), nationality: p.nationality, flag: flag(p.nationality), region: p.residence};
}

const brief = ev => ev && {index: ev.index, id: ev.id, name: ev.name, kind: ev.kind, region: ev.region, date: ev.date,
  week: ev.week, regulation: eventRegulation(ev), online: !!ev.online, place: ev.place ?? null};

// Everything the game's main screens show, kept small: the calendar with the
// human's registrations and results, their event in progress, their
// qualification for Worlds, the top of their region's leaderboard, the news
// and past seasons. Longer lists have views of their own.
export function careerView(state, config = DEFAULT_CIRCUIT) {
  const {world, season} = state;
  const byId = playerIndex(world);
  const me = byId.get(HUMAN_ID);
  const library = state.teamLibrary;
  const next = season.calendar[season.next] ?? null;
  return {
    id: state.id, formatId: state.formatId, year: season.year,
    human: {...person(byId, HUMAN_ID), residence: me.residence, regionName: config.regions[me.residence].name,
      standIn: me.battling, team: library?.entries.find(e => e.id === library.activeId)?.name ?? null,
      registeredTeam: state.human.team},
    regulation: regulationView(state),
    // The team library, for the team builder.
    library,
    date: state.today,
    inbox: inboxView(state, config),
    marks: calendarMarks(state),
    season: {complete: season.complete, next: brief(next), events: season.calendar.length,
      closed: season.results.filter(Boolean).length},
    calendar: calendarView(state, config, byId),
    active: activeView(state, config, byId),
    qualification: qualificationView(state, config),
    leaderboard: config.regions[me.residence].worlds.from === 'leaderboard'
      ? leaderboardView(state, config, me.residence, {limit: 10}) : null,
    results: state.results.filter(r => r.year === season.year),
    news: state.news.slice(0, 30),
    seasons: state.seasons,
  };
}

// The regulation being played, the next one this season ({regulation, date} it
// begins) and, from the change until the human advances again, what
// changed: the Pokémon it adds and whether the registered team was brought
// over to it.
export function regulationView(state) {
  const {season} = state;
  const current = getFormat(state.formatId).regulation;
  const next = season.calendar.find(e => e.index >= season.next && eventRegulation(e) !== current);
  const c = state.regulationChange;
  const active = state.teamLibrary?.entries.find(e => e.id === state.teamLibrary.activeId);
  return {current, next: next ? {regulation: eventRegulation(next), date: regulationStart(next)} : null,
    change: c ? {...c, added: addedSpecies(c.from, c.to), updated: active?.formatId === state.formatId} : null};
}

// Names of the Pokémon that regulation `to` adds to `from`, formes listed only
// when their base species is not new.
const added = new Map();
export function addedSpecies(from, to) {
  const key = `${from} ${to}`;
  if (!added.has(key)) {
    const legal = regulation => catalog(regulationFormat(regulation)).species.filter(x => !x.banned).map(x => x.name);
    const before = new Set(legal(from));
    const names = legal(to).filter(x => !before.has(x));
    const {dex} = championsEngine(regulationFormat(to));
    added.set(key, names.filter(x => { const base = dex.species.get(x).baseSpecies; return base === x || !names.includes(base); }));
  }
  return added.get(key);
}

// Every event of the season: whether the human may enter (entryStatus), has
// registered, and how it went.
export function calendarView(state, config = DEFAULT_CIRCUIT, byId = playerIndex(state.world)) {
  const {season, world} = state;
  const finishes = new Map(state.results.filter(r => r.year === season.year).map(r => [r.event, r]));
  const open = new Set(season.open.map(e => e.id));
  return season.calendar.map(ev => {
    const entry = entryStatus(season, world, config, HUMAN_ID, ev);
    const res = season.results[ev.index];
    const mine = finishes.get(ev.id);
    return {...brief(ev), entry: {...entry, why: entry.reason ? BLOCK_REASONS[entry.reason] : null},
      playing: open.has(ev.id),
      result: res ? (res.cancelled ? {cancelled: true, field: res.field}
        : {field: res.field, winner: person(byId, res.winner)}) : null,
      mine: mine ? {place: mine.place, field: mine.field, cp: mine.cp, record: mine.record} : null};
  });
}

// The human's event in progress: the event, where the tournament stands, the
// human's record and standing, their pairing in the wave being played (if
// any), their matches so far, the top of the standings and the bracket.
export function activeView(state, config = DEFAULT_CIRCUIT, byId = playerIndex(state.world)) {
  const a = state.active;
  if (!a) return null;
  const ev = state.season.open.find(e => e.id === a.event);
  const t = a.tournament;
  const who = id => person(byId, id);
  let rows = [], me = null;
  if (t.ladder) {
    rows = ladderStandings(t.ladder).map(r => ({id: r.id, rating: Math.round(r.rating), w: r.w, l: r.l, d: r.d, games: r.games}));
  } else {
    const drops = droppedAfter(t.swiss);
    rows = swissStandings(t.swiss).map(r => ({id: r.id, w: r.w, l: r.l, d: r.d, mp: r.mp, owp: r.owp, dropped: drops.has(r.id), droppedAfter: drops.get(r.id) ?? null, day2: r.day2}));
  }
  const at = rows.findIndex(r => r.id === HUMAN_ID);
  if (at >= 0) me = {standing: at + 1, ...rows[at]};
  let pairing = null;
  if (a.wave) {
    const m = waveMatches(t, a.wave.ids).find(isHumanMatch);
    if (m) {
      const opp = m.a === HUMAN_ID ? m.b : m.a;
      pairing = {id: m.id, label: matchLabel(t, m), bestOf: m.bestOf, table: m.table ?? null, opponent: who(opp),
        done: !!a.results[m.id]};
    }
  }
  const bracket = t.bracket ? bracketView(t, who) : null;
  const out = bracket && bracketOut(t);
  return {
    event: {...brief(ev), field: ev.players.length, format: ev.format}, team: a.team.name,
    phase: t.phase, stage: t.swiss && t.phase === 'swiss' ? t.swiss.phase : null,
    round: t.ladder ? t.ladder.session : t.phase === 'swiss' ? t.swiss.round : null,
    rounds: t.ladder ? t.ladder.sessions : t.swiss.plan.rounds + (t.swiss.plan.day2?.rounds || 0),
    wave: a.wave ? {n: a.wave.n, matches: a.wave.ids.length, full: a.wave.full.length, done: Object.keys(a.results).length} : null,
    complete: t.complete,
    me: me && {...me, inCut: bracket ? t.bracket.seeds.includes(HUMAN_ID) : null, eliminated: out ? out.has(HUMAN_ID) : null},
    nextStage: nextStageView(t, HUMAN_ID),
    // Usage scopes (usage.mjs usageStages): true once that stage has started.
    usageStages: {all: true, ...(t.swiss?.plan.day2 ? {day2: t.swiss.phase === 'day2' || !!t.bracket} : {}), ...(ev.format.cut?.size ? {cut: !!t.bracket} : {})},
    payouts: payoutBands(config, ev.kind, ev.players.length),
    pairing,
    matches: state.matches.filter(m => m.event === ev.id).map(m => ({...m, opponent: who(m.opponent)})),
    standings: rows.slice(0, 8).map((r, i) => ({standing: i + 1, ...who(r.id), ...r})),
    bracket,
  };
}

// Players knocked out of the bracket so far (two losses in double elimination).
function bracketOut(t) {
  const losses = new Map();
  for (const m of t.bracket.matches) if (m.result) losses.set(m.loser, (losses.get(m.loser) || 0) + 1);
  const limit = t.bracket.type === 'double' ? 2 : 1;
  return new Set([...losses].filter(([, n]) => n >= limit).map(([id]) => id));
}

function bracketView(t, who) {
  return {type: t.bracket.type, size: t.bracket.size, complete: t.bracket.complete, champion: t.bracket.champion,
    matches: t.bracket.matches.filter(m => m.a !== null && !m.skipped).map(m => ({id: m.id, label: matchLabel(t, m),
      bracket: m.bracket, round: m.round, index: m.index, bestOf: m.bestOf, a: who(m.a), b: who(m.b),
      winner: m.result ? m.winner : null, games: m.result?.games ?? null}))};
}

// The last Swiss round each dropped player played: they dropped after it.
// A player whose drop came after the last round of their day (Day 1, or Day
// 2 for those who made it) missed nothing and is left out.
export function droppedAfter(swiss) {
  const last = new Map();
  for (const [round, a, b] of swiss.log) {
    last.set(a, round);
    if (b) last.set(b, round);
  }
  const plan = swiss.plan;
  const end = r => plan.rounds + (r.day2 && plan.day2 ? plan.day2.rounds : 0);
  return new Map(Object.values(swiss.rows).filter(r => r.dropped && (last.get(r.id) ?? 0) < end(r)).map(r => [r.id, last.get(r.id) ?? 0]));
}

// The CP an event pays by placement at its field size: [{from, to, cp}],
// best first; empty for events without CP.
export function payoutBands(config, kind, field) {
  const points = config.eventKinds[kind]?.points;
  const table = points ? config.championshipPoints[points] : null;
  const out = [];
  let from = 1;
  for (const b of table || []) {
    if (from > field) break;
    const to = Math.min(b.to, field);
    if (field >= b.kicker && b.points > 0) out.push({from, to, cp: b.points});
    from = b.to + 1;
  }
  return out;
}

// P(X >= k) for X ~ Binomial(n, 1/2), for k = 0..n.
function binomialTail(n) {
  const pmf = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(pmf.length + 1).fill(0);
    pmf.forEach((p, j) => { next[j] += p / 2; next[j + 1] += p / 2; });
    pmf.splice(0, pmf.length, ...next);
  }
  const tail = new Array(n + 2).fill(0);
  for (let k = n; k >= 0; k--) tail[k] = tail[k + 1] + pmf[k];
  return tail;
}

// The wins a Swiss top cut is likely to need, from the standings as they are:
// each player still in plays out their rounds at even odds. {safe, bubble}:
// players with `safe` wins should make it; those with `bubble` (one fewer)
// are on the bubble and need tiebreakers.
export function cutLine(swiss, cut) {
  const plan = swiss.plan;
  const total = plan.rounds + (swiss.phase === 'day2' ? plan.day2.rounds : 0);
  const tails = new Map();
  const counts = [];
  for (const r of Object.values(swiss.rows)) {
    const playing = !r.dropped && (swiss.phase === 'day1' || r.day2);
    if (swiss.phase === 'day2' && !r.day2) continue;
    const left = playing ? Math.max(0, total - (r.w + r.l + r.d)) : 0;
    if (!tails.has(left)) tails.set(left, binomialTail(left));
    const tail = tails.get(left);
    for (let k = 0; k <= left; k++) counts[r.w + k] = (counts[r.w + k] || 0) + tail[k] - tail[k + 1];
  }
  // Expected number of players with at least k wins.
  let atLeast = 0, line = 0;
  for (let k = counts.length - 1; k >= 0; k--) {
    atLeast += counts[k] || 0;
    if (atLeast >= cut) { line = k; break; }
  }
  return {safe: line + 1, bubble: line, rounds: total};
}

// What the human needs to reach the next stage of their event: Day 2, the
// top cut, the title, or a qualifying place on the Japan ladder. text says it
// in a line; the other fields give the numbers.
export function nextStageView(t, id) {
  if (t.ladder) {
    const rows = ladderStandings(t.ladder);
    const at = rows.findIndex(r => r.id === id);
    const q = t.format.qualify;
    const line = rows[Math.min(q, rows.length) - 1];
    const left = t.ladder.sessions - t.ladder.session;
    const rank = at + 1;
    return {stage: 'qualify', target: `Top ${q}`, rank, line: line ? Math.round(line.rating) : null, left,
      text: `Top ${q} qualify for the Japan Championships. You are #${rank}` + (line ? `; #${q} has a rating of ${Math.round(line.rating)}` : '')
        + `. ${left} session${left === 1 ? '' : 's'} left.`};
  }
  if (t.phase === 'cut' || t.complete) {
    const b = t.bracket;
    if (!b) return null;
    const size = b.size;
    if (!b.seeds.includes(id)) return {stage: 'out', text: `You did not make the top ${size} cut.`};
    const lost = b.matches.filter(m => m.result && m.loser === id).length;
    const lives = b.type === 'double' ? 2 : 1;
    if (b.champion === id) return {stage: 'won', text: 'You won the event!'};
    if (lost >= lives || b.complete) return {stage: 'out', text: 'You are out of the top cut.'};
    const won = b.matches.filter(m => m.result && m.winner === id).length;
    if (b.type === 'single') {
      const need = Math.log2(size) - won;
      return {stage: 'title', need, text: `Win ${need} more match${need === 1 ? '' : 'es'} to take the title.`};
    }
    return {stage: 'title', text: lost ? 'You are in the losers bracket: one more loss and you are out.' : 'You are unbeaten in the winners bracket: a loss drops you to the losers bracket.'};
  }
  const s = t.swiss, row = s.rows[id];
  if (!row) return null;
  if (row.dropped) return {stage: 'out', text: 'You dropped from the event.'};
  const plan = s.plan, played = row.w + row.l + row.d;
  if (s.phase === 'day1' && plan.day2) {
    const need = Math.max(0, plan.day2.advanceWins - row.w), left = Math.max(0, plan.rounds - played);
    const spare = plan.rounds - plan.day2.advanceWins - row.l;
    const base = {stage: 'day2', target: `${plan.day2.advanceWins}–${plan.rounds - plan.day2.advanceWins}`, need, left};
    if (need === 0) return {...base, text: 'You have made Day 2.'};
    if (need > left) return {...base, text: `Day 2 is out of reach: it needs ${plan.day2.advanceWins} wins in ${plan.rounds} rounds.`};
    return {...base, text: `Day 2 needs ${plan.day2.advanceWins} wins (${base.target} or better): win ${need === left ? (left === 1 ? 'your last round' : `all ${left} rounds left`) : `${need} of your last ${left} rounds`}`
      + (spare > 0 ? ` (you can afford ${spare} more loss${spare === 1 ? '' : 'es'}).` : ' without another loss.')};
  }
  if (s.phase === 'day2' && !row.day2) return {stage: 'out', text: 'You did not make Day 2.'};
  const cut = t.format.cut?.size;
  if (!cut) return null;
  const {safe, bubble, rounds} = cutLine(s, cut);
  const left = Math.max(0, rounds - played);
  const record = w => `${w}–${rounds - w}`;
  const base = {stage: 'cut', target: `Top ${cut}`, safe, bubble, left, need: Math.max(0, safe - row.w)};
  if (row.w >= safe) return {...base, text: `Top ${cut} cut: ${record(safe)} should be safe, and you have ${row.w} wins.`};
  if (row.w + left < bubble) return {...base, text: `The top ${cut} cut is out of reach: it looks like ${record(safe)} (${record(bubble)} on tiebreakers).`};
  const need = safe - row.w;
  return {...base, text: `Top ${cut} cut: likely ${record(safe)} or better, ${record(bubble)} on tiebreakers. `
    + (need < left ? `Win ${need} of your last ${left} rounds.` : need === left ? `Win ${left === 1 ? 'your last round' : `all ${left} rounds left`}.`
      : `Win all ${left} left and hope the tiebreakers fall your way.`)};
}

// How the human stands for Worlds: on their region's CP leaderboard (rank,
// CP, the CP of the last spot as things stand) or on the Japan path, and any
// direct invite. qualified is their path into the field as things stand.
export function qualificationView(state, config = DEFAULT_CIRCUIT) {
  const {world, season} = state;
  const me = world.players.find(p => p.id === HUMAN_ID);
  const region = config.regions[me.residence];
  const field = worldsField(season, world, config);
  const mine = field.find(e => e.id === HUMAN_ID);
  const base = {region: me.residence, spots: region.worlds.spots, qualified: mine?.path ?? null,
    invite: season.invites[HUMAN_ID] ? {...season.invites[HUMAN_ID], event: season.calendar[season.invites[HUMAN_ID].event].name} : null};
  if (region.worlds.from !== 'leaderboard') {
    const q = season.japan.qualifiers;
    return {...base, path: 'japan', qualifier: q ? q.includes(HUMAN_ID) : null,
      championship: season.japan.worlds ? season.japan.worlds.includes(HUMAN_ID) : null};
  }
  const rows = leaderboard(season, world, config, me.residence);
  const at = rows.findIndex(r => r.id === HUMAN_ID);
  const cp = field.filter(e => e.region === me.residence && e.path === 'cp');
  return {...base, path: 'leaderboard', cp: at >= 0 ? rows[at].cp : 0, rank: at >= 0 ? at + 1 : null,
    cutoff: cp.length >= region.worlds.spots ? Math.min(...cp.map(e => e.cp)) : null};
}

// A page of a region's CP leaderboard, with the human's row wherever it is.
export function leaderboardView(state, config = DEFAULT_CIRCUIT, region, {offset = 0, limit = 50} = {}) {
  const {world, season} = state;
  if (!config.regions[region]) throw Error('Unknown region: ' + region);
  const byId = playerIndex(world);
  const rows = leaderboard(season, world, config, region);
  const field = new Map(worldsField(season, world, config).map(e => [e.id, e.path]));
  const row = (r, i) => ({rank: i + 1, ...person(byId, r.id), cp: r.cp, best: r.best, worlds: field.get(r.id) ?? null});
  const at = rows.findIndex(r => r.id === HUMAN_ID);
  return {region, spots: config.regions[region].worlds.spots, total: rows.length, offset,
    rows: rows.slice(offset, offset + limit).map((r, i) => row(r, offset + i)), me: at >= 0 ? row(rows[at], at) : null};
}

// A page of the standings of the human's event in progress.
export function standingsView(state, {offset = 0, limit = 50} = {}) {
  const a = state.active;
  if (!a) throw Error('No event in progress');
  const byId = playerIndex(state.world);
  const t = a.tournament;
  const drops = t.swiss ? droppedAfter(t.swiss) : null;
  const rows = t.ladder
    ? ladderStandings(t.ladder).map(r => ({id: r.id, rating: Math.round(r.rating), w: r.w, l: r.l, d: r.d, games: r.games}))
    : swissStandings(t.swiss).map(r => ({id: r.id, w: r.w, l: r.l, d: r.d, mp: r.mp, owp: r.owp, oowp: r.oowp, dropped: drops.has(r.id),
      droppedAfter: drops.get(r.id) ?? null, day2: r.day2}));
  return {total: rows.length, offset,
    rows: rows.slice(offset, offset + limit).map((r, i) => ({standing: offset + i + 1, ...person(byId, r.id), ...r}))};
}

// A closed event of the current season: its field, top 8 and the human's finish.
export function eventView(state, eventId) {
  const {season, world} = state;
  const ev = season.calendar.find(e => e.id === eventId);
  if (!ev) throw Error('Unknown event: ' + eventId);
  const byId = playerIndex(world);
  const res = season.results[ev.index] ?? null;
  return {event: brief(ev), result: res && (res.cancelled ? {cancelled: true, field: res.field}
    : {field: res.field, top: res.top.map((id, i) => ({place: i + 1, ...person(byId, id)}))}),
  mine: state.results.find(r => r.event === ev.id && r.year === season.year) ?? null,
  matches: state.matches.filter(m => m.event === ev.id && m.year === season.year).map(m => ({...m, opponent: person(byId, m.opponent)}))};
}

// What the new-career screen offers: regions to live in and nationalities.
export function regionChoices(config = DEFAULT_CIRCUIT) {
  return Object.entries(config.regions).map(([code, r]) => ({code, name: r.name, regionLocked: r.regionLocked,
    worlds: r.worlds, nationalities: Object.keys(r.nationalities).map(n => ({code: n, flag: flag(n)}))}));
}

// What a past season looked like, for the history page. summary:
// seasonSummary; qualification: qualificationView at the season's end.
export function seasonRecord(state, summary, qualification) {
  const {season} = state;
  const byId = playerIndex(state.world);
  const results = state.results.filter(r => r.year === season.year);
  const field = season.worlds?.field || [];
  return {year: season.year, champion: summary.worlds.champion ? person(byId, summary.worlds.champion) : null,
    worldsSize: summary.worlds.size, regions: Object.fromEntries(Object.entries(summary.regions).map(([k, r]) => [k, {lastSpotCP: r.lastSpotCP, worlds: r.worlds}])),
    human: {events: results.length, cp: qualification.cp ?? null, rank: qualification.rank ?? null,
      wins: results.filter(r => r.place === 1).length,
      best: results.length ? Math.min(...results.map(r => r.place)) : null,
      worlds: field.find(e => e.id === HUMAN_ID)?.path ?? null,
      worldsFinish: results.find(r => r.kind === 'worlds')?.place ?? null}};
}
