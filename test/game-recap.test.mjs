import test from 'node:test';
import assert from 'node:assert/strict';
import {gameRecap} from '../src/battle/game-recap.mjs';

test('the game recap credits damage, boosts and drops to the Pokémon that caused them', () => {
  const log = ['|start', '|switch|p1a: Tusk|Great Tusk, L50|100/100', '|switch|p1b: Gar|Incineroar, L50|100/100',
    '|switch|p2a: Bird|Pelipper, L50|100/100', '|switch|p2b: Gambit|Kingambit, L50|100/100',
    '|-ability|p1b: Gar|Intimidate|boost', '|-unboost|p2a: Bird|atk|1', '|-unboost|p2b: Gambit|atk|1',
    '|-boost|p2b: Gambit|atk|2|[from] ability: Defiant', '|turn|1',
    '|move|p1a: Tusk|Headlong Rush|p2a: Bird', '|-damage|p2a: Bird|40/100', '|-unboost|p1a: Tusk|def|1', '|-unboost|p1a: Tusk|spd|1',
    '|move|p2b: Gambit|Kowtow Cleave|p1a: Tusk', '|-damage|p1a: Tusk|55/100', '|-damage|p2b: Gambit|88/100|[from] ability: Rough Skin|[of] p1a: Tusk',
    '|move|p1b: Gar|Parting Shot|p2b: Gambit', '|-unboost|p2b: Gambit|atk|1', '|-unboost|p2b: Gambit|spa|1',
    '|move|p2a: Bird|Tailwind|p2a: Bird', '|-heal|p2a: Bird|50/100|[from] item: Sitrus Berry',
    '|upkeep', '|-weather|Sandstorm|[upkeep]', '|-damage|p2a: Bird|44/100|[from] Sandstorm', '|turn|2',
    '|move|p1a: Tusk|Headlong Rush|p2a: Bird', '|-damage|p2a: Bird|0 fnt', '|faint|p2a: Bird'];
  const r = gameRecap(log);
  const m = id => r.mons.find(x => x.id === id);
  assert.equal(m('p1: Tusk').dealt, 60 + 44 + 12);
  assert.deepEqual(m('p1: Tusk').dealtTo, {'p2: Bird': 104, 'p2: Gambit': 12});
  assert.equal(m('p2: Bird').received, 60 + 6 + 44);
  assert.deepEqual(m('p2: Bird').receivedFrom, {'p1: Tusk': 104, other: 6});
  assert.equal(m('p1: Tusk').drops, 0, 'its own Headlong Rush drops are not drops to foes');
  assert.equal(m('p1: Gar').drops, 4);
  assert.deepEqual(m('p1: Gar').dropsTo, {'p2: Bird': 1, 'p2: Gambit': 3});
  assert.equal(m('p2: Gambit').boosts, 2, 'Defiant boosts itself');
  assert.equal(m('p1: Gar').species, 'Incineroar');
});

test('the game recap reads HP with the simulator\'s colour letter at 20% and 50%', () => {
  // Issue 78: "20/100r" was skipped, so the later Life Orb hit took the
  // whole drop and the recap showed 90% of Garchomp's HP lost to itself.
  const log = ['|start', '|switch|p1a: Bird|Staraptor, L50|100/100', '|switch|p2b: Chomp|Garchomp, L50|100/100', '|turn|1',
    '|move|p2b: Chomp|Earthquake|p1a: Bird', '|-damage|p2b: Chomp|90/100|[from] item: Life Orb', '|turn|2',
    '|move|p1a: Bird|Close Combat|p2b: Chomp', '|-damage|p2b: Chomp|20/100r',
    '|move|p2b: Chomp|Dragon Claw|p1a: Bird', '|-damage|p1a: Bird|50/100y', '|-damage|p2b: Chomp|10/100|[from] item: Life Orb'];
  const m = id => gameRecap(log).mons.find(x => x.id === id);
  assert.deepEqual(m('p2: Chomp').receivedFrom, {self: 20, 'p1: Bird': 70});
  assert.deepEqual(m('p1: Bird').receivedFrom, {'p2: Chomp': 50});
});
