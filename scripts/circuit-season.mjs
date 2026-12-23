// Plays whole circuit seasons headless and prints what happened: event
// fields against their targets, the CP needed for a Worlds spot, who
// qualified and how, and the big events' winners.
//
//   npm run circuit:season -- [--seed 1] [--year 2027] [--seasons 1] [--out seasons.json]
//     [--simulate quick|hybrid|full] [--workers auto] [--concurrency 8] [--replays dir] [--edits 1]
//
// --seed seeds the world; season n is seeded from it too. Between seasons the
// world turns over (retirements, newcomers, skill drift).
// --simulate quick (default) quick-resolves every match. hybrid plays the
// top cuts with real battles on --workers battle workers, as for events the
// human skips; full plays every match (very slow). --concurrency events are
// kept in flight so the workers stay busy, and --replays writes every
// simulated game to <dir>/<season year>/<event id>.jsonl.gz. --edits 0 plays
// pool teams unedited (Team builder.4 edits fully simulated players' teams).
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hash} from '../src/util.mjs';
import {DEFAULT_CIRCUIT, validateCircuit} from '../src/circuit/config.mjs';
import {generateWorld, advanceWorld, displayName, flag} from '../src/circuit/world.mjs';
import {runSeason, seasonSummary} from '../src/circuit/season.mjs';
import {circuitEngine, playSeason, FIDELITIES} from '../src/circuit/simulate.mjs';
import {replayArchive} from '../src/circuit/replays.mjs';
import {attributeStrength} from '../src/circuit/strength.mjs';
import {parseWorkers} from './parallel-games.mjs';

function parseArgs(argv) {
  const opts = {seed: 1, year: 2027, seasons: 1, out: null, simulate: 'quick', workers: 'auto', concurrency: 8, replays: null, edits: 1};
  const text = new Set(['out', 'simulate', 'workers', 'replays']);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in opts)) throw Error('Unknown option ' + argv[i]);
    const value = argv[++i];
    if (value === undefined) throw Error('Missing value for ' + argv[i - 1]);
    opts[key] = text.has(key) ? value : Number(value);
    if (!text.has(key) && !Number.isInteger(opts[key])) throw Error(`--${key} needs a whole number`);
  }
  if (opts.seasons < 1) throw Error('--seasons must be at least 1');
  if (!FIDELITIES.includes(opts.simulate)) throw Error('--simulate must be one of ' + FIDELITIES.join(', '));
  opts.workers = parseWorkers(opts.workers, 64);
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const config = validateCircuit(DEFAULT_CIRCUIT);
const world = generateWorld(config, {seed: opts.seed, year: opts.year});
const pct = x => x === null ? '-' : Math.round(100 * x) + '%';
const out = [];

let pool = null, teams = null;
if (opts.simulate !== 'quick') {
  const {loadCircuitTeams} = await import('../src/circuit/teams.mjs');
  const {createBattlePool} = await import('../src/battle/battle-pool.mjs');
  teams = loadCircuitTeams();
  pool = createBattlePool({workers: opts.workers});
}

