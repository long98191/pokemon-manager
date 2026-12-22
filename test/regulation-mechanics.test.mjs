// Alpha.6.5.13: items, abilities and moves from Regulations M-B to M-D.
// Damage is checked against the simulator, one real hit per case, so a rule
// here that a later @smogon/calc also applies fails this test. The turn rules
// are checked on decisions captured from scripted battles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {championsEngine} from '../src/teams/champions-engine.mjs';
import {regulationFormat} from '../src/teams/formats.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {teamText} from '../src/teams/team-pool.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {calculateMatchup, commonSets} from '../src/calc/damage-calc.mjs';
import {isCommanding, isCommanded, terrainPriority, blocksStatus, withTerrain, seedStat} from '../src/ai/doubles-regulation-mechanics.mjs';

const MD = regulationFormat('M-D'), engine = championsEngine(MD);
const sim = createRequire(import.meta.url)('@pkmn/sim-champions-latest');
const KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const ev = (x = {}) => ({...Object.fromEntries(KEYS.map(k => [k, 0])), ...x});
const id = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// ---- Damage against the simulator ----

// The highest damage of one hit in the simulator: no crit, no low roll.
function simulatorHit(attacker, defender, move, {hpPct = 100} = {}) {
  const filler = {name: 'Filler', species: 'Snorlax', ability: 'Immunity', item: '', nature: 'Serious', evs: ev(), moves: ['Protect'], level: 50};
  const side = s => [{...s, name: 'Lead', level: 50, moves: s.moves || ['Protect']}, filler];
  const battle = new sim.Battle({formatid: MD, format: engine.simDex.formats.get(MD), seed: [1, 2, 3, 4],
    p1: {name: 'A', team: sim.Teams.pack(side(attacker))}, p2: {name: 'B', team: sim.Teams.pack(side(defender))}});
  battle.makeChoices('team 12', 'team 12');
  const p = battle.p1.active[0], q = battle.p2.active[0];
  if (defender.mega) battle.actions.runMegaEvo(q);
  p.hp = Math.max(1, Math.ceil(p.maxhp * hpPct / 100));
  let dealt = null;
  const getDamage = battle.actions.getDamage;
  battle.randomizer = x => x;
  battle.randomChance = () => false;
  battle.actions.getDamage = function (s, t, ...rest) { const d = getDamage.call(this, s, t, ...rest); if (s === p && t === q && dealt === null) dealt = d; return d; };
  const active = engine.simDex.getActiveMove(id(move)); active.accuracy = true; battle.activeMove = null;
  battle.actions.useMove(active, p, {target: q});
  return Number(dealt) || 0;
}
const S = {
  rillaboom: {species: 'Rillaboom', ability: 'Grassy Surge', item: 'Assault Vest', nature: 'Adamant', evs: ev({hp: 32, atk: 20, spd: 14})},
  regieleki: {species: 'Regieleki', ability: 'Transistor', item: 'Life Orb', nature: 'Timid', evs: ev({spa: 32, spe: 32})},
  regidrago: {species: 'Regidrago', ability: "Dragon's Maw", item: 'Choice Specs', nature: 'Modest', evs: ev({hp: 2, spa: 32, spe: 32})},
  heatran: {species: 'Heatran', ability: 'Flash Fire', item: 'Leftovers', nature: 'Modest', evs: ev({hp: 32, spa: 32})},
  dondozo: {species: 'Dondozo', ability: 'Unaware', item: 'Leftovers', nature: 'Careful', evs: ev({hp: 32, spd: 32})},
  gastrodon: {species: 'Gastrodon', ability: 'Storm Drain', item: 'Leftovers', nature: 'Calm', evs: ev({hp: 32, spd: 32})},
  incineroar: {species: 'Incineroar', ability: 'Blaze', item: 'Sitrus Berry', nature: 'Careful', evs: ev({hp: 32, atk: 2, spd: 32})},
  latias: {species: 'Latias', ability: 'Levitate', item: 'Latiasite', nature: 'Timid', evs: ev({hp: 32, spe: 32}), mega: true},
};
const CASES = [
  ['Assault Vest', S.heatran, S.rillaboom, 'Heat Wave'],
  ['Assault Vest leaves physical hits alone', S.incineroar, S.rillaboom, 'Knock Off'],
  ['Transistor', S.regieleki, S.dondozo, 'Thunderbolt'],
  ['Transistor into Assault Vest', S.regieleki, S.rillaboom, 'Thunderbolt'],
  ["Dragon's Maw", S.regidrago, S.dondozo, 'Draco Meteor'],
  ['Dragon Energy at full HP', S.regidrago, S.dondozo, 'Dragon Energy'],
  ['Dragon Energy at 40% HP', S.regidrago, S.dondozo, 'Dragon Energy', {hpPct: 40}],
  ['Heavy Slam from a new species', S.heatran, S.regieleki, 'Heavy Slam'],
  ['Storm Drain', S.dondozo, S.gastrodon, 'Wave Crash'],
  ['Knock Off on a new Mega Stone', S.incineroar, S.latias, 'Knock Off'],
];
test('M-D damage matches the simulator', () => {
  for (const [name, a, b, move, {hpPct = 100} = {}] of CASES) {
    const real = simulatorHit(a, b, move, {hpPct});
    const terrain = [a, b].some(x => x.ability === 'Grassy Surge') ? 'Grassy' : '';
    const r = calculateMatchup({regulation: 'M-D', sides: [{...a, hpPct, moves: [move]}, {...b, moves: []}], field: {terrain}}).results[0][0];
    assert.ok(!r.error, name + ': ' + r.error);
    assert.ok(Math.abs(r.max - real) <= Math.max(1, real * 0.01), `${name}: calculator ${r.max}, simulator ${real}`);
    if (name === 'Storm Drain') assert.equal(real, 0); else assert.ok(real > 0, name);
  }
});

