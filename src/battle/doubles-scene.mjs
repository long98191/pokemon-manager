// What the battle screen shows beyond the decision view: field and side
// conditions with the turns they have left, the manual player's move slots
// (PP, type, category) and, for replays, the board at the start of every turn.
//
//   const timers = createFieldTimers();
//   for (const line of log) timers.ingest(line);
//   timers.view(itemOf)    // {turn, weather, terrain, field: [...], sides: {p1: [...], p2: [...]}}
//
//   manualDetails(req, view, dex)   // {moveSlots, ownDetails, moveTypes, timers}, for a person's decision
//   replayFrames(log, dex)          // [{turn, from, sides, timers}], one per turn
//
// Turns left come from the public log alone. A condition started during turn
// T's moves counts turn T as its first; one started before turn 1 or after
// T's end-of-turn effects (|upkeep|, a replacement's ability, say) counts
// turn T + 1. The count includes the turn being chosen. Weather, terrain and
// screens last 8 turns instead of 5 when their setter holds the extending
// item: when the setter's item is unknown, maxLeft gives the longer count.
import {DoublesObservation} from './doubles-observation.mjs';

const clean = x => String(x || '').replace(/^(move|ability|item): /, '');
const sideOf = x => String(x || '').slice(0, 2);

export const WEATHER_NAMES = Object.freeze({RainDance: 'Rain', SunnyDay: 'Sun', Sandstorm: 'Sandstorm', Snow: 'Snow',
  Snowscape: 'Snow', Hail: 'Hail', DesolateLand: 'Harsh sunlight', PrimordialSea: 'Heavy rain', DeltaStream: 'Strong winds'});
// Primal weathers last while their user stays in.
const ENDLESS_WEATHER = new Set(['DesolateLand', 'PrimordialSea', 'DeltaStream']);
const WEATHER_ROCKS = {RainDance: 'Damp Rock', SunnyDay: 'Heat Rock', Sandstorm: 'Smooth Rock', Snow: 'Icy Rock', Snowscape: 'Icy Rock', Hail: 'Icy Rock'};
// Base durations of timed field and side conditions; anything else (hazards)
// stays until removed.
const FIELD_TURNS = {'Trick Room': 5, Gravity: 5, 'Magic Room': 5, 'Wonder Room': 5, 'Mud Sport': 5, 'Water Sport': 5, 'Fairy Lock': 2};
const SIDE_TURNS = {Tailwind: 4, Reflect: 5, 'Light Screen': 5, 'Aurora Veil': 5, Safeguard: 5, Mist: 5, 'Lucky Chant': 5};
const SCREENS = new Set(['Reflect', 'Light Screen', 'Aurora Veil']);
const isTerrain = name => /Terrain$/.test(name);

export function createFieldTimers() {
  let turn = 0, upkeep = false, mover = null;
  let weather = null, terrain = null;
  const field = new Map(), sides = {p1: new Map(), p2: new Map()};
  // The turn a condition starting now counts as its first.
  const first = () => (turn === 0 || upkeep ? turn + 1 : turn);
  const start = (name, setter, extendedBy = null, base = 5) => ({name, start: first(), base, setter, extendedBy});
  const setterOf = tags => {
    const of = tags.find(t => t?.startsWith('[of] '));
    return of ? of.slice(5).trim() : mover;
  };
  return {
    ingest(line) {
      if (!line?.startsWith('|')) return;
      const [, tag, a, b, ...rest] = line.split('|');
      const tags = [b, ...rest];
      switch (tag) {
        case 'turn': turn = Number(a) || turn; upkeep = false; mover = null; return;
        case 'upkeep': upkeep = true; return;
        case 'move': mover = a; return;
        case '-weather': {
          if (!a || a === 'none') { weather = null; return; }
          if (tags.includes('[upkeep]')) return;
          weather = {...start(a, setterOf(tags), WEATHER_ROCKS[a] || null), id: a, endless: ENDLESS_WEATHER.has(a)};
          return;
        }
        case '-fieldstart': {
          const name = clean(a);
          if (isTerrain(name)) terrain = start(name, setterOf(tags), 'Terrain Extender');
          else field.set(name, start(name, setterOf(tags), null, FIELD_TURNS[name] ?? null));
          return;
        }
        case '-fieldend': {
          const name = clean(a);
          if (terrain?.name === name) terrain = null;
          field.delete(name);
          return;
        }
        case '-sidestart': {
          const s = sides[sideOf(a)], name = clean(b);
          if (!s) return;
          const old = s.get(name);
          if (old) { old.layers++; return; }
          s.set(name, {...start(name, mover, SCREENS.has(name) ? 'Light Clay' : null, SIDE_TURNS[name] ?? null), layers: 1});
          return;
        }
        case '-sideend': sides[sideOf(a)]?.delete(clean(b)); return;
        case '-swapsideconditions': [sides.p1, sides.p2] = [sides.p2, sides.p1]; return;
        default:
      }
    },
    // itemOf(ident) -> the setter's item name, '' for none, or null when not
    // known. ident is the protocol's "p1a: Name".
    view(itemOf = () => null) {
      const timed = c => {
        if (!c) return null;
        const out = {name: c.name};
        if (c.layers > 1) out.layers = c.layers;
        if (c.base == null || c.endless) return out;
        const item = c.extendedBy && c.setter ? itemOf(c.setter) : '';
        const base = c.base, long = c.extendedBy ? 8 : base;
        const left = n => Math.max(1, c.start + n - turn);
        if (c.extendedBy && item === c.extendedBy) out.left = left(long);
        else out.left = left(base);
        if (c.extendedBy && item == null) out.maxLeft = left(long);
        return out;
      };
      return {turn,
        weather: weather && {id: weather.id, ...timed(weather), name: WEATHER_NAMES[weather.id] || weather.id},
        terrain: timed(terrain),
        field: [...field.values()].map(timed),
        sides: {p1: [...sides.p1.values()].map(timed), p2: [...sides.p2.values()].map(timed)}};
    },
  };
}

