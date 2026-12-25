// Fully simulated circuit matches and hybrid events (circuit build step 5).
//
// An event mixes two fidelities (Swiss doc, "Running it fast"). Most matches
// are quick-resolved from strength (season.mjs, strength.mjs). The matches
// people watch are fully simulated: real battles of the primary AI, best-of-1
// or best-of-3, each game seeded from the match seed and played on a battle
// worker pool, with a replay kept for every game.
//
//   const engine = circuitEngine({world, config, teams, battle, onGame});
//   const season = await playSeason(world, config, {seed, playEvent: engine.playEvent});
//
// Which matches are fully simulated (simulationRule):
// - An event the human skips: its top cut, Japan Championships included.
//   Locals and the Japan qualifier ladder are quick-resolved throughout.
// - An event the human enters: their own matches, Day 1 matches with a
//   featured player (config.simulation.featuredShare of the field by
//   strength), every Day 2 match and the top cut.
// - fidelity 'quick' simulates nothing and 'full' everything.
//
// A fully simulated result depends only on the match seed, the players and
// their teams, so it is the same whichever worker plays it and whatever else
// is running.
import {createTournament, nextMatches, reportMatch, tournamentPlacements} from './tournament.mjs';
import {playMatch} from './match.mjs';
import {createSeason, openEvent, closeEvent, playerStrengths, teamEdges, eventResolver, pickTeamQuality, teamTieBreak} from './season.mjs';
import {battlerProfile, displayName} from './world.mjs';
import {loadTeamRatings, teamPicker} from './teams.mjs';
import {eventFormatId, eventRegulation} from './config.mjs';
import {teamEditor} from './team-edits.mjs';
import {createMeta, eventContribution, GLOBAL} from './meta-board.mjs';
import {buildKey} from '../teams/duel-library.mjs';
import {createTeamBuilder} from '../teams/team-builder.mjs';
import {DEVELOPMENT_FORMAT} from '../teams/formats.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../ai/doubles-policies.mjs';
import {rng, hash} from '../util.mjs';

export const FIDELITIES = Object.freeze(['quick', 'hybrid', 'full']);

// Plays one event to its placements. Each wave of matches (a Swiss round, a
// bracket wave or a ladder session) is split by full(m): those are played at
// once with play(m, {wave, index}), the rest quick-resolved with resolve(m).
// Results are reported in pairing order once the whole wave is in.
export async function playTournament(t, {resolve, full = () => false, play}) {
  for (let wave = 0, ms; (ms = nextMatches(t)); wave++) {
    const results = await Promise.all(ms.map((m, index) => (full(m) ? play(m, {wave, index}) : resolve(m))));
    ms.forEach((m, i) => reportMatch(t, m.id, results[i]));
  }
  return tournamentPlacements(t);
}

// full(m) for one event's tournament t (made from the open event ev).
// rule: 'quick', 'full', 'skipped' (the human is not in the event) or
// 'entered'; followed: the human's id(s); featured: ids of featured players.
export function simulationRule(t, ev, {rule, followed = [], featured = new Set()}) {
  if (rule === 'quick') return () => false;
  if (rule === 'full') return () => true;
  if (rule === 'skipped') return ev.kind === 'local' ? () => false : () => t.phase === 'cut';
  if (rule !== 'entered') throw Error('Unknown simulation rule: ' + rule);
  const own = new Set(followed);
  return m => own.has(m.a) || own.has(m.b) || t.phase === 'cut'
    || (t.phase === 'swiss' && (t.swiss.phase === 'day2' || featured.has(m.a) || featured.has(m.b)));
}

// Plays a match with real battles. battle(options) plays one game (a battle
// pool's battle, or showdownBattle on this thread). side(id) gives the
// player's {id, name, team, battlerProfile}. Players swap sides each game:
// `a` is p1 in games 1 and 3. onGame gets each game's record with its log.
export async function simulateMatch(m, {battle, side, formatId = DEVELOPMENT_FORMAT, sheetMode = 'open', onGame, timeoutMs = 60000}) {
  const A = side(m.a), B = side(m.b);
  const result = await playMatch({a: m.a, b: m.b, bestOf: m.bestOf, seed: m.seed, playGame: async ({game, seed}) => {
    const [p1, p2] = game % 2 ? [B, A] : [A, B];
    const r = await battle({a: p1, b: p2, seed, formatId, sheetMode, timeoutMs,
      agents: {[A.id]: PRIMARY_DOUBLES_POLICY, [B.id]: PRIMARY_DOUBLES_POLICY}, tuningByPlayer: {[A.id]: 'standard', [B.id]: 'standard'}});
    if (r.winner !== null && r.winner !== m.a && r.winner !== m.b) throw Error(`Game winner ${r.winner} is not in match ${m.id}`);
    onGame?.({match: m.id, game, seed, p1: p1.id, p2: p2.id, winner: r.winner, turns: r.turns, forfeit: !!r.forfeit, log: r.log, ...(r.choices ? {choices: r.choices} : {})});
    return r.winner;
  }});
  return {...result, full: true};
}

