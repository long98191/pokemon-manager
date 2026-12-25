import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CIRCUIT, championshipPoints, countedPoints, validateCircuit, eventRegulation} from '../src/circuit/config.mjs';
import {generateWorld} from '../src/circuit/world.mjs';
import {createTournament, runTournament} from '../src/circuit/tournament.mjs';
import {teamEdges, seasonCalendar, createSeason, openEvent, closeEvent, runSeason, leaderboard, worldsField, seasonSummary,
  playerStrengths, resultWeights, eventResolver, weekDate, MIN_FIELD} from '../src/circuit/season.mjs';
import {attributeStrength, strengthResolver, PROVISIONAL_STRENGTH, STRENGTH_MODEL} from '../src/circuit/strength.mjs';
import {BATTLING_ATTRIBUTES} from '../src/ai/battler-profile.mjs';

const C = DEFAULT_CIRCUIT;
const world = generateWorld(C, {seed: 3});
const residence = new Map(world.players.map(p => [p.id, p.residence]));

// One season played by hand, keeping every event's entrants.
function playSeason(w, config, seed) {
  const season = createSeason(w, config, {seed});
  const strength = reg => playerStrengths(w, config, reg);
  const entries = [];
  for (let ev; (ev = openEvent(season, w, config)); ) {
    assert.equal(openEvent(season, w, config), ev, 'an open event stays open until closed');
    entries.push(ev);
    const t = createTournament({id: ev.id, seed: ev.seed, players: ev.players.map(id => ({id})), format: ev.format});
    runTournament(t, eventResolver(strength(eventRegulation(ev)), ev, config));
    closeEvent(season, config, t);
  }
  return {season, entries};
}
const {season, entries} = playSeason(world, C, 11);
const byKind = (kind, region) => entries.filter(e => e.kind === kind && (!region || e.region === region));

test('the calendar follows the config: counts, Saturdays, months and order', () => {
  const cal = seasonCalendar(C, 2027);
  for (const [code, r] of Object.entries(C.regions))
    for (const [kind, e] of Object.entries(r.events))
      assert.equal(cal.filter(ev => ev.region === code && ev.kind === kind).length, e.count, `${code} ${kind}`);
  assert.equal(new Set(cal.map(e => e.id)).size, cal.length);
  assert.ok(cal.every((e, i) => i === 0 || cal[i - 1].week <= e.week), 'calendar runs in week order');
  assert.equal(cal.at(-1).kind, 'worlds');
  assert.equal(weekDate(2027, 0), '2026-09-05');
  assert.ok(cal.every(e => new Date(e.date + 'T00:00:00Z').getUTCDay() === 6), 'events fall on Saturdays');
  const month = kind => region => Number(cal.find(e => e.kind === kind && e.region === region).date.slice(5, 7));
  assert.deepEqual(['LA', 'EU', 'NA'].map(month('international')), [11, 2, 6]);
  assert.equal(month('japanChampionship')('JP'), 6);
  assert.equal(Number(cal.at(-1).date.slice(5, 7)), 8);
  const jq = cal.find(e => e.kind === 'japanQualifier'), jc = cal.find(e => e.kind === 'japanChampionship');
  assert.ok(jq.index < jc.index);
  for (const code of ['NA', 'EU', 'LA']) {
    const premier = new Set(cal.filter(e => e.region === code && ['regional', 'international'].includes(e.kind)).map(e => e.week));
    assert.ok(cal.filter(e => e.region === code && e.kind === 'local').every(e => !premier.has(e.week)), `${code} Locals avoid its own premier weekends`);
  }
});

