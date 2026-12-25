// The competitive circuit: regions, events, Championship Points and Worlds.
//
// Design: "In-game competitive circuit design" (Claude Doc) and "Fast Swiss
// tournament format" for rounds and cuts. Field sizes are the targets the
// season engine aims attendance at; the real field of an event is whoever
// enters.
//
// Championship Points, kickers and direct invites follow the real 2026 Play!
// Pokémon VGC tables. Differences from the real circuit, decided for the game:
// a best finish limit of 3 for Regionals and Internationals (real: 5), 90
// Worlds spots each for North America and Europe (real: 80), and a cap on
// events entered outside the home region.

import {REGULATIONS, regulationFormat} from '../teams/formats.mjs';

// CP by placement. A band pays only when the event has at least `kicker`
// players. Bands run from the previous band's `to` + 1 down to `to`.
const band = (to, points, kicker) => ({to, points, kicker});
const PREMIER_KICKERS = [0, 4, 8, 17, 33, 65, 129, 257, 513, 1025, 2049];
const PREMIER_PLACES = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];
const premier = points => points.map((p, i) => band(PREMIER_PLACES[i], p, PREMIER_KICKERS[i]));

export const CP_TABLES = deepFreeze({
  regional: premier([350, 325, 300, 280, 200, 160, 120, 80, 60, 40, 20]),
  international: premier([500, 480, 420, 380, 300, 240, 180, 140, 100, 80, 40]),
  // Premier Challenge table. The source gives no kicker above 5th.
  local: [band(1, 30, 0), band(2, 16, 0), band(4, 12, 0), band(8, 8, 24), band(16, 6, 48), band(32, 4, 100)],
});

// Weeks count from week 0, the first Saturday of September before the
// season's year; every event is on a Saturday. Regionals and Internationals
// list their weeks and host cities; Locals spread `count` events evenly over
// `span` (first and last week), away from the region's own Regionals and
// Internationals, so a big region holds two on some weekends.
const standardEvents = ({locals, local, span, regional, regionals, international, internationalAt}) => ({
  local: {count: locals, field: local, span},
  regional: {count: 9, field: regional, ...regionals},
  international: {count: 1, field: international, ...internationalAt},
});

