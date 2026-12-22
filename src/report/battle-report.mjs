// In-game bug and AI behaviour reports.
//
// A report carries what is needed to play the battle again up to the turn in
// question: the battle's inputs (seed, both teams and trainers' ratings, the
// AI policies; the "recipe") and every choice the person made, plus their
// note, the log so far and the AI's scored plans for its latest move turns.
// `npm run report:replay` (scripts/replay-report.mjs) rebuilds the battle from
// it and scores every plan of any AI decision again.
//
// Reports are plain JSON. The server saves each to saves/reports/ and, with
// POKEMON_REPORT_TOKEN set, also files it as a GitHub issue (report-store.mjs);
// the issue body holds the same JSON, so either copy can be replayed.
import {chooseDoubles} from '../ai/doubles-agent.mjs';
import {championsEngine} from '../teams/champions-engine.mjs';

export const REPORT_SCHEMA = 'pokemon-manager-report-1';
export const REPORT_CATEGORIES = Object.freeze({ai: 'AI behaviour', bug: 'Bug'});
export const REPORT_LABEL = 'ai-report';
const ISSUE_LIMIT = 60000; // GitHub's issue body limit is 65,536 characters.

const round = x => typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x;
const plain = x => JSON.parse(JSON.stringify(x ?? null));

// The battle's inputs without callbacks: everything doublesBattle needs to
// play it again with the same seed.
export function battleRecipe(opts) {
  const side = p => p && {id: p.id, name: p.name, team: p.team, battlerProfile: plain(p.battlerProfile)};
  return {seed: opts.seed, formatId: opts.formatId ?? null, sheetMode: opts.sheetMode ?? 'open', timeoutMs: opts.timeoutMs ?? null,
    agents: plain(opts.agents || {}), tuningByPlayer: plain(opts.tuningByPlayer || {}), a: side(opts.a), b: side(opts.b), manualId: opts.manualId ?? null};
}

// A copy of one AI decision's inputs (onBenchmarkDecision's context), small
// enough to keep for the last few turns and to score again later.
export function decisionState(ctx) {
  const {debug, actions, ...view} = ctx.view;
  const chosen = ctx.actions.find(a => a.id === ctx.decision?.actionId);
  return structuredClone({turn: ctx.view.turn, phase: ctx.view.phase, forced: !!ctx.view.forced, playerId: ctx.playerId, profile: ctx.profile, chose: chosen?.label ?? ctx.decision?.actionId ?? null,
    state: {view, actions: ctx.actions, sets: ctx.sets, history: ctx.history}});
}

// The plans one AI decision weighed, best first: label, score and the turn
// simulator's features. Scored again with diagnostics (a full-simulation
// turn, no first-instinct roll or read), so the live choice may differ.
export function scorePlans(decision, policy, {limit = 12, exhaustive = false, formatId} = {}) {
  const {state, profile} = decision;
  const d = chooseDoubles({dex: championsEngine(formatId ?? undefined).dex, ...state, r: () => .5, policy, profile, diagnostics: true, benchmarkExhaustive: exhaustive});
  const labels = new Map(state.actions.map(a => [a.id, a.label]));
  const rows = (d.candidates || []).map(c => ({label: labels.get(c.actionId) ?? c.label ?? c.actionId, score: round(c.score), finalScore: round(c.finalScore), quickScore: round(c.cheap),
    simulated: !!c.features, features: c.features ? Object.fromEntries(Object.entries(c.features).map(([k, v]) => [k, round(v)])) : null}));
  return {turn: decision.turn, playerId: decision.playerId, chose: decision.chose, rescoredChoice: labels.get(d.actionId) ?? d.actionId, plans: rows.slice(0, limit)};
}

