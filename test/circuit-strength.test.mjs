import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CALIBRATED_STRENGTH, STRENGTH_MODEL, attributeStrength, strengthResolver, teamQuality} from '../src/circuit/strength.mjs';
import {BATTLING_ATTRIBUTES, PERSONALITY_ATTRIBUTES} from '../src/ai/battler-profile.mjs';
import {hermite, logistic, monotone, fitSwings, teamQuality as fitTeamQuality, splitTeamSwing, SHAPES} from '../scripts/fit-circuit-strength.mjs';
import {rng} from '../src/util.mjs';

test('quick resolve uses the committed calibration', () => {
  const fit = JSON.parse(readFileSync(new URL('../data/circuit/strength-fit.json', import.meta.url), 'utf8'));
  assert.ok(CALIBRATED_STRENGTH, 'data/circuit/strength-fit.json is loaded');
  assert.equal(STRENGTH_MODEL, CALIBRATED_STRENGTH);
  assert.deepEqual(CALIBRATED_STRENGTH.ratings, Array.from({length: 20}, (_, i) => i + 1));
  for (const k of BATTLING_ATTRIBUTES) {
    const curve = CALIBRATED_STRENGTH.elo[k];
    assert.equal(curve.length, 20);
    assert.equal(curve[11], 0, `${k} is 0 at rating 12`);
    assert.ok(curve.every((v, i) => i === 0 || curve[i - 1] <= v), `${k} never falls`);
  }
  assert.ok(CALIBRATED_STRENGTH.matchupSd > 0 && CALIBRATED_STRENGTH.teamSd > 0);
  // The two parts add up to the fitted swing of a match with fresh teams.
  assert.ok(Math.abs(Math.hypot(fit.matchupSd, Math.SQRT2 * fit.teamSd) - fit.totalSwingSd) < 2);
  assert.ok(fit.games >= 4000, 'fitted on thousands of games');
  const at = r => Object.fromEntries(BATTLING_ATTRIBUTES.map(k => [k, r]));
  assert.equal(attributeStrength(at(12)), 0);
  assert.ok(attributeStrength(at(20)) > attributeStrength(at(6)) && attributeStrength(at(6)) > attributeStrength(at(1)));
});

test('the fitting tools: quadrature, monotone curves and logistic regression', () => {
  const gh = hermite(12);
  const moment = f => gh.w.reduce((s, w, i) => s + w * f(gh.z[i]), 0);
  assert.ok(Math.abs(moment(() => 1) - 1) < 1e-9);
  assert.ok(Math.abs(moment(z => z * z) - 1) < 1e-9);
  assert.ok(Math.abs(moment(z => z ** 4) - 3) < 1e-9);
  const m = monotone([-5, -3, -4, -1, 0, 2, 1, 3, 3, 3, 4, 2, 5, 6, 6, 7, 8, 9, 9, 10]);
  assert.ok(m.every((v, i) => i === 0 || m[i - 1] <= v));
  assert.equal(m[11], 0);
  // Recovers known coefficients.
  const r = rng(3), rows = [];
  for (let i = 0; i < 4000; i++) {
    const x = [r() * 2 - 1, r() * 2 - 1, r() < 0.5 ? 1 : -1];
    rows.push({x, y: Number(r() < 1 / (1 + Math.exp(-(1.5 * x[0] - 0.5 * x[1] + 0.2 * x[2]))))});
  }
  const beta = logistic(rows);
  assert.ok(Math.abs(beta[0] - 1.5) < 0.2 && Math.abs(beta[1] + 0.5) < 0.2 && Math.abs(beta[2] - 0.2) < 0.1, beta.join());
});