export const DEFAULT_CIRCUIT = deepFreeze({
  version: 1,
  // pool: generated residents (src/circuit/world.mjs). nationalities: weights
  // for residents' nationalities. skillShift moves the region's skill median
  // on the log scale (Japan: a slightly stronger pool).
  regions: {
    NA: {name: 'North America', regionLocked: false, worlds: {from: 'leaderboard', spots: 90},
      pool: 6900, skillShift: 0, nationalities: {US: 85, CA: 15},
      events: standardEvents({locals: 52, local: 100, span: [0, 42], regional: 1000, international: 1100,
        regionals: {weeks: [1, 5, 9, 14, 18, 22, 27, 31, 36],
          places: ['Portland', 'Toronto', 'Dallas', 'Charlotte', 'Sacramento', 'Milwaukee', 'Orlando', 'Vancouver', 'Indianapolis']},
        internationalAt: {weeks: [40], places: ['Columbus']}})},
    EU: {name: 'Europe', regionLocked: false, worlds: {from: 'leaderboard', spots: 90},
      pool: 6900, skillShift: 0,
      nationalities: {GB: 18, DE: 14, FR: 12, IT: 12, ES: 12, NL: 5, PL: 5, PT: 4, BE: 3, SE: 3,
        AT: 2, CH: 2, DK: 2, NO: 2, FI: 2, IE: 2},
      events: standardEvents({locals: 52, local: 100, span: [0, 42], regional: 1000, international: 1100,
        regionals: {weeks: [2, 6, 10, 15, 19, 26, 29, 33, 37],
          places: ['Lille', 'Stuttgart', 'Milan', 'Barcelona', 'Birmingham', 'Utrecht', 'Dortmund', 'Kraków', 'Bologna']},
        internationalAt: {weeks: [23], places: ['London']}})},
    LA: {name: 'Latin America', regionLocked: false, worlds: {from: 'leaderboard', spots: 60},
      pool: 2400, skillShift: 0,
      nationalities: {BR: 40, MX: 25, AR: 10, CL: 10, CO: 6, PE: 5, EC: 1, UY: 1, VE: 1, CR: 1},
      events: standardEvents({locals: 26, local: 70, span: [0, 42], regional: 375, international: 650,
        regionals: {weeks: [3, 7, 13, 17, 21, 25, 30, 34, 38],
          places: ['Mexico City', 'Santiago', 'Buenos Aires', 'Lima', 'Bogotá', 'Rio de Janeiro', 'Monterrey', 'Curitiba', 'Guadalajara']},
        internationalAt: {weeks: [11], places: ['São Paulo']}})},
    // Residents of a region-locked region may still enter other regions' events.
    JP: {name: 'Japan', regionLocked: true, worlds: {from: 'japanChampionship', spots: 64},
      pool: 800, skillShift: 0.15, nationalities: {JP: 100},
      // The qualifier ladder runs online from April and closes in week 38 (late
      // May); being online, it never takes a player's weekend.
      events: {japanQualifier: {count: 1, field: 640, weeks: [38], online: true},
        japanChampionship: {count: 1, field: 128, weeks: [41], places: ['Tokyo']}}},
  },
  // The regulation each week is played in. A career follows the real lengths
  // from its first season's start (Long, 22 December): M-A 10 weeks, M-B 12,
  // M-C 12, then M-D for good. from: the first week, in season firstYear.
  regulations: {firstYear: 2027, changes: [
    {from: 0, regulation: 'M-A'}, {from: 10, regulation: 'M-B'}, {from: 22, regulation: 'M-C'}, {from: 34, regulation: 'M-D'}]},
  // The World Championships, in August, after every event that earns CP.
  worlds: {week: 50},
  // How each kind of event is played. `swiss` overrides the general rule in
  // formats.mjs; `cut.kind` is 'single' or 'double' elimination.
  eventKinds: {
    // Locals cut to top 8, not the general top 4 (Long, 15 December): with
    // 7 rounds a 6-1 then always makes the cut, as in Play! Pokémon events of
    // 65-128 players. Simulated players stay in until 3 losses so that 5-2s
    // can still make it.
    local: {bestOf: 3, sheets: 'open', points: 'local', limit: 'local', swiss: {cut: 8, drop: {day1: 3, day2: null}}},
    regional: {bestOf: 3, sheets: 'open', points: 'regional', limit: 'premier', directInvites: 1},
    international: {bestOf: 3, sheets: 'open', points: 'international', limit: 'premier', directInvites: 4},
    // Ladder over `sessions` sessions, one game per active player each. Top
    // `qualify` by rating among players with at least `minGames` games.
    japanQualifier: {format: 'ladder', bestOf: 1, sheets: 'open', sessions: 30, minGames: 10, qualify: 128},
    // Closed sheets once closed-sheet play has been measured; open to start.
    japanChampionship: {bestOf: 1, sheets: 'open',
      swiss: {rounds: 7, day2: null, cut: 64, drop: null},
      cut: {kind: 'double', bestOf: 1, bestOfFrom: {remaining: 8, bestOf: 3}}},
    worlds: {bestOf: 3, sheets: 'open'},
  },
  championshipPoints: CP_TABLES,
  // A player's best `n` finishes of each group count towards their total.
  bestFinishLimits: {premier: 3, local: 6},
  // Regionals and Internationals a player may enter outside their home
  // region each season. Locals are home only.
  travelCap: 3,
  // Direct invites (Regional winners, International top 4) are extra spots:
  // the region's CP list passes down past them, as in the real 2026 rules.
  directInvitesCountAgainstZone: false,
  // Quick resolve (src/circuit/strength.mjs): the quality of the team a player
  // brings to an event follows their Team Building rating with this
  // correlation (Team builder.3; before, their battling strength at 0.8), so
  // better builders bring better teams. Fully simulated matches pick pool
  // teams with the same link (pickTeamQuality in season.mjs).
  // skillScale and teamScale weigh battling skill and team quality against the
  // strength fit from AI games (Circuit.9, fitted on 12 real M-C events'
  // results: a team's rating counted about a fifth as much there, and players'
  // own results repeated more). Fully simulated matches are AI battles and
  // keep the AI's own weights.
  // M-A's own team scale is from its 3 real Champions events (Circuit.10),
  // where team rating counted more; other regulations use M-C's.
  quickResolve: {teamBuildingCorrelation: 0.8, skillScale: 1.75, teamScale: 0.25, regulations: {'M-A': {teamScale: 0.35}}},
  // Teams Long sent as pokepast.es links count pasteWeight times when an AI
  // player chooses among pool teams of about the same quality (teamPicker in
  // teams.mjs). Long asked for slightly extra weight (24 December). Teams from
  // real events' open team lists (the Las Vegas Regional's, in M-C) count
  // eventWeight times: Long asked for significantly higher weight (25 December).
  teamPool: {pasteWeight: 1.5, eventWeight: 5},
  // Copying (Evolving meta.2, meta-board.mjs): among the pool teams within
  // `window` Elo of a player's team quality target, a team's chance grows by
  // exp(strength x tier x form), form being the sum over its six builds of
  // their form (log results per entry against the board's average) on the
  // player's region's board, blended with the global one by `globalBlend`.
  // Meta fit (Evolving meta.4, circuitEngine in simulate.mjs): in quick
  // resolve a player's strength in an event gains `shrink` times how much
  // better their team's matchups are against `teams` teams drawn from the
  // boards the event read than against as many random pool teams.
  meta: {copy: {strength: 8, window: 10, globalBlend: 0.3, tiers: {grinder: 1, regular: 0.6, casual: 0.3}}, fit: {shrink: 0.5, teams: 32}},
  // Hybrid events (src/circuit/simulate.mjs): in an event the human enters,
  // Day 1 matches with a featured player, the top share of the field by
  // strength, are fully simulated (Swiss doc: top 5%).
  simulation: {featuredShare: 0.05},
  // The open ladder (src/circuit/open-ladder.mjs): the human's one-off games
  // against random players. field: the random entrants whose teams stand in
  // for the field an opponent expects while the meta boards are empty.
  ladder: {bestOf: 1, sheets: 'open', startRating: 1500, k: 32, field: 64},
  // The generated player pool (src/circuit/world.mjs).
  players: {
    // Battling attributes are log-normal on 1-20: rating = round(exp(ln median
    // + skillShift + sigma (loading z + sqrt(1 - loading²) e))), clamped to
    // 1-20, where z is the player's talent and e a draw per attribute. Any two
    // attributes correlate at loading² (0.64).
    skill: {median: 6, sigma: 0.5, loading: 0.8},
    // Team Building (Team builder.3) is drawn the same way with its own
    // loading on talent; it never affects battling. 0 since Circuit.9: at real
    // events the best players did not bring higher-rated teams.
    teamBuilding: {loading: 0},
    // Personality is style, not strength: whole numbers drawn evenly from
    // min-max, independent of talent (the range the Kanto trainers used).
    personality: {min: 5, max: 16},
    // Share of a region's residents whose nationality is another region's.
    abroad: 0.03,
    // Share of players drawn with a name from the tables' female given names.
    femaleNames: 0.15,
    // Commitment tiers. A player is a grinder with chance low + (high - low)
    // p^power at talent percentile p within their region, else a regular with
    // the regular chance, else casual. Attendance is the chance of entering
    // each event (localsPerSeason: expected Locals entered; japanQualifier:
    // Japan residents entering the ladder), for the season engine. With the
    // pool sizes above they give the regions' target fields.
    tiers: {
      grinder: {chance: {low: 0.02, high: 0.14, power: 3},
        attendance: {homeRegional: 0.70, homeInternational: 0.85, foreignRegional: 0.04, foreignInternational: 0.35, localsPerSeason: 4, japanQualifier: 1}},
      regular: {chance: {low: 0.10, high: 0.40, power: 1},
        attendance: {homeRegional: 0.30, homeInternational: 0.25, foreignRegional: 0, foreignInternational: 0.03, localsPerSeason: 1.5, japanQualifier: 0.95}},
      casual: {
        attendance: {homeRegional: 0.05, homeInternational: 0.03, foreignRegional: 0, foreignInternational: 0, localsPerSeason: 0.25, japanQualifier: 0.73}},
    },
    // Between seasons: the chance a player retires (newcomers refill each
    // region's pool), the chance a player's tier is drawn again, and the
    // year-to-year correlation of talent and of each attribute's own draw.
    // Retiring at one rate for every tier keeps the tier shares steady; skill
    // drifts so that the pool's spread stays the same.
    turnover: {retire: 0.12, tierChange: 0.15, talentCarry: 0.97, aptitudeCarry: 0.95},
  },
});

