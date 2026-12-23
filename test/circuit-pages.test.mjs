import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_CIRCUIT as C} from '../src/circuit/config.mjs';
import {eventFormat} from '../src/circuit/formats.mjs';
import {createTournament, runTournament, nextMatches, reportMatch, quickResolver} from '../src/circuit/tournament.mjs';
import {payoutBands, cutLine, nextStageView} from '../src/circuit/career.mjs';
import {eventRecord, finalRecords, recordRows, writeEventRecord, readEventRecord, playerEvents, liveEventRecord} from '../src/circuit/archive.mjs';
import {usageStats, usageStages, speciesCounts, weeklyUsage} from '../src/circuit/usage.mjs';
import {championsDex} from '../src/teams/champions-engine.mjs';

const players = n => Array.from({length: n}, (_, i) => ({id: 'x' + i}));
const strength = id => -Number(id.slice(1));

test('CP payouts follow the event\'s table and kickers at its field size', () => {
  const big = payoutBands(C, 'regional', 1000);
  assert.deepEqual(big.slice(0, 4), [{from: 1, to: 1, cp: 350}, {from: 2, to: 2, cp: 325}, {from: 3, to: 4, cp: 300}, {from: 5, to: 8, cp: 280}]);
  assert.deepEqual(big.at(-1), {from: 129, to: 256, cp: 60});
  // At 100 players the 33rd-64th band (kicker 129) pays nothing.
  assert.deepEqual(payoutBands(C, 'regional', 100).at(-1), {from: 17, to: 32, cp: 160});
  assert.deepEqual(payoutBands(C, 'local', 40).map(b => [b.from, b.to, b.cp]), [[1, 1, 30], [2, 2, 16], [3, 4, 12], [5, 8, 8]]);
  assert.deepEqual(payoutBands(C, 'worlds', 300), []);
});

test('the cut line counts players finishing on each record at even odds', () => {
  // 256 players, 8 rounds, top 8: 8-0 is safe and 7-1 on the bubble.
  const t = createTournament({id: 't', seed: 1, players: players(256), format: eventFormat(C, 'regional', 256)});
  assert.equal(t.swiss.plan.rounds, 8);
  assert.deepEqual(cutLine(t.swiss, 8), {safe: 8, bubble: 7, rounds: 8});
  const v = nextStageView(t, 'x0');
  assert.equal(v.stage, 'cut');
  assert.match(v.text, /Top 8 cut: likely 8–0 or better, 7–1 on tiebreakers/);
});

test('next stage: Day 2 wins, then out of reach, then the bracket', () => {
  const t = createTournament({id: 't', seed: 2, players: players(600), format: eventFormat(C, 'regional', 600), keep: ['x599']});
  assert.match(nextStageView(t, 'x599').text, /Day 2 needs 7 wins \(7–2 or better\): win 7 of your last 9 rounds \(you can afford 2 more losses\)/);
  const resolve = quickResolver(strength);
  // The weakest player loses three times and is out of Day 2.
  for (let i = 0; i < 3; i++) for (const m of nextMatches(t)) reportMatch(t, m.id, resolve(m));
  assert.equal(t.swiss.rows.x599.l, 3);
  assert.match(nextStageView(t, 'x599').text, /Day 2 is out of reach/);
  runTournament(t, resolve);
  assert.equal(nextStageView(t, 'x599').text, 'You did not make the top 8 cut.');
  assert.equal(nextStageView(t, t.bracket.champion).text, 'You won the event!');
  const runnerUp = t.bracket.matches.at(-1).loser;
  assert.equal(nextStageView(t, runnerUp).text, 'You are out of the top cut.');
});

