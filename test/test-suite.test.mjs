import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {circuitTests, pickSuite, reaches} from '../scripts/test-suite.mjs';

test('the circuit suite holds every test that uses the circuit or the pages', () => {
  const suite = circuitTests();
  for (const name of ['circuit-career', 'circuit-career-saved', 'circuit-career-regulations', 'circuit-ui', 'circuit-team-edits', 'meta-board',
    'auto-team-builder', 'regulation-pools', 'damage-calc', 'battle-report', 'turn-playback']) assert.ok(suite.includes(`test/${name}.test.mjs`), name);
  assert.ok(suite.every(f => existsSync(new URL('../' + f, import.meta.url))));
  for (const name of ['trick-room', 'doubles-policies', 'plan-tiers']) assert.ok(!suite.includes(`test/${name}.test.mjs`), name);
});

test('only circuit, page and document changes skip the full suite', () => {
  const circuit = (...files) => assert.equal(pickSuite(files), 'circuit', files.join(' '));
  const full = (...files) => assert.equal(pickSuite(files), 'full', files.join(' '));
  circuit('public/circuit-ui.js', 'server.mjs', 'src/circuit/controller.mjs', 'CHANGELOG.md', 'CLAUDE.md', 'docs/battle-ai.md');
  circuit('test/meta-board.test.mjs', 'test/helpers/circuit-career.mjs');
  for (const file of ['src/ai/doubles-policies.mjs', 'src/battle/doubles-session.mjs', 'src/teams/team-builder.mjs', 'src/util.mjs',
    'package.json', 'package-lock.json', 'data/circuit/strength-fit.json', 'data/competitive/reg-ma/team-pool.json', 'scripts/test-suite.mjs',
    '.github/workflows/test.yml', 'test/trick-room.test.mjs', 'test/fixtures/parallel-jobs.mjs', 'test/a-deleted-file.test.mjs']) {
    full(file);
    full('public/circuit-ui.js', file);
  }
  // The server script skips it only because no test loads it.
  assert.ok([...reaches().values()].every(seen => !seen.has('server.mjs')));
  // Nothing to go on.
  full();
  assert.equal(pickSuite(null), 'full');
});
