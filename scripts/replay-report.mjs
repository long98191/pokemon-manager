#!/usr/bin/env node
// Replays an in-game report (a file from saves/reports/, or a GitHub issue
// body saved to a file, or - for stdin) and prints the AI's plans at a turn.
//   npm run report:replay -- <report> [--turn N] [--player ID] [--exhaustive] [--policy NAME] [--json]
// --policy scores the same decision with another policy (the previous
// primary, say) to see whether a fix changes it.
import {readFileSync} from 'node:fs';
import {parseReport} from '../src/report/battle-report.mjs';
import {replayReport} from '../src/report/replay-report.mjs';

const args = process.argv.slice(2), flag = k => args.includes(k), value = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const path = args.find((x, i) => !x.startsWith('--') && !['--turn', '--player', '--policy'].includes(args[i - 1]));
if (!path) { console.error('Usage: npm run report:replay -- <report.json|issue.md|-> [--turn N] [--player ID] [--exhaustive] [--policy NAME] [--json]'); process.exit(2); }
const report = parseReport(readFileSync(path === '-' ? 0 : path, 'utf8'));
const turn = value('--turn') ? Number(value('--turn')) : undefined;
const out = await replayReport(report, {turn, playerId: value('--player') || null, exhaustive: flag('--exhaustive'), policy: value('--policy') || null});
if (flag('--json')) { console.log(JSON.stringify({...out, state: undefined}, null, 1)); process.exit(0); }
const c = report.context || {};
console.log(`${report.category} report · ${c.eventName || ''} ${c.label || ''} game ${c.game ?? '?'} · turn ${c.turn ?? '?'} · commit ${report.commit || '?'}`);
if (report.note) console.log('Note: ' + report.note);
console.log(out.matches ? `Replay matches the reported log (${out.comparedLines} lines).` : `Replay DIVERGES at line ${out.diverged.line}:\n  reported: ${out.diverged.reported}\n  replayed: ${out.diverged.replayed}`);
if (!out.decision) { console.log(`No AI move decision on turn ${turn ?? c.turn}.`); process.exit(out.matches ? 0 : 1); }
const d = out.decision;
console.log(`\nAI decision, turn ${d.turn} (${d.playerId}) · chose ${d.chose} · rescored best ${d.rescoredChoice}`);
for (const p of d.plans) console.log(`${String(p.score).padStart(7)}  ${p.simulated ? ' ' : 'q'} ${p.label}  ${p.features ? Object.entries(p.features).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ') : ''}`);
