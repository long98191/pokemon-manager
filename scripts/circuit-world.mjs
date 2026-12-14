// Generates the circuit's player pool and prints what it looks like: players,
// tiers and attribute spread per region, the most common nationalities and the
// most talented players. Optionally runs season turnover and writes the world.
//
//   npm run circuit:world -- [--seed 1] [--year 2027] [--seasons 0] [--top 5] [--out world.json]
import {writeFileSync} from 'node:fs';
import {DEFAULT_CIRCUIT, validateCircuit} from '../src/circuit/config.mjs';
import {generateWorld, advanceWorld, worldSummary, displayName, flag} from '../src/circuit/world.mjs';

function parseArgs(argv) {
  const opts = {seed: 1, year: 2027, seasons: 0, top: 5, out: null};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in opts)) throw Error('Unknown option ' + argv[i]);
    const value = argv[++i];
    opts[key] = key === 'out' ? value : Number(value);
    if (key !== 'out' && !Number.isInteger(opts[key])) throw Error(`--${key} needs a whole number`);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const config = validateCircuit(DEFAULT_CIRCUIT);
let started = performance.now();
const world = generateWorld(config, {seed: opts.seed, year: opts.year});
console.log(`World seed ${opts.seed}, season ${world.year}: ${world.players.length} players in ${Math.round(performance.now() - started)} ms`);
for (let s = 0; s < opts.seasons; s++) {
  started = performance.now();
  const {retired, joined} = advanceWorld(world, config);
  console.log(`Season ${world.year}: ${retired.length} retired, ${joined.length} joined (${Math.round(performance.now() - started)} ms)`);
}

const pct = x => (100 * x).toFixed(1) + '%';
const summary = worldSummary(world, config);
console.log('\nRegion  Players  Grinder  Regular  Casual  Abroad  Rating p10/p50/p90/p99');
for (const [name, s] of Object.entries(summary)) {
  const t = k => pct((s.tiers[k] || 0) / s.players).padStart(7);
  const q = s.quantiles;
  console.log(`${name.padEnd(6)}  ${String(s.players).padStart(7)}  ${t('grinder')}  ${t('regular')}  ${t('casual')}  ${pct(s.abroad / s.players).padStart(6)}  ${q.p10}/${q.p50}/${q.p90}/${q.p99}`);
}
const shares = summary.all.share;
console.log(`\nBattling values: ${pct(shares.upTo3)} at 3 or lower, ${pct(shares.upTo6)} at 6 or lower, ${pct(shares.upTo11)} at 11 or lower, ${pct(shares.upTo19)} at 19 or lower`);

for (const code of Object.keys(config.regions)) {
  const s = summary[code];
  const nats = Object.entries(s.nationalities).sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([n, c]) => `${flag(n)} ${n} ${c}`).join(', ');
  console.log(`\n${config.regions[code].name}: ${nats}`);
  const top = world.players.filter(p => p.residence === code).sort((a, b) => b.talent - a.talent).slice(0, opts.top);
  for (const p of top)
    console.log(`  ${flag(p.nationality)} ${displayName(p).padEnd(28)} ${p.tier.padEnd(7)} DC/BK/P/TS/TC ${Object.values(p.battling).join('/')}`);
}

if (opts.out) {
  writeFileSync(opts.out, JSON.stringify(world));
  console.log(`\nWrote ${opts.out}`);
}
