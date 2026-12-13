import test from 'node:test';
import assert from 'node:assert/strict';
import {demoBattle, demoValidate} from '../src/demo-engine.mjs';
import {Controller} from '../src/controller.mjs';
import {battleWorkers} from '../src/battle/battle-pool.mjs';
import {defaultWorkers} from '../src/parallel/pool.mjs';

const tick = () => new Promise(r => setTimeout(r, 1));
async function settle(c) {
  for (let i = 0; i < 20000 && c.busy; i++) {
    if (c.pending) c.action('choice', {token: c.pending.view.token, choice: c.pending.view.actions[0].id});
    await tick();
  }
  assert.equal(c.busy, false, 'round did not finish');
}

// A stand-in pool: plays the demo engine, finishing matches in reverse order
// of submission so recording order cannot follow completion order.
function fakePool() {
  const calls = [];
  return {
    calls,
    battle(opts) {
      calls.push(opts);
      assert.equal(typeof opts.onChoice, 'undefined', 'pool matches carry no callbacks');
      const delay = 40 - calls.length * 4;
      return new Promise(resolve => setTimeout(resolve, Math.max(1, delay))).then(() => demoBattle(structuredClone(opts)));
    },
  };
}

async function playEvent(battlePool, {enter, manual}) {
  const c = new Controller({mode: 'demo', battle: demoBattle, validate: demoValidate, battlePool});
  c.action('new', {name: 'Test', seed: 7});
  c.action('enter', {enter});
  c.action('event', {manual});
  await settle(c);
  assert.equal(c.error, '');
  return c.state;
}

test('a battle pool plays a whole event with the same results as playing in turn', async () => {
  const pool = fakePool();
  const parallel = await playEvent(pool, {enter: false, manual: false});
  assert.deepEqual(parallel, await playEvent(null, {enter: false, manual: false}));
  assert.equal(pool.calls.length, parallel.matches.length);
});

test("the player's manual match stays on the main thread", async () => {
  const pool = fakePool();
  const state = await playEvent(pool, {enter: true, manual: true});
  assert.ok(pool.calls.every(o => o.a.id !== 'p' && o.b.id !== 'p'), 'player matches never go to the pool');
  assert.equal(pool.calls.length + state.matches.filter(m => m.a === 'p' || m.b === 'p').length, state.matches.length);
});

test('a failed pool match stops the run after recording the matches before it', async () => {
  let n = 0;
  const pool = {battle: opts => ++n === 3 ? Promise.reject(Error('engine crashed')) : demoBattle(opts)};
  const c = new Controller({mode: 'demo', battle: demoBattle, validate: demoValidate, battlePool: pool});
  c.action('new', {name: 'Test', seed: 7});
  c.action('enter', {enter: false});
  c.action('round', {});
  await settle(c);
  assert.equal(c.error, 'engine crashed');
  assert.equal(c.state.matches.length, 2);
});

test('battle worker count', () => {
  assert.equal(battleWorkers({}), defaultWorkers());
  assert.equal(battleWorkers({POKEMON_BATTLE_WORKERS: '0'}), 0);
  assert.equal(battleWorkers({POKEMON_BATTLE_WORKERS: '6'}), 6);
  assert.throws(() => battleWorkers({POKEMON_BATTLE_WORKERS: 'many'}), /whole number/);
});
