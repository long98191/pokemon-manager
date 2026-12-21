// Where reports go: always a JSON file in saves/reports/, and a GitHub issue
// labelled ai-report when POKEMON_REPORT_TOKEN is set (a fine-grained token
// with Issues read and write on the repository; POKEMON_REPORT_REPO picks
// the repository, owner/name).
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {reportFileName, reportMarkdown, reportTitle, REPORT_LABEL} from './battle-report.mjs';

export const DEFAULT_REPORT_REPO = 'long98191/pokemon-manager';

export function reportSettings(env = process.env) {
  return {token: env.POKEMON_REPORT_TOKEN || null, repo: env.POKEMON_REPORT_REPO || DEFAULT_REPORT_REPO};
}

// The checked-out commit, for the report (null outside a git checkout).
export function currentCommit(cwd) {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {cwd, stdio: ['ignore', 'pipe', 'ignore']}).toString().trim() || null; }
  catch { return null; }
}

export function saveReport(dir, report) {
  mkdirSync(dir, {recursive: true});
  const file = join(dir, reportFileName(report));
  writeFileSync(file, JSON.stringify(report, null, 1));
  return file;
}

export async function fileIssue(report, {token, repo, fetch = globalThis.fetch}) {
  const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {method: 'POST',
    headers: {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'pokemon-manager-report'},
    body: JSON.stringify({title: reportTitle(report), body: reportMarkdown(report), labels: [REPORT_LABEL]})});
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(`GitHub refused the issue (${res.status}): ${json.message || 'no message'}`);
  return {number: json.number, url: json.html_url};
}

// Saves the report, then files the issue if a token is set. A failed issue
// never loses the report: the file is written first and the error returned.
export async function storeReport(report, {dir, settings = reportSettings(), fetch} = {}) {
  const file = saveReport(dir, report);
  if (!settings.token) return {file, issue: null, issueError: null};
  try { return {file, issue: await fileIssue(report, {...settings, fetch}), issueError: null}; }
  catch (e) { return {file, issue: null, issueError: e.message}; }
}
