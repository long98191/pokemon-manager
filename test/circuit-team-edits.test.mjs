import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CIRCUIT as C} from '../src/circuit/config.mjs';
import {generateWorld} from '../src/circuit/world.mjs';
import {createSeason, openEvent} from '../src/circuit/season.mjs';
import {loadCircuitTeams} from '../src/circuit/teams.mjs';
import {circuitEngine} from '../src/circuit/simulate.mjs';
import {scoutField, metaSight, playerTaste, editedSets, teamEditor, TASTE_SD} from '../src/circuit/team-edits.mjs';
import {createTeamBuilder} from '../src/teams/team-builder.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {teamText} from '../src/teams/team-pool.mjs';
import {DEVELOPMENT_FORMAT, regulationFormat} from '../src/teams/formats.mjs';
import {loadDuelLibrary} from '../src/teams/duel-library.mjs';

const pool = loadCircuitTeams();
const builder = createTeamBuilder();

test('scoutField: Team Building decides how much of the real field a player expects', () => {
  const field = pool.slice(0, 20), rest = pool.slice(20);
  const inField = new Set(field.map(t => t.sets));
  const share = rating => {
    let n = 0;
    for (let seed = 0; seed < 200; seed++) n += scoutField({fieldTeams: field, poolTeams: rest, rating, seed}).filter(s => inField.has(s)).length;
    return n / 1600;
  };
  assert.equal(metaSight(1), 0);
  assert.equal(metaSight(20), 1);
  assert.equal(share(1), 0);
  assert.equal(share(20), 1);
  assert.ok(Math.abs(share(10) - metaSight(10)) < 0.05, `${share(10)}`);
  assert.deepEqual(scoutField({fieldTeams: field, poolTeams: rest, rating: 8, seed: 4}), scoutField({fieldTeams: field, poolTeams: rest, rating: 8, seed: 4}));
});

test('scoutField: with a meta board, the field a player reads is its builds, by share', () => {
  const sets = pool.slice(0, 3).flatMap(t => t.sets); // 18 builds
  const weights = sets.map((_, i) => (i === 0 ? 50 : 1));
  const board = {sets, weights}, onBoard = new Set(sets), rest = pool.slice(20);
  const seen = rating => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap(seed => scoutField({fieldTeams: pool.slice(3, 10), poolTeams: rest, rating, seed, board}));
  // A top builder reads only the board, a rating 1 builder only the pool.
  assert.ok(seen(20).every(team => team.length === 6 && new Set(team).size === 6 && team.every(x => onBoard.has(x))));
  assert.ok(seen(1).every(team => rest.some(t => t.sets === team)));
  // Builds come by share: the heavy one is on nearly every scouted team.
  const top = seen(20).filter(team => team.includes(sets[0])).length / seen(20).length;
  assert.ok(top > 0.9, `${top}`);
  assert.deepEqual(scoutField({fieldTeams: [], poolTeams: rest, rating: 12, seed: 3, board}), scoutField({fieldTeams: [], poolTeams: rest, rating: 12, seed: 3, board}));
});

test('playerTaste: fixed per player, spread TASTE_SD', () => {
  const a = playerTaste('w1', 2000), b = playerTaste('w1', 2000), c = playerTaste('w2', 2000);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  const sd = Math.sqrt(a.reduce((n, x) => n + x * x, 0) / a.length);
  assert.ok(Math.abs(sd - TASTE_SD) < 0.1 * TASTE_SD, `${sd}`);
  assert.ok(playerTaste('w1', 10, 0).every(x => x === 0));
});

test('teamEditor: legal edits that gain against the field the player expects', () => {
  const edit = teamEditor({builder, poolTeams: pool});
  const ev = {id: 'e', seed: 11};
  let edited = 0;
  for (let k = 0; k < 6; k++) {
    const team = pool[100 + k], e = edit(ev, 'w' + k, team, 15, pool.slice(0, 50));
    assert.equal(e.base, team);
    assert.deepEqual(editedSets(team.sets, e.edits), e.sets);
    assert.ok(e.gain >= 0);
    if (!e.edits.length) { assert.equal(e.sets, team.sets); continue; }
    edited++;
    assert.ok(e.edits.length <= 2 && e.gain > 0);
    assert.match(e.title, /\(edited\)$/);
    assert.equal(e.text, teamText(e.sets));
    showdownValidate(e.text, DEVELOPMENT_FORMAT);
    // The same player at the same event makes the same edit.
    assert.deepEqual(edit(ev, 'w' + k, team, 15, pool.slice(0, 50)).sets, e.sets);
  }
  assert.ok(edited >= 4, `${edited} of 6 edited`);
});

test('the circuit edits the teams of fully simulated players only', async () => {
  const world = generateWorld(C, {seed: 4});
  const s = createSeason(world, C, {seed: 2});
  let ev;
  while ((ev = openEvent(s, world, C)) && !(ev.kind === 'regional')) s.open = [];
  const fake = async ({a, b, seed}) => ({winner: seed % 2 ? a.id : b.id, turns: 3, log: []});
  const teams = [];
  const engine = circuitEngine({world, config: C, teams: pool, builder, battle: async opts => { teams.push(opts.a, opts.b); return fake(opts); }});
  const t = await engine.playEvent(ev);
  // Only the top cut is simulated at an event the human skips.
  const cut = new Set(t.bracket.seeds.filter(Boolean));
  const edited = ev.players.filter(id => engine.editOf(ev, id));
  assert.deepEqual(new Set(edited), cut);
  assert.equal(engine.stats.edits, cut.size);
  for (const id of edited) {
    const e = engine.editOf(ev, id);
    assert.equal(engine.teamOf(ev, id), e.base, 'teamOf stays the pool pick');
    assert.ok(teams.filter(p => p.id === id).every(p => p.team === e.text), 'battles use the edited team');
  }
  assert.ok(edited.some(id => engine.editOf(ev, id).edits.length), 'some teams changed');
  // Without edits the battles use the pool teams.
  const plain = circuitEngine({world, config: C, teams: pool, editTeams: false, battle: fake});
  await plain.playEvent(ev);
  assert.equal(plain.stats.edits, 0);
  assert.equal(plain.editOf(ev, edited[0]), null);
});

test('edits use the event\'s own regulation: its pool, duel library and rules', async () => {
  const world = generateWorld(C, {seed: 4});
  const s = createSeason(world, C, {seed: 2});
  let ev;
  while ((ev = openEvent(s, world, C)) && ev.kind !== 'regional') s.open = [];
  ev = {...ev, regulation: 'M-D'};
  const formatId = regulationFormat('M-D'), teams = loadCircuitTeams(formatId), poolMD = new Set(teams), builds = new Set(loadDuelLibrary(formatId).builds.map(b => b.set));
  const formats = new Set();
  const engine = circuitEngine({world, config: C, teams: f => { assert.equal(f, formatId); return teams; }, battle: async ({a, b, seed, formatId: f}) => {
    formats.add(f);
    return {winner: seed % 2 ? a.id : b.id, turns: 3, log: []};
  }});
  await engine.playEvent(ev);
  assert.deepEqual([...formats], [formatId]);
  const edits = ev.players.map(id => engine.editOf(ev, id)).filter(e => e?.edits.length);
  assert.ok(edits.length > 0, 'some teams changed');
  for (const e of edits) {
    assert.ok(poolMD.has(e.base), 'an M-D pool team');
    assert.ok(e.edits.every(([, set]) => builds.has(set)), 'M-D library builds');
    showdownValidate(e.text, formatId);
  }
});
