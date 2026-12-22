// Plays a reported battle again from its recipe and the person's recorded
// choices, and scores the AI's plans at the reported turn.
import {doublesBattle} from '../battle/doubles-session.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../ai/doubles-policies.mjs';
import {decisionState, scorePlans} from './battle-report.mjs';

const comparable = log => (log || []).filter(l => !l.startsWith('|t:|') && !/^\|(j|c|raw|message)\|/.test(l));

// turn: the AI move decision to score (default: the report's turn).
// playerId: whose decision (default: the AI side). Returns the replayed log,
// whether it matches the reported one, and the scored plans.
export async function replayReport(report, {turn = report.context?.turn ?? 1, playerId = null, exhaustive = false, limit = 30, policy = null} = {}) {
  const r = report.recipe;
  if (!r?.a || !r?.b || r.seed == null) throw Error('The report has no battle recipe to replay');
  const manual = r.manualId, ai = playerId || [r.a.id, r.b.id].find(id => id !== manual);
  const choices = report.choices || [];
  let next = 0, captured = null, overrun = false, viewLog = [];
  const result = await doublesBattle({a: r.a, b: r.b, seed: r.seed, formatId: r.formatId, sheetMode: r.sheetMode, timeoutMs: Math.max(r.timeoutMs || 0, 120000),
    agents: r.agents, tuningByPlayer: r.tuningByPlayer, manualId: manual || undefined, benchmarkDecisionDiagnostics: false,
    onChoice: manual ? view => {
      viewLog = view.log || viewLog;
      if (captured && (view.turn ?? 0) > turn) return '__forfeit__';
      const c = choices[next++];
      if (!c) { overrun = true; return '__forfeit__'; }
      return c.choice;
    } : undefined,
    onBenchmarkDecision: ctx => { if (!captured && ctx.playerId === ai && ctx.view.phase === 'move' && !ctx.view.forced && ctx.view.turn === turn) captured = decisionState(ctx); }});
  // A live report holds the person's view of the log (their own stream) and a
  // finished game the battle's log: compare with whichever the replay matches.
  const compare = other => {
    const a = comparable(report.log), b = comparable(other), n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) return {n, diverged: {line: i, reported: a[i], replayed: b[i]}};
    return {n, diverged: null};
  };
  const tries = [compare(result.log), compare(viewLog)], best = tries.find(t => !t.diverged && t.n > 0) || tries[0];
  return {log: result.log, matches: !best.diverged, diverged: best.diverged, comparedLines: best.n, overrun,
    decision: captured ? scorePlans(captured, policy || r.agents?.[ai] || PRIMARY_DOUBLES_POLICY, {limit, exhaustive, formatId: r.formatId}) : null, state: captured};
}
