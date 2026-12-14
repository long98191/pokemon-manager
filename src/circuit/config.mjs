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

const standardEvents = ({locals, local, regional, international}) => ({
  local: {count: locals, field: local},
  regional: {count: 9, field: regional},
  international: {count: 1, field: international},
});

export const DEFAULT_CIRCUIT = deepFreeze({
  version: 1,
  regions: {
    NA: {name: 'North America', regionLocked: false, worlds: {from: 'leaderboard', spots: 90},
      events: standardEvents({locals: 52, local: 100, regional: 1000, international: 1100})},
    EU: {name: 'Europe', regionLocked: false, worlds: {from: 'leaderboard', spots: 90},
      events: standardEvents({locals: 52, local: 100, regional: 1000, international: 1100})},
    LA: {name: 'Latin America', regionLocked: false, worlds: {from: 'leaderboard', spots: 60},
      events: standardEvents({locals: 26, local: 70, regional: 375, international: 650})},
    // Residents of a region-locked region may still enter other regions' events.
    JP: {name: 'Japan', regionLocked: true, worlds: {from: 'japanChampionship', spots: 64},
      events: {japanQualifier: {count: 1, field: 640}, japanChampionship: {count: 1, field: 128}}},
  },
  // How each kind of event is played. `swiss` overrides the general rule in
  // formats.mjs; `cut.kind` is 'single' or 'double' elimination.
  eventKinds: {
    local: {bestOf: 3, sheets: 'open', points: 'local', limit: 'local'},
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
});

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
    }
  }
  if (!Number.isInteger(c.travelCap) || c.travelCap < 0) fail('travel cap must be a whole number');
  return c;
}

function deepFreeze(x) {
  if (x && typeof x === 'object') { for (const v of Object.values(x)) deepFreeze(v); Object.freeze(x); }
  return x;
}
