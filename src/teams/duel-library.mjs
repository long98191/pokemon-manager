// The duel library (Team builder.1): a regulation's most used AI team pool
// builds and every duel between them (src/teams/duel.mjs), worked out ahead
// so that the team builder can score a team against a field in lookups.
//
// A build is a species (cosmetic formes as their base species), item, ability
// and four moves. Past the most used builds, every other species in the pool
// gets its own most used build, so each pool set has a stand-in (Team
// builder.2); it plays with the spread its pool sets use most (nature and
// Stat Points). Values are stored in steps of 1/254 so that a duel and its
// reverse add up to exactly 1 (0.5 is 127): the no-weather layer for every
// pair i < j, and for sun, rain, sand and snow the difference from it
// (mod 256, mostly 0). Build it with
//
//   npm run build:duel-library -- --format <format id> [--builds 1000] [--workers 4]
//
// Files: data/competitive/<regulation>/duel-library.json (the builds) and
// duel-library.bin.gz (the layers, in WEATHER_IDS order).
import {existsSync, readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {DEVELOPMENT_FORMAT} from './formats.mjs';
import {battleSpecies, regulationFolder} from './team-pool.mjs';
import {STAT_KEYS} from './stats.mjs';
import {duelCache, WEATHER_IDS} from './duel.mjs';

export const DUEL_LIBRARY_REVISION = 'duel-library-2';
export const DUEL_STEPS = 254;

export const duelLibraryFiles = (formatId = DEVELOPMENT_FORMAT) => {
  const dir = `../../data/competitive/${regulationFolder(formatId)}/`;
  return {builds: new URL(dir + 'duel-library.json', import.meta.url), grid: new URL(dir + 'duel-library.bin.gz', import.meta.url)};
};

// The build a set belongs to.
export function buildKey(set, formatId = DEVELOPMENT_FORMAT) {
  return JSON.stringify([battleSpecies(set.species, formatId), set.item || '', set.ability || '', [...(set.moves || [])].sort()]);
}
const spreadKey = s => JSON.stringify([s.nature || '', STAT_KEYS.map(k => s.evs?.[k] || 0)]);

// The pool's builds, most used first, each with its most used spread.
export function poolBuilds(pool, formatId = DEVELOPMENT_FORMAT) {
  const by = new Map();
  let slots = 0;
  for (const t of pool.teams) for (const s of t.sets) {
    slots++;
    const key = buildKey(s, formatId);
    let b = by.get(key);
    if (!b) by.set(key, b = {key, count: 0, spreads: new Map()});
    b.count++;
    const k = spreadKey(s), row = b.spreads.get(k);
    if (row) row.count++;
    else b.spreads.set(k, {count: 1, set: s});
  }
  const pick = m => [...m.entries()].sort((x, y) => y[1].count - x[1].count || (x[0] < y[0] ? -1 : 1))[0][1].set;
  const builds = [...by.values()].sort((x, y) => y.count - x.count || (x.key < y.key ? -1 : 1)).map(b => {
    const s = pick(b.spreads);
    return {key: b.key, count: b.count, set: {species: s.species, item: s.item, ability: s.ability, nature: s.nature, evs: s.evs, moves: [...s.moves]}};
  });
  return {builds, slots};
}

// The library's builds: the `size` most used, then the most used build of
// each species they leave out.
export function libraryBuilds(builds, size, formatId = DEVELOPMENT_FORMAT) {
  const out = builds.slice(0, size), seen = new Set(out.map(b => battleSpecies(b.set.species, formatId)));
  for (const b of builds.slice(size)) {
    const s = battleSpecies(b.set.species, formatId);
    if (!seen.has(s)) { seen.add(s); out.push(b); }
  }
  return out;
}

// Index of pair i < j in a triangle of n builds.
export const pairIndex = (i, j, n) => i * n - (i * (i + 1)) / 2 + (j - i - 1);
export const quantize = v => Math.round(Math.min(1, Math.max(0, v)) * DUEL_STEPS);

// Packs rows (row i: for each weather, the quantized duels of i against
// i + 1 .. n - 1) into the stored layers.
export function packLayers(rows, n) {
  const pairs = n * (n - 1) / 2, base = new Uint8Array(pairs), out = new Uint8Array(pairs * WEATHER_IDS.length);
  for (const {i, values} of rows) {
    const at = pairIndex(i, i + 1, n);
    base.set(values[0], at);
    for (let w = 0; w < WEATHER_IDS.length; w++) {
      const layer = values[w];
      for (let k = 0; k < layer.length; k++) out[w * pairs + at + k] = w ? (layer[k] - values[0][k]) & 255 : layer[k];
    }
  }
  return out;
}

const libraries = new Map();

// The committed library of a regulation, or null when it has not been built.
export function loadDuelLibrary(formatId = DEVELOPMENT_FORMAT) {
  if (libraries.has(formatId)) return libraries.get(formatId);
  const files = duelLibraryFiles(formatId);
  let lib = null;
  if (existsSync(files.builds) && existsSync(files.grid)) {
    const meta = JSON.parse(readFileSync(files.builds, 'utf8'));
    lib = openLibrary(meta, gunzipSync(readFileSync(files.grid)));
  }
  libraries.set(formatId, lib);
  return lib;
}

// A library from its builds file contents and unpacked layers.
export function openLibrary(meta, bytes) {
  const n = meta.builds.length, pairs = n * (n - 1) / 2;
  if (bytes.length !== pairs * WEATHER_IDS.length) throw Error('Duel library layers do not match its builds: rebuild it');
  const index = new Map(meta.builds.map((b, i) => [b.key, i]));
  const weatherAt = new Map(WEATHER_IDS.map((w, i) => [w, i]));
  // value(i, j, weather): build i against build j.
  const value = (i, j, weather = '') => {
    if (i === j) return 0.5;
    const w = weatherAt.get(weather);
    if (w === undefined) throw Error('Unknown weather ' + weather);
    const lo = Math.min(i, j), hi = Math.max(i, j), at = pairIndex(lo, hi, n);
    let q = bytes[at];
    if (w) q = (q + bytes[w * pairs + at]) & 255;
    return (i < j ? q : DUEL_STEPS - q) / DUEL_STEPS;
  };
  return {...meta, size: n, index, value};
}

// A duel function (a, b, weather) for duelGrid: library builds come from the
// library, anything else is worked out (and kept, up to `limit` pairs).
export function libraryLookup(lib, {formatId = lib?.format ?? DEVELOPMENT_FORMAT, limit} = {}) {
  const keys = new WeakMap(), cache = duelCache({formatId, limit});
  const at = s => {
    let i = keys.get(s);
    if (i === undefined) { i = lib?.index.get(buildKey(s, formatId)) ?? -1; keys.set(s, i); }
    return i;
  };
  return (a, b, weather = '') => {
    const i = at(a), j = at(b);
    return i >= 0 && j >= 0 ? lib.value(i, j, weather) : cache(a, b, weather);
  };
}
