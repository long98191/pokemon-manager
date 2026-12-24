import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {controller, fakeBattle, step, same} from './helpers/circuit-career.mjs';
import {recordLadderGame, newLadder, ladderEvent, attachLadderMeta, LADDER_KEPT} from '../src/circuit/open-ladder.mjs';
import {circuitEngine} from '../src/circuit/simulate.mjs';
import {loadCircuitTeams} from '../src/circuit/teams.mjs';
import {DEFAULT_CIRCUIT, eventFormatId} from '../src/circuit/config.mjs';
import {HUMAN_ID} from '../src/circuit/world.mjs';

// Plays one ladder game to the end; the fake battle asks once, then the end
// screen waits for Continue.
async function play(ctrl, choice = 'move 1') {
  ctrl.action('ladder');
  let seen = null;
  while (ctrl.busy) {
    const v = ctrl.view().battle;
    if (v) {
      seen = v;
      if (!v.ended && choice === 'forfeit') ctrl.action('forfeit', {token: v.token});
      else ctrl.action('choice', {token: v.token, choice: v.ended ? 'continue' : choice});
    }
    await new Promise(r => setImmediate(r));
  }
  return seen;
}

test('ladder games are rated by Elo and leave the season alone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ladder-'));
  try {
    const recipes = [];
    const ctrl = controller({replayDir: dir, battle: async o => { if (o.manualId) recipes.push(o); return fakeBattle(o); }});
    ctrl.action('new', {name: 'Long', residence: 'NA', seed: 4});
    ctrl.ensureMeta();
    const before = structuredClone({...ctrl.state, ladder: null});
    assert.equal(ctrl.ladder().rating, 1500);
    assert.equal(ctrl.ladder().played, 0);

    const seen = await play(ctrl);
    assert.equal(ctrl.error, '');
    assert.equal(seen.ladder, true);
    let v = ctrl.ladder();
    assert.deepEqual([v.w, v.l, v.d, v.played], [1, 0, 0, 1]);
    const [m] = v.matches;
    assert.equal(m.result, 'w');
    assert.equal(m.change, Math.round(1500 + 32 * (1 - 1 / (1 + 10 ** ((m.opponentRating - 1500) / 400)))) - 1500);
    assert.equal(v.rating, 1500 + m.change);
    assert.equal(m.team.length, 6);
    // A best-of-1 with open sheets, the human's team against a pool team.
    assert.equal(recipes[0].sheetMode, 'open');
    assert.equal(recipes[0].a.team, 'starting team');
    assert.equal(recipes[0].b.id, m.opponent.id);

    // A forfeit is a loss, against someone else.
    await play(ctrl, 'forfeit');
    v = ctrl.ladder();
    assert.deepEqual([v.w, v.l], [1, 1]);
    assert.equal(v.matches[0].forfeit, true);
    assert.ok(v.matches[0].change < 0);
    assert.equal(v.peak, 1500 + m.change);
    assert.notEqual(v.matches[0].opponent.id, m.opponent.id);

    // Nothing but the ladder changed.
    // (The boards may note what they say at the week's start, as the next event would.)
    const plain = s => ({...s, ladder: null, season: {...s.season, meta: {...s.season.meta, reads: null}}});
    assert.ok(same(plain(before), plain(ctrl.state)));
    // The replay is kept, with both teams' sheets and names.
    const r = ctrl.replay(m.id, m.id, 0);
    assert.equal(r.label, 'Game 1');
    assert.equal(r.winner, HUMAN_ID);
    assert.equal(r.texts, undefined);
    assert.equal(r.sheets[m.opponent.id].length, 6);
    assert.equal(ctrl.replayReport({event: m.id, match: m.id, game: 0, note: 'x'}).recipe.b.team, recipes[0].b.team);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('a ladder game that cannot be played is not rated', async () => {
  const ctrl = controller({battle: async () => { throw Error('engine down'); }});
  ctrl.action('new', {name: 'Long', residence: 'NA', seed: 4});
  await play(ctrl);
  assert.match(ctrl.error, /does not count: engine down/);
  assert.equal(ctrl.ladder().played, 0);
  assert.equal(ctrl.ladder().rating, 1500);
});

test('ladder opponents pick teams as at a tournament of the week', async () => {
  const ctrl = controller();
  ctrl.action('new', {name: 'Long', residence: 'NA', seed: 4});
  ctrl.state.ladder = newLadder(DEFAULT_CIRCUIT);
  for (let i = 0; i < 3; i++) await step(ctrl);
  const engine = ctrl.ensureMeta(), {season, world} = ctrl.state;
  const {event, opponent} = ladderEvent(ctrl.state, DEFAULT_CIRCUIT, 'M-A');
  attachLadderMeta(season, event, eventFormatId(event));
  assert.ok(event.meta, 'reads the meta boards');
  assert.equal(new Set(event.players).size, DEFAULT_CIRCUIT.ladder.field);
  assert.ok(!event.players.includes(HUMAN_ID));
  // The same team an event's fully simulated match would give them.
  const playing = circuitEngine({world, config: DEFAULT_CIRCUIT, teams: loadCircuitTeams, battle: fakeBattle});
  const ev = Object.defineProperty({...event, kind: 'regional'}, 'meta', {value: event.meta});
  const plan = playing.eventPlan(ev, {phase: 'swiss', swiss: {}});
  for (const id of event.players.slice(0, 5)) assert.equal(engine.bringTeam(event, id).text, plan.team(id).text);
  // Leaving a game and coming back is not a new draw.
  assert.equal(ladderEvent(ctrl.state, DEFAULT_CIRCUIT, 'M-A').opponent, opponent);
});

test('the save keeps the latest matches and the totals every game', () => {
  const state = {ladder: newLadder(DEFAULT_CIRCUIT)};
  for (let i = 0; i < LADDER_KEPT + 5; i++) recordLadderGame(state, DEFAULT_CIRCUIT, 'p', {winner: i % 2 ? 'p' : i % 4 ? null : 'x', opponentRating: 1500, id: i});
  assert.equal(state.ladder.matches.length, LADDER_KEPT);
  assert.equal(state.ladder.matches.at(-1).id, LADDER_KEPT + 4);
  assert.equal(state.ladder.w + state.ladder.l + state.ladder.d, LADDER_KEPT + 5);
});
