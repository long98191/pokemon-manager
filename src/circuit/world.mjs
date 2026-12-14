// The circuit's player pool: about 17,000 generated players, each with a
// name, nationality, residence, battling and personality attributes and a
// commitment tier. Numbers live in DEFAULT_CIRCUIT (config.mjs); names in
// data/circuit/names.json.
//
//   const world = generateWorld(DEFAULT_CIRCUIT, {seed, year: 2027});
//   advanceWorld(world, DEFAULT_CIRCUIT)  // between seasons: retire, drift, refill
//
// Skill is log-normal on 1-20 (design doc, "Skill distribution"): talent z is
// shared by all battling attributes and each attribute adds its own draw, so
// players have profiles. The player stores z (`talent`) and the per-attribute
// draws (`aptitude`, in BATTLING_ATTRIBUTES order) so that skill can drift
// between seasons; `battling` is always the rounding of those.
//
// The world is plain data for saves and is generated the same way from the
// same seed and config. Residence sets the region (the Japan lock checks it);
// nationality sets only the name.
import {readFileSync} from 'node:fs';
import {rng, hash} from '../util.mjs';
import {BATTLER_PROFILE_VERSION, BATTLING_ATTRIBUTES, PERSONALITY_ATTRIBUTES} from '../ai/battler-profile.mjs';

export const WORLD_VERSION = 1;
export const NAMES = deepFreeze(JSON.parse(readFileSync(new URL('../../data/circuit/names.json', import.meta.url), 'utf8')));

const round = (x, places) => Math.round(x * 10 ** places) / 10 ** places;
const normal = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// One battling rating from talent z and the attribute's own draw e.
export function skillRating(skill, shift, z, e) {
  const {median, sigma, loading} = skill;
  const x = Math.exp(Math.log(median) + shift + sigma * (loading * z + Math.sqrt(1 - loading * loading) * e));
  return Math.max(1, Math.min(20, Math.round(x)));
}

function battlingFor(config, player) {
  const shift = config.regions[player.residence].skillShift ?? 0;
  return Object.fromEntries(BATTLING_ATTRIBUTES.map((k, i) =>
    [k, skillRating(config.players.skill, shift, player.talent, player.aptitude[i])]));
}

// Tier from talent percentile p in [0, 1] within the region.
function drawTier(tiers, p, u) {
  let acc = 0, rest = null;
  for (const [name, t] of Object.entries(tiers)) {
    if (!t.chance) { rest = name; continue; }
    acc += t.chance.low + (t.chance.high - t.chance.low) * p ** t.chance.power;
    if (u < acc) return name;
  }
  return rest;
}

// Percentile of each talent within its group: 0 for the lowest, 1 for the highest.
function percentiles(players) {
  const order = players.map((p, i) => i).sort((a, b) => players[a].talent - players[b].talent || a - b);
  const pct = new Array(players.length);
  order.forEach((i, rank) => { pct[i] = players.length > 1 ? rank / (players.length - 1) : 0.5; });
  return pct;
}

function pickWeighted(r, weights) {
  const entries = Object.entries(weights);
  let u = r() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [key, w] of entries) if ((u -= w) < 0) return key;
  return entries.at(-1)[0];
}

// Lists run from most to least common: weight 1 / sqrt(rank + 4).
const cumulative = new WeakMap();
function pickName(r, list) {
  let c = cumulative.get(list);
  if (!c) {
    c = [];
    list.reduce((s, _, i) => { c.push(s + 1 / Math.sqrt(i + 4)); return c.at(-1); }, 0);
    cumulative.set(list, c);
  }
  const u = r() * c.at(-1);
  let lo = 0, hi = c.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (c[mid] > u) hi = mid; else lo = mid + 1; }
  return list[lo];
}

function feminineFamily(language, family) {
  for (const [from, to] of language.feminine || [])
    if (family.endsWith(from)) return family.slice(0, -from.length) + to;
  return family;
}

const nameKey = p => `${p.given}|${p.family}`.toLowerCase();

// Draws a name not in `taken` (re-rolled up to 50 times, then kept anyway).
function drawName(r, config, nationality, taken) {
  const nat = NAMES.nationalities[nationality];
  if (!nat) throw Error('No name tables for nationality ' + nationality);
  let name;
  for (let tries = 0; tries < 50; tries++) {
    const language = NAMES.languages[pickWeighted(r, nat.languages)];
    const female = r() < config.players.femaleNames;
    const given = pickName(r, female ? language.given.f : language.given.m);
    const family = pickName(r, language.family);
    name = {given, family: female ? feminineFamily(language, family) : family};
    if (!taken.has(nameKey(name))) break;
  }
  taken.add(nameKey(name));
  return name;
}

function drawNationality(r, config, residence) {
  const regions = config.regions;
  const others = Object.entries(regions).filter(([code, reg]) => code !== residence && reg.pool > 0);
  const from = others.length && r() < config.players.abroad
    ? pickWeighted(r, Object.fromEntries(others.map(([code, reg]) => [code, reg.pool])))
    : residence;
  return pickWeighted(r, regions[from].nationalities);
}

