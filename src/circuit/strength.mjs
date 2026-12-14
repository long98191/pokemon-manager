// Provisional strength for quick-resolved matches, on the Elo scale.
//
// A player's strength is the sum, over the five battling attributes, of what
// that rating is worth against rating 12 with the other attributes at 12, read
// off the measured win-rate ladders (CHANGELOG: Damage Calculation 6.5.4.4.1,
// Battle Knowledge, Prediction 6.5.5.4, Tactical Coordination 6.5.6.2, Team
// Selection 6.5.7.1) and smoothed so that it never falls as a rating rises.
// Ratings between the listed points are interpolated. Each match adds a
// matchup swing (team against team) drawn once per match from the match seed.
//
// Step 4 of the circuit build (quick-resolve calibration) replaces these
// numbers with a fit to played games; until then they are the design doc's.
import {rng, hash} from '../util.mjs';
import {BATTLING_ATTRIBUTES} from '../ai/battler-profile.mjs';
import {quickMatch} from './match.mjs';

export const PROVISIONAL_STRENGTH = Object.freeze({
  ratings: Object.freeze([1, 4, 8, 12, 16, 20]),
  elo: Object.freeze({
    damageCalculation: Object.freeze([-220, -49, -8, 0, 18, 35]),
    battleKnowledge: Object.freeze([-77, -45, -15, 0, 14, 28]),
    prediction: Object.freeze([-48, -45, -5, 0, 16, 27]),
    teamSelection: Object.freeze([-50, -28, -1, 0, 4, 4]),
    tacticalCoordination: Object.freeze([-69, -48, -33, 0, 2, 5]),
  }),
  // Standard deviation of the per-match team matchup swing, in Elo.
  matchupSd: 70,
});

function interpolate(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  }
  return ys.at(-1);
}

// Elo strength of a set of battling ratings ({damageCalculation: 6, ...}).
export function attributeStrength(battling, model = PROVISIONAL_STRENGTH) {
  let s = 0;
  for (const k of BATTLING_ATTRIBUTES) s += interpolate(model.ratings, model.elo[k], battling[k]);
  return s;
}

const normal = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// A resolver for runTournament: strengthOf(id) gives a player's Elo strength.
// Each game goes to `a` with the logistic chance of the strength gap plus the
// match's matchup swing.
export function strengthResolver(strengthOf, {matchupSd = PROVISIONAL_STRENGTH.matchupSd} = {}) {
  return m => {
    const swing = matchupSd ? matchupSd * normal(rng(hash(m.seed, 'matchup'))) : 0;
    const p = 1 / (1 + 10 ** (-(strengthOf(m.a) - strengthOf(m.b) + swing) / 400));
    return quickMatch({a: m.a, b: m.b, bestOf: m.bestOf, seed: m.seed, p});
  };
}
