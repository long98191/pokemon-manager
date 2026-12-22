// Turn playback for the person's battle screen: once both sides have locked
// in their moves, the turn's log lines play out one step at a time, with the
// board (HP, status, stat stages, who is on the field, field conditions)
// updated as each line lands. Served to the browser as /turn-playback.js, so
// it has no imports.
//
// startState(view) reads the board from the view the moves were chosen on;
// playbackSteps(state, lines) applies the new lines and groups them into
// steps, each with the board after it, what changed (for the animations),
// how many lines it reveals and how long to pause after it.

// Pause after a step, in ms at normal speed, by the tag of its last line.
export const PLAYBACK_PACE = {move: 650, damage: 750, faint: 750, switch: 700, effect: 500, other: 400, end: 900};

// Lines shown together with the next line (the effectiveness text lands with
// the damage it describes).
const WITH_NEXT = new Set(['-crit', '-supereffective', '-resisted', '-hitcount']);
// Lines that add commentary or change the board without a pace of their own
// (anything else shows nothing, so it does not pause).
const EFFECT = new Set(['-status', '-curestatus', '-boost', '-unboost', '-setboost', '-clearboost', '-clearallboost', '-clearnegativeboost',
  '-clearpositiveboost', '-invertboost', '-mega', 'detailschange', '-formechange', '-ability', '-item', '-enditem', '-weather', '-fieldstart',
  '-fieldend', '-sidestart', '-sideend', '-start', '-end', '-activate', '-immune', '-miss', '-fail', 'cant', '-transform', 'swap', '-crit',
  '-terastallize', 'start']);
const WEATHER = {RainDance: 'Rain', SunnyDay: 'Sun', Sandstorm: 'Sandstorm', Snow: 'Snow', Snowscape: 'Snow', Hail: 'Hail', DesolateLand: 'Harsh sunlight',
  PrimordialSea: 'Heavy rain', DeltaStream: 'Strong winds'};

const nameOf = ident => String(ident || '').split(': ').slice(1).join(': ');
const sideOf = ident => String(ident || '').slice(0, 2);
const slotOf = ident => (String(ident || '')[2] === 'b' ? 1 : 0);
const effect = x => String(x || '').replace(/^(move|ability|item): /, '');
const speciesOf = details => String(details || '').split(',')[0];

// A Showdown condition ("126/211", "57/100 par", "0 fnt").
export function readCondition(value) {
  const [fraction, status] = String(value || '').split(' ');
  const m = /^(\d+)(?:\/(\d+)[gyr]?)?$/.exec(fraction || '');
  if (!m) return null;
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : null;
  const fainted = status === 'fnt' || a === 0;
  return {hp: fainted ? 0 : b ? Math.max(1, Math.min(100, Math.round(a / b * 100))) : null, current: a, max: b,
    status: fainted ? null : status || null, fainted};
}

const monState = (p, side) => ({side, name: p.name ?? null, species: p.species, hp: p.fainted ? 0 : p.hp ?? null,
  current: p.current ?? null, max: p.max ?? null, status: p.status && p.status !== 'fnt' ? p.status : null, fainted: !!p.fainted,
  boosts: {...(p.boosts || {})}, volatiles: Object.keys(p.volatiles || {}), mega: !!p.mega, seen: p.seen ?? p.hp != null});

// The board of a decision view: every known Pokémon by side and name, who
// is in each slot and the field conditions by name.
export function startState(view) {
  const own = view.perspective || 'p1', opp = own === 'p1' ? 'p2' : 'p1';
  const mons = {}, board = {p1: [null, null], p2: [null, null]};
  const add = (p, side) => {
    if (!p) return null;
    const key = side + '|' + (p.name ?? '#' + p.species);
    mons[key] ??= monState(p, side);
    return key;
  };
  for (const p of view.own || []) add(p, own);
  for (const p of view.opponent?.pokemon || []) add(p, opp);
  // At team preview nobody is on the field yet (the request marks the first
  // two as active).
  if (view.phase !== 'preview') {
    board[own] = [0, 1].map(i => add(view.activeOwn?.[i], own));
    board[opp] = [0, 1].map(i => add(view.activeOpp?.[i], opp));
  }
  const t = view.timers || {};
  const names = list => (list || []).map(c => c.name);
  return {perspective: own, mons, board,
    field: {weather: t.weather?.name || null, terrain: t.terrain?.name || null, field: names(t.field), sides: {p1: names(t.sides?.p1), p2: names(t.sides?.p2)}}};
}

const clone = s => ({...s, mons: Object.fromEntries(Object.entries(s.mons).map(([k, m]) => [k, {...m, boosts: {...m.boosts}, volatiles: [...m.volatiles]}])),
  board: {p1: [...s.board.p1], p2: [...s.board.p2]},
  field: {...s.field, field: [...s.field.field], sides: {p1: [...s.field.sides.p1], p2: [...s.field.sides.p2]}}});