// The regulation ('M-A' to 'M-D') of a week of season `year`. Seasons before
// firstYear play the first one and later seasons the last. A config without a
// schedule plays M-A throughout.
export function regulationAt(config, year, week) {
  const plan = config.regulations;
  if (!plan) return REGULATIONS[0];
  if (year !== plan.firstYear) return plan.changes.at(year < plan.firstYear ? 0 : -1).regulation;
  return plan.changes.findLast(c => c.from <= week).regulation;
}

// The regulation of a calendar event, event record or season archive entry.
// Ones made before careers changed regulation have none: they were M-A.
export const eventRegulation = ev => ev?.regulation ?? REGULATIONS[0];
export const eventFormatId = ev => regulationFormat(eventRegulation(ev));

// CP for a placement in an event of `field` players.
export function championshipPoints(table, place, field) {
  if (!Number.isInteger(place) || place < 1) throw Error('Placement must be a positive integer: ' + place);
  const row = table.find(b => place <= b.to);
  return row && field >= row.kicker ? row.points : 0;
}

// Season total: the best finishes of each limit group.
// finishes: [{kind, points}] where kind is an eventKinds key.
export function countedPoints(config, finishes) {
  const groups = {};
  for (const f of finishes) {
    const limit = config.eventKinds[f.kind]?.limit;
    if (!limit || !(f.points > 0)) continue;
    (groups[limit] ??= []).push(f.points);
  }
  const byLimit = {};
  let total = 0;
  for (const [limit, points] of Object.entries(groups)) {
    const n = config.bestFinishLimits[limit] ?? Infinity;
    byLimit[limit] = points.sort((a, b) => b - a).slice(0, n).reduce((s, p) => s + p, 0);
    total += byLimit[limit];
  }
  return {total, byLimit};
}

