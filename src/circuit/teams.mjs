// Teams for fully simulated circuit matches (build step 5), until the AI
// team pool exists.
//
// A player brings one Regulation M-A replica team to an event and keeps it
// for the whole event. Stronger players bring better teams (Long, 15
// December): quick resolve gives each player a team quality in the event
// (eventTeamQuality in season.mjs), and the player brings the replica team at
// the same percentile of the team ratings fitted to the calibration games
// (data/circuit/team-ratings.json, written by `npm run fit:circuit-strength`).
// So a fully simulated match and a quick resolve agree on who has the better
// team. Ratings of teams seen in few games are shrunk towards 0, so the order
// is rough; teams the games never used are left out.
import {existsSync, readFileSync} from 'node:fs';
import {STRENGTH_MODEL} from './strength.mjs';

const RATINGS = new URL('../../data/circuit/team-ratings.json', import.meta.url);

export function loadTeamRatings(path = RATINGS) {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

// Standard normal CDF (Abramowitz and Stegun 7.1.26, error below 1.5e-7).
export function normalCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

// pick(quality) -> the replica team ({title, text, sets}) at the quality's
// percentile among the rated teams. quality is in Elo with SD teamSd.
export function teamPicker(teams, {ratings = loadTeamRatings(), teamSd = STRENGTH_MODEL.teamSd} = {}) {
  if (!ratings) throw Error('No team ratings: run npm run fit:circuit-strength');
  if (!(teamSd > 0)) throw Error('Team picking needs a team quality SD');
  const byTitle = new Map(teams.map(t => [t.title, t]));
  const ranked = ratings.teams.filter(r => byTitle.has(r.title))
    .sort((a, b) => a.elo - b.elo || (a.title < b.title ? -1 : 1)).map(r => byTitle.get(r.title));
  if (!ranked.length) throw Error('None of the rated teams is loaded');
  const pick = quality => ranked[Math.min(ranked.length - 1, Math.floor(normalCdf(quality / teamSd) * ranked.length))];
  pick.teams = ranked;
  return pick;
}
