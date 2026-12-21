import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateMatchup, commonSets, cleanPoints, battleForm} from '../src/calc/damage-calc.mjs';

const chomp = {species: 'Garchomp', nature: 'Serious', evs: {atk: 20}, moves: ['Earthquake', 'Rock Slide', 'Protect', {name: 'Dragon Claw', crit: true}]};
const roar = {species: 'Incineroar', ability: 'Intimidate', nature: 'Careful', evs: {hp: 32, def: 14, spd: 20}, moves: ['Flare Blitz']};

test('doubles spread moves hit for 75%, singles for full damage', () => {
  const doubles = calculateMatchup({sides: [chomp, roar], field: {gameType: 'Doubles'}}).results[0][0];
  const singles = calculateMatchup({sides: [chomp, roar], field: {gameType: 'Singles'}}).results[0][0];
  assert.deepEqual([doubles.min, doubles.max], [116, 138]);
  assert.deepEqual([singles.min, singles.max], [156, 186]);
  assert.equal(doubles.rolls.length, 16);
  assert.match(doubles.desc, /^20 Atk Garchomp Earthquake vs\. 32 HP \/ 14 Def Incineroar: 116-138 \(57\.4 - 68\.3%\)/);
});

test('status moves, crits and both directions', () => {
  const r = calculateMatchup({sides: [chomp, roar], field: {}});
  assert.equal(r.results[0][2].status, true);
  assert.equal(r.results[0][3].crit, true);
  assert.match(r.results[0][3].desc, /critical hit/);
  assert.equal(r.results[1][0].name, 'Flare Blitz');
  assert.equal(r.mons[1].stats.hp, 202);
});

test('Mega Evolution needs the stone and takes the Mega ability', () => {
  const zard = {species: 'Charizard', item: 'Charizardite Y', ability: 'Blaze', mega: true, moves: []};
  assert.equal(battleForm(zard).species.name, 'Charizard-Mega-Y');
  assert.equal(battleForm(zard).ability, 'Drought');
  assert.equal(battleForm({...zard, item: 'Leftovers'}).species.name, 'Charizard');
  assert.equal(battleForm({...zard, mega: false}).canMega, true);
});

test('stat points stay within 32 each and 66 in all', () => {
  assert.deepEqual(cleanPoints({hp: 40, atk: 32, def: 32, spe: 5}), {hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0});
});

test('immunities, weather accuracy and unknown names', () => {
  const r = calculateMatchup({sides: [{species: 'Pelipper', moves: ['Hurricane']}, {...chomp}], field: {weather: 'Rain'}});
  assert.equal(r.results[0][0].accuracy, 100);
  assert.equal(r.results[1][0].max, 0); // Earthquake into a Flying type
  assert.equal(calculateMatchup({sides: [{...chomp, moves: ['Not A Move']}, roar]}).results[0][0].error, 'Unknown move');
  assert.throws(() => calculateMatchup({sides: [{species: 'Notamon'}, roar]}), /Unknown Pokémon/);
});

test('common pool builds come most used first', () => {
  const r = commonSets('Incineroar');
  assert.ok(r.total > 100 && r.sets.length > 0);
  for (let i = 1; i < r.sets.length; i++) assert.ok(r.sets[i - 1].count >= r.sets[i].count);
  assert.equal(r.sets[0].set.species, 'Incineroar');
});