// Throws on the first problem found; returns the config.
export function validateCircuit(c) {
  const fail = msg => { throw Error('Invalid circuit: ' + msg); };
  if (!c || typeof c !== 'object') fail('missing config');
  for (const [name, table] of Object.entries(c.championshipPoints || fail('no CP tables'))) {
    if (!Array.isArray(table) || !table.length) fail(`CP table ${name} is empty`);
    table.forEach((b, i) => {
      if (!Number.isInteger(b.to) || b.to < 1) fail(`CP table ${name} band ${i} has no placement`);
      if (!(b.points >= 0) || !(b.kicker >= 0)) fail(`CP table ${name} band ${i} has negative values`);
      const prev = table[i - 1];
      if (prev && !(b.to > prev.to && b.points <= prev.points && b.kicker >= prev.kicker))
        fail(`CP table ${name} must run down the places, with points falling and kickers rising`);
    });
  }
  for (const [kind, e] of Object.entries(c.eventKinds || fail('no event kinds'))) {
    if (![1, 3, 5].includes(e.bestOf)) fail(`${kind} best-of must be 1, 3 or 5`);
    if (!['open', 'closed'].includes(e.sheets)) fail(`${kind} sheets must be open or closed`);
    if (e.points && !c.championshipPoints[e.points]) fail(`${kind} uses unknown CP table ${e.points}`);
    if (e.limit && !Number.isInteger(c.bestFinishLimits?.[e.limit])) fail(`${kind} uses unknown finish limit ${e.limit}`);
    if (e.cut && !['single', 'double'].includes(e.cut.kind)) fail(`${kind} cut must be single or double elimination`);
  }
  for (const [code, r] of Object.entries(c.regions || fail('no regions'))) {
    if (!r.name) fail(`region ${code} has no name`);
    if (!Number.isInteger(r.worlds?.spots) || r.worlds.spots < 0) fail(`region ${code} needs Worlds spots`);
    for (const [kind, e] of Object.entries(r.events || fail(`region ${code} has no events`))) {
      if (!c.eventKinds[kind]) fail(`region ${code} has unknown event kind ${kind}`);
      if (!Number.isInteger(e.count) || e.count < 0 || !Number.isInteger(e.field) || e.field < 2) fail(`region ${code} ${kind} needs a count and a field`);
      const week = w => Number.isInteger(w) && w >= 0 && w <= 51;
      if (e.weeks && !(Array.isArray(e.weeks) && e.weeks.length === e.count && e.weeks.every(week))) fail(`region ${code} ${kind} needs one week (0-51) per event`);
      if (e.places && e.places.length !== e.count) fail(`region ${code} ${kind} needs one place per event`);
      if (e.span && !(e.span.length === 2 && e.span.every(week) && e.span[0] <= e.span[1])) fail(`region ${code} ${kind} span must be two weeks in order`);
      if (e.count > 0 && !e.weeks && !e.span) fail(`region ${code} ${kind} needs weeks or a span`);
    }
  }
  if (!Number.isInteger(c.travelCap) || c.travelCap < 0) fail('travel cap must be a whole number');
  if (!(Number.isInteger(c.worlds?.week) && c.worlds.week >= 0 && c.worlds.week <= 51)) fail('Worlds needs a week (0-51)');
  if (c.regulations) {
    const {firstYear, changes} = c.regulations;
    if (!Number.isInteger(firstYear)) fail('regulations need a first year');
    if (!Array.isArray(changes) || changes[0]?.from !== 0) fail('regulations must start in week 0');
    changes.forEach((x, i) => {
      if (!REGULATIONS.includes(x.regulation)) fail(`unknown regulation ${x.regulation}`);
      if (!Number.isInteger(x.from) || (i && x.from <= changes[i - 1].from)) fail('regulation changes must be whole weeks in order');
    });
  }
  if (c.meta?.copy) {
    const m = c.meta.copy;
    if (!(m.strength >= 0 && m.window >= 0 && m.globalBlend >= 0 && m.globalBlend <= 1)) fail('copying needs a strength and window of at least 0 and a global blend in [0, 1]');
    for (const [tier, x] of Object.entries(m.tiers || {})) if (!(x >= 0)) fail(`copying tier ${tier} must be at least 0`);
  }
  if (c.meta?.fit) {
    const f = c.meta.fit;
    if (!(f.shrink >= 0 && Number.isInteger(f.teams) && f.teams >= 1)) fail('meta fit needs a shrink of at least 0 and a whole number of teams of at least 1');
  }
  const r = c.quickResolve?.teamBuildingCorrelation ?? 0;
  if (!(r >= 0 && r <= 1)) fail('quick resolve team building correlation must be in [0, 1]');
  if (!((c.quickResolve?.skillScale ?? 1) >= 0 && (c.quickResolve?.teamScale ?? 1) >= 0)) fail('quick resolve skill and team scales must be at least 0');
  for (const [reg, w] of Object.entries(c.quickResolve?.regulations || {})) {
    if (!REGULATIONS.includes(reg)) fail(`quick resolve weights for an unknown regulation: ${reg}`);
    if (!((w.teamScale ?? 0) >= 0)) fail('quick resolve skill and team scales must be at least 0');
  }
  if (!((c.teamPool?.pasteWeight ?? 1) > 0 && (c.teamPool?.eventWeight ?? 1) > 0)) fail('the paste and event weights must be positive');
  if (c.ladder && !([1, 3, 5].includes(c.ladder.bestOf) && ['open', 'closed'].includes(c.ladder.sheets) && c.ladder.startRating > 0 && c.ladder.k > 0
    && Number.isInteger(c.ladder.field) && c.ladder.field >= 1)) fail('the ladder needs a best-of of 1, 3 or 5, open or closed sheets, a positive starting rating and K, and a field of at least 1');
  const featured = c.simulation?.featuredShare ?? 0;
  if (!(featured >= 0 && featured <= 1)) fail('featured share must be in [0, 1]');
  const pl = c.players;
  if (pl) {
    const share = x => x >= 0 && x <= 1;
    if (!(pl.skill?.median >= 1 && pl.skill.median <= 20 && pl.skill.sigma > 0 && share(pl.skill.loading))) fail('player skill needs a median in 1-20, a positive sigma and a loading in [0, 1]');
    if (pl.teamBuilding && !share(pl.teamBuilding.loading)) fail('Team Building needs a loading in [0, 1]');
    if (!(Number.isInteger(pl.personality?.min) && Number.isInteger(pl.personality.max) && pl.personality.min >= 1 && pl.personality.max <= 20 && pl.personality.min <= pl.personality.max)) fail('personality range must be whole numbers within 1-20');
    if (!share(pl.abroad) || !share(pl.femaleNames)) fail('abroad and femaleNames must be shares');
    for (const [tier, t] of Object.entries(pl.tiers || fail('players need tiers'))) {
      if (t.chance && !(share(t.chance.low) && share(t.chance.high) && t.chance.power > 0)) fail(`tier ${tier} chance needs low, high and power`);
      if (!t.attendance) fail(`tier ${tier} needs attendance`);
    }
    if (Object.values(pl.tiers).filter(t => !t.chance).length !== 1) fail('exactly one tier (the remainder) has no chance');
    const t = pl.turnover;
    if (!t || ![t.retire, t.tierChange, t.talentCarry, t.aptitudeCarry].every(share)) fail('turnover needs retire, tierChange and carries in [0, 1]');
    for (const [code, r] of Object.entries(c.regions)) {
      if (!Number.isInteger(r.pool) || r.pool < 0) fail(`region ${code} needs a pool size`);
      if (!Number.isFinite(r.skillShift ?? 0)) fail(`region ${code} skill shift must be a number`);
      const w = Object.values(r.nationalities || {});
      if (r.pool > 0 && (!w.length || w.some(x => !(x > 0)))) fail(`region ${code} needs positive nationality weights`);
    }
  }
  return c;
}

function deepFreeze(x) {
  if (x && typeof x === 'object') { for (const v of Object.values(x)) deepFreeze(v); Object.freeze(x); }
  return x;
}
