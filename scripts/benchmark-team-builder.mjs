// Engine test of the team builder (src/teams/team-builder.mjs): do its edits
// win more against the field they were made for, and what does the support
// role penalty cost?
//
// The field is the pool's first `--field` teams (its most seen). `--teams`
// other pool teams are drawn; each is played as it is and as edited with
// each role penalty in `--penalties` (Elo per support role lost). Every
// version plays every field team from both sides, with the same trainers
// (every battling attribute 12, personality uniform on 5-16) and seeds as
// the original, so versions compare game by game. A version identical to an
// earlier one reuses its games.
//
//   npm run benchmark:team-builder -- [--format <format>] [--field 8] [--teams 30] [--penalties 0,25,50] [--swaps 2] [--seed 2027] [--workers auto] [--out reports/team-builder.json]
//
// Games go to <out>.checkpoint.jsonl as they finish; a run started again with
// the same options plays only the games it lacks.
import {readFileSync, writeFileSync, appendFileSync, existsSync} from 'node:fs';
import {cpus} from 'node:os';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {BATTLING_ATTRIBUTES, PERSONALITY_ATTRIBUTES, normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {DEVELOPMENT_FORMAT, getFormat} from '../src/teams/formats.mjs';
import {hash, rng} from '../src/util.mjs';
import {loadTeamPool, teamText} from '../src/teams/team-pool.mjs';
import {createTeamBuilder, SUPPORT_ROLES, TEAM_BUILDER_REVISION} from '../src/teams/team-builder.mjs';
import {isEntryModule, parseWorkers, runJobs} from './parallel-games.mjs';

export const TEAM_BUILDER_BENCHMARK_REVISION = 'team-builder-games-1';
const ELO = 400 / Math.LN10;

export function parseArgs(args) {
  const o = {format: DEVELOPMENT_FORMAT, field: 8, teams: 30, penalties: '0,25,50', swaps: 2, seed: 2027, workers: 'auto', out: 'reports/team-builder.json'};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i].replace(/^--/, '');
    if (!(k in o) || args[i + 1] === undefined) throw Error('Unknown option ' + args[i]);
    o[k] = args[i + 1];
  }
  getFormat(o.format);
  for (const k of ['field', 'teams', 'swaps', 'seed']) {
    o[k] = Number(o[k]);
    if (!Number.isInteger(o[k]) || o[k] < 0) throw Error(`--${k} must be a whole number`);
  }
  o.penalties = String(o.penalties).split(',').map(Number);
  if (o.penalties.some(x => !(x >= 0))) throw Error('--penalties: Elo values of 0 or more');
  o.workers = parseWorkers(o.workers);
  return o;
}

export function createJobRunner({formatId}) {
  return async job => {
    const a = {id: 'A', name: 'Test', team: job.team, battlerProfile: normalizeBattlerProfile(job.A)};
    const b = {id: 'B', name: 'Field', team: job.field, battlerProfile: normalizeBattlerProfile(job.B)};
    const [p1, p2] = job.p1 === 'A' ? [a, b] : [b, a];
    try {
      const r = await doublesBattle({a: p1, b: p2, seed: job.seed, formatId, sheetMode: 'open',
        agents: {A: PRIMARY_DOUBLES_POLICY, B: PRIMARY_DOUBLES_POLICY}, tuningByPlayer: {A: 'standard', B: 'standard'}, timeoutMs: 60000});
      return {key: job.key, winner: r.winner, turns: r.turns};
    } catch (e) {
      return {key: job.key, error: String(e?.message || e).slice(0, 500)};
    }
  };
}

const profile = r => ({battling: Object.fromEntries(BATTLING_ATTRIBUTES.map(k => [k, 12])),
  personality: Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k => [k, 5 + Math.floor(r() * 12)]))});

// The tested teams, their edits and the games to play.
export function prepare(o) {
  const pool = loadTeamPool(o.format).teams, builder = createTeamBuilder({formatId: o.format});
  const field = builder.field(pool.slice(0, o.field).map(t => t.sets));
  const r = rng(hash(o.seed, 'team-builder-starts')), starts = [];
  while (starts.length < Math.min(o.teams, pool.length - o.field)) {
    const i = o.field + Math.floor(r() * (pool.length - o.field));
    if (!starts.includes(i)) starts.push(i);
  }
  const started = performance.now();
  const tests = starts.map(i => {
    const versions = {original: {sets: pool[i].sets, score: builder.score(pool[i].sets, field), steps: []}};
    for (const penalty of o.penalties) {
      const e = builder.edit(pool[i].sets, field, {swaps: o.swaps, rolePenalty: penalty});
      versions['penalty' + penalty] = {sets: e.sets, score: builder.score(e.sets, field), lost: e.after.lost, roles: e.roles,
        steps: e.steps.map(s => ({slot: s.slot, out: s.out.species + ' @ ' + s.out.item, in: s.in.species + ' @ ' + s.in.item, gain: +s.gain.toFixed(1)}))};
    }
    return {start: i, title: pool[i].title, versions};
  });
  const editSeconds = (performance.now() - started) / 1000;
  const jobs = [], seen = new Set();
  for (const t of tests) for (let f = 0; f < o.field; f++) {
    const tr = rng(hash(o.seed, 'team-builder-trainers', t.start, f)), A = profile(tr), B = profile(tr);
    for (const [name, v] of Object.entries(t.versions)) {
      v.text ??= teamText(v.sets);
      for (const p1 of ['A', 'B']) {
        const key = JSON.stringify([v.text, f, p1]);
        v.keys ??= [];
        v.keys.push(key);
        if (seen.has(key)) continue;
        seen.add(key);
        jobs.push({key, team: v.text, field: pool[f].text, A, B, p1, seed: hash(o.seed, 'team-builder-game', t.start, f, p1)});
      }
    }
  }
  return {tests, jobs, editSeconds};
}