// Plays events for a season with the world's players.
// - teams(formatId): a regulation's AI team pool (loadCircuitTeams in
//   teams.mjs) and ratings(formatId) its species ratings (default:
//   loadTeamRatings), both loaded when an event of that regulation needs them;
//   a list of teams or one set of ratings serves every regulation. battle:
//   plays one game (see simulateMatch). Not needed for fidelity 'quick'.
// - fidelity: 'quick', 'hybrid' (default) or 'full'. followed: the human's
//   id(s); in hybrid, the events they are in use the 'entered' rule, and they
//   never drop out of a Swiss on their own.
// - onGame(record): every fully simulated game, with the event id, the wave
//   and index of its match and both players' team titles.
// - ownTeam(ev, id): a player's own team for the event ({title, text}), or
//   null to pick a pool team (the human's registered team, say).
// - forecast (default true): edits scout the event's meta board read
//   (Evolving meta.3) instead of the event's own field.
// - editTeams (default true): a player who plays a fully simulated match
//   brings their pool team edited for the field they expect, read through
//   their Team Building (team-edits.mjs); teamOf(ev, id) stays the pool pick
//   and editOf(ev, id) gives the edit if the player has played. builder: a
//   team builder to use, or builder(formatId) (default: createTeamBuilder for
//   each event's regulation).
// - battleOf(m, ev): the battle function for one match, or null for `battle`
//   (the human's manual matches are played on this thread).
// playEvent(ev) returns the finished tournament; stats counts what was
// simulated, and errors lists matches whose battles failed and were
// quick-resolved instead. To play an event a wave at a time (the human's
// event, with saves in between), use tournament(ev) and eventPlan(ev, t).
export function circuitEngine({world, config, teams, battle, fidelity = 'hybrid', followed = [], onGame, ratings, ownTeam, battleOf,
  editTeams = true, builder, forecast = true}) {
  if (!FIDELITIES.includes(fidelity)) throw Error('Unknown fidelity: ' + fidelity);
  const strength = playerStrengths(world, config), edges = teamEdges(world, config);
  // Quick resolve's strengths for each regulation (its team scale, resultWeights).
  const strengths = new Map(), strengthFor = reg => {
    if (!strengths.has(reg)) strengths.set(reg, playerStrengths(world, config, reg));
    return strengths.get(reg);
  };
  const byId = new Map(world.players.map(p => [p.id, p]));
  const pickers = new Map();
  const of = (source, formatId) => (typeof source === 'function' ? source(formatId) : source);
  const pickerOf = ev => pickerFor(eventFormatId(ev));
  const pickerFor = formatId => {
    if (!pickers.has(formatId)) pickers.set(formatId, teamPicker(of(teams, formatId), {ratings: of(ratings ?? loadTeamRatings, formatId), pasteWeight: config.teamPool?.pasteWeight ?? 1, eventWeight: config.teamPool?.eventWeight ?? 1}));
    return pickers.get(formatId);
  };
  const share = config.simulation?.featuredShare ?? 0;
  const stats = {events: 0, quickMatches: 0, fullMatches: 0, games: 0, edits: 0, editMs: 0, errors: []};

  // Copying (Evolving meta.2): with the boards the event read when it opened
  // (ev.meta), a player's pick leans towards teams whose builds are hot on
  // their region's board blended with the global one, by tier.
  const copy = config.meta?.copy;
  const buildKeys = new Map(), heats = new Map();
  const keysOf = (formatId, t) => {
    let m = buildKeys.get(formatId);
    if (!m) buildKeys.set(formatId, m = new Map());
    let k = m.get(t);
    if (!k) m.set(t, k = t.sets.map(x => buildKey(x, formatId)));
    return k;
  };
  const leanOf = (ev, id) => {
    const p = byId.get(id), tier = copy?.tiers?.[p?.tier] ?? 0;
    if (!ev.meta || !copy?.strength || !tier || p.human) return null;
    const code = config.regions[p.residence] ? p.residence : null;
    const local = (code && ev.meta.hot[code]) || {}, global = ev.meta.hot[GLOBAL] || {}, g = copy.globalBlend;
    const key = ev.id + '|' + code;
    let heat = heats.get(key);
    if (!heat) {
      heats.set(key, heat = new Map());
      if (heats.size > 256) heats.delete(heats.keys().next().value);
    }
    const formatId = eventFormatId(ev), beta = copy.strength * tier;
    return {window: copy.window, weight: t => {
      let h = heat.get(t);
      if (h === undefined) {
        h = 0;
        for (const k of keysOf(formatId, t)) h += (1 - g) * (local[k] || 0) + g * (global[k] || 0);
        heat.set(t, h);
      }
      return Math.exp(beta * h);
    }};
  };
  // Forecasting (Evolving meta.3): the board a player scouts for their edit,
  // their region's blended with the global one as for copying, as the sets
  // of its builds (from the pool) and their shares.
  const setsByKey = new Map(), scouts = new Map();
  const setOf = (formatId, key) => {
    let m = setsByKey.get(formatId);
    if (!m) {
      setsByKey.set(formatId, m = new Map());
      for (const t of pickerFor(formatId).teams) for (const x of t.sets) { const k = buildKey(x, formatId); if (!m.has(k)) m.set(k, x); }
    }
    return m.get(key) ?? null;
  };
  // A region's board as the event read it, blended with the global one.
  const boardOf = (ev, code) => {
    const top = ev.meta?.top;
    if (!top) return null;
    const key = ev.id + '|' + code;
    if (scouts.has(key)) return scouts.get(key);
    const g = copy?.globalBlend ?? 0, w = new Map(), formatId = eventFormatId(ev);
    for (const [k, share] of (code && top[code]) || []) w.set(k, (w.get(k) || 0) + (1 - g) * share);
    for (const [k, share] of top[GLOBAL] || []) w.set(k, (w.get(k) || 0) + g * share);
    const sets = [], weights = [];
    for (const [k, x] of [...w].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
      const set = setOf(formatId, k);
      if (set) { sets.push(set); weights.push(x); }
    }
    const board = {sets, weights};
    scouts.set(key, board);
    if (scouts.size > 256) scouts.delete(scouts.keys().next().value);
    return board;
  };
  const regionOf = p => (p && config.regions[p.residence] ? p.residence : null);
  const scoutBoard = (ev, p) => (forecast ? boardOf(ev, regionOf(p)) : null);
  const poolPick = (ev, id) => {
    const pick = pickerOf(ev);
    return pick(pickTeamQuality(edges, ev, id, config, pick.ratingSd), teamTieBreak(ev, id), leanOf(ev, id));
  };
  const teamOf = (ev, id) => ownTeam?.(ev, id) || poolPick(ev, id);
  // Edits, per event: the pool teams its players bring (what a good reader
  // of the meta expects) and each edited player's team. Each regulation has
  // its own editor: its pool, duel library and ratings.
  const editors = new Map(), builders = new Map();
  const builderFor = formatId => {
    if (!builders.has(formatId)) builders.set(formatId, of(builder, formatId) ?? createTeamBuilder({formatId, ratings: of(ratings ?? loadTeamRatings, formatId)}));
    return builders.get(formatId);
  };
  const editorOf = ev => {
    const formatId = eventFormatId(ev);
    if (!editors.has(formatId)) editors.set(formatId, teamEditor({poolTeams: pickerOf(ev).teams, builder: builderFor(formatId)}));
    return editors.get(formatId);
  };

  // Meta fit (Evolving meta.4): in quick resolve a player's strength in an
  // event gains how much better their team's matchups (the builder's
  // two-answers Elo) are against the field the boards forecast than against
  // the pool at large, times `shrink`. The pool field is `teams` random pool
  // teams per regulation. The forecast field is the same teams with some
  // Pokémon swapped for board builds: each slot becomes a build of the
  // event's entrants' boards (each region's blended with the global one, by
  // how many entrants live there) with a sixth of its share, as shares are
  // per team. Sharing the pool teams keeps the two fields' draws from
  // drowning the difference. Both are seeded, so the fit depends only on
  // the event, its read and the teams.
  const fitCfg = config.meta?.fit;
  const fitBase = new Map(), fits = new Map();
  const poolField = formatId => {
    let b = fitBase.get(formatId);
    if (!b) {
      const pool = pickerFor(formatId).teams, r = rng(hash(formatId, 'fit-pool'));
      const teams = Array.from({length: fitCfg.teams}, () => pool[Math.floor(r() * pool.length)].sets);
      fitBase.set(formatId, b = {teams, field: builderFor(formatId).field(teams), scores: new WeakMap()});
    }
    return b;
  };
  const forecastField = (ev, base) => {
    const counts = new Map();
    for (const id of ev.players) { const code = regionOf(byId.get(id)); counts.set(code, (counts.get(code) || 0) + 1); }
    const w = new Map();
    for (const [code, n] of [...counts].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
      const board = boardOf(ev, code);
      board?.sets.forEach((x, i) => w.set(x, (w.get(x) || 0) + board.weights[i] / 6 * n / ev.players.length));
    }
    const sets = [...w.keys()], cum = [];
    let total = 0;
    for (const x of sets) cum.push(total += w.get(x));
    const r = rng(hash(ev.seed, 'fit'));
    const teams = base.teams.map(team => {
      const out = [...team];
      for (let i = 0; i < out.length; i++) {
        const u = r();
        if (u >= total) continue;
        const set = sets[cum.findIndex(c => u < c)];
        if (!out.some((x, j) => j !== i && x.species === set.species)) out[i] = set;
      }
      return out;
    });
    return builderFor(eventFormatId(ev)).field(teams);
  };
  // Each player's fit (Elo) in event ev, or null without a read.
  const metaFit = ev => {
    if (!fitCfg?.shrink || !ev.meta?.top || fidelity === 'quick') return null;
    if (fits.has(ev.id)) return fits.get(ev.id);
    const formatId = eventFormatId(ev), b = builderFor(formatId), base = poolField(formatId), field = forecastField(ev, base), out = new Map();
    for (const id of ev.players) {
      const sets = teamOf(ev, id)?.sets;
      if (!sets?.length) continue;
      let k = base.scores.get(sets);
      if (k === undefined) base.scores.set(sets, k = b.score(sets, base.field).matchup);
      out.set(id, fitCfg.shrink * (b.score(sets, field).matchup - k));
    }
    fits.set(ev.id, out);
    if (fits.size > 64) fits.delete(fits.keys().next().value);
    return out;
  };
  const events = new Map();
  const eventEdits = ev => {
    let e = events.get(ev.id);
    if (!e) {
      e = {field: null, teams: new Map()};
      events.set(ev.id, e);
      // Older events' edits are dropped once enough events have come after.
      if (events.size > 64) events.delete(events.keys().next().value);
    }
    return e;
  };
  const editOf = (ev, id) => events.get(ev.id)?.teams.get(id) ?? null;
  const edits = id => editTeams && !byId.get(id)?.human && !!byId.get(id)?.building?.teamBuilding;
  const fieldOf = ev => ev.players.filter(x => !byId.get(x)?.human).map(x => poolPick(ev, x));
  const editedPick = (ev, id, field) => editorOf(ev)(ev, id, poolPick(ev, id), byId.get(id).building.teamBuilding, field, scoutBoard(ev, byId.get(id)));
  // The team player id brings to a one-off event (the open ladder's games),
  // picked and edited as at a tournament. Nothing is kept: editOf's cache and
  // the stats are the season's.
  const bringTeam = (ev, id) => (edits(id) ? editedPick(ev, id, fieldOf(ev)) : poolPick(ev, id));
  const playTeam = (ev, id) => {
    const own = ownTeam?.(ev, id);
    if (own) return own;
    if (!edits(id)) return poolPick(ev, id);
    const e = eventEdits(ev);
    let t = e.teams.get(id);
    if (!t) {
      const t0 = performance.now();
      e.field ??= fieldOf(ev);
      t = editedPick(ev, id, e.field);
      e.teams.set(id, t);
      stats.edits++;
      stats.editMs += performance.now() - t0;
    }
    return t;
  };
  const tournament = ev => createTournament({id: ev.id, seed: ev.seed, players: ev.players.map(id => ({id})), format: ev.format,
    keep: followed.filter(id => ev.players.includes(id))});

  // How to play event ev's tournament t: quick resolve, which matches are
  // fully simulated (full(m), asked when the match is handed out) and how
  // (play(m, {wave, index}), which falls back to quick resolve if the battle
  // fails).
  function eventPlan(ev, t) {
    const resolve = eventResolver(strengthFor(eventRegulation(ev)), ev, config, metaFit(ev));
    const entered = followed.some(id => ev.players.includes(id));
    const rule = fidelity === 'hybrid' ? (entered ? 'entered' : 'skipped') : fidelity;
    let featured = new Set();
    if (rule === 'entered') {
      const n = Math.round(share * ev.players.length);
      featured = new Set([...ev.players].sort((x, y) => strength.get(y) - strength.get(x) || (x < y ? -1 : 1)).slice(0, n));
    }
    const full = simulationRule(t, ev, {rule, followed, featured});
    const chosen = new Map();
    const team = id => chosen.get(id) || chosen.set(id, playTeam(ev, id)).get(id);
    const side = id => {
      const p = byId.get(id);
      return {id, name: displayName(p), team: team(id).text, battlerProfile: battlerProfile(p)};
    };
    const play = async (m, at) => {
      stats.fullMatches++;
      try {
        return await simulateMatch(m, {battle: battleOf?.(m, ev) || battle, side, formatId: eventFormatId(ev), sheetMode: ev.format.sheets,
          onGame: g => { stats.games++; onGame?.({event: ev.id, ...at, ...g, teams: {[m.a]: team(m.a).title, [m.b]: team(m.b).title}}); }});
      } catch (e) {
        stats.errors.push({event: ev.id, match: m.id, error: String(e.message || e).slice(0, 500)});
        return resolve(m);
      }
    };
    const quick = m => { stats.quickMatches++; return resolve(m); };
    return {resolve: quick, full, play, team, featured};
  }

  async function playEvent(ev) {
    const t = tournament(ev);
    await playTournament(t, eventPlan(ev, t));
    stats.events++;
    return t;
  }
  // The meta board (meta-board.mjs): a new season's meta, and an event's
  // contribution from the teams its players brought. ownSets(id) gives the
  // sets of a player's own team (the human's), else their pool pick is used
  // with any edit. Null without teams (fidelity 'quick').
  const newMeta = (formatId, week = 0) => (fidelity === 'quick' ? null
    : createMeta(pickerFor(formatId).teams, Object.keys(config.regions), formatId, week));
  const metaContribution = (ev, t, ownSets = () => null) => (fidelity === 'quick' ? null : eventContribution(t, ev, id => {
    const own = ownSets(id);
    if (own) return own;
    if (ownTeam?.(ev, id)) return null;
    return editOf(ev, id)?.sets ?? poolPick(ev, id).sets;
  }, eventFormatId(ev)));
  return {playEvent, tournament, eventPlan, stats, strength, teamOf, editOf, bringTeam, newMeta, metaContribution, metaFit};
}

