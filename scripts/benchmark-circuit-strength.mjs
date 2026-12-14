// Calibration games for the circuit's quick resolve (circuit build step 4).
//
// Each block draws two random trainers, A and B: every battling attribute
// uniform on 1-20, personality uniform on 5-16 as in the generated world.
// It also draws two distinct Regulation M-A replica teams, X and Y, and plays
// four single games, each on its own seed: A with X against B with Y from
// both sides (A as p1, then B as p1), then the teams swapped. Swapping teams
// and sides cancels team and side advantage out of the skill comparison, and
// the difference between the two team assignments measures how much the team
// matchup swings a game. Both sides play the primary policy and pick their own
// four at preview.
//
//   npm run benchmark:circuit-strength -- [--blocks 1000] [--seed 2027] [--workers auto] [--out reports/circuit-strength.json] [--resume]
//
// Results go to <out>.checkpoint.jsonl as blocks finish (resume with --resume)
// and to <out> at the end. Fit the strength model with
// `npm run fit:circuit-strength`.
import {readFileSync, writeFileSync, appendFileSync, existsSync, renameSync} from 'node:fs';
import {cpus} from 'node:os';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {BATTLING_ATTRIBUTES, PERSONALITY_ATTRIBUTES, normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {hash, rng} from '../src/util.mjs';
import {loadReplicaTeams} from './benchmark-team-selection.mjs';
import {isEntryModule, parseWorkers} from './parallel-games.mjs';
import {createPool} from '../src/parallel/pool.mjs';

export const CIRCUIT_STRENGTH_BENCHMARK_REVISION = 'circuit-strength-1';
const PERSONALITY = [5, 16];

export function parseArgs(args) {
  const o = {blocks: 1000, seed: 2027, workers: 'auto', out: 'reports/circuit-strength.json', resume: false};
  for (let i = 0; i < args.length; i++) {
    const k = args[i].replace(/^--/, '');
    if (!args[i].startsWith('--') || !(k in o)) throw Error('Unknown option ' + args[i]);
    if (k === 'resume') { o.resume = true; continue; }
    const v = args[++i];
    if (v === undefined || v.startsWith('--')) throw Error('Missing value for --' + k);
    o[k] = v;
  }
  for (const k of ['blocks', 'seed']) {
    if (!/^\d+$/.test(String(o[k]))) throw Error('Invalid --' + k);
    o[k] = Number(o[k]);
  }
  if (o.blocks < 1) throw Error('--blocks must be at least 1');
  o.workers = parseWorkers(o.workers, 32);
  return o;
}

const randomProfile = r => ({
  battling: Object.fromEntries(BATTLING_ATTRIBUTES.map(k => [k, 1 + Math.floor(r() * 20)])),
  personality: Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k => [k, PERSONALITY[0] + Math.floor(r() * (PERSONALITY[1] - PERSONALITY[0] + 1))])),
});

// Blocks of four games: [team of A, team of B, who is p1].
export function schedule(o, teamCount) {
  return Array.from({length: o.blocks}, (_, i) => {
    const r = rng(hash(o.seed, 'circuit-strength-block', i));
    const A = randomProfile(r), B = randomProfile(r);
    const x = Math.floor(r() * teamCount);
    let y = Math.floor(r() * (teamCount - 1));
    if (y >= x) y++;
    const games = [[x, y, 'A'], [x, y, 'B'], [y, x, 'A'], [y, x, 'B']]
      .map(([teamA, teamB, p1], g) => ({id: `${i}-${g}`, teamA, teamB, p1, seed: hash(o.seed, 'circuit-strength-game', i, g)}));
    return {id: i, A, B, games};
  });
}

