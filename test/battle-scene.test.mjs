import test from 'node:test';
import assert from 'node:assert/strict';
import {fieldTimers, manualDetails, replayFrames} from '../src/battle/doubles-scene.mjs';
import {championsDex} from '../src/teams/champions-engine.mjs';

const at = (lines, itemOf) => fieldTimers(lines, itemOf);

test('snow is Snowscape in the battle log and still shows as Snow (in-game report, issue 50)', () => {
  const log = ['|start', '|switch|p1a: Fros|Froslass, L50|100/100', '|-weather|Snowscape|[from] ability: Snow Warning|[of] p1a: Fros', '|turn|1'];
  assert.deepEqual(at(log).weather, {id: 'Snowscape', name: 'Snow', left: 5, maxLeft: 8});
  assert.deepEqual(at(log, () => 'Icy Rock').weather, {id: 'Snowscape', name: 'Snow', left: 8});
});

test('field timers count the turn a condition starts in and the turn being chosen', () => {
  const log = ['|start', '|switch|p1a: Hatt|Hatterene, L50|100/100', '|turn|1',
    '|move|p1a: Hatt|Trick Room|p1a: Hatt', '|-fieldstart|move: Trick Room|[of] p1a: Hatt',
    '|move|p2a: Bird|Tailwind|p2a: Bird', '|-sidestart|p2: Foe|move: Tailwind', '|upkeep', '|turn|2'];
  let v = at(log);
  assert.deepEqual(v.field, [{name: 'Trick Room', left: 4}]);
  assert.deepEqual(v.sides.p2, [{name: 'Tailwind', left: 3}]);
  v = at([...log, '|upkeep', '|turn|3', '|upkeep', '|turn|4', '|-sideend|p2: Foe|move: Tailwind', '|upkeep', '|turn|5']);
  assert.deepEqual(v.field, [{name: 'Trick Room', left: 1}]);
  assert.deepEqual(v.sides.p2, []);
  v = at([...log, '|move|p1a: Hatt|Trick Room|p1a: Hatt', '|-fieldend|move: Trick Room']);
  assert.deepEqual(v.field, []);
});

test('weather from a lead or a replacement counts from the next turn, and rocks extend it', () => {
  const lead = ['|start', '|switch|p1a: Peli|Pelipper, L50|100/100', '|-weather|RainDance|[from] ability: Drizzle|[of] p1a: Peli', '|turn|1'];
  assert.deepEqual(at(lead).weather, {id: 'RainDance', name: 'Rain', left: 5, maxLeft: 8});
  assert.deepEqual(at(lead, () => 'Damp Rock').weather, {id: 'RainDance', name: 'Rain', left: 8});
  assert.deepEqual(at(lead, () => 'Focus Sash').weather, {id: 'RainDance', name: 'Rain', left: 5});
  assert.deepEqual(at([...lead, '|-weather|RainDance|[upkeep]', '|upkeep', '|turn|2'], () => '').weather.left, 4);
  // A replacement after the end of turn 2 sets sun: turn 3 is its first.
  const replaced = [...lead, '|upkeep', '|turn|2', '|faint|p1a: Peli', '|upkeep',
    '|switch|p1a: Torkoal|Torkoal, L50|100/100', '|-weather|SunnyDay|[from] ability: Drought|[of] p1a: Torkoal', '|turn|3'];
  assert.deepEqual(at(replaced, () => '').weather, {id: 'SunnyDay', name: 'Sun', left: 5});
  assert.equal(at([...replaced, '|-weather|none']).weather, null);
});

