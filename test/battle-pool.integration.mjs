// Run explicitly after npm install (npm run test:showdown). Plays real Champions
// doubles matches on the battle pool and on the main thread.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Controller} from '../src/controller.mjs';
import {showdownBattle, showdownValidate} from '../src/showdown.mjs';
import {createBattlePool} from '../src/battle/battle-pool.mjs';
import {DEVELOPMENT_FORMAT, getFormat} from '../src/teams/formats.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';
import {archetypes, exportTeam} from '../src/data.mjs';
import {trainer} from '../src/career.mjs';

// Decision timings differ from run to run; everything else must match.
const untimed = result => JSON.parse(JSON.stringify(result, (key, value) => /(Ms|Times)$/.test(key) ? undefined : value));

test('tournament matches on worker threads match the main thread', {timeout: 180000}, async () => {
  const c = new Controller({mode: 'showdown', battle: showdownBattle, validate: showdownValidate, defaultFormat: DEVELOPMENT_FORMAT,
    presetFor: (style, id) => getFormat(id).champions ? championsPreset(style) : exportTeam(archetypes[style])});
  c.action('new', {name: 'Test', seed: 12345});
  c.action('enter', {enter: false});
  const s = c.state, e = s.active;
  const matches = e.pairs.slice(0, 3).map(p => ({a: {...trainer(s, p.a), ...e.teams[p.a]}, b: {...trainer(s, p.b), ...e.teams[p.b]}, seed: p.seed, formatId: e.formatId || s.formatId, diagnostics: false}));
  const pool = createBattlePool({workers: 2});
  try {
    const pooled = await Promise.all(matches.map(m => pool.battle(m)));
    assert.ok(pool.size() <= 2);
    for (const [i, m] of matches.entries()) assert.deepEqual(untimed(pooled[i]), untimed(await showdownBattle(structuredClone(m))));
  } finally {
    await pool.close();
  }
});
