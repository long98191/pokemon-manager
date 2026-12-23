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

export const TEAM_BUILDER_REVISION = 'team-builder-1';
// Elo per support role lost. In the engine test (Team builder.2 in
// CHANGELOG.md) 50 kept nearly every role and won as much as no penalty.
export const DEFAULT_ROLE_PENALTY = 50;
const id = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');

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
  // fast (default) scores a swap by updating the duel grid's two-answers
  // sums for the one slot that changes; it picks the same swaps as scoring
  // every candidate team in full (fast: false), up to rounding.
  function edit(sets, fieldTeams, {swaps = 2, rolePenalty = DEFAULT_ROLE_PENALTY, candidates = library.size, minGain = 0, validate = true, fast = true, taste = null} = {}) {
    const roles = rolesOf(sets), stones = Math.max(2, sets.filter(legal.stone).length);
    let current = sets, best = score(current, fieldTeams, {roles, rolePenalty});
    const start = best, steps = [];
    for (let k = 0; k < swaps; k++) {
      const pick = fast ? bestSwapFast(current, best, fieldTeams, {roles, rolePenalty, candidates, minGain, stones, taste})
        : bestSwap(current, best, fieldTeams, {roles, rolePenalty, candidates, minGain, stones, taste});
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

  function bestSwap(current, best, fieldTeams, {roles, rolePenalty, candidates, minGain, stones, taste}) {
    let pick = null;
    for (let pos = 0; pos < current.length; pos++) for (let c = 0; c < candidates; c++) {
      const set = library.builds[c].set;
      if (info(current[pos]).i === c) continue;
      const next = current.map((s, i) => (i === pos ? set : s));
      if (!legal.ok(next, stones)) continue;
      const s = score(next, fieldTeams, {roles, rolePenalty}), elo = s.elo + (taste?.[c] ?? 0);
      if (s.elo > best.elo + minGain && elo > (pick?.elo ?? -Infinity)) pick = {pos, c, next, score: s, elo};
    }
    return pick;
  }

  // The same search, with each swap scored in O(field size × 6): for slot pos
  // the two best answers to each field Pokémon among the other five and the
  // other five's own terms are kept, and a candidate adds only its own row.
  // A swap that changes the team's weather uses those sums at the new weather.
  function bestSwapFast(current, best, fieldTeams, {roles, rolePenalty, candidates, minGain, stones, taste}) {
    const m = current.length;
    for (const f of fieldTeams) {
      f.weather ??= weatherOf(f.sets);
      f.index ??= f.sets.map(b => info(b).i);
    }
    const rowTerm = row => { let p = 0, q = 0; for (const v of row) { const u = 1 - v; if (u > p) { q = p; p = u; } else if (u > q) q = u; } return (p + q) / 2; };
    // The kept sums for every field team when the team's weather is x.
    const byWeather = new Map();
    const sums = x => {
      let fs = byWeather.get(x);
      if (fs) return fs;
      fs = fieldTeams.map(f => {
        const y = f.weather, w = x && y ? (x === y ? x : '') : x || y, n = f.sets.length;
        const grid = current.map(a => f.sets.map(b => value(a, b, w)));
        const rows = grid.map(rowTerm), rowSum = rows.reduce((t, v) => t + v, 0);
        const without = current.map((_, pos) => f.sets.map((_, j) => {
          let p = 0, q = 0;
          for (let i = 0; i < m; i++) if (i !== pos) { const v = grid[i][j]; if (v > p) { q = p; p = v; } else if (v > q) q = v; }
          return [p, q];
        }));
        return {f, w, n, rows, rowSum, without};
      });
      byWeather.set(x, fs);
      return fs;
    };
    const weathers = current.map(t => info(t).weather);
    const nums = current.map(legal.num), items = current.map(t => id(t.item)), isStone = current.map(legal.stone);
    const stoneCount = isStone.filter(Boolean).length;
    const others = current.map((_, pos) => ({
      elo: current.reduce((n, t, i) => n + (i === pos ? 0 : info(t).elo), 0),
      roles: new Set(current.flatMap((t, i) => (i === pos ? [] : info(t).roles)))}));
    let pick = null;
    for (let c = 0; c < candidates; c++) {
      const set = library.builds[c].set, ci = info(set);
      const cNum = legal.num(set), cItem = id(set.item), cStone = legal.stone(set);
      const vals = new Map();
      for (let pos = 0; pos < m; pos++) {
        if (info(current[pos]).i === c) continue;
        let ok = stoneCount - (isStone[pos] ? 1 : 0) + (cStone ? 1 : 0) <= stones;
        for (let i = 0; ok && i < m; i++) if (i !== pos && (nums[i] === cNum || items[i] === cItem)) ok = false;
        if (!ok) continue;
        // The new team's weather: its first Pokémon with one, in slot order.
        let x = '';
        for (let i = 0; i < m && !x; i++) x = i === pos ? ci.weather : weathers[i];
        const fs = sums(x);
        let v = vals.get(x);
        if (!v) {
          v = fs.map(F => F.f.index.map((j, k) => (j >= 0 ? library.value(c, j, F.w) : value(set, F.f.sets[k], F.w))));
          v.terms = v.map(rowTerm);
          vals.set(x, v);
        }
        let vs = 0;
        for (let k = 0; k < fs.length; k++) {
          const F = fs[k], vk = v[k], w = F.without[pos];
          let mine = 0;
          for (let j = 0; j < F.n; j++) {
            const [p, q] = w[j], u = vk[j];
            mine += u > p ? (u + p) / 2 : u > q ? (p + u) / 2 : (p + q) / 2;
          }
          vs += F.f.weight * (mine / F.n - (F.rowSum - F.rows[pos] + v.terms[k]) / m) * eloPerTwo;
        }
        const has = others[pos].roles;
        let lost = 0;
        for (const r of roles) if (!has.has(r) && !ci.roles.includes(r)) lost++;
        const real = others[pos].elo + ci.elo + vs - rolePenalty * lost, elo = real + (taste?.[c] ?? 0);
        if (real > best.elo + minGain && elo > (pick?.elo ?? -Infinity)) pick = {pos, c, elo};
      }
    }
    if (!pick) return null;
    const next = current.map((t, i) => (i === pick.pos ? library.builds[pick.c].set : t));
    return {pos: pick.pos, c: pick.c, next, score: score(next, fieldTeams, {roles, rolePenalty})};
  }
  return {formatId, library, field, score, rank, edit, value, roles: rolesOf, exactDuels: () => exact.size()};
}