test('entries follow the rules: one event a weekend, the travel cap, home-only Locals and Japan events', () => {
  const weekOf = new Map();
  for (const ev of entries) {
    if (ev.kind === 'japanQualifier') continue; // online
    for (const id of ev.players) {
      const key = `${id}@${ev.week}`;
      assert.ok(!weekOf.has(key), `${id} entered two events in week ${ev.week}`);
      weekOf.set(key, ev.id);
    }
  }
  const away = {};
  for (const ev of entries.filter(e => ['regional', 'international'].includes(e.kind)))
    for (const id of ev.players) if (residence.get(id) !== ev.region) away[id] = (away[id] || 0) + 1;
  assert.ok(Object.values(away).every(n => n <= C.travelCap));
  assert.ok(Object.values(away).some(n => n === C.travelCap), 'some grinders reach the cap');
  assert.ok(Object.keys(away).some(id => residence.get(id) === 'JP'), 'Japan residents may travel');
  for (const ev of byKind('local')) assert.ok(ev.players.every(id => residence.get(id) === ev.region), ev.id);
  for (const ev of [...byKind('japanQualifier'), ...byKind('japanChampionship')])
    assert.ok(ev.players.every(id => residence.get(id) === 'JP'), ev.id);
  assert.deepEqual(byKind('japanChampionship')[0].players, season.japan.qualifiers);
  assert.equal(season.japan.qualifiers.length, 128);
  assert.equal(season.japan.worlds.length, 64);
});

test('fields land near the design targets', () => {
  const mean = list => list.reduce((s, e) => s + e.players.length, 0) / list.length;
  const near = (kind, region, target, tolerance) => {
    const m = mean(byKind(kind, region));
    assert.ok(Math.abs(m - target) <= tolerance * target, `${region} ${kind}: mean ${Math.round(m)}, target ${target}`);
  };
  near('regional', 'NA', 1000, 0.06);
  near('regional', 'EU', 1000, 0.06);
  near('regional', 'LA', 375, 0.08);
  near('international', 'NA', 1100, 0.1);
  near('international', 'EU', 1100, 0.1);
  near('international', 'LA', 650, 0.12);
  near('local', 'NA', 100, 0.08);
  near('local', 'LA', 70, 0.12);
  near('japanQualifier', 'JP', 640, 0.06);
});

test('CP follows the tables, kickers and best finish limits; invites go to winners', () => {
  const fieldOf = new Map(entries.map(e => [e.index, e.players.length]));
  for (const [id, finishes] of Object.entries(season.finishes)) {
    for (const [index, place, points] of finishes) {
      const kind = C.eventKinds[season.calendar[index].kind];
      const expected = kind.points ? championshipPoints(C.championshipPoints[kind.points], place, fieldOf.get(index)) : 0;
      assert.equal(points, expected, `${id} at event ${index}`);
    }
  }
  const na = leaderboard(season, world, C, 'NA');
  assert.ok(na.length > 500);
  assert.ok(na.every((r, i) => i === 0 || na[i - 1].cp >= r.cp));
  for (const row of na.slice(0, 50)) {
    const {total} = countedPoints(C, season.finishes[row.id].map(([index, , points]) => ({kind: season.calendar[index].kind, points})));
    assert.equal(row.cp, total);
    assert.equal(residence.get(row.id), 'NA');
  }
  // Best 3 Regional / International finishes at most: 3 × 500 + 6 Locals × 30.
  assert.ok(na[0].cp <= 3 * 500 + 6 * 30);
  for (const ev of byKind('regional')) assert.ok(season.invites[season.results[ev.index].winner], `${ev.id} winner invited`);
  for (const ev of byKind('international'))
    for (const id of season.results[ev.index].top.slice(0, 4)) assert.ok(season.invites[id], `${ev.id} top 4 invited`);
});