export function buildReport({kind, category = 'ai', note = '', context = {}, recipe = null, choices = [], log = [], aiDecisions = [], commit = null, now = new Date()}) {
  if (!['live', 'replay'].includes(kind)) throw Error('Unknown report kind');
  if (!REPORT_CATEGORIES[category]) throw Error('Unknown report category');
  return {schema: REPORT_SCHEMA, kind, category, note: String(note).slice(0, 4000), createdAt: now.toISOString(), commit,
    context: plain(context), recipe: plain(recipe), choices: plain(choices), log: [...log], aiDecisions: plain(aiDecisions)};
}

const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
export function reportFileName(report) {
  const t = report.createdAt.replace(/[:.]/g, '-').replace(/Z$/, '');
  return `${t}-${report.category}-${slug(report.note) || 'report'}.json`;
}

export function reportTitle(report) {
  const c = report.context || {}, first = String(report.note || '').split('\n')[0].trim();
  const where = [c.eventName, c.label, c.game ? `game ${c.game}` : null, c.turn ? `turn ${c.turn}` : null].filter(Boolean).join(', ');
  return `[${REPORT_CATEGORIES[report.category]}] ${first.slice(0, 80) || 'Report'}${where ? ` (${where})` : ''}`;
}

const planTable = d => ['| Plan | Score | Quick score | Damage | KO | Incoming | Lost | Friendly fire |', '|---|---|---|---|---|---|---|---|',
  ...d.plans.map(p => `| ${p.label.replace(/\|/g, '/')}${p.simulated ? '' : ' (quick score)'} | ${p.score} | ${p.quickScore ?? ''} | ${p.features?.damage ?? ''} | ${p.features?.ko ?? ''} | ${p.features?.incoming ?? ''} | ${p.features?.lost ?? ''} | ${p.features?.friendlyFire ?? ''} |`)].join('\n');

// The issue body: the note, where it happened, the AI's plans and the whole
// report as JSON (the log is cut to fit GitHub's limit if needed).
export function reportMarkdown(report) {
  const c = report.context || {};
  const head = [`**${REPORT_CATEGORIES[report.category]}** · ${report.kind === 'live' ? 'live battle' : 'replay'} · ${report.createdAt}${report.commit ? ` · commit \`${report.commit}\`` : ''}`, '',
    report.note ? report.note.split('\n').map(l => '> ' + l).join('\n') : '> (no note)', '',
    `- Where: ${[c.eventName, c.label, c.game ? `game ${c.game}` : null].filter(Boolean).join(' · ') || 'unknown'}`,
    `- Turn: ${c.turn ?? '?'}${c.phase ? ` (${c.phase})` : ''}${c.about ? ` · about: ${c.about}` : ''}`,
    `- Replay: \`npm run report:replay -- <this issue's JSON saved to a file> --turn ${c.turn ?? 1}\``, ''];
  const plans = report.aiDecisions.map(d => `### AI decision, turn ${d.turn} (${d.playerId})\nChose: ${d.chose}${d.rescoredChoice && d.rescoredChoice !== d.chose ? ` · rescored best: ${d.rescoredChoice}` : ''}\n\n${planTable(d)}\n`);
  const body = json => [...head, ...plans, '<details><summary>Report JSON</summary>', '', '```json', json, '```', '</details>'].join('\n');
  let copy = report, text = body(JSON.stringify(copy));
  while (text.length > ISSUE_LIMIT && copy.log.length) {
    const keep = Math.floor(copy.log.length / 2);
    copy = {...copy, log: copy.log.slice(-keep), logTruncated: true};
    text = body(JSON.stringify(copy));
  }
  if (text.length > ISSUE_LIMIT) text = body(JSON.stringify({...copy, aiDecisions: [], aiDecisionsOmitted: true}));
  return text;
}

// A report from a saved file's text or an issue body.
export function parseReport(text) {
  const s = String(text);
  const block = s.match(/```json\s*\n([\s\S]*?)\n```/);
  const report = JSON.parse(block ? block[1] : s);
  if (report?.schema !== REPORT_SCHEMA) throw Error('Not a pokemon-manager report');
  return report;
}