test('terrains replace each other, hazards stack and screens use the setter\'s item', () => {
  const log = ['|turn|1', '|-fieldstart|move: Psychic Terrain|[from] ability: Psychic Surge|[of] p2a: Indeedee',
    '|move|p1a: Rilla|Grassy Glide|p2a: Indeedee', '|upkeep', '|turn|2',
    '|-fieldstart|move: Grassy Terrain|[from] ability: Grassy Surge|[of] p1a: Rilla',
    '|move|p2a: Ting|Spikes|p1a: Rilla', '|-sidestart|p1: Me|Spikes', '|-sidestart|p1: Me|Spikes',
    '|move|p1b: Grimm|Light Screen|p1b: Grimm', '|-sidestart|p1: Me|move: Light Screen', '|upkeep', '|turn|3'];
  const v = at(log, ident => (ident === 'p1b: Grimm' ? 'Light Clay' : ''));
  assert.deepEqual(v.terrain, {name: 'Grassy Terrain', left: 4});
  assert.deepEqual(v.sides.p1, [{name: 'Spikes', layers: 2}, {name: 'Light Screen', left: 7}]);
});

test('manual details give each active slot its moves with PP, type and whether they can be picked', () => {
  const req = {active: [{moves: [{move: 'Fake Out', id: 'fakeout', pp: 15, maxpp: 16, target: 'normal', disabled: false},
    {move: 'Protect', id: 'protect', pp: 0, maxpp: 16, target: 'self', disabled: true}], canMegaEvo: 'Mega'}, null]};
  const view = {perspective: 'p1', log: ['|turn|1'], activeOwn: [{name: 'Inc'}, null],
    own: [{name: 'Inc', moves: ['fakeout', 'protect'], itemName: 'Sitrus Berry'}], opponent: {pokemon: []}};
  const d = manualDetails(req, view, championsDex);
  assert.equal(d.moveSlots[1], null);
  assert.equal(d.moveSlots[0].canMega, true);
  assert.deepEqual(d.moveSlots[0].moves[0], {index: 1, id: 'fakeout', name: 'Fake Out', type: 'Normal', category: 'Physical',
    basePower: 40, pp: 15, maxpp: 16, disabled: false, target: 'normal'});
  assert.equal(d.moveSlots[0].moves[1].disabled, true);
  assert.deepEqual(d.ownDetails[0].moves.map(m => m.type), ['Normal', 'Normal']);
  assert.equal(d.timers.turn, 1);
});

test('replay frames show both sides at the start of every turn and the end', () => {
  const log = ['|player|p1|A', '|player|p2|B', '|poke|p1|Incineroar, L50|', '|poke|p1|Pelipper, L50|',
    '|poke|p2|Rillaboom, L50|', '|poke|p2|Torkoal, L50|', '|teampreview', '|start',
    '|switch|p1a: Inc|Incineroar, L50|100/100', '|switch|p1b: Peli|Pelipper, L50|100/100',
    '|-weather|RainDance|[from] ability: Drizzle|[of] p1b: Peli',
    '|switch|p2a: Rilla|Rillaboom, L50|100/100', '|switch|p2b: Tork|Torkoal, L50|100/100',
    '|-weather|SunnyDay|[from] ability: Drought|[of] p2b: Tork', '|turn|1',
    '|move|p1a: Inc|Fake Out|p2a: Rilla', '|-damage|p2a: Rilla|80/100', '|-unboost|p2a: Rilla|atk|1',
    '|move|p2b: Tork|Eruption|p1a: Inc', '|-damage|p1a: Inc|0 fnt', '|faint|p1a: Inc', '|upkeep', '|turn|2',
    '|move|p2a: Rilla|Wood Hammer|p1b: Peli', '|-damage|p1b: Peli|0 fnt', '|faint|p1b: Peli', '|win|B'];
  const {frames, moveTypes} = replayFrames(log, championsDex);
  assert.deepEqual(frames.map(f => f.turn), [0, 1, 2, 2]);
  assert.equal(frames.at(-1).end, true);
  const t1 = frames[1];
  assert.equal(t1.from, log.indexOf('|turn|1'));
  assert.deepEqual(t1.sides.p1.mons.map(m => m.species), ['Incineroar', 'Pelipper']);
  assert.deepEqual(t1.sides.p2.active, [0, 1]);
  assert.deepEqual(t1.timers.weather, {id: 'SunnyDay', name: 'Sun', left: 5, maxLeft: 8});
  const t2 = frames[2];
  assert.equal(t2.sides.p1.mons[0].fainted, true);
  assert.deepEqual(t2.sides.p2.mons[0].boosts, {atk: -1});
  assert.equal(t2.sides.p2.mons[0].hp, 80);
  assert.deepEqual(t2.sides.p1.mons[0].types, ['Fire', 'Dark']);
  assert.equal(moveTypes.Eruption, 'Fire');
  assert.equal(frames.at(-1).sides.p1.mons[1].fainted, true);
});

