// The team builder (Team builder.2): scores teams against a field, ranks the
// AI team pool against it, and edits a team by swapping in library builds.
//
// A team's score against a field is in Elo per game on quick resolve's scale:
// its species rating (src/circuit/teams.mjs) plus its mean duel matchup
// against the field's teams (src/teams/team-matchup.mjs), less a penalty for
// each support role the team had and an edit took away (Long chose a
// penalty over a hard rule, 22 Dec). The duels see no support, so without
// the penalty edits swap Fake Out, redirection and speed control for
// attackers. Predicted gains are too high for an edited team: in the engine
// test it won about 0.4 of the Elo predicted.
//
// Pool sets are looked up in the duel library (src/teams/duel-library.mjs)
// by their build, or, for a build outside it, as their species' most used
// library build; Pokémon the library does not have are worked out.
import {DEVELOPMENT_FORMAT} from './formats.mjs';
import {championsEngine} from './champions-engine.mjs';
import {battleSpecies, teamText} from './team-pool.mjs';
import {showdownValidate} from './validator.mjs';
import {loadDuelLibrary, buildKey} from './duel-library.mjs';
import {duelCache, teamWeather, twoAnswers, battleAbility} from './duel.mjs';
import {loadTeamMatchupModel} from './team-matchup.mjs';
import {loadTeamRatings} from '../circuit/teams.mjs';
import {rng, hash} from '../util.mjs';

export const TEAM_BUILDER_REVISION = 'team-builder-1';
// Elo per support role lost. In the engine test (Team builder.2 in
// CHANGELOG.md) 50 kept nearly every role and won as much as no penalty.
export const DEFAULT_ROLE_PENALTY = 50;
const id = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Team Building (Team builder.3) sets how well a builder reads the field.
// Each team's weight is seen with a log-normal error of SD fieldNoise(rating),
// FIELD_NOISE at rating 1 falling to 0 at 20, and the weights the builder
// sees are blended towards an even field by the same share (a low rater does
// not know which teams are popular). How strong this should be is for the
// circuit hook to measure in games; nothing uses it yet.
export const FIELD_NOISE = 1;
export const fieldNoise = rating => FIELD_NOISE * (20 - Math.max(1, Math.min(20, rating))) / 19;

// The field weights a builder with this Team Building rating expects, from
// the true weights (any scale); the same seed gives the same reading.
export function readField(weights, rating, seed) {
  const sd = fieldNoise(rating), share = sd / FIELD_NOISE, r = rng(hash(seed, 'read-field'));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const seen = weights.map(w => ((1 - share) * w / total + share / weights.length) * Math.exp(sd * normal() - sd * sd / 2));
  const sum = seen.reduce((a, b) => a + b, 0) || 1;
  return seen.map(w => w / sum);
}

// Support roles, by move or ability. A team keeps a role while any of its
// Pokémon fills it.
export const SUPPORT_ROLES = {
  fakeOut: {moves: ['fakeout']},
  speedControl: {moves: ['tailwind', 'icywind', 'electroweb', 'thunderwave', 'scaryface']},
  trickRoom: {moves: ['trickroom']},
  redirection: {moves: ['followme', 'ragepowder']},
  intimidate: {abilities: ['intimidate']},
  guard: {moves: ['wideguard', 'quickguard']},
  screens: {moves: ['reflect', 'lightscreen', 'auroraveil']},
  disruption: {moves: ['taunt', 'encore', 'imprison', 'disable', 'spore', 'sleeppowder', 'hypnosis', 'yawn', 'willowisp', 'partingshot', 'snarl']},
  helpingHand: {moves: ['helpinghand']},
  weather: {abilities: ['drought', 'drizzle', 'sandstream', 'snowwarning', 'orichalcumpulse']},
};

// The roles a set fills.
export function setRoles(set, formatId = DEVELOPMENT_FORMAT) {
  const moves = new Set((set.moves || []).map(id)), ability = id(battleAbility(set, formatId)), out = [];
  for (const [role, r] of Object.entries(SUPPORT_ROLES))
    if ((r.moves || []).some(m => moves.has(m)) || (r.abilities || []).includes(ability)) out.push(role);
  return out;
}
export const teamRoles = (sets, formatId = DEVELOPMENT_FORMAT) => new Set(sets.flatMap(s => setRoles(s, formatId)));

// Legal swaps: one Pokémon per Pokédex number, one of each item, and no more
// Mega Stones than two (or than the team already had).
function legality(formatId) {
  const dex = championsEngine(formatId).dex;
  const num = s => dex.species.get(s.species).num, stone = s => { const it = dex.items.get(s.item); return !!(it.exists && it.megaStone); };
  return {num, stone, ok(sets, stones = 2) {
    return new Set(sets.map(num)).size === sets.length && new Set(sets.map(s => id(s.item))).size === sets.length && sets.filter(stone).length <= stones;
  }};
}