// New players for one region. talents: one z per player; pct their percentile.
function makePlayers(world, config, r, residence, talents, pct, taken) {
  const {personality} = config.players;
  return talents.map((talent, i) => {
    const nationality = drawNationality(r, config, residence);
    const name = drawName(r, config, nationality, taken);
    const player = {id: 'w' + world.nextId++, ...name, nationality, residence, joined: world.year,
      talent: round(talent, 3), aptitude: BATTLING_ATTRIBUTES.map(() => round(normal(r), 2))};
    player.battling = battlingFor(config, player);
    player.personality = Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k =>
      [k, personality.min + Math.floor(r() * (personality.max - personality.min + 1))]));
    player.tier = drawTier(config.players.tiers, pct[i], r());
    return player;
  });
}

export function generateWorld(config, {seed, year = 2027} = {}) {
  if (!Number.isInteger(seed)) throw Error('generateWorld needs a whole-number seed');
  const world = {kind: 'world', version: WORLD_VERSION, seed: seed >>> 0, year, nextId: 1, players: [], retired: []};
  const taken = new Set();
  for (const [code, region] of Object.entries(config.regions)) {
    const r = rng(hash(world.seed, 'world', code));
    const talents = Array.from({length: region.pool}, () => normal(r));
    const pct = percentiles(talents.map(talent => ({talent})));
    world.players.push(...makePlayers(world, config, r, code, talents, pct, taken));
  }
  return world;
}

// Between seasons, in place: some players retire, everyone's skill drifts a
// little, some players change tier, and newcomers refill each region's pool.
// Returns the ids that retired and joined. world.year moves on by one.
export function advanceWorld(world, config) {
  const {turnover, tiers} = config.players;
  const r = rng(hash(world.seed, 'season', world.year));
  const carry = (x, rho) => rho * x + Math.sqrt(1 - rho * rho) * normal(r);
  const stay = [], retired = [];
  for (const p of world.players) {
    if (r() < turnover.retire) {
      retired.push(p.id);
      world.retired.push({id: p.id, given: p.given, family: p.family, nationality: p.nationality,
        residence: p.residence, joined: p.joined, retired: world.year});
      continue;
    }
    p.talent = round(carry(p.talent, turnover.talentCarry), 3);
    p.aptitude = p.aptitude.map(e => round(carry(e, turnover.aptitudeCarry), 2));
    p.battling = battlingFor(config, p);
    stay.push(p);
  }
  world.players = stay;
  world.year++;
  const taken = new Set(stay.map(nameKey));
  const joined = [];
  for (const [code, region] of Object.entries(config.regions)) {
    const residents = stay.filter(p => p.residence === code);
    const pct = percentiles(residents);
    residents.forEach((p, i) => { if (r() < turnover.tierChange) p.tier = drawTier(tiers, pct[i], r()); });
    const rn = rng(hash(world.seed, 'joined', world.year, code));
    const talents = Array.from({length: Math.max(0, region.pool - residents.length)}, () => normal(rn));
    // A newcomer's tier comes from where their talent sits among the residents.
    const sorted = residents.map(p => p.talent).sort((a, b) => a - b);
    const newPct = talents.map(z => sorted.length ? lowerBound(sorted, z) / sorted.length : 0.5);
    const added = makePlayers(world, config, rn, code, talents, newPct, taken);
    world.players.push(...added);
    joined.push(...added.map(p => p.id));
  }
  return {retired, joined};
}

function lowerBound(sorted, x) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < x) lo = mid + 1; else hi = mid; }
  return lo;
}

// For the battle engine (src/ai/battler-profile.mjs).
export function battlerProfile(player) {
  return {version: BATTLER_PROFILE_VERSION, battling: {...player.battling}, personality: {...player.personality}};
}

// Family name first for players whose name tables put it first (Japanese),
// when the display setting asks for it.
export function displayName(player, {familyFirst = false} = {}) {
  const langs = Object.keys(NAMES.nationalities[player.nationality]?.languages || {});
  const first = familyFirst && langs.length > 0 && langs.every(l => NAMES.languages[l].familyFirst);
  return first ? `${player.family} ${player.given}` : `${player.given} ${player.family}`;
}

// The flag emoji for a nationality code.
export const flag = code => String.fromCodePoint(...[...code.toUpperCase()].map(c => 0x1F1E6 + c.charCodeAt(0) - 65));

// Counts and attribute quantiles per region and for the whole pool. `abroad`
// counts residents whose nationality is not one of their region's own.
export function worldSummary(world, config) {
  const groups = {all: world.players};
  for (const p of world.players) (groups[p.residence] ??= []).push(p);
  const out = {};
  for (const [name, players] of Object.entries(groups)) {
    const values = players.flatMap(p => BATTLING_ATTRIBUTES.map(k => p.battling[k])).sort((a, b) => a - b);
    const q = f => values[Math.min(values.length - 1, Math.floor(f * values.length))];
    const count = key => players.reduce((m, p) => (m[p[key]] = (m[p[key]] || 0) + 1, m), {});
    out[name] = {players: players.length, tiers: count('tier'), nationalities: count('nationality'),
      abroad: players.filter(p => !(p.nationality in config.regions[p.residence].nationalities)).length,
      quantiles: {p10: q(0.1), p50: q(0.5), p90: q(0.9), p99: q(0.99)},
      share: {upTo3: values.filter(v => v <= 3).length / values.length, upTo6: values.filter(v => v <= 6).length / values.length,
        upTo11: values.filter(v => v <= 11).length / values.length, upTo19: values.filter(v => v <= 19).length / values.length}};
  }
  return out;
}

function deepFreeze(x) {
  if (x && typeof x === 'object') { for (const v of Object.values(x)) deepFreeze(v); Object.freeze(x); }
  return x;
}
