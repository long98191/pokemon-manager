// Strength for quick-resolved matches, on the Elo scale.
//
// A player's strength is the sum, over the five battling attributes, of a
// curve per attribute (0 at rating 12). Two swings come on top. The quality
// of the team a player brings is drawn once per player and event, since a
// player keeps their team for the whole event. The rest of the matchup, and
// whatever else the curves miss about the pair of players, is drawn once per
// match from the match seed and holds for every game of the match.
//
// CALIBRATED_STRENGTH is fitted to real games between random trainers
// (`npm run benchmark:circuit-strength`, then `npm run fit:circuit-strength`,
// which writes data/circuit/strength-fit.json); re-fit it when the AI
// changes. PROVISIONAL_STRENGTH is the design doc's model, read off the
// single-attribute win-rate ladders, kept for comparison.
import {existsSync, readFileSync} from 'node:fs';
import {rng, hash} from '../util.mjs';
import {BATTLING_ATTRIBUTES} from '../ai/battler-profile.mjs';
import {quickMatch} from './match.mjs';

// The design doc's model: what each rating is worth against rating 12 with
// the other attributes at 12, read off the win-rate ladders (CHANGELOG:
// Damage Calculation 6.5.4.4.1, Battle Knowledge, Prediction 6.5.5.4,
// Tactical Coordination 6.5.6.2, Team Selection 6.5.7.1) and smoothed so
// that it never falls as a rating rises.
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
  // Standard deviation of a player's team quality in an event, in Elo (none:
  // the provisional swing is all matchup).
  teamSd: 0,
});

const FIT = new URL('../../data/circuit/strength-fit.json', import.meta.url);
function loadFit() {
  if (!existsSync(FIT)) return null;
  const fit = JSON.parse(readFileSync(FIT, 'utf8'));
  return deepFreeze({ratings: fit.ratings, elo: Object.fromEntries(BATTLING_ATTRIBUTES.map(k => [k, fit.curves[k].elo])),
    matchupSd: fit.matchupSd, teamSd: fit.teamSd, revision: fit.revision, games: fit.games});
}
export const CALIBRATED_STRENGTH = loadFit();
// The model quick resolve uses.
export const STRENGTH_MODEL = CALIBRATED_STRENGTH || PROVISIONAL_STRENGTH;

function interpolate(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  }
  return ys.at(-1);
}

// Elo strength of a set of battling ratings ({damageCalculation: 6, ...}).
export function attributeStrength(battling, model = STRENGTH_MODEL) {
  let s = 0;
  for (const k of BATTLING_ATTRIBUTES) s += interpolate(model.ratings, model.elo[k], battling[k]);
  return s;
}

const normal = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// The quality (Elo) of the team a player brings to an event: the same all
// event, drawn afresh for the next one.
export function teamQuality(event, id, teamSd = STRENGTH_MODEL.teamSd) {
  return teamSd ? teamSd * normal(rng(hash(event, 'team', id))) : 0;
}

// A resolver for runTournament: strengthOf(id) gives a player's Elo
// strength. Each game goes to `a` with the logistic chance of the strength
// gap, the two players' team quality in the event and the match's swing.
// `event` keys the team quality draws (an event's seed); without it, as for a
// one-off match, each match draws both teams afresh, so their quality joins
// the match's swing.
export function strengthResolver(strengthOf, {matchupSd = STRENGTH_MODEL.matchupSd, teamSd = STRENGTH_MODEL.teamSd, event} = {}) {
  const perEvent = event !== undefined && teamSd > 0;
  const sd = perEvent ? matchupSd : Math.hypot(matchupSd, Math.SQRT2 * teamSd);
  const teams = new Map();
  const team = id => {
    if (!perEvent) return 0;
    if (!teams.has(id)) teams.set(id, teamQuality(event, id, teamSd));
    return teams.get(id);
  };
  return m => {
    const swing = sd ? sd * normal(rng(hash(m.seed, 'matchup'))) : 0;
    const gap = strengthOf(m.a) + team(m.a) - strengthOf(m.b) - team(m.b) + swing;
    return quickMatch({a: m.a, b: m.b, bestOf: m.bestOf, seed: m.seed, p: 1 / (1 + 10 ** (-gap / 400))});
  };
}

function deepFreeze(x) {
  if (x && typeof x === 'object') { for (const v of Object.values(x)) deepFreeze(v); Object.freeze(x); }
  return x;
}