test('the Damage Calc tab knows every regulation', () => {
  const r = calculateMatchup({regulation: 'M-D', sides: [{...S.regidrago, moves: ['Draco Meteor']}, {...S.rillaboom, moves: []}], field: {}}).results[0][0];
  assert.deepEqual(r.extras, ["Dragon's Maw", 'Choice Specs', 'Assault Vest']);
  assert.ok(commonSets('Heatran', {regulation: 'M-D'}).total > 100);
  assert.equal(commonSets('Heatran').total, 0); // not in Regulation M-A
  assert.throws(() => calculateMatchup({regulation: 'M-Z', sides: [S.heatran, S.heatran]}), /Unknown regulation/);
});

// ---- Rules on their own ----

test('turn rules: Commander, terrain and Good as Gold', () => {
  const dozo = {species: 'Dondozo', hp: 100, ability: 'unaware'}, giri = {species: 'Tatsugiri-Curly', hp: 100, ability: 'commander'};
  assert.equal(isCommanding(giri, dozo), true);
  assert.equal(isCommanded(dozo, giri), true);
  assert.equal(isCommanding(giri, {...dozo, hp: 0, fainted: true}), false);
  assert.equal(isCommanding({...giri, ability: 'stormdrain'}, dozo), false);
  const rilla = {species: 'Rillaboom', types: ['Grass'], hp: 100};
  assert.equal(terrainPriority('grassyglide', rilla, 'Grassy Terrain'), 1);
  assert.equal(terrainPriority('grassyglide', rilla, null), 0);
  assert.equal(terrainPriority('grassyglide', {...rilla, types: ['Grass', 'Flying']}, 'Grassy Terrain'), 0);
  assert.equal(blocksStatus({ability: 'goodasgold'}, {ability: 'prankster'}), true);
  assert.equal(blocksStatus({ability: 'goodasgold'}, {ability: 'moldbreaker'}), false);
  assert.deepEqual(withTerrain({'Grassy Terrain': true, 'Trick Room': true}, 'Psychic Terrain'), {'Trick Room': true, 'Psychic Terrain': true});
  assert.equal(seedStat({item: 'psychicseed'}, 'Psychic Terrain'), 'spd');
  assert.equal(seedStat({item: 'psychicseed'}, 'Grassy Terrain'), null);
});

