import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replayReport} from '../src/report/replay-report.mjs';
import {scorePlans} from '../src/report/battle-report.mjs';

// Alpha.6.5.15.1 (issue 95): Cinderace used Sucker Punch on its partner
// Rillaboom under Psychic Terrain. @smogon/calc blocks every priority move
// into a grounded target in Psychic Terrain, partner or not, so the AI scored
// the hit as harmless and the plan tied with Sucker Punch into a foe; the tie
// went to the partner ('move 1 -2' sorts first). The game is replayed with the
// previous primary so it reaches the same turns, then rescored.
const report = JSON.parse(readFileSync(new URL('./fixtures/report-ally-sucker-punch.json', import.meta.url), 'utf8'));
const ai = 'w3690', formatId = report.recipe.formatId;
report.recipe.agents = {...report.recipe.agents, [ai]: 'attributes-combo-plans'};
const state = async turn => {
  const out = await replayReport(report, {turn, policy: 'attributes-combo-plans'});
  assert.ok(out.matches ?? out.match, 'replay matches the reported log');
  return out.state;
};
const plan = (d, label) => d.plans.find(p => p.label === label);

test('Sucker Punch into the partner under Psychic Terrain counts as friendly fire', async () => {
  const s = await state(4);
  const label = 'Sucker Punch → ally 2 + Wood Hammer → foe 2';
  assert.equal(plan(scorePlans(s, 'attributes-combo-plans', {formatId, limit: 40}), label).features.friendlyFire, 0);
  const after = plan(scorePlans(s, 'attributes', {formatId, limit: 40}), label);
  assert.ok(after.features.friendlyFire > .3, `friendly fire ${after.features.friendlyFire}`);
});

test('between plans that score the same, the one aimed at a foe comes first', async () => {
  const d = scorePlans(await state(3), 'attributes', {formatId, limit: 40});
  const at = label => d.plans.findIndex(p => p.label === label);
  const foe = at('Sucker Punch → foe 1 + Mega + Protect'), ally = at('Sucker Punch → ally 2 + Mega + Protect');
  assert.ok(foe >= 0 && ally >= 0);
  assert.equal(d.plans[foe].score, d.plans[ally].score);
  assert.ok(foe < ally);
});
