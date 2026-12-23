// Plays a circuit career headless, the way the game's server does, with the
// human's matches played by their stand-in AI, and prints how long each step
// took. For checking the career engine and timing events on a machine.
//
//   npm run circuit:career -- [--name Long] [--residence NA] [--seed 1]
//     [--plan first|home|none] [--register id,id] [--events 2] [--season 1]
//     [--simulate hybrid|quick|full] [--workers auto] [--save file] [--replays dir]
//
// --plan registers the human for events: first (the first home Local and
// the first home Regional), home (every home Regional and International), or
// none; --register adds event ids. The run stops after --events of the
// human's events (0: no limit) or at the end of the season (--season 1), or
// carries on into further seasons registering by the same plan.
// --save writes the career (save version 2) after every checkpoint, and loads
// it if it exists, so a run can be stopped and started again.
import {existsSync, readFileSync, writeFileSync, renameSync} from 'node:fs';
import {DEFAULT_CIRCUIT, validateCircuit} from '../src/circuit/config.mjs';
import {CircuitController} from '../src/circuit/controller.mjs';
import {FIDELITIES} from '../src/circuit/simulate.mjs';
import {HUMAN_ID} from '../src/circuit/world.mjs';
import {parseWorkers} from './parallel-games.mjs';

function parseArgs(argv) {
  const opts = {name: 'Stand-in', residence: 'NA', seed: 1, plan: 'first', register: '', events: 2, season: 1,
    simulate: 'hybrid', workers: 'auto', save: null, replays: null};
  const numbers = new Set(['seed', 'events', 'season']);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in opts)) throw Error('Unknown option ' + argv[i]);
    const value = argv[++i];
    if (value === undefined) throw Error('Missing value for ' + argv[i - 1]);
    opts[key] = numbers.has(key) ? Number(value) : value;
    if (numbers.has(key) && !Number.isInteger(opts[key])) throw Error(`--${key} needs a whole number`);
  }
  if (!['first', 'home', 'none'].includes(opts.plan)) throw Error('--plan must be first, home or none');
  if (!FIDELITIES.includes(opts.simulate)) throw Error('--simulate must be one of ' + FIDELITIES.join(', '));
  opts.workers = parseWorkers(opts.workers, 64);
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const config = validateCircuit(DEFAULT_CIRCUIT);
const {showdownBattle, showdownValidate} = await import('../src/showdown.mjs');
const {championsPreset} = await import('../src/teams/champions-presets.mjs');
let pool = null;
if (opts.simulate !== 'quick' && opts.workers > 1) {
  const {createBattlePool} = await import('../src/battle/battle-pool.mjs');
  pool = createBattlePool({workers: opts.workers});
}
const secs = ms => (ms / 1000).toFixed(1) + ' s';
let saveMs = 0, saves = 0;
const ctrl = new CircuitController({battle: showdownBattle, battlePool: pool, validate: showdownValidate, config,
  fidelity: opts.simulate, replayDir: opts.replays, startingTeam: () => championsPreset('Balance'),
  load: () => opts.save && existsSync(opts.save) ? JSON.parse(readFileSync(opts.save, 'utf8')) : null,
  save: state => {
    if (!opts.save) return;
    const t = performance.now();
    writeFileSync(opts.save + '.tmp', JSON.stringify(state));
    renameSync(opts.save + '.tmp', opts.save);
    saveMs += performance.now() - t;
    saves++;
  }});

async function run(type, payload) {
  const t = performance.now();
  ctrl.action(type, payload);
  await ctrl.idle();
  if (ctrl.error) throw Error(ctrl.error);
  return performance.now() - t;
}

function registerPlan() {
  const {calendar} = ctrl.view().career;
  const me = ctrl.state.world.players.find(p => p.id === HUMAN_ID);
  const home = calendar.filter(e => e.region === me.residence && e.entry.state === 'open');
  const wanted = opts.plan === 'first'
    ? [home.find(e => e.kind === 'local' || e.kind === 'japanQualifier'), home.find(e => e.kind === 'regional')]
    : opts.plan === 'home' ? home.filter(e => e.kind === 'regional' || e.kind === 'international' || e.kind === 'japanQualifier') : [];
  const ids = [...wanted.filter(Boolean).map(e => e.id), ...opts.register.split(',').filter(Boolean)];
  for (const id of ids) {
    try { ctrl.action('register', {event: id}); } catch (e) { console.log(`  could not register for ${id}: ${e.message}`); }
  }
  return ids;
}

try {
  if (!ctrl.state) {
    const t = performance.now();
    ctrl.action('new', {name: opts.name, residence: opts.residence, seed: opts.seed});
    console.log(`New career: ${opts.name} in ${opts.residence}, seed ${opts.seed} (${secs(performance.now() - t)})`);
    console.log(`  registered for ${registerPlan().join(', ') || 'nothing'}`);
  }
  console.log(`Fidelity ${opts.simulate}, ${pool ? pool.workers + ' battle workers' : 'no worker pool'}`);
  let played = 0, seasons = 1;
  for (;;) {
    const s = ctrl.state;
    if (s.season.complete) {
      const q = ctrl.view().career.qualification;
      console.log(`Season ${s.season.year} over: ${q.cp ?? '-'} CP, rank ${q.rank ?? '-'}, Worlds ${q.qualified || 'not qualified'}`);
      if (seasons >= opts.season) break;
      ctrl.action('season');
      seasons++;
      console.log(`Season ${ctrl.state.season.year}: registered for ${registerPlan().join(', ') || 'nothing'}`);
      continue;
    }
    if (opts.events && played >= opts.events) break;
    if (!s.active) {
      const due = ctrl.view().career.inbox.due;
      const ms = await run(due ? 'attend' : 'advance');
      const what = s.active ? `attending ${s.season.open[0].name}` : s.season.complete ? 'the end of the season' : s.inbox[0].type + ' message';
      console.log(`${s.today}: ${what} (${secs(ms)})`);
      continue;
    }
    const ev = s.season.open[0];
    const engine = ctrl.engine(), before = {...engine.stats};
    const t = performance.now();
    let waves = 0;
    while (ctrl.state.active) {
      const ms = await run('round', {manual: false});
      waves++;
      const a = ctrl.state.active;
      if (a && (waves <= 2 || waves % 5 === 0)) console.log(`  ${ev.name} wave ${waves}: ${secs(ms)}`);
    }
    const r = ctrl.state.results.at(-1);
    const full = engine.stats.fullMatches - before.fullMatches, games = engine.stats.games - before.games;
    console.log(`${ev.name} (${ev.players.length} players): ${secs(performance.now() - t)}, ${waves} waves, ${full} simulated matches, ${games} games, `
      + `${engine.stats.errors.length - before.errors.length} failed battles. You: ${r.place} of ${r.field}, ${r.record.w}-${r.record.l}${r.record.d ? '-' + r.record.d : ''}, ${r.cp} CP`);
    played++;
  }
  console.log(`Saves: ${saves} in ${secs(saveMs)}${opts.save ? ` (${(JSON.stringify(ctrl.state).length / 1e6).toFixed(1)} MB)` : ''}`);
  console.log(ctrl.state.news.slice(0, 5).map(n => '  ' + n).join('\n'));
} finally {
  await pool?.close();
}
