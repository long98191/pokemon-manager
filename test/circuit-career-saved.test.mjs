import test from 'node:test';
import assert from 'node:assert/strict';
import {same, controller, first} from './helpers/circuit-career.mjs';

test('a saved career picks up where it stopped, mid-event and mid-advance', async () => {
  // Uninterrupted.
  const plan = ctrl => {
    ctrl.action('new', {name: 'Long', residence: 'EU', seed: 21});
    ctrl.action('register', {event: first(ctrl, 'EU', 'regional').id});
  };
  const a = controller();
  plan(a);
  a.action('advance'); await a.idle();
  a.action('event'); await a.idle();
  a.action('advance'); await a.idle();
  assert.equal(a.error, '');

  // Mid-event: reload after two rounds. The last save is the live state once
  // the controller is idle, so it is copied only when loaded.
  let saved = null, midWave = null;
  const b = controller({save: s => {
    saved = s;
    if (!midWave && s.active?.wave && Object.keys(s.active.results).length >= 2) midWave = JSON.stringify(s);
  }});
  plan(b);
  b.action('advance'); await b.idle();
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
  d.action('advance'); await d.idle();
  assert.ok(inFlight, 'a save with events in flight');
  const e = controller({load: () => JSON.parse(inFlight)});
  e.action('advance'); await e.idle();
  assert.equal(e.error, '');
  // Mid-wave: some of the round's simulated matches had finished.
  assert.ok(midWave, 'a save in the middle of a round');
  const f = controller({load: () => JSON.parse(midWave)});
  f.action('event'); await f.idle();
  f.action('advance'); await f.idle();
  for (const x of [d, e, f]) {
    assert.ok(same(x.state.season, a.state.season));
    assert.ok(same(x.state.results, a.state.results));
    assert.ok(same(x.state.matches, a.state.matches));
  }
});