test('fitSwings recovers the team swing from swapped-team blocks', () => {
  const r = rng(11);
  const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const profile = () => ({battling: Object.fromEntries(BATTLING_ATTRIBUTES.map(k => [k, 1 + Math.floor(r() * 20)])),
    personality: Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k => [k, 10]))});
  const shape = SHAPES.provisional, rows = [];
  for (let b = 0; b < 500; b++) {
    const A = profile(), B = profile(), u = 0.7 * normal();
    const d = shape.features(A)[0] - shape.features(B)[0];
    for (let g = 0; g < 4; g++) {
      const swap = g < 2 ? 1 : -1, side = g % 2 ? -1 : 1;
      rows.push({block: b, swap, x: [d, side], y: Number(r() < 1 / (1 + Math.exp(-(d + 0.1 * side + swap * u))))});
    }
  }
  const s = fitSwings(rows, logistic(rows));
  assert.ok(Math.abs(s.su - 0.7) < 0.2, `team swing ${s.su}`);
  assert.ok(Math.abs(s.beta[0] - 1) < 0.2, `scale ${s.beta[0]}`);
});

test('a player keeps their team quality for a whole event', () => {
  assert.equal(teamQuality(1, 'p1', 80), teamQuality(1, 'p1', 80));
  assert.notEqual(teamQuality(1, 'p1', 80), teamQuality(2, 'p1', 80));
  assert.equal(teamQuality(1, 'p1', 0), 0);
  const qs = Array.from({length: 4000}, (_, i) => teamQuality(9, 'x' + i, 80));
  const mean = qs.reduce((a, b) => a + b) / qs.length, sd = Math.sqrt(qs.reduce((a, b) => a + (b - mean) ** 2, 0) / qs.length);
  assert.ok(Math.abs(mean) < 5 && Math.abs(sd - 80) < 5, `mean ${mean}, sd ${sd}`);
  // Equal players and no match swing: the better team wins nearly every match of the event.
  const event = Array.from({length: 50}, (_, e) => e).find(e => teamQuality(e, 'a', 400) - teamQuality(e, 'b', 400) > 600);
  const resolve = strengthResolver(() => 0, {matchupSd: 0, teamSd: 400, event});
  let wins = 0;
  for (let i = 0; i < 200; i++) if (resolve({a: 'a', b: 'b', bestOf: 1, seed: i}).winner === 'a') wins++;
  assert.ok(wins > 190, `a won ${wins} of 200`);
  // Without an event each match draws the teams afresh.
  const fresh = strengthResolver(() => 0, {matchupSd: 0, teamSd: 400});
  wins = 0;
  for (let i = 0; i < 400; i++) if (fresh({a: 'a', b: 'b', bestOf: 1, seed: i}).winner === 'a') wins++;
  assert.ok(wins > 160 && wins < 240, `a won ${wins} of 400`);
});

test('teamQuality finds the persistent part of the team swing', () => {
  const r = rng(5);
  const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const ELO = 400 / Math.LN10, q = Array.from({length: 30}, () => 0.6 * normal()), rows = [];
  for (let b = 0; b < 800; b++) {
    const t1 = Math.floor(r() * 30);
    let t2 = Math.floor(r() * 29);
    if (t2 >= t1) t2++;
    const d = r() * 2 - 1, m = 0.4 * normal();
    for (let g = 0; g < 4; g++) {
      const swap = g < 2 ? 1 : -1, side = g % 2 ? -1 : 1, teams = swap === 1 ? [t1, t2] : [t2, t1];
      const z = d + q[teams[0]] - q[teams[1]] + swap * m;
      rows.push({block: b, swap, teams, x: [d, side], y: Number(r() < 1 / (1 + Math.exp(-z)))});
    }
  }
  const {sq} = fitTeamQuality(rows);
  const split = splitTeamSwing(sq / ELO, Math.hypot(Math.SQRT2 * 0.6, 0.4), 0);
  assert.ok(Math.abs(split.teamQuality - 0.6) < 0.2, `team quality ${split.teamQuality}`);
  assert.ok(split.matchup < 0.7, `matchup ${split.matchup}`);
});
