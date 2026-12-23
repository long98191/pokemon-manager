import test from 'node:test';
import assert from 'node:assert/strict';
import {createTeamBuilder, setRoles, teamRoles} from '../src/teams/team-builder.mjs';
import {loadTeamPool, battleSpecies, teamText} from '../src/teams/team-pool.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {championsDex} from '../src/teams/champions-engine.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';

const pool = loadTeamPool().teams, builder = createTeamBuilder();
const field = builder.field(pool.slice(0, 8).map(t => t.sets));
const incineroar = {species: 'Incineroar', item: 'Sitrus Berry', ability: 'Intimidate', moves: ['Fake Out', 'Flare Blitz', 'Parting Shot', 'Protect']};

test('support roles come from moves and abilities', () => {
  assert.deepEqual(setRoles(incineroar).sort(), ['disruption', 'fakeOut', 'intimidate']);
  assert.deepEqual(setRoles({species: 'Charizard', item: 'Charizardite Y', ability: 'Blaze', moves: ['Heat Wave', 'Protect']}), ['weather'], 'Mega Charizard Y sets sun');
  assert.deepEqual(setRoles({species: 'Garchomp', item: 'Choice Scarf', ability: 'Rough Skin', moves: ['Earthquake', 'Rock Slide']}), []);
  assert.ok(teamRoles([incineroar, {species: 'Amoonguss', ability: 'Regenerator', item: 'Rocky Helmet', moves: ['Rage Powder', 'Spore']}]).has('redirection'));
});

test('every pool set has a library stand-in', () => {
  for (const t of pool.slice(0, 400)) for (const s of t.sets) assert.ok(builder.value(s, pool[0].sets[0], '') >= 0);
  assert.equal(builder.exactDuels(), 0);
});

test('the pool is ranked against the field, best first', () => {
  const ranked = builder.rank(pool.slice(0, 200), field);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].elo >= ranked[i].elo);
  const s = builder.score(pool[0].sets, builder.field([pool[0].sets]));
  assert.ok(Math.abs(s.matchup) < 1e-9, 'a team against itself is even');
});

const num = s => championsDex.species.get(s.species).num;
const stone = s => !!championsDex.items.get(s.item).megaStone;
test('edits are legal, gain at every swap and keep roles under a high penalty', () => {
  let lostAtZero = 0;
  for (const i of [933, 1116, 1643, 2048]) {
    const sets = pool[i].sets, free = builder.edit(sets, field, {rolePenalty: 0}), kept = builder.edit(sets, field, {rolePenalty: 1000});
    for (const e of [free, kept]) {
      assert.equal(new Set(e.sets.map(num)).size, 6);
      assert.equal(new Set(e.sets.map(s => s.item)).size, 6);
      assert.ok(e.sets.filter(stone).length <= Math.max(2, sets.filter(stone).length));
      assert.doesNotThrow(() => showdownValidate(teamText(e.sets), DEVELOPMENT_FORMAT));
      assert.ok(e.steps.length <= 2 && e.steps.every(s => s.gain > 0));
      assert.ok(e.after.elo >= e.before.elo);
    }
    assert.deepEqual(kept.after.lost, []);
    lostAtZero += free.after.lost.length;
  }
  assert.ok(lostAtZero > 0, 'without a penalty some edits drop support');
});

test('a regulation without a library is refused', () => {
  assert.throws(() => createTeamBuilder({library: null}), /No duel library/);
});

test('edit: the incremental swap search picks what scoring every candidate team picks', () => {
  const b = builder;
  const field = b.field(pool.slice(0, 6).map(t => t.sets));
  const taste = Float64Array.from({length: b.library.size}, (_, i) => 40 * Math.sin(i * 12.9898));
  for (const k of [200, 201, 202, 203]) for (const opts of [{}, {taste}, {rolePenalty: 0}]) {
    const slow = b.edit(pool[k].sets, field, {...opts, fast: false, candidates: 300}), fast = b.edit(pool[k].sets, field, {...opts, candidates: 300});
    assert.deepEqual(fast.sets, slow.sets);
    assert.ok(Math.abs(fast.after.elo - slow.after.elo) < 1e-9);
    assert.ok(fast.after.elo >= fast.before.elo, 'taste never takes a swap that loses');
  }
});