// Applies one log line. Returns what changed: {[mon key]: {hpFrom, hit,
// heal, enter, faint, status, boost, form}} and new field condition names.
function apply(s, line) {
  const [, tag, a, b, c, ...rest] = line.split('|');
  const anim = {}, field = [];
  const mark = (key, flags) => { if (key) anim[key] = {...anim[key], ...flags}; };
  const keyAt = ident => s.board[sideOf(ident)]?.[slotOf(ident)] ?? null;
  const at = ident => s.mons[keyAt(ident)] || null;
  const setHp = (ident, value) => {
    const key = keyAt(ident), m = s.mons[key], cond = readCondition(value);
    if (!m || !cond) return;
    const from = m.hp, curFrom = m.current;
    // A 100-scale health string for a Pokémon whose real HP is known keeps
    // the percentage only (the spectator log at the end of a game).
    const exact = cond.max != null && (m.max == null || cond.max === m.max || cond.max !== 100);
    // The bar reaches zero here; the faint line that follows fades the card.
    m.hp = cond.hp ?? m.hp;
    m.current = exact ? cond.current : null;
    if (exact && cond.max) m.max = cond.max;
    if (cond.status) m.status = cond.status;
    if (from !== m.hp) mark(key, {hpFrom: from ?? 100, curFrom: m.current != null ? curFrom : null, [m.hp < (from ?? 100) ? 'hit' : 'heal']: true});
  };
  switch (tag) {
    case 'switch': case 'drag': case 'replace': {
      const side = sideOf(a), slot = slotOf(a), name = nameOf(a), key = side + '|' + name, cond = readCondition(c);
      const old = s.mons[s.board[side]?.[slot]];
      if (!s.board[side]) break;
      if (old && tag !== 'replace') { old.boosts = {}; old.volatiles = []; }
      // A Pokémon not yet named on the opponent's roster: its preview entry.
      if (!s.mons[key]) {
        const preview = Object.keys(s.mons).find(k => k.startsWith(side + '|#') && s.mons[k].species === speciesOf(b));
        s.mons[key] = preview ? s.mons[preview] : {side, name, species: speciesOf(b), hp: null, current: null, max: null, status: null,
          fainted: false, boosts: {}, volatiles: [], mega: false, seen: false};
        if (preview) delete s.mons[preview];
      }
      const m = s.mons[key];
      Object.assign(m, {name, species: speciesOf(b), seen: true, fainted: false, boosts: tag === 'replace' && old ? {...old.boosts} : {},
        volatiles: tag === 'replace' && old ? [...old.volatiles] : []});
      if (cond) {
        const exact = cond.max != null && (m.max == null || cond.max === m.max || cond.max !== 100);
        Object.assign(m, {hp: cond.hp, current: exact ? cond.current : null, status: cond.status, fainted: cond.fainted});
        if (exact && cond.max) m.max = cond.max;
      }
      if (/-Mega/.test(m.species)) m.mega = true;
      s.board[side][slot] = key;
      mark(key, {enter: true});
      break;
    }
    case 'swap': {
      const side = sideOf(a), slot = slotOf(a), to = Number(b);
      if (s.board[side] && (to === 0 || to === 1)) [s.board[side][slot], s.board[side][to]] = [s.board[side][to], s.board[side][slot]];
      break;
    }
    case '-damage': case '-heal': setHp(a, b); break;
    case '-sethp': setHp(a, b); if (/^p[12][ab]: /.test(c || '')) setHp(c, rest[0]); break;
    case 'faint': { const key = keyAt(a), m = s.mons[key]; if (m) { m.fainted = true; m.hp = 0; m.status = null; mark(key, {faint: true}); } break; }
    case '-status': { const m = at(a); if (m) { m.status = b; mark(keyAt(a), {status: true}); } break; }
    case '-curestatus': { const m = at(a); if (m) m.status = null; break; }
    case '-boost': case '-unboost': {
      const m = at(a);
      if (m) { m.boosts[b] = Math.max(-6, Math.min(6, (m.boosts[b] || 0) + (tag === '-boost' ? 1 : -1) * Number(c || 0))); mark(keyAt(a), {boost: true}); }
      break;
    }
    case '-setboost': { const m = at(a); if (m) { m.boosts[b] = Number(c); mark(keyAt(a), {boost: true}); } break; }
    case '-clearboost': { const m = at(a); if (m) m.boosts = {}; break; }
    case '-clearallboost': for (const side of ['p1', 'p2']) for (const k of s.board[side]) if (s.mons[k]) s.mons[k].boosts = {}; break;
    case '-clearnegativeboost': case '-clearpositiveboost': {
      const m = at(a);
      if (m) for (const [k, v] of Object.entries(m.boosts)) if (tag === '-clearnegativeboost' ? v < 0 : v > 0) delete m.boosts[k];
      break;
    }
    case '-invertboost': { const m = at(a); if (m) for (const k of Object.keys(m.boosts)) m.boosts[k] = -m.boosts[k]; break; }
    case 'detailschange': case '-formechange': { const m = at(a); if (m) { m.species = speciesOf(b); if (/-Mega/.test(m.species)) m.mega = true; mark(keyAt(a), {form: true}); } break; }
    case '-mega': { const m = at(a); if (m) { m.mega = true; mark(keyAt(a), {form: true}); } break; }
    case '-start': { const m = at(a), v = effect(b); if (m && v !== 'typechange' && !m.volatiles.includes(v)) m.volatiles.push(v); break; }
    case '-end': { const m = at(a), v = effect(b); if (m) m.volatiles = m.volatiles.filter(x => x !== v); break; }
    case '-weather':
      if (b === '[upkeep]') break;
      s.field.weather = a === 'none' ? null : WEATHER[a] || a;
      if (s.field.weather) field.push(s.field.weather);
      break;
    case '-fieldstart': {
      const v = effect(a);
      if (/Terrain$/.test(v)) s.field.terrain = v; else if (!s.field.field.includes(v)) s.field.field.push(v);
      field.push(v);
      break;
    }
    case '-fieldend': {
      const v = effect(a);
      if (s.field.terrain === v) s.field.terrain = null; else s.field.field = s.field.field.filter(x => x !== v);
      break;
    }
    case '-sidestart': { const side = sideOf(a), v = effect(b); if (s.field.sides[side] && !s.field.sides[side].includes(v)) s.field.sides[side].push(v); field.push(v); break; }
    case '-sideend': { const side = sideOf(a), v = effect(b); if (s.field.sides[side]) s.field.sides[side] = s.field.sides[side].filter(x => x !== v); break; }
  }
  return {anim, field};
}