// Worker side: one job is one game.
export async function createJobRunner({teams}) {
  return async job => {
    const side = (who, team, profile) => ({id: who, name: teams[team].title, team: teams[team].text, battlerProfile: normalizeBattlerProfile(profile)});
    const a = side('A', job.teamA, job.A), b = side('B', job.teamB, job.B);
    const [p1, p2] = job.p1 === 'A' ? [a, b] : [b, a];
    try {
      const start = performance.now();
      const r = await doublesBattle({a: p1, b: p2, seed: job.seed, sheetMode: 'open',
        agents: {A: PRIMARY_DOUBLES_POLICY, B: PRIMARY_DOUBLES_POLICY}, tuningByPlayer: {A: 'standard', B: 'standard'}, timeoutMs: 60000});
      if (r.winner !== null && r.winner !== 'A' && r.winner !== 'B') throw Error('Unexpected winner ' + r.winner);
      return {id: job.id, winner: r.winner, turns: r.turns, wallMs: Math.round(performance.now() - start)};
    } catch (e) {
      return {id: job.id, error: String(e.stack || e).slice(0, 2000)};
    }
  };
}

// Reads a report or a checkpoint file: {header, blocks}.
export function readResults(path) {
  if (path.endsWith('.jsonl')) {
    const lines = readFileSync(path, 'utf8').trimEnd().split('\n');
    const header = JSON.parse(lines.shift());
    return {header, blocks: lines.filter(l => l.endsWith('}')).map(l => JSON.parse(l))};
  }
  const report = JSON.parse(readFileSync(path, 'utf8'));
  return {header: report.header, blocks: report.blocks};
}

if (isEntryModule(import.meta.url)) {
  const o = parseArgs(process.argv.slice(2));
  const {teams, source} = loadReplicaTeams();
  const blocks = schedule(o, teams.length), path = o.out + '.checkpoint.jsonl';
  console.error(`Replica teams: ${teams.length} of ${source} import unchanged; ${blocks.length} blocks, ${blocks.length * 4} games on ${o.workers} workers`);
  const header = {revision: CIRCUIT_STRENGTH_BENCHMARK_REVISION, seed: o.seed, blocks: o.blocks, policy: PRIMARY_DOUBLES_POLICY,
    format: DEVELOPMENT_FORMAT, sheets: 'open', teams: teams.length, teamTitles: teams.map(t => t.title)};
  const done = new Map();
  if (existsSync(path)) {
    if (!o.resume) throw Error('Checkpoint exists; use --resume or another --out');
    const prior = readResults(path);
    if (JSON.stringify(prior.header) !== JSON.stringify(header)) throw Error('Checkpoint settings differ');
    for (const b of prior.blocks) done.set(b.id, b);
  } else writeFileSync(path, JSON.stringify(header) + '\n', {flag: 'wx'});
  const pool = createPool({module: import.meta.url, setup: {teams}, workers: o.workers});
  const start = performance.now();
  let finished = done.size, games = 0;
  try {
    await Promise.all(blocks.filter(b => !done.has(b.id)).map(async b => {
      const results = await Promise.all(b.games.map(g => pool.run({...g, A: b.A, B: b.B})));
      const rec = {...b, results};
      appendFileSync(path, JSON.stringify(rec) + '\n');
      done.set(b.id, rec);
      finished++;
      games += 4;
      if (finished % 25 === 0 || finished === blocks.length) {
        const s = (performance.now() - start) / 1000;
        console.error(`${finished}/${blocks.length} blocks, ${games} games this run in ${s.toFixed(0)} s (${(s / games).toFixed(2)} s a game)`);
      }
    }));
  } finally {
    await pool.close();
  }
  const all = blocks.map(b => done.get(b.id));
  const results = all.flatMap(b => b.results);
  const report = {header, node: process.version, cpu: cpus()[0]?.model, workers: o.workers, elapsedMs: Math.round(performance.now() - start),
    games: results.length, errors: results.filter(g => g.error).length, blocks: all};
  writeFileSync(o.out + '.tmp', JSON.stringify(report) + '\n');
  renameSync(o.out + '.tmp', o.out);
  console.log(JSON.stringify({out: o.out, games: report.games, errors: report.errors, elapsedMs: report.elapsedMs}));
}
