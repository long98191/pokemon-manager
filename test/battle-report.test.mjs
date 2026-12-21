// In-game bug and AI behaviour reports (src/report/): a report holds the
// battle's recipe and the person's choices, so the reported turn can be
// played again exactly and the AI's plans scored.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';
import {battleRecipe, decisionState, scorePlans, buildReport, reportMarkdown, reportTitle, parseReport, REPORT_LABEL} from '../src/report/battle-report.mjs';
import {storeReport} from '../src/report/report-store.mjs';
import {replayReport} from '../src/report/replay-report.mjs';

const profile = r => ({battling: {damageCalculation: r, battleKnowledge: r, prediction: r, teamSelection: r, tacticalCoordination: r},
  personality: {aggression: 10, riskTolerance: 10, predictionTendency: 10, switchingTendency: 10, setupPreference: 10}});

// A person's battle as the circuit plays it: they pick by hand (here the
// second legal action each time) until turn 4, the AI opponent decides.
async function playUntil(stop) {
  const opts = {a: {id: 'p', name: 'You', team: championsPreset('Balance'), battlerProfile: profile(12)}, b: {id: 'ai', name: 'Rival', team: championsPreset('Rain'), battlerProfile: profile(12)},
    seed: 2027, formatId: 'gen9championsvgc2026regma', sheetMode: 'open', timeoutMs: 120000, agents: {ai: PRIMARY_DOUBLES_POLICY}, tuningByPlayer: {ai: 'standard'}};
  const choices = [], decisions = [];
  let log = [];
  const r = await doublesBattle({...opts, manualId: 'p', benchmarkDecisionDiagnostics: false,
    onBenchmarkDecision: ctx => { if (ctx.playerId === 'ai') decisions.push(decisionState(ctx)); },
    onChoice: view => {
      log = view.log;
      if ((view.turn ?? 0) >= stop) return '__forfeit__';
      const choice = view.phase === 'preview' ? 'team 1234' : (view.actions[1] || view.actions[0]).id;
      choices.push({turn: view.turn ?? 0, phase: view.phase, choice});
      return choice;
    }});
  return {opts, choices, decisions, log, result: r};
}

test('a reported battle replays exactly and the AI decision is scored again', {timeout: 600000}, async () => {
  const live = await playUntil(4);
  assert.ok(live.decisions.some(d => d.turn === 2), 'the AI decided turn 2');
  const turn2 = live.decisions.find(d => d.turn === 2);
  const report = buildReport({kind: 'live', category: 'ai', note: 'Why this target?', recipe: battleRecipe({...live.opts, manualId: 'p'}), choices: live.choices, log: live.log,
    aiDecisions: [scorePlans(turn2, PRIMARY_DOUBLES_POLICY)], context: {eventName: 'Test Local', label: 'Round 1', game: 1, turn: 2, phase: 'move'}, commit: 'abc1234'});
  assert.equal(report.aiDecisions[0].chose, turn2.chose);
  assert.ok(report.aiDecisions[0].plans.length > 3 && report.aiDecisions[0].plans.every(p => typeof p.label === 'string'));

  // Through an issue body and back: the same report.
  const md = reportMarkdown(report);
  assert.match(md, /Why this target\?/);assert.match(md, /AI decision, turn 2/);
  assert.deepEqual(parseReport(md), JSON.parse(JSON.stringify(report)));
  assert.match(reportTitle(report), /^\[AI behaviour\] Why this target\? \(Test Local, Round 1, game 1, turn 2\)$/);

  const again = await replayReport(parseReport(md), {turn: 2});
  assert.equal(again.matches, true, JSON.stringify(again.diverged));
  assert.ok(again.comparedLines > 20);
  assert.equal(again.decision.chose, turn2.chose, 'the AI makes the same choice on the replay');
  assert.deepEqual(again.decision.plans.slice(0, 5).map(p => p.label), report.aiDecisions[0].plans.slice(0, 5).map(p => p.label));
});

test('reports are always saved, and filed as an issue only with a token', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'reports-'));
  try {
    const report = buildReport({kind: 'live', category: 'bug', note: 'HP bar froze', log: ['|turn|1'], context: {turn: 1}, now: new Date('2026-12-21T06:40:00Z')});
    const none = await storeReport(report, {dir, settings: {token: null, repo: 'o/r'}, fetch: () => assert.fail('no request without a token')});
    assert.equal(none.issue, null);assert.match(none.file, /2026-12-21T06-40-00-000-bug-hp-bar-froze\.json$/);
    assert.deepEqual(parseReport(readFileSync(none.file, 'utf8')), report);
    let sent = null;
    const filed = await storeReport(report, {dir, settings: {token: 't0k', repo: 'o/r'}, fetch: async (url, init) => { sent = {url, init}; return {ok: true, json: async () => ({number: 7, html_url: 'https://github.com/o/r/issues/7'})}; }});
    assert.deepEqual(filed.issue, {number: 7, url: 'https://github.com/o/r/issues/7'});
    assert.equal(sent.url, 'https://api.github.com/repos/o/r/issues');assert.equal(sent.init.headers.Authorization, 'Bearer t0k');
    const body = JSON.parse(sent.init.body);
    assert.deepEqual(body.labels, [REPORT_LABEL]);assert.match(body.title, /^\[Bug\] HP bar froze/);
    const refused = await storeReport(report, {dir, settings: {token: 'bad', repo: 'o/r'}, fetch: async () => ({ok: false, status: 401, json: async () => ({message: 'Bad credentials'})})});
    assert.equal(refused.issue, null);assert.match(refused.issueError, /401.*Bad credentials/);assert.ok(readFileSync(refused.file, 'utf8').length > 0);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('a long log is cut to fit an issue body, newest lines kept', () => {
  const log = Array.from({length: 20000}, (_, i) => `|move|p1a: X|Tackle|p2a: Y|line ${i}`);
  const md = reportMarkdown(buildReport({kind: 'live', note: 'x', log}));
  assert.ok(md.length <= 60000);
  const back = parseReport(md);
  assert.equal(back.logTruncated, true);assert.equal(back.log.at(-1), log.at(-1));
});
