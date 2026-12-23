// Builds a regulation's duel library (src/teams/duel-library.mjs): its most
// used AI team pool builds and every duel between them in each weather.
//
//   npm run build:duel-library -- [--format <format id>] [--builds 1000] [--workers auto] [--out <dir>]
//
// 1,000 builds and about 100 species' own builds are about 600,000 pairs in
// five weathers, about 3 million duels
// (Team builder.1 in CHANGELOG.md has the time). Rebuild the library when the
// pool is rebuilt, or when the duels or the damage calculator change
// (DUEL_REVISION in src/teams/duel.mjs).
import {mkdirSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {DEVELOPMENT_FORMAT, getFormat} from '../src/teams/formats.mjs';
import {loadTeamPool} from '../src/teams/team-pool.mjs';
import {duel, WEATHER_IDS, DUEL_REVISION} from '../src/teams/duel.mjs';
import {DUEL_LIBRARY_REVISION, duelLibraryFiles, poolBuilds, libraryBuilds, packLayers, quantize} from '../src/teams/duel-library.mjs';
import {isEntryModule, parseWorkers, runJobs} from './parallel-games.mjs';

// A job is one row: build i against every later build, in every weather.
export function createJobRunner({formatId, sets}) {
  return async ({i}) => {
    const n = sets.length, values = WEATHER_IDS.map(() => new Uint8Array(n - i - 1));
    for (let j = i + 1; j < n; j++) for (let w = 0; w < WEATHER_IDS.length; w++)
      values[w][j - i - 1] = quantize(duel(sets[i], sets[j], {weather: WEATHER_IDS[w], formatId}));
    return {i, values};
  };
}

export function parseArgs(args) {
  const o = {format: DEVELOPMENT_FORMAT, builds: 1000, workers: 'auto', out: ''};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i].replace(/^--/, '');
    if (!(k in o) || args[i + 1] === undefined) throw Error('Usage: [--format <format id>] [--builds 1000] [--workers auto] [--out <dir>]');
    o[k] = args[i + 1];
  }
  getFormat(o.format);
  o.builds = Number(o.builds);
  if (!(Number.isInteger(o.builds) && o.builds >= 2)) throw Error('--builds must be a whole number of at least 2');
  o.workers = parseWorkers(o.workers);
  return o;
}

export async function buildLibrary({format: formatId, builds: size, workers}, {onRow = () => {}} = {}) {
  const pool = loadTeamPool(formatId);
  if (!pool) throw Error('No team pool for ' + formatId + ': build it first (npm run build:team-pool)');
  const {builds: all, slots} = poolBuilds(pool, formatId), builds = libraryBuilds(all, size, formatId), n = builds.length;
  const sets = builds.map(b => b.set);
  const rows = await runJobs({jobs: builds.slice(0, -1).map((_, i) => ({i})), workers, module: import.meta.url,
    setup: {formatId, sets}, createJobRunner, onResult: onRow});
  const covered = builds.reduce((t, b) => t + b.count, 0);
  const meta = {revision: DUEL_LIBRARY_REVISION, duelRevision: DUEL_REVISION, format: formatId, weathers: WEATHER_IDS,
    pool: {teams: pool.teams.length, slots, builds: all.length}, mostUsed: Math.min(size, all.length), coverage: +(covered / slots).toFixed(4), builds};
  return {meta, bytes: packLayers(rows, n)};
}

if (isEntryModule(import.meta.url)) {
  const o = parseArgs(process.argv.slice(2)), started = performance.now();
  let done = 0;
  const {meta, bytes} = await buildLibrary(o, {onRow: () => {
    if (++done % 100 === 0) console.error(`${done} rows, ${((performance.now() - started) / 1000).toFixed(0)} s`);
  }});
  const files = duelLibraryFiles(o.format);
  const out = o.out ? {builds: o.out.replace(/\/?$/, '/') + 'duel-library.json', grid: o.out.replace(/\/?$/, '/') + 'duel-library.bin.gz'} : files;
  if (o.out) mkdirSync(o.out, {recursive: true});
  const gz = gzipSync(bytes, {level: 9});
  writeFileSync(out.builds, JSON.stringify({...meta, builds: undefined}, null, 1).replace(/\n}$/, '') +
    ',\n "builds": [\n' + meta.builds.map(b => '  ' + JSON.stringify(b)).join(',\n') + '\n ]\n}\n');
  writeFileSync(out.grid, gz);
  console.log(JSON.stringify({format: o.format, builds: meta.builds.length, coverage: meta.coverage, duels: bytes.length,
    gridBytes: gz.length, workers: o.workers, seconds: +((performance.now() - started) / 1000).toFixed(1),
    files: [out.builds, out.grid].map(f => typeof f === 'string' ? f : fileURLToPath(f))}, null, 1));
}