function pace(line) {
  const tag = String(line).startsWith('|') ? String(line).split('|')[1] : 'message';
  if (WITH_NEXT.has(tag)) return 0;
  if (tag === 'move') return PLAYBACK_PACE.move;
  if (tag === '-damage' || tag === '-heal' || tag === '-sethp') return PLAYBACK_PACE.damage;
  if (tag === 'faint') return PLAYBACK_PACE.faint;
  if (tag === 'switch' || tag === 'drag' || tag === 'replace') return PLAYBACK_PACE.switch;
  if (tag === 'win' || tag === 'tie') return PLAYBACK_PACE.end;
  if (EFFECT.has(tag)) return PLAYBACK_PACE.effect;
  return tag === 'message' || tag === '-message' ? PLAYBACK_PACE.other : 0;
}

// Direct damage (no [from]) lands together on every target of a spread move.
const directDamage = line => line.startsWith('|-damage|') && !line.includes('[from]');

// steps: [{lines (how many of the new lines are shown), state, anim, field,
// delay}]. Lines that pause nothing join the next step; the last step's
// state is the board after every line.
export function playbackSteps(start, lines) {
  const steps = [];
  let s = clone(start), anim = {}, field = [], delay = 0;
  lines.forEach((line, i) => {
    const change = apply(s, line);
    // A Pokémon hit twice in one step animates from where the step began.
    for (const [k, f] of Object.entries(change.anim)) anim[k] = {...anim[k], ...f, ...(anim[k]?.hpFrom != null ? {hpFrom: anim[k].hpFrom, curFrom: anim[k].curFrom} : {})};
    field.push(...change.field);
    delay = Math.max(delay, pace(line));
    const together = directDamage(line) && directDamage(lines[i + 1] || '');
    if (delay && !together) {
      steps.push({lines: i + 1, state: s, anim, field, delay});
      s = clone(s); anim = {}; field = []; delay = 0;
    }
  });
  if (!steps.length || steps.at(-1).lines < lines.length) steps.push({lines: lines.length, state: s, anim, field, delay: 0});
  return steps;
}

// The lines a decision view adds to the one before it in the same game, or
// null when it does not continue that log.
export function newLines(before, after) {
  if (!before?.length || !after || after.length <= before.length) return null;
  for (let i = before.length - 1; i >= Math.max(0, before.length - 5); i--) if (after[i] !== before[i]) return null;
  return after.slice(before.length);
}

// The last turn of a finished game's log: the lines after its last |turn|
// line, when that is the turn the person last chose moves on.
export function lastTurnLines(log, turn) {
  const i = (log || []).lastIndexOf('|turn|' + turn);
  return i >= 0 && !(log || []).slice(i + 1).some(l => l.startsWith('|turn|')) ? log.slice(i + 1) : null;
}