test('Worlds: Japan top 64, direct invites, then each region\'s CP list past the invited', () => {
  const field = season.worlds.field;
  const ids = field.map(e => e.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(field.length > 320 && field.length < 370, `Worlds field ${field.length}`);
  for (const id of season.japan.worlds) assert.ok(ids.includes(id));
  for (const id of Object.keys(season.invites)) assert.ok(ids.includes(id), `invite ${id} missing`);
  for (const code of ['NA', 'EU', 'LA']) {
    const spots = C.regions[code].worlds.spots;
    const cp = field.filter(e => e.path === 'cp' && e.region === code).map(e => e.id);
    assert.equal(cp.length, spots);
    const expected = leaderboard(season, world, C, code).map(r => r.id)
      .filter(id => !season.invites[id] && !season.japan.worlds.includes(id)).slice(0, spots);
    assert.deepEqual(cp, expected);
  }
  assert.ok(field.every(e => e.path !== 'cp' || residence.get(e.id) === e.region));
  const result = season.results[season.calendar.at(-1).index];
  assert.equal(result.field, field.length);
  assert.equal(season.worlds.champion, result.winner);
  assert.ok(season.complete);
  // Invites inside the CP spots would cap Worlds at 90 + 90 + 60 + 64 plus Japan residents' invites.
  const inside = worldsField(season, world, {...C, directInvitesCountAgainstZone: true});
  const jpInvites = Object.keys(season.invites).filter(id => residence.get(id) === 'JP' && !season.japan.worlds.includes(id)).length;
  assert.equal(inside.length, 90 + 90 + 60 + 64 + jpInvites);
  const s = seasonSummary(season, world, C);
  assert.equal(s.worlds.size, field.length);
  assert.ok(s.regions.NA.lastSpotCP > 250 && s.regions.NA.lastSpotCP < 600, `NA last spot ${s.regions.NA.lastSpotCP}`);
  assert.ok(s.regions.NA.cpQualifiersGrinders > 0.4, 'grinders take most CP spots');
});

test('a season replays from its seed, and runSeason plays the same season', () => {
  assert.equal(JSON.stringify(runSeason(world, C, {seed: 11})), JSON.stringify(season));
  const other = runSeason(world, C, {seed: 12});
  assert.notEqual(other.worlds.champion + other.results[5].winner, season.worlds.champion + season.results[5].winner);
  assert.throws(() => createSeason(world, C, {}), /seed/);
  const s = createSeason(world, C, {seed: 1});
  const ev = openEvent(s, world, C);
  const wrong = createTournament({id: 'other', seed: 1, players: ev.players.slice(0, 8).map(id => ({id})), format: ev.format});
  assert.throws(() => closeEvent(s, C, wrong), /open event/);
});

test('a small world still finishes its season, cancelling events with too few players', () => {
  const small = structuredClone(C);
  for (const r of Object.values(small.regions)) r.pool = Math.round(r.pool / 25);
  const w = generateWorld(small, {seed: 4});
  const s = runSeason(w, small, {seed: 4});
  assert.ok(s.complete);
  const cancelled = s.results.filter(r => r.cancelled);
  assert.ok(cancelled.length > 0 && cancelled.every(r => r.field < MIN_FIELD));
  assert.ok(s.japan.qualifiers.length < 128 && s.japan.qualifiers.length >= MIN_FIELD);
  assert.ok(s.worlds.champion);
});

test('strength rises with every attribute and decides who wins more', () => {
  const at = r => Object.fromEntries(BATTLING_ATTRIBUTES.map(k => [k, r]));
  assert.equal(attributeStrength(at(12)), 0);
  for (const model of [PROVISIONAL_STRENGTH, STRENGTH_MODEL]) {
    for (const k of BATTLING_ATTRIBUTES) {
      const ys = model.elo[k];
      assert.ok(ys.every((y, i) => i === 0 || ys[i - 1] <= y), `${k} never falls`);
    }
    assert.ok(attributeStrength(at(8), model) - attributeStrength(at(1), model) > attributeStrength(at(20), model) - attributeStrength(at(8), model),
      'ratings pay off more at the bottom of the scale');
  }
  const strong = {damageCalculation: 15, battleKnowledge: 14, prediction: 15, teamSelection: 13, tacticalCoordination: 14};
  const weak = {damageCalculation: 4, battleKnowledge: 5, prediction: 4, teamSelection: 5, tacticalCoordination: 3};
  const s = {a: attributeStrength(strong), b: attributeStrength(weak)};
  const resolve = strengthResolver(id => s[id]);
  let wins = 0;
  // About 290 of 400 with the calibrated model (a 149 Elo gap and the full swing).
  for (let i = 0; i < 400; i++) if (resolve({a: 'a', b: 'b', bestOf: 3, seed: i}).winner === 'a') wins++;
  assert.ok(wins > 260, `strong player won ${wins} of 400`);
  assert.deepEqual(resolve({a: 'a', b: 'b', bestOf: 3, seed: 7}), resolve({a: 'a', b: 'b', bestOf: 3, seed: 7}));
});

test('better builders bring better teams in quick resolve', () => {
  const plain = playerStrengths(world), tied = playerStrengths(world, C), edges = teamEdges(world, C);
  for (const p of world.players.slice(0, 50)) assert.equal(plain.get(p.id), attributeStrength(p.battling));
  // Quick resolve weighs the two parts by the config's skill and team scales (Circuit.9).
  const {skillScale, teamScale} = resultWeights(C);
  assert.deepEqual([skillScale, teamScale], [C.quickResolve.skillScale, C.quickResolve.teamScale]);
  for (const p of world.players) assert.ok(Math.abs(tied.get(p.id) - skillScale * plain.get(p.id) - teamScale * edges.get(p.id)) < 1e-9);
  // M-A has its own team scale (Circuit.10); other regulations use the default.
  const ma = resultWeights(C, 'M-A'), mb = resultWeights(C, 'M-B');
  assert.deepEqual([ma.skillScale, ma.teamScale, mb.teamScale], [skillScale, C.quickResolve.regulations['M-A'].teamScale, teamScale]);
  const tiedMA = playerStrengths(world, C, 'M-A');
  for (const p of world.players.slice(0, 200)) assert.ok(Math.abs(tiedMA.get(p.id) - skillScale * plain.get(p.id) - ma.teamScale * edges.get(p.id)) < 1e-9);
  const mean = xs => xs.reduce((a, b) => a + b) / xs.length;
  const sd = xs => { const mu = mean(xs); return Math.sqrt(mean(xs.map(x => (x - mu) ** 2))); };
  // The team edge is r team-quality SDs per pool SD of log Team Building.
  const r = C.quickResolve.teamBuildingCorrelation;
  assert.ok(r > 0 && STRENGTH_MODEL.teamSd > 0);
  assert.ok(Math.abs(sd([...edges.values()]) - r * STRENGTH_MODEL.teamSd) < 1e-6);
  const [weak, strong] = [...world.players].sort((a, b) => a.building.teamBuilding - b.building.teamBuilding).filter((_, i, xs) => i === 0 || i === xs.length - 1);
  assert.ok(edges.get(strong.id) > 0 && edges.get(weak.id) < 0);
  // Players with the same battling attributes but better Team Building bring better teams.
  const twin = structuredClone(world);
  const [a, b] = twin.players;
  Object.assign(b, {talent: a.talent, residence: a.residence, battling: {...a.battling}});
  a.buildAptitude = 2;
  b.buildAptitude = -2;
  const e2 = teamEdges(twin, C);
  assert.ok(playerStrengths(twin, C).get(twin.players[0].id) > playerStrengths(twin, C).get(twin.players[1].id));
  assert.ok(e2.get(twin.players[0].id) > e2.get(twin.players[1].id));
  const bad = structuredClone(C);
  bad.quickResolve.teamBuildingCorrelation = 1.5;
  assert.throws(() => validateCircuit(bad), /correlation/);
  const negative = structuredClone(C);
  negative.quickResolve.teamScale = -1;
  assert.throws(() => validateCircuit(negative), /scales/);
  const unknown = structuredClone(C);
  unknown.quickResolve.regulations = {'M-Z': {teamScale: 1}};
  assert.throws(() => validateCircuit(unknown), /unknown regulation/);
});
