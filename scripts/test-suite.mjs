// Picks and runs the tests a change needs.
//
//   npm run test:circuit                       the circuit and page tests
//   npm run test:changed                       the suite this branch's changes need (against origin/develop)
//   node scripts/test-suite.mjs pick <base>    prints "circuit" or "full" for the changes since <base>
//
// The circuit suite is enough when a change touches only the circuit
// (src/circuit), the pages (public), the server script (server.mjs, which no
// test loads), their tests and documents. Everything else (battle, AI, shared
// code, data, scripts, packages, workflows, or a list of changes that can't be
// read) gets the full suite: npm test and npm run test:showdown.
import {spawnSync, execFileSync} from 'node:child_process';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {dirname, join, posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isEntryModule} from './parallel-games.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CIRCUIT = /^(src\/circuit|public)\//;
// Changes no test can notice, so the full suite would add nothing.
const UNTESTED = /^(server\.mjs|(docs\/.*|[^/]+)\.md)$/;
// Tests of code the pages show but do not import: the battle playback, the
// Damage Calc tab, the Report button and the game recap.
const PAGE_TESTS = ['battle-report', 'damage-calc', 'game-recap', 'turn-playback'].map(n => `test/${n}.test.mjs`);

// The files a module names by a relative path: imports, dynamic imports and
// new URL(...), worker files included.
const NAMED = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bnew URL\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;

function reach(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  if (!/\.m?js$/.test(file)) return seen;
  for (const [, to] of readFileSync(join(ROOT, file), 'utf8').matchAll(NAMED)) {
    const path = posix.join(posix.dirname(file), to), full = join(ROOT, path);
    if (existsSync(full) && statSync(full).isFile()) reach(path, seen);
  }
  return seen;
}

let tests = null;
// Every test file with the files it reaches.
export function reaches() {
  return (tests ??= new Map(readdirSync(join(ROOT, 'test')).filter(f => /\.(test|integration)\.mjs$/.test(f)).sort()
    .map(f => ['test/' + f, reach('test/' + f)])));
}

// Every test that reaches the circuit or the pages, plus PAGE_TESTS.
export function circuitTests() {
  return [...reaches()].filter(([f, seen]) => PAGE_TESTS.includes(f) || [...seen].some(x => CIRCUIT.test(x))).map(([f]) => f);
}

export function pickSuite(files) {
  if (!files?.length) return 'full';
  const suite = new Set(circuitTests());
  // A test, helper or fixture that only the circuit suite uses.
  const circuitOnly = f => {
    const users = [...reaches()].filter(([, seen]) => seen.has(f));
    return f.startsWith('test/') && users.length > 0 && users.every(([t]) => suite.has(t));
  };
  return files.every(f => CIRCUIT.test(f) || UNTESTED.test(f) || circuitOnly(f)) ? 'circuit' : 'full';
}

const git = (...args) => execFileSync('git', args, {cwd: ROOT, encoding: 'utf8'}).split('\0').filter(Boolean);

// Files changed since base, uncommitted and new ones included. A renamed file
// counts at both its names. Null when git can't tell.
export function changedFiles(base) {
  try {
    return [...new Set([...git('diff', '--name-only', '--no-renames', '-z', '--merge-base', base),
      ...git('ls-files', '--others', '--exclude-standard', '-z')])];
  } catch { return null; }
}

function run(...args) {
  const {status} = spawnSync(process.execPath, ['--test', ...args], {cwd: ROOT, stdio: 'inherit'});
  return status ?? 1;
}

if (isEntryModule(import.meta.url)) {
  const [mode, base = 'origin/develop'] = process.argv.slice(2);
  if (mode === 'pick') console.log(pickSuite(changedFiles(base)));
  else if (mode === 'circuit' || mode === 'changed') {
    const suite = mode === 'circuit' ? 'circuit' : pickSuite(changedFiles(base));
    console.log(`Running the ${suite} suite`);
    process.exitCode = suite === 'circuit' ? run(...circuitTests()) : run('test/*.test.mjs') || run('test/*.integration.mjs');
  } else {
    console.error('Usage: node scripts/test-suite.mjs circuit | changed [base] | pick [base]');
    process.exitCode = 1;
  }
}