// Plays a whole season with playEvent(ev) -> Promise of the finished
// tournament, keeping up to `concurrency` events in flight so the battle
// workers stay busy. Events open in calendar order and close as they finish;
// the season comes out the same as playing them one at a time.
// onClose(ev, t) runs after each event closes (to write its replays, say).
// meta(formatId, week): a regulation's fresh meta boards (engine.newMeta),
// for the season's start and each regulation change, and contribution(ev, t)
// each event's part of them (engine.metaContribution).
export async function playSeason(world, config, {seed, playEvent, concurrency = 8, onClose, meta, contribution}) {
  if (!(Number.isInteger(concurrency) && concurrency >= 1)) throw Error('concurrency must be a whole number of at least 1');
  const season = createSeason(world, config, {seed});
  const m = meta?.(eventFormatId(season.calendar[0]));
  if (m) season.meta = m;
  const running = new Map();
  for (;;) {
    while (running.size < concurrency) {
      const ev = openEvent(season, world, config, {ahead: true, restart: meta});
      if (!ev) break;
      running.set(ev.id, Promise.resolve(playEvent(ev)).then(t => ({ev, t})));
    }
    if (!running.size) break;
    const {ev, t} = await Promise.race(running.values());
    running.delete(ev.id);
    closeEvent(season, config, t, {contribution: season.meta ? contribution?.(ev, t) : null, restart: meta});
    await onClose?.(ev, t);
  }
  if (openEvent(season, world, config, {restart: meta}) !== null || !season.complete) throw Error('Season did not finish');
  return season;
}