// Win rate per version, its paired difference from the original (95% interval
// over the tested teams), the predicted difference and the roles kept.
export function summarize(tests, results, o) {
  const byKey = new Map(results.map(r => [r.key, r]));
  const rate = v => {
    let w = 0, n = 0;
    for (const k of v.keys) { const r = byKey.get(k); if (!r || r.error) continue; n++; w += r.winner === 'A' ? 1 : r.winner == null ? 0.5 : 0; }
    return n ? w / n : NaN;
  };
  const names = Object.keys(tests[0].versions), out = {};
  for (const name of names) {
    const diffs = tests.map(t => rate(t.versions[name]) - rate(t.versions.original)).filter(Number.isFinite);
    const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const sd = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, diffs.length - 1));
    const predicted = tests.map(t => t.versions[name].score.elo - t.versions.original.score.elo);
    const roles = tests.map(t => t.versions[name].lost?.length || 0);
    out[name] = {
      winRate: +(tests.reduce((a, t) => a + rate(t.versions[name]), 0) / tests.length * 100).toFixed(1),
      vsOriginal: +(mean * 100).toFixed(1), ci95: [mean - 1.96 * sd / Math.sqrt(diffs.length), mean + 1.96 * sd / Math.sqrt(diffs.length)].map(x => +(x * 100).toFixed(1)),
      predictedElo: +(predicted.reduce((a, b) => a + b, 0) / predicted.length).toFixed(1),
      // Elo gained in games, from the win-rate change near 50%.
      gamesElo: +(mean * 4 * ELO).toFixed(1),
      rolesLost: +(roles.reduce((a, b) => a + b, 0) / roles.length).toFixed(2),
      swapsMade: +(tests.reduce((a, t) => a + t.versions[name].steps.length, 0) / tests.length).toFixed(2),
    };
  }
  const swapIns = {}, swapOuts = {};
  for (const t of tests) for (const [name, v] of Object.entries(t.versions)) for (const s of v.steps) {
    (swapIns[name] ??= {})[s.in] = (swapIns[name][s.in] || 0) + 1;
    (swapOuts[name] ??= {})[s.out] = (swapOuts[name][s.out] || 0) + 1;
  }
  const top = m => Object.entries(m || {}).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ×${n}`);
  return {versions: out, swapIns: Object.fromEntries(names.map(n => [n, top(swapIns[n])])), swapOuts: Object.fromEntries(names.map(n => [n, top(swapOuts[n])])),
    errors: results.filter(r => r.error).length};
}

if (isEntryModule(import.meta.url)) {
  const o = parseArgs(process.argv.slice(2)), started = performance.now();
  const {tests, jobs, editSeconds} = prepare(o);
  const checkpoint = o.out + '.checkpoint.jsonl';
  const done = existsSync(checkpoint) ? readFileSync(checkpoint, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  const have = new Set(done.map(r => r.key)), todo = jobs.filter(j => !have.has(j.key));
  console.error(`${tests.length} teams edited in ${editSeconds.toFixed(1)} s; ${jobs.length} games, ${todo.length} to play on ${o.workers} workers`);
  let n = 0;
  const played = await runJobs({jobs: todo, workers: o.workers, module: import.meta.url, setup: {formatId: o.format}, createJobRunner,
    onResult: r => { appendFileSync(checkpoint, JSON.stringify(r) + '\n'); if (++n % 100 === 0) console.error(`${n}/${todo.length} games, ${((performance.now() - started) / 1000).toFixed(0)} s`); }});
  const results = [...done, ...played], summary = summarize(tests, results, o);
  const report = {revision: TEAM_BUILDER_BENCHMARK_REVISION, builder: TEAM_BUILDER_REVISION, options: {...o, workers: undefined}, roles: Object.keys(SUPPORT_ROLES),
    games: jobs.length, editSeconds: +editSeconds.toFixed(1), seconds: +((performance.now() - started) / 1000).toFixed(0), workers: o.workers, cpu: cpus()[0]?.model,
    summary, tests: tests.map(t => ({...t, versions: Object.fromEntries(Object.entries(t.versions).map(([k, v]) => [k, {...v, sets: undefined, keys: undefined}]))}))};
  writeFileSync(o.out, JSON.stringify(report, null, 1) + '\n');
  console.log(JSON.stringify({...summary, games: jobs.length, editSeconds: report.editSeconds, seconds: report.seconds, workers: o.workers, cpu: report.cpu}, null, 1));
}
