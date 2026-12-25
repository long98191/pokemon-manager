// Teams for fully simulated circuit matches.
//
// AI players bring teams from the AI team pool (src/teams/team-pool.mjs: open
// sheets of Showdown tournament and top ladder games of Regulation M-A) and
// keep one team for a whole event. Stronger players bring better teams (Long,
// 15 December): quick resolve gives each player a team quality in the event
// (eventTeamQuality in season.mjs), and the player brings the pool team whose
// rating matches it (pickTeamQuality), so a fully simulated match and a quick
// resolve agree on who has the better team, and the teams' true quality has
// quick resolve's spread and skill link.
//
// A team's rating is the sum of a rating per species, fitted to rating games
// of pool teams played by the primary AI (`npm run benchmark:team-pool`, then
// `npm run fit:team-pool-ratings`, which writes
// data/circuit/team-pool-ratings.json). Each pool team plays too few games to
// be rated on its own, but every species is seen in many.
import {existsSync, readFileSync} from 'node:fs';
import {STRENGTH_MODEL} from './strength.mjs';
import {DEVELOPMENT_FORMAT, FORMATS} from '../teams/formats.mjs';
import {battleSpecies, loadTeamPool, regulationFolder} from '../teams/team-pool.mjs';

// Each regulation's pool has its own ratings: team-pool-ratings.json for M-A,
// team-pool-ratings-reg-mb.json and so on for the others.
export const ratingsFile = (formatId = DEVELOPMENT_FORMAT) => new URL(`../../data/circuit/team-pool-ratings${formatId === DEVELOPMENT_FORMAT ? '' : '-' + regulationFolder(formatId)}.json`, import.meta.url);

// The species ratings ({species: {id: {elo}}, center, pool: {posteriorSd}}),
// or null when they have not been fitted.
export function loadTeamRatings(source = DEVELOPMENT_FORMAT) {
  const path = Object.hasOwn(FORMATS, String(source)) ? ratingsFile(source) : source;
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

// The pool's teams as circuit players bring them ({title, text, sets, ...}).
export function loadCircuitTeams(formatId = DEVELOPMENT_FORMAT) {
  const pool = loadTeamPool(formatId);
  if (!pool) throw Error(`No ${FORMATS[formatId]?.name ?? formatId} team pool: run npm run build:team-pool`);
  return pool.teams;
}

// A team's rating (Elo, 0 for the pool's average team): the sum of its
// species' ratings. A species the ratings lack counts as average.
export function teamRating(team, ratings) {
  let elo = -(ratings.center || 0);
  for (const s of team.sets) elo += ratings.species[battleSpecies(s.species, ratings.format)]?.elo || 0;
  return elo;
}

// Share of the pool's teams at each end that targets past it are spread over.
export const END_SHARE = 0.01;

// pick(target, u) -> the team ({title, text, sets}) whose rating is nearest
// target (Elo). Teams with the same rating (the same six species) share the
// pick by u in [0, 1). pick.ratingSd is the SD the targets should have
// (pickTeamQuality in season.mjs): ratings are estimates, so a team's true
// quality spreads around its rating by the ratings' posterior SD, and picks
// aim at a spread of ratings that leaves the true quality of the picked teams
// at quick resolve's team quality SD.
//
// Teams from pokepast.es links (`paste`, scripts/add-pastes-to-pool.mjs) count
// pasteWeight times, and teams from real events' team lists (`event`,
// scripts/add-event-teams.mjs) eventWeight times, wherever several teams share
// a pick: teams of one rating, the pool's ends and the copying window. It
// decides among teams of about the same quality, so it never makes a player's
// team better or worse.
export function teamPicker(teams, {ratings = loadTeamRatings(), teamSd = STRENGTH_MODEL.teamSd, pasteWeight = 1, eventWeight = 1} = {}) {
  if (!ratings) throw Error('No team ratings: run npm run fit:team-pool-ratings');
  if (!(teamSd > 0)) throw Error('Team picking needs a team quality SD');
  if (!(pasteWeight > 0 && eventWeight > 0)) throw Error('The paste and event weights must be positive');
  if (!teams.length) throw Error('No teams to pick from');
  const base = t => (t.event ? eventWeight : t.paste ? pasteWeight : 1);
  const weighted = pasteWeight !== 1 || eventWeight !== 1;
  // Rounded, so teams with the same species in another order tie exactly.
  const ranked = teams.map(t => ({t, elo: Math.round(teamRating(t, ratings) * 1000) / 1000}))
    .sort((a, b) => a.elo - b.elo || (a.t.title < b.t.title ? -1 : a.t.title > b.t.title ? 1 : 0));
  // Groups of equal rating, in rating order.
  const groups = [];
  for (const x of ranked) {
    if (groups.length && groups.at(-1).elo === x.elo) groups.at(-1).teams.push(x.t);
    else groups.push({elo: x.elo, teams: [x.t]});
  }
  // The ends of the pool: targets past them would all land on one team (in
  // M-D, 9% of players), so they share the best or worst END_SHARE of teams.
  const end = Math.floor(ranked.length * END_SHARE);
  const draw = (list, u, weight) => {
    const w = list.map(weight), total = w.reduce((a, b) => a + b, 0);
    let acc = u * total;
    for (let i = 0; i < list.length; i++) if ((acc -= w[i]) < 0) return list[i];
    return list.at(-1);
  };
  // An even draw unless a pasted or event team is among them.
  const even = (list, u) => (weighted && list.some(t => t.paste || t.event) ? draw(list, u, base)
    : list[Math.min(list.length - 1, Math.floor(u * list.length))]);
  const share = (list, u) => even(list.map(x => x.t), u);
  const worst = ranked.slice(0, end), best = ranked.slice(ranked.length - end);
  // With lean = {window, weight(team)}, the pick is drawn among the teams
  // within `window` of the target (the end share past the pool's ends), each
  // with chance in proportion to weight(team) (copying, Evolving meta.2).
  const leaning = (target, u, {window, weight}) => {
    let list;
    if (end > 1 && target >= best[0].elo) list = best;
    else if (end > 1 && target <= worst.at(-1).elo) list = worst;
    else {
      let lo = 0, hi = ranked.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ranked[mid].elo < target - window) lo = mid + 1; else hi = mid; }
      let to = lo;
      while (to < ranked.length && ranked[to].elo <= target + window) to++;
      if (to === lo) return null;
      list = ranked.slice(lo, to);
    }
    return draw(list, u, x => weight(x.t) * base(x.t)).t;
  };
  const pick = (target, u = 0, lean = null) => {
    if (lean) { const t = leaning(target, u, lean); if (t) return t; }
    if (end > 1 && target >= best[0].elo) return share(best, u);
    if (end > 1 && target <= worst.at(-1).elo) return share(worst, u);
    let lo = 0, hi = groups.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (groups[mid].elo < target) lo = mid + 1; else hi = mid;
    }
    if (lo > 0 && target - groups[lo - 1].elo <= groups[lo].elo - target) lo--;
    return even(groups[lo].teams, u);
  };
  pick.teams = ranked.map(x => x.t);
  pick.ratingSd = Math.sqrt(Math.max(0, teamSd ** 2 - (ratings.pool?.posteriorSd || 0) ** 2));
  return pick;
}