test('a person facing Hisuian Zoroark sees the open sheet of every opposing Pokémon on the field', {timeout: 120000}, async () => {
  const {doublesBattle} = await import('../src/battle/doubles-session.mjs');
  const {teamText} = await import('../src/teams/team-pool.mjs');
  const ev = (x = {}) => ({hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...x});
  const set = (species, ability, item, moves, nature, evs) => ({species, ability, item, moves, nature, evs: ev(evs)});
  const sets = [
    set('Zoroark-Hisui', 'Illusion', 'Focus Sash', ['Bitter Malice', 'Icy Wind', 'Protect', 'Hyper Voice'], 'Timid', {spa: 32, spe: 32, def: 2}),
    set('Whimsicott', 'Prankster', 'Mental Herb', ['Fake Tears', 'Tailwind', 'Moonblast', 'Encore'], 'Timid', {hp: 32, spe: 32, def: 2}),
    set('Kingambit', 'Defiant', 'Chople Berry', ['Kowtow Cleave', 'Sucker Punch', 'Low Kick', 'Protect'], 'Adamant', {hp: 32, atk: 32, def: 2}),
    set('Incineroar', 'Intimidate', 'Sitrus Berry', ['Fake Out', 'Flare Blitz', 'Darkest Lariat', 'Protect'], 'Careful', {hp: 32, def: 16, spd: 18}),
    set('Garchomp', 'Rough Skin', 'Shell Bell', ['Protect', 'Dragon Claw', 'Earthquake', 'Rock Slide'], 'Jolly', {hp: 2, atk: 32, spe: 32}),
    set('Milotic', 'Competitive', 'Mystic Water', ['Icy Wind', 'Scald', 'Protect', 'Recover'], 'Bold', {hp: 32, def: 21, spd: 1, spe: 12}),
  ];
  const team = teamText(sets);
  const profile = {battling: {damageCalculation: 12, battleKnowledge: 12, prediction: 12, teamSelection: 12, tacticalCoordination: 12},
    personality: {aggression: 10, riskTolerance: 10, predictionTendency: 10, switchingTendency: 10, setupPreference: 10}};
  const seen = [];
  let decisions = 0;
  // Zoroark stays home: the AI can never rule Illusion out, so every foe the
  // person sees is one Zoroark could be posing as.
  await doublesBattle({a: {id: 'me', name: 'Me', team, battlerProfile: profile}, b: {id: 'ai', name: 'AI', team, battlerProfile: profile},
    seed: 5, sheetMode: 'open', manualId: 'me', fixedPreview: {ai: '2345'}, timeoutMs: 120000, benchmarkDecisionDiagnostics: false,
    onChoice: v => {
      if (v.phase === 'preview') return 'team 2345';
      if (decisions++ >= 3) return '__forfeit__';
      for (const p of [...v.activeOpp, ...v.opponent.pokemon]) if (p?.active && !p.fainted) seen.push(p);
      return v.actions[0].id;
    }});
  assert.ok(seen.length >= 4);
  assert.ok(seen.every(p => p.identityUncertain));
  for (const p of seen) {
    const s = sets.find(x => x.species === p.registeredSpecies);
    assert.equal(p.sheet?.itemName, s.item, p.species);
    assert.deepEqual(p.sheet.moveNames, s.moves);
  }
});
