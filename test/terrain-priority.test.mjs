import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {disruptionContext, priorityBlock, terrainBlockSeen} from '../src/ai/doubles-disruption.mjs';
import {replayReport} from '../src/report/replay-report.mjs';
import {scorePlans} from '../src/report/battle-report.mjs';

// Alpha.6.5.13.1 (issue 84): below Battle Knowledge 9 a trainer learns that
// priority moves fail against a grounded target in Psychic Terrain once it
// has seen one fail in the battle; Armor Tail, Queenly Majesty and Dazzling
// stay at Battle Knowledge 9+.
const profile = bk => ({battling: {damageCalculation: 12, battleKnowledge: bk, prediction: 12, teamSelection: 12, tacticalCoordination: 12}});

test('a trainer learns Psychic Terrain\'s block from the log; the other blockers come from Battle Knowledge 9', () => {
  const log = ['|switch|p1b: Indeedee|Indeedee-F, L50, F|100/100', '|-fieldstart|move: Psychic Terrain|[from] ability: Psychic Surge|[of] p1b: Indeedee', '|turn|1'];
  assert.equal(terrainBlockSeen({log}), false, 'the terrain alone teaches nothing');
  assert.equal(terrainBlockSeen({log: [...log, '|move|p2b: Kingambit|Sucker Punch|p1a: Armarouge', '|-activate|p1a: Armarouge|move: Psychic Terrain']}), true);
  assert.equal(disruptionContext(profile(4)).knowledge.blockers, false);
  assert.equal(disruptionContext(profile(4), {terrainPriority: true}).knowledge.blockers, 'terrain');
  assert.equal(disruptionContext(profile(10), {terrainPriority: true}).knowledge.blockers, true);
  const terrain = {conditions: {'Psychic Terrain': true}};
  const sneasler = {species: 'Sneasler', types: ['Fighting', 'Poison'], ability: 'Unburden'};
  const farigiraf = {species: 'Farigiraf', types: ['Normal', 'Psychic'], ability: 'Armor Tail'};
  const dragonite = {species: 'Dragonite', types: ['Dragon', 'Flying'], ability: 'Inner Focus'};
  assert.equal(priorityBlock({source: dragonite, target: sneasler, priority: 2, field: terrain, guards: false}), 'terrain');
  assert.equal(priorityBlock({source: sneasler, target: dragonite, priority: 2, field: terrain, guards: false}), '', 'Flying types are not grounded');
  assert.equal(priorityBlock({source: dragonite, target: sneasler, targetAlly: farigiraf, priority: 2, field: {conditions: {}}, guards: false}), '');
  assert.equal(priorityBlock({source: dragonite, target: sneasler, targetAlly: farigiraf, priority: 2, field: {conditions: {}}}), 'guard');
});

test('a Battle Knowledge 4 trainer that has seen Psychic Terrain stop a priority move stops using Extreme Speed into it (issue 84)', async () => {
  // The reported game: the AI (Battle Knowledge 4) used Extreme Speed into
  // Sneasler under Psychic Terrain on turns 4 and 5, after its own Sucker
  // Punch had failed on the terrain on turn 3. Replayed with the
  // previous primary so the game reaches the same turn 5, then rescored.
  const report = JSON.parse(readFileSync(new URL('./fixtures/report-psychic-terrain.json', import.meta.url), 'utf8'));
  report.recipe.agents = {...report.recipe.agents, w5385: 'attributes-regulation-rules'};
  const out = await replayReport(report, {turn: 5, policy: 'attributes-regulation-rules'});
  assert.ok(out.matches ?? out.match, 'replay matches the reported log');
  const before = scorePlans(out.state, 'attributes-regulation-rules', {formatId: report.recipe.formatId});
  const after = scorePlans(out.state, 'attributes', {formatId: report.recipe.formatId});
  assert.match(before.rescoredChoice, /Extreme Speed → foe 2/);
  assert.doesNotMatch(after.rescoredChoice, /Extreme Speed → foe 2/);
});