export function createTeamBuilder({formatId = DEVELOPMENT_FORMAT, library = loadDuelLibrary(formatId), ratings = loadTeamRatings(formatId),
  model = loadTeamMatchupModel(formatId), limit} = {}) {
  if (!library) throw Error('No duel library for ' + formatId + ': npm run build:duel-library');
  if (!model) throw Error('No team matchup model: npm run fit:team-matchup');
  const exact = duelCache({formatId, limit}), legal = legality(formatId);
  const eloPerTwo = model.two.eloPerSd / model.two.sd;
  // What the builder keeps per set: its library index (its build, else its
  // species' most used build, else -1), weather, roles and species rating.
  const bySpecies = new Map();
  library.builds.forEach((b, i) => { const s = battleSpecies(b.set.species, formatId); if (!bySpecies.has(s)) bySpecies.set(s, i); });
  const infos = new WeakMap();
  const info = s => {
    let x = infos.get(s);
    if (!x) {
      let species = null;
      try { species = battleSpecies(s.species, formatId); } catch {}
      const i = library.index.get(buildKey(s, formatId)) ?? (species ? bySpecies.get(species) : undefined) ?? -1;
      x = {i, weather: teamWeather([s], formatId), roles: setRoles(s, formatId), elo: (species && ratings?.species[species]?.elo) || 0};
      infos.set(s, x);
    }
    return x;
  };
  const value = (a, b, weather) => {
    const i = info(a).i, j = info(b).i;
    return i >= 0 && j >= 0 ? library.value(i, j, weather) : exact(a, b, weather);
  };
  const weatherOf = sets => { for (const s of sets) { const w = info(s).weather; if (w) return w; } return ''; };
  const rolesOf = sets => new Set(sets.flatMap(s => info(s).roles));
  const speciesElo = sets => sets.reduce((n, s) => n + info(s).elo, 0);

  // The field: teams (arrays of sets) the builder expects to meet, with weights.
  const field = (teams, weights = teams.map(() => 1)) => {
    const total = weights.reduce((a, b) => a + b, 0);
    return teams.map((sets, k) => ({sets, weight: weights[k] / total}));
  };
  const matchup = (sets, f) => {
    const x = weatherOf(sets), y = f.weather ??= weatherOf(f.sets), weather = x && y ? (x === y ? x : '') : x || y;
    return twoAnswers(sets.map(a => f.sets.map(b => value(a, b, weather)))) * eloPerTwo;
  };
  // score(sets, field, {roles}) — roles: the roles the team must keep (lost
  // ones are charged rolePenalty each).
  function score(sets, fieldTeams, {roles = null, rolePenalty = 0} = {}) {
    const vs = fieldTeams.reduce((n, f) => n + f.weight * matchup(sets, f), 0), rating = speciesElo(sets);
    const has = roles ? rolesOf(sets) : null, lost = roles ? [...roles].filter(r => !has.has(r)) : [];
    return {elo: rating + vs - rolePenalty * lost.length, rating, matchup: vs, lost};
  }
  // The pool's teams ranked against the field, best first.
  function rank(teams, fieldTeams) {
    return teams.map(t => ({team: t, ...score(t.sets, fieldTeams)})).sort((x, y) => y.elo - x.elo);
  }
  // Up to `swaps` greedy swaps from the library's `candidates` most used
  // builds, each the best legal one, stopping when none gains `minGain`.
  function edit(sets, fieldTeams, {swaps = 2, rolePenalty = DEFAULT_ROLE_PENALTY, candidates = library.size, minGain = 0, validate = true} = {}) {
    const roles = rolesOf(sets), stones = Math.max(2, sets.filter(legal.stone).length);
    let current = sets, best = score(current, fieldTeams, {roles, rolePenalty});
    const start = best, steps = [];
    for (let k = 0; k < swaps; k++) {
      let pick = null;
      for (let pos = 0; pos < current.length; pos++) for (let c = 0; c < candidates; c++) {
        const set = library.builds[c].set;
        if (info(current[pos]).i === c) continue;
        const next = current.map((s, i) => (i === pos ? set : s));
        if (!legal.ok(next, stones)) continue;
        const s = score(next, fieldTeams, {roles, rolePenalty});
        if (s.elo > (pick?.score.elo ?? best.elo + minGain)) pick = {pos, c, next, score: s};
      }
      if (!pick) break;
      if (validate) {
        try { showdownValidate(teamText(pick.next), formatId); } catch { break; }
      }
      steps.push({slot: pick.pos, out: current[pick.pos], in: pick.next[pick.pos], gain: pick.score.elo - best.elo});
      current = pick.next;
      best = pick.score;
    }
    return {sets: current, steps, before: start, after: best, roles: [...roles]};
  }
  return {formatId, library, field, score, rank, edit, value, roles: rolesOf, exactDuels: () => exact.size()};
}
