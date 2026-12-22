// Rating games for the AI team pool, so circuit players can bring pool teams
// that follow their skill (src/circuit/teams.mjs).
//
// Each block draws two distinct pool teams, X and Y, and two trainers with
// every battling attribute at 12 and personality uniform on 5-16 as in the
// generated world, and plays two single games, each on its own seed: X
// against Y with X's trainer as p1, then as p2. With equal battling ratings,
// a game measures the teams (and the matchup between them), not the trainers.
// Both sides play the primary policy, pick their own four at preview and see
// open sheets.
//
//   npm run benchmark:team-pool -- [--format gen9championsvgc2026regma] [--blocks 2000] [--seed 2027] [--workers auto] [--out reports/team-pool-games.json] [--resume]
//
// Results go to <out>.checkpoint.jsonl as blocks finish (resume with --resume)
// and to <out> at the end. Fit the team ratings with
// `npm run fit:team-pool-ratings`.
import {readFileSync, writeFileSync, appendFileSync, existsSync, renameSync} from 'node:fs';
import {cpus} from 'node:os';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {BATTLING_ATTRIBUTES, PERSONALITY_ATTRIBUTES, normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {DEVELOPMENT_FORMAT, getFormat} from '../src/teams/formats.mjs';
import {hash, rng} from '../src/util.mjs';
import {loadTeamPool} from '../src/teams/team-pool.mjs';
import {isEntryModule, parseWorkers} from './parallel-games.mjs';
import {createPool} from '../src/parallel/pool.mjs';

export const TEAM_POOL_BENCHMARK_REVISION = 'team-pool-games-1';
const PERSONALITY = [5, 16];

export function parseArgs(args) {
  const o = {format: DEVELOPMENT_FORMAT, blocks: 2000, seed: 2027, workers: 'auto', out: 'reports/team-pool-games.json', resume: false};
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
  if (!getFormat(o.format).champions) throw Error('--format must be a Champions regulation');
  if (o.blocks < 1) throw Error('--blocks must be at least 1');
  o.workers = parseWorkers(o.workers, 32);
  return o;
}

const trainer = r => ({
  battling: Object.fromEntries(BATTLING_ATTRIBUTES.map(k => [k, 12])),
  personality: Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k => [k, PERSONALITY[0] + Math.floor(r() * (PERSONALITY[1] - PERSONALITY[0] + 1))])),
});

// Blocks of two games: A has team X, B team Y; A is p1, then B.
export function schedule(o, teamCount) {
  return Array.from({length: o.blocks}, (_, i) => {
    const r = rng(hash(o.seed, 'team-pool-block', i));
    const A = trainer(r), B = trainer(r);
    const x = Math.floor(r() * teamCount);
    let y = Math.floor(r() * (teamCount - 1));
    if (y >= x) y++;
    const games = ['A', 'B'].map((p1, g) => ({id: `${i}-${g}`, teamA: x, teamB: y, p1, seed: hash(o.seed, 'team-pool-game', i, g)}));
    return {id: i, A, B, games};
  });
}

// Worker side: one job is one game.
export async function createJobRunner({teams, formatId}) {
  return async job => {
    const side = (who, team, profile) => ({id: who, name: teams[team].title, team: teams[team].text, battlerProfile: normalizeBattlerProfile(profile)});
    const a = side('A', job.teamA, job.A), b = side('B', job.teamB, job.B);
    const [p1, p2] = job.p1 === 'A' ? [a, b] : [b, a];
    try {
      const start = performance.now();
      const r = await doublesBattle({a: p1, b: p2, seed: job.seed, formatId, sheetMode: 'open',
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
  return {header: report.header, blocks: report.blocks, meta: {node: report.node, cpu: report.cpu, workers: report.workers, elapsedMs: report.elapsedMs}};
}

if (isEntryModule(import.meta.url)) {
  const o = parseArgs(process.argv.slice(2));
  const pool = loadTeamPool(o.format);
  if (!pool) throw Error('No team pool: run npm run build:team-pool');
  const teams = pool.teams.map(({title, text}) => ({title, text}));
  const blocks = schedule(o, teams.length), path = o.out + '.checkpoint.jsonl';
  console.error(`Pool teams: ${teams.length}; ${blocks.length} blocks, ${blocks.length * 2} games on ${o.workers} workers`);
  const header = {revision: TEAM_POOL_BENCHMARK_REVISION, seed: o.seed, blocks: o.blocks, policy: PRIMARY_DOUBLES_POLICY,
    format: o.format, sheets: 'open', pool: {schema: pool.schema, guesser: pool.guesser, teams: teams.length}, teamTitles: teams.map(t => t.title)};
  const done = new Map();
  if (existsSync(path)) {
    if (!o.resume) throw Error('Checkpoint exists; use --resume or another --out');
    const prior = readResults(path);
    if (JSON.stringify(prior.header) !== JSON.stringify(header)) throw Error('Checkpoint settings differ');
    for (const b of prior.blocks) done.set(b.id, b);
  } else writeFileSync(path, JSON.stringify(header) + '\n', {flag: 'wx'});
  const workers = createPool({module: import.meta.url, setup: {teams, formatId: o.format}, workers: o.workers});
  const start = performance.now();
  let finished = done.size, games = 0;
  try {
    await Promise.all(blocks.filter(b => !done.has(b.id)).map(async b => {
      const results = await Promise.all(b.games.map(g => workers.run({...g, A: b.A, B: b.B})));
      const rec = {...b, results};
      appendFileSync(path, JSON.stringify(rec) + '\n');
      done.set(b.id, rec);
      finished++;
      games += 2;
      if (finished % 50 === 0 || finished === blocks.length) {
        const s = (performance.now() - start) / 1000;
        console.error(`${finished}/${blocks.length} blocks, ${games} games this run in ${s.toFixed(0)} s (${(s / games).toFixed(2)} s a game)`);
      }
    }));
  } finally {
    await workers.close();
  }
  const all = blocks.map(b => done.get(b.id));
  const results = all.flatMap(b => b.results);
  const report = {header, node: process.version, cpu: cpus()[0]?.model, workers: o.workers, elapsedMs: Math.round(performance.now() - start),
    games: results.length, errors: results.filter(g => g.error).length, blocks: all};
  writeFileSync(o.out + '.tmp', JSON.stringify(report) + '\n');
  renameSync(o.out + '.tmp', o.out);
  console.log(JSON.stringify({out: o.out, games: report.games, errors: report.errors, elapsedMs: report.elapsedMs}));
}
