// Stops the game at start when node_modules does not match package.json, so a
// pull that added or bumped a package says "run npm install" instead of
// failing later (the circuit career stuck on "Preparing" when Regulation M-B
// needed @pkmn/sim-champions-latest and it was not installed).
import {readFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';

// A dependency's expected version when package.json pins one exactly
// ("0.12.0" or "npm:@pkmn/sim@0.11.3"), else null.
const pinned = spec => /^(?:npm:@?[^@]+@)?(\d+\.\d+\.\d+)$/.exec(spec)?.[1] ?? null;

// Problems with root's installed dependencies, as messages (empty when fine).
export function installProblems(root) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const problems = [];
  for (const [name, spec] of Object.entries(pkg.dependencies || {})) {
    const file = join(root, 'node_modules', name, 'package.json');
    if (!existsSync(file)) { problems.push(`${name} is not installed`); continue; }
    const want = pinned(spec), have = JSON.parse(readFileSync(file, 'utf8')).version;
    if (want && have !== want) problems.push(`${name} is ${have}, package.json wants ${want}`);
  }
  return problems;
}

export function checkInstall(root) {
  const problems = installProblems(root);
  if (!problems.length) return;
  console.error(`The installed packages do not match package.json:\n${problems.map(p => '  - ' + p).join('\n')}\nRun "npm install", then start the game again.`);
  process.exit(1);
}