try {
for (let n = 0; n < opts.seasons; n++) {
  if (n > 0) advanceWorld(world, config);
  const started = performance.now();
  const seed = hash(opts.seed, 'season', world.year);
  let season, engine = null, replayBytes = 0, replayFiles = 0;
  if (!pool) season = runSeason(world, config, {seed});
  else {
    const archive = opts.replays ? replayArchive(join(opts.replays, String(world.year))) : null;
    engine = circuitEngine({world, config, teams, battle: pool.battle, fidelity: opts.simulate, editTeams: !!opts.edits, onGame: archive ? g => archive.add(g) : undefined});
    season = await playSeason(world, config, {seed, playEvent: engine.playEvent, concurrency: opts.concurrency, meta: engine.newMeta, contribution: engine.metaContribution,
      onClose: archive ? ev => { const f = archive.flush(ev.id); if (f.file) { replayFiles++; replayBytes += f.bytes; } } : undefined});
  }
  const seconds = (performance.now() - started) / 1000;
  const s = seasonSummary(season, world, config);
  const matches = season.results.length;
  out.push(s);
  const byId = new Map(world.players.map(p => [p.id, p]));
  const who = id => {
    const p = byId.get(id);
    return p ? `${flag(p.nationality)} ${displayName(p)} (${p.residence}, ${p.tier})` : id;
  };

  console.log(`\n=== Season ${season.year}: ${matches} events in ${seconds.toFixed(1)} s, ${s.attended} players entered something ===`);
  if (engine) {
    const st = engine.stats;
    console.log(`Simulated (${opts.simulate}, ${pool.workers} workers, ${opts.concurrency} events in flight): ${st.fullMatches} matches, ${st.games} games`
      + ` (${(seconds / Math.max(1, st.games)).toFixed(2)} s a game wall), ${st.quickMatches} quick resolves, ${st.errors.length} failed matches quick-resolved instead.`);
    console.log(`Team edits: ${st.edits} teams in ${(st.editMs / 1000).toFixed(1)} s.`);
    for (const e of st.errors.slice(0, 5)) console.log(`  failed: ${e.event} ${e.match}: ${e.error}`);
    if (opts.replays) console.log(`Replays: ${replayFiles} event files, ${(replayBytes / 1024).toFixed(0)} KB gzipped, in ${join(opts.replays, String(season.year))}`);
  }
  console.log('\nEvents                 Count  Mean field  Range        Target');
  for (const [key, f] of Object.entries(s.fields))
    console.log(`${key.padEnd(22)} ${String(f.events).padStart(5)}  ${String(f.mean).padStart(10)}  ${`${f.min}-${f.max}`.padEnd(11)}  ${f.target ?? ''}${f.cancelled ? `  (${f.cancelled} cancelled)` : ''}`);

  console.log('\nRegion  Worlds  CP spots  Invites  Japan  Last CP spot  CP qualifiers: grinders / regulars');
  for (const [code, r] of Object.entries(s.regions))
    console.log(`${code.padEnd(6)}  ${String(r.worlds).padStart(6)}  ${String(r.byPath.cp || 0).padStart(8)}  ${String(r.byPath.invite || 0).padStart(7)}  ${String(r.byPath.japan || 0).padStart(5)}  ${String(r.lastSpotCP ?? '-').padStart(12)}  ${pct(r.cpQualifiersGrinders)} / ${pct(r.cpQualifiersRegulars)}`);
  console.log(`Worlds: ${s.worlds.size} players. ${s.travellers} players travelled, ${s.atTravelCap} reached the cap of ${config.travelCap}.`);

  console.log('\nWinners');
  for (const ev of season.calendar) {
    if (!['international', 'japanChampionship', 'worlds'].includes(ev.kind)) continue;
    const res = season.results[ev.index];
    if (res && !res.cancelled) console.log(`  ${ev.date}  ${ev.name.padEnd(26)} ${who(res.winner)}`);
  }
  if (s.worlds.top) {
    const strength = new Map(world.players.map(p => [p.id, attributeStrength(p.battling)]));
    const rank = [...strength.values()].sort((a, b) => b - a);
    console.log('\nWorlds top 8 (strength rank in the pool, path)');
    const path = new Map(season.worlds.field.map(e => [e.id, e.path]));
    s.worlds.top.forEach((id, i) => {
      const r = rank.indexOf(strength.get(id)) + 1;
      console.log(`  ${String(i + 1).padStart(2)}. ${who(id).padEnd(48)} #${r}, ${path.get(id)}`);
    });
  }
}
} finally {
  await pool?.close();
}

if (opts.out) {
  writeFileSync(opts.out, JSON.stringify(out, null, 1));
  console.log(`\nWrote ${opts.out}`);
}