test('event records keep every entrant\'s place, record, drop round and team', () => {
  const dir = mkdtempSync(join(tmpdir(), 'records-'));
  try {
    const ev = {id: '2027-NA-regional-1', kind: 'regional', players: players(300).map(p => p.id)};
    ev.format = eventFormat(C, ev.kind, ev.players.length);
    const t = createTournament({id: ev.id, seed: 3, players: ev.players.map(id => ({id})), format: ev.format});
    runTournament(t, quickResolver(strength));
    const rec = finalRecords(t);
    // Every match counted once for each side.
    const all = [...rec.values()];
    assert.equal(all.reduce((s, r) => s + r.w, 0) - t.swiss.log.filter(([, , b]) => b === null).length, all.reduce((s, r) => s + r.l, 0));
    // x3 brings pool team 0 with its second Pokémon swapped for a Pelipper.
    const swap = [[1, {species: 'Pelipper', item: 'Damp Rock', ability: 'Drizzle', nature: 'Modest', moves: ['Hurricane']}]];
    const record = eventRecord(t, ev, {team: id => (id === 'x1' ? -1 : Number(id.slice(1)) % 3), edits: id => (id === 'x3' ? swap : null),
      poolSize: 3, humanTeam: {title: 'Mine', text: 'Pikachu'}});
    writeEventRecord(dir, record);
    const back = readEventRecord(dir, ev.id);
    const rows = recordRows(back);
    assert.equal(rows.length, 300);
    assert.deepEqual(rows.map(r => r.place), Array.from({length: 300}, (_, i) => i + 1));
    assert.equal(rows[0].id, t.bracket.champion);
    assert.equal(rows[0].w, rec.get(rows[0].id).w);
    const dropped = rows.filter(r => r.dropped != null);
    assert.ok(dropped.length > 100);
    assert.ok(dropped.every(r => r.l >= 3 && r.dropped >= 3));
    assert.equal(back.bracket.matches.length, 7);
    const index = playerEvents(dir);
    assert.deepEqual(index.get('x1')[0], {event: ev.id, kind: 'regional', field: 300, place: rows.find(r => r.id === 'x1').place,
      w: rec.get('x1').w, l: rec.get('x1').l, d: 0, team: -1, pool: 3, regulation: 'M-A', edits: null, teamTitle: 'Mine', teamText: 'Pikachu'});
    assert.deepEqual(back.edits, {x3: swap});
    assert.deepEqual(index.get('x3')[0].edits, swap);
    // Usage over the three pool teams and the human's own.
    const pool = [[['Incineroar', 'Fake Out'], ['Rillaboom', 'Fake Out']], [['Incineroar', 'Knock Off']], [['Pelipper', 'Hurricane']]]
      .map(sets => ({sets: sets.map(([species, move]) => ({species, item: 'Sitrus Berry', ability: 'X', nature: 'Adamant', moves: [move]}))}));
    const u = usageStats(back, pool, championsDex, {teamSets: () => [{species: 'Pikachu', moves: ['Thunderbolt']}]});
    assert.equal(u.teams, 300);
    assert.deepEqual(u.species.map(s => [s.name, s.count]), [['Incineroar', 199], ['Pelipper', 101], ['Rillaboom', 99], ['Pikachu', 1]]);
    assert.equal(u.species[0].moves[0].name, 'Fake Out');
    assert.deepEqual(u.species[0].types, ['Fire', 'Dark']);
    const cut = usageStats(back, pool, championsDex, {scope: 'cut'});
    assert.equal(cut.teams, 8);
    // Another pool size: teams are not known.
    assert.equal(usageStats(back, pool.slice(0, 2), championsDex).unknown, 300);
    // Day 2: the players who made it.
    assert.ok(ev.format.swiss.day2);
    const madeDay2 = rows.filter(r => r.day2).length;
    assert.ok(madeDay2 >= 8 && madeDay2 < 300);
    assert.deepEqual(usageStages(back), {all: true, day2: true, cut: true});
    assert.equal(usageStats(back, pool, championsDex, {scope: 'day2', teamSets: () => [{species: 'Pikachu'}]}).teams, madeDay2);
    // Megas only: sets holding a Mega Stone, by their Mega forme.
    const megaPool = [pool[0], pool[1], {sets: [{species: 'Charizard', item: 'Charizardite Y', ability: 'Blaze', moves: ['Heat Wave']}, {species: 'Pelipper', item: 'Focus Sash', moves: []}]}];
    const megas = usageStats(back, megaPool, championsDex, {megas: true});
    assert.deepEqual(megas.species.map(s => [s.name, s.count]), [['Charizard-Mega-Y', 100]]);
    // Weekly usage counts teams per species, edits included; cosmetic formes count as their base species.
    const counts = speciesCounts(back, [...pool.slice(0, 2), {sets: [{species: 'Maushold-Four'}, {species: 'Pelipper'}]}], championsDex, {teamSets: () => [{species: 'Pikachu'}]});
    assert.equal(counts.teams, 300);
    assert.deepEqual(Object.fromEntries(counts.counts), {Incineroar: 199, Rillaboom: 99, Pelipper: 101, Maushold: 100, Pikachu: 1});
    assert.equal(megas.teams, 299);
    // The event in progress: no Day 2 or cut before they start.
    const fresh = createTournament({id: ev.id, seed: 3, players: ev.players.map(id => ({id})), format: ev.format});
    const early = liveEventRecord(fresh, ev, {team: id => Number(id.slice(1)) % 3, poolSize: 3});
    assert.deepEqual(usageStages(early), {all: true, day2: false, cut: false});
    assert.equal(usageStats(early, pool, championsDex).teams, 300);
    const late = liveEventRecord(t, ev, {team: id => Number(id.slice(1)) % 3, poolSize: 3});
    assert.deepEqual(usageStages(late), {all: true, day2: true, cut: true});
    assert.equal(usageStats(late, pool, championsDex, {scope: 'day2'}).teams, madeDay2);
    assert.equal(usageStats(late, pool, championsDex, {scope: 'cut'}).teams, 8);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('weekly usage pools each week\'s events and keeps the most used species', () => {
  const ev = (week, teams, counts, regulation = 'M-A') => ({week, teams, regulation, counts: new Map(Object.entries(counts))});
  const u = weeklyUsage([ev(3, 100, {A: 50, B: 10}), ev(1, 100, {A: 20, C: 40}), ev(3, 300, {A: 50, B: 90}), ev(5, 0, {}), ev(6, 200, {C: 100}, 'M-B')], {limit: 2});
  assert.deepEqual(u.weeks, [{week: 1, teams: 100, events: 1, regulation: 'M-A'}, {week: 3, teams: 400, events: 2, regulation: 'M-A'}, {week: 6, teams: 200, events: 1, regulation: 'M-B'}]);
  assert.deepEqual(u.species.map(x => [x.name, x.shares]), [['C', [0.4, 0, 0.5]], ['A', [0.2, 0.25, 0]]]);
  assert.equal(u.species[0].peak, 0.5);
  assert.equal(u.species[1].last, 0);
});
