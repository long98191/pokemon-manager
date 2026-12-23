import test from 'node:test';
import assert from 'node:assert/strict';
import {same, controller, advance, step, first} from './helpers/circuit-career.mjs';

test('a saved career picks up where it stopped, mid-event and mid-advance', async () => {
  // On past the event: to the first regulation change, ten weeks in.
  const on = async ctrl => { do await step(ctrl); while (!ctrl.error && !ctrl.state.regulationChange); };
  // Uninterrupted.
  const plan = ctrl => {
    ctrl.action('new', {name: 'Long', residence: 'EU', seed: 21});
    ctrl.action('register', {event: first(ctrl, 'EU', 'regional').id});
  };
  const a = controller();
  plan(a);
  await advance(a);
  a.action('event'); await a.idle();
  await on(a);
  assert.equal(a.error, '');

  // Mid-event: reload after two rounds. The last save is the live state once
  // the controller is idle, so it is copied only when loaded.
  let saved = null, midWave = null;
  const b = controller({save: s => {
    saved = s;
    if (!midWave && s.active?.wave && Object.keys(s.active.results).length >= 2) midWave = JSON.stringify(s);
  }});
  plan(b);
  await advance(b);
  b.action('round'); await b.idle();
  b.action('round'); await b.idle();
  const c = controller({load: () => JSON.parse(JSON.stringify(saved)), save: s => { saved = s; }});
  c.action('event'); await c.idle();
  // Mid-advance: keep a save made while events were in flight and play on
  // from it.
  let inFlight = null;
  const d = controller({load: () => JSON.parse(JSON.stringify(saved)), save: s => {
    if (!inFlight && s.season.open.length > 2) inFlight = JSON.stringify(s);
  }});
  await on(d);
  assert.ok(inFlight, 'a save with events in flight');
  const e = controller({load: () => JSON.parse(inFlight)});
  await on(e);
  assert.equal(e.error, '');
  // Mid-wave: some of the round's simulated matches had finished.
  assert.ok(midWave, 'a save in the middle of a round');
  const f = controller({load: () => JSON.parse(midWave)});
  f.action('event'); await f.idle();
  await on(f);
  for (const x of [d, e, f]) {
    assert.ok(same(x.state.season, a.state.season));
    assert.ok(same(x.state.results, a.state.results));
    assert.ok(same(x.state.matches, a.state.matches));
    assert.equal(x.state.today, a.state.today);
    assert.deepEqual(x.state.inbox, a.state.inbox);
  }
});