// ---- Decisions ----

const T = {
  rillaboom: {species: 'Rillaboom', ability: 'Grassy Surge', item: 'Miracle Seed', moves: ['Grassy Glide', 'Wood Hammer', 'U-turn', 'Protect'], nature: 'Adamant', evs: ev({hp: 32, atk: 32, spd: 2})},
  gholdengo: {species: 'Gholdengo', ability: 'Good as Gold', item: 'Life Orb', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Protect'], nature: 'Modest', evs: ev({hp: 32, spa: 32, spd: 2})},
  dondozo: {species: 'Dondozo', ability: 'Unaware', item: 'Leftovers', moves: ['Order Up', 'Liquidation', 'Earthquake', 'Protect'], nature: 'Adamant', evs: ev({hp: 32, atk: 32, spd: 2})},
  tatsugiri: {species: 'Tatsugiri', ability: 'Commander', item: 'Choice Scarf', moves: ['Muddy Water', 'Draco Meteor', 'Icy Wind', 'Dragon Pulse'], nature: 'Timid', evs: ev({hp: 2, spa: 32, spe: 32})},
  whimsicott: {species: 'Whimsicott', ability: 'Prankster', item: 'Focus Sash', moves: ['Encore', 'Taunt', 'Moonblast', 'Helping Hand'], nature: 'Timid', evs: ev({hp: 2, spa: 32, spe: 32})},
  garchomp: {species: 'Garchomp', ability: 'Rough Skin', item: 'Sitrus Berry', moves: ['Protect', 'Dragon Claw', 'Earthquake', 'Rock Slide'], nature: 'Jolly', evs: ev({hp: 2, atk: 32, spe: 32})},
  kingambit: {species: 'Kingambit', ability: 'Defiant', item: 'Black Glasses', moves: ['Kowtow Cleave', 'Sucker Punch', 'Iron Head', 'Protect'], nature: 'Adamant', evs: ev({hp: 32, atk: 32, spd: 2})},
  milotic: {species: 'Milotic', ability: 'Competitive', item: 'Mystic Water', moves: ['Icy Wind', 'Scald', 'Protect', 'Recover'], nature: 'Bold', evs: ev({hp: 32, def: 21, spd: 1, spe: 12})},
  aerodactyl: {species: 'Aerodactyl', ability: 'Unnerve', item: 'White Herb', moves: ['Tailwind', 'Rock Slide', 'Dual Wingbeat', 'Protect'], nature: 'Jolly', evs: ev({hp: 2, atk: 32, spe: 32})},
};
const team = (...names) => teamText([...names, 'milotic', 'aerodactyl'].map(n => structuredClone(T[n])));
const profile = r => ({battling: {damageCalculation: r, battleKnowledge: r, prediction: r, teamSelection: r, tacticalCoordination: r},
  personality: {aggression: 10, riskTolerance: 10, predictionTendency: 10, switchingTendency: 10, setupPreference: 10}});
// The AI's first move decision of a battle, both sides leading as given.
async function lead(ai, opponent) {
  let state = null;
  await doublesBattle({a: {id: 'A', name: 'AI', team: ai, battlerProfile: profile(12)}, b: {id: 'B', name: 'Script', team: opponent, battlerProfile: profile(12)},
    seed: 5, formatId: MD, sheetMode: 'open', manualId: 'B', agents: {A: PRIMARY_DOUBLES_POLICY}, tuningByPlayer: {A: 'standard'}, fixedPreview: {A: '1234'}, timeoutMs: 120000,
    benchmarkDecisionDiagnostics: false,
    onChoice: v => v.phase === 'preview' ? 'team 1234' : state ? '__forfeit__' : v.actions[0].id,
    onBenchmarkDecision: c => { if (!state && c.playerId === 'A' && c.view.phase === 'move' && !c.view.forced) state = structuredClone({view: (({debug, actions, ...v}) => v)(c.view), actions: c.actions, sets: c.sets, history: c.history}); }});
  assert.ok(state, 'captured the first decision');
  return state;
}
const plans = (state, policy = PRIMARY_DOUBLES_POLICY) => chooseDoubles({...structuredClone(state), dex: engine.dex, r: () => 0.5, policy, profile: profile(12), diagnostics: true, benchmarkExhaustive: true})
  .candidates.map(c => ({...c, parts: state.actions.find(a => a.id === c.actionId).parts}));
const uses = (row, slot, move, loc) => row.parts[slot].kind === 'move' && row.parts[slot].move === move && (loc === undefined || row.parts[slot].targetLoc === loc);

test('Grassy Glide moves before faster foes on Grassy Terrain', {timeout: 300000}, async () => {
  const state = await lead(team('rillaboom', 'kingambit', 'garchomp', 'whimsicott'), team('garchomp', 'gholdengo', 'kingambit', 'whimsicott'));
  assert.equal(state.view.field.conditions['Grassy Terrain'], true);
  const first = policy => {
    const row = plans(state, policy).find(p => uses(p, 0, 'grassyglide', 1) && uses(p, 1, 'protect'));
    const samples = row.samples.filter(s => s.execution.some(e => e.side === 1 && e.slot === 0 && ['earthquake', 'dragonclaw', 'rockslide'].includes(e.move)));
    assert.ok(samples.length, 'Garchomp attacks in some scenario');
    return samples.filter(s => s.execution.findIndex(e => e.side === 0 && e.slot === 0) < s.execution.findIndex(e => e.side === 1 && e.slot === 0)).length / samples.length;
  };
  assert.equal(first(PRIMARY_DOUBLES_POLICY), 1);
  assert.equal(first('attributes-weather-ids'), 0);
});

test('status moves do nothing to Good as Gold', {timeout: 300000}, async () => {
  const state = await lead(team('whimsicott', 'kingambit', 'garchomp', 'rillaboom'), team('gholdengo', 'garchomp', 'kingambit', 'rillaboom'));
  const taunt = plans(state).filter(p => uses(p, 0, 'taunt', 1));
  assert.ok(taunt.length > 0 && taunt.every(p => p.features.productiveSupport === 0 && p.features.ineffective > 0));
  assert.ok(!uses(plans(state)[0], 0, 'taunt', 1));
});

test('nothing can hit Tatsugiri inside Dondozo, and it does not act', {timeout: 300000}, async () => {
  const state = await lead(team('kingambit', 'garchomp', 'whimsicott', 'rillaboom'), team('dondozo', 'tatsugiri', 'garchomp', 'gholdengo'));
  assert.equal(state.view.activeOpp[0].boosts.atk, 2, 'Dondozo was commanded');
  const rows = plans(state), into = rows.filter(p => uses(p, 0, 'kowtowcleave', 2) && uses(p, 1, 'dragonclaw', 2));
  assert.ok(into.length > 0 && into.every(p => p.features.damage === 0));
  assert.ok(rows.every(p => p.samples.every(s => !s.execution.some(e => e.side === 1 && e.slot === 1))), 'Tatsugiri never acts');
  assert.ok(!rows[0].parts.some(x => x.targetLoc === 2), 'the chosen plan does not attack Tatsugiri');
  const old = plans(state, 'attributes-weather-ids').filter(p => uses(p, 0, 'kowtowcleave', 2) && uses(p, 1, 'dragonclaw', 2));
  assert.ok(old.some(p => p.features.damage > 0), 'the previous primary counted that damage');
});
