import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {installProblems} from '../src/check-install.mjs';

test('the start-up check names missing and mismatched packages', () => {
  const root = mkdtempSync(join(tmpdir(), 'install-'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({dependencies: {a: '1.2.3', '@x/b': 'npm:@x/c@0.11.3', d: '^2.0.0', e: '1.0.0'}}));
  const put = (name, version) => { mkdirSync(join(root, 'node_modules', name), {recursive: true}); writeFileSync(join(root, 'node_modules', name, 'package.json'), JSON.stringify({version})); };
  put('a', '1.2.3'); put('@x/b', '0.10.10'); put('d', '2.5.0');
  assert.deepEqual(installProblems(root), ['@x/b is 0.10.10, package.json wants 0.11.3', 'e is not installed']);
  put('@x/b', '0.11.3'); put('e', '1.0.0');
  assert.deepEqual(installProblems(root), []);
});

test('this checkout\'s packages match package.json', () => {
  assert.deepEqual(installProblems(new URL('..', import.meta.url).pathname), []);
});