export function fieldTimers(lines, itemOf) {
  const t = createFieldTimers();
  for (const line of lines || []) t.ingest(line);
  return t.view(itemOf);
}

const moveInfo = (dex, id) => {
  const m = dex.moves.get(id);
  return m?.exists ? {name: m.name, type: m.type, category: m.category, basePower: m.basePower || 0} : {name: String(id), type: null, category: null, basePower: 0};
};

// For a person choosing in a doubles battle: each active slot's moves with PP
// and whether they can be picked, every own Pokémon's ability and moves, the
// types of the opponents' visible moves, and the field timers (own items are known; an opponent's item counts when revealed or on
// the team sheet).
export function manualDetails(req, view, dex) {
  const moveSlots = [0, 1].map(i => {
    const a = req?.active?.[i];
    if (!a || !view.activeOwn?.[i]) return null;
    return {canMega: !!a.canMegaEvo, trapped: !!a.trapped,
      moves: (a.moves || []).map((m, j) => ({index: j + 1, id: m.id, ...moveInfo(dex, m.id), name: m.move || moveInfo(dex, m.id).name,
        pp: m.pp ?? null, maxpp: m.maxpp ?? null, disabled: !!m.disabled, target: m.target}))};
  });
  const ownDetails = (view.own || []).map(p => ({ability: p.ability ? dex.abilities.get(p.ability)?.name || p.ability : null,
    moves: (p.moves || []).map(id => moveInfo(dex, id))}));
  // Types of the opponents' moves the person can see (team sheet or revealed).
  const moveTypes = {};
  for (const p of view.opponent?.pokemon || []) {
    for (const name of [...(p.sheet?.moveNames || []), ...(p.revealedMoves || [])]) moveTypes[name] ??= dex.moves.get(name)?.type || null;
  }
  const name = ident => String(ident).split(': ').slice(1).join(': ');
  const itemOf = ident => {
    const side = sideOf(ident), n = name(ident);
    if (side === view.perspective) {
      const p = (view.own || []).find(x => x.name === n);
      return p ? (p.itemName || '') : null;
    }
    const p = (view.opponent?.pokemon || []).find(x => x.name === n || x.species === n);
    return p?.revealedItem || p?.sheet?.itemName || null;
  };
  return {moveSlots, ownDetails, moveTypes, timers: fieldTimers(view.log, itemOf)};
}

// ---- Replays ----

const monView = (p, dex) => p && {species: p.species, name: p.name ?? null, types: p.types || [], hp: p.hp ?? null,
  status: p.status && p.status !== 'fnt' ? p.status : null, fainted: !!p.fainted, seen: !!p.seen, active: !!p.active,
  boosts: Object.fromEntries(Object.entries(p.boosts || {}).filter(([, v]) => v)), volatiles: Object.keys(p.volatiles || {}),
  item: p.revealedItem || null, itemRemoved: !!p.itemRemoved, ability: p.revealedAbility || null,
  moves: (p.revealedMoves || []).map(m => dex.moves.get(m)?.name || m), mega: !!p.mega};

// The board at the start of every turn of a spectator log (a replay): team
// preview, each |turn| line and the end. Each frame: {turn, from (index of
// its first log line), sides: {p1, p2: {mons, active: [roster index or
// null]}}, timers}. A side's roster is its team preview, in order; Pokémon
// show only what the log has revealed. moveTypes maps every move named in a
// frame to its type.
export function replayFrames(log, dex) {
  // Each observer tracks the other side's full roster.
  const watch = {p1: new DoublesObservation('p2', dex), p2: new DoublesObservation('p1', dex)};
  const timers = createFieldTimers();
  const frames = [], moveTypes = {};
  const items = new Map();
  const itemOf = ident => items.get(ident.slice(0, 2) + '|' + ident.split(': ').slice(1).join(': ')) ?? null;
  const side = s => {
    const o = watch[s];
    const mons = o.roster.map(p => monView(p, dex));
    for (const m of mons) for (const name of m.moves) moveTypes[name] ??= dex.moves.get(name)?.type || null;
    o.roster.forEach(p => { if (p.name && p.revealedItem) items.set(s + '|' + p.name, p.revealedItem); });
    return {mons, active: o.board[s].map(p => (p ? o.roster.indexOf(p) : null)).map(i => (i >= 0 ? i : null))};
  };
  const snap = (turn, from) => {
    const sides = {p1: side('p1'), p2: side('p2')};
    frames.push({turn, from, sides, timers: timers.view(itemOf)});
  };
  let started = false;
  (log || []).forEach((line, i) => {
    if (!started && /^\|(start|turn|switch)\|?/.test(line)) { snap(0, 0); started = true; }
    for (const o of Object.values(watch)) o.ingest(line);
    timers.ingest(line);
    if (line.startsWith('|turn|')) snap(Number(line.split('|')[2]), i);
  });
  if (!started) snap(0, 0);
  // The end of the game.
  const last = frames.at(-1);
  if (last && (log || []).length > last.from + 1) snap(last.turn, log.length);
  frames.at(-1).end = true;
  return {frames, moveTypes};
}
