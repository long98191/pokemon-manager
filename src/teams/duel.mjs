// Mon-vs-mon duels for the team builder (Team builder.1).
//
// duel(a, b) scores set a against set b from 0 to 1 (0.5 is even) with a short
// 1v1 fight: each turn both use their best damaging move by expected damage
// (the Damage Calc tab's numbers, src/calc/damage-calc.mjs, so moves, items,
// abilities, spreads and the regulation's own mechanics count), priority and
// speed decide who goes first, and the value is (HP a has left - HP b has
// left + 1) / 2 when one faints or after 6 turns. On top of the calculator:
//   - Intimidate lowers the opponent's Attack (Clear Body and the like, Clear
//     Amulet, Defiant and Competitive as in the game);
//   - a resist berry is used up by the first hit it softens, a Focus Sash
//     (and Sturdy) leaves a full-HP Pokémon at 1 HP once;
//   - Unburden doubles Speed once the item is gone (after the Pokémon's first
//     attack, as White Herb and Seeds go early in doubles), and Acrobatics
//     hits at full power without an item;
//   - a Mega stone holder plays as its Mega;
//   - Multiscale and Shadow Shield halve only a hit at full HP, and
//     Eruption, Water Spout and Dragon Energy weaken with the user's HP;
//   - Solar Beam and Solar Blade outside sun, Electro Shot outside rain,
//     Meteor Beam without Power Herb and recharge moves count half;
//   - recoil, draining moves, Life Orb, Mind Blown and the like, and Rough
//     Skin, Iron Barbs and Rocky Helmet on contact cost or heal the attacker
//     (Rock Head, Magic Guard, Long Reach, Protective Pads, Punching Glove and
//     Sheer Force as in the game);
//   - stat changes that always happen: a move's own (Draco Meteor, Close
//     Combat, Flame Charge) and its sure effect on the target (Icy Wind,
//     Snarl), with Contrary, Defiant, Competitive, Clear Body and the like,
//     Clear Amulet, Shield Dust, Covert Cloak, Sheer Force and White Herb; a
//     stage scales damage and Speed by the game's stage multipliers;
//   - a Pokémon that can knock the other out picks the move that does it at
//     the least cost to itself (a priority move first).
// It is a 1v1 picture of a doubles game: support (Fake Out, speed control,
// redirection, Protect, Wide Guard) and partners are not in it.
//
// On 11,000 engine games (the circuit's calibration and pool rating games),
// a team-vs-team summary of these duels (twoAnswers) predicted the winner on
// top of the species ratings, and in a test of 1,440 games teams edited
// towards a better duel score won more against the field they were edited for
// (Team builder.1 in CHANGELOG.md).
import {calculateMatchup, battleForm} from '../calc/damage-calc.mjs';
import {championsEngine} from './champions-engine.mjs';
import {DEVELOPMENT_FORMAT, getFormat} from './formats.mjs';

export const DUEL_REVISION = 'duel-1';
export const DUEL_TURNS = 6;
export const WEATHER_IDS = ['', 'Sun', 'Rain', 'Sand', 'Snow'];

const id = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const NOT_SCORED = new Set(['fakeout', 'firstimpression', 'explosion', 'selfdestruct', 'mistyexplosion', 'finalgambit', 'memento']);
const INTIMIDATE_IMMUNE = new Set(['clearbody', 'hypercutter', 'whitesmoke', 'fullmetalbody', 'innerfocus', 'oblivious', 'owntempo', 'scrappy', 'guarddog', 'mirrorarmor']);
const SETTERS = {drought: 'Sun', orichalcumpulse: 'Sun', drizzle: 'Rain', sandstream: 'Sand', snowwarning: 'Snow'};
const SELF_HALF = new Set(['mindblown', 'steelbeam', 'chloroblast']);
const FULL_HP_SHIELD = new Set(['multiscale', 'shadowshield']);
const HP_POWER = new Set(['eruption', 'waterspout', 'dragonenergy']);
const CONTACT_CHIP = {roughskin: 1 / 8, ironbarbs: 1 / 8};
const STAGES = ['atk', 'def', 'spa', 'spd', 'spe'];
const DROP_IMMUNE = new Set(['clearbody', 'whitesmoke', 'fullmetalbody', 'mirrorarmor']);
const stageMultiplier = v => (v >= 0 ? (2 + v) / 2 : 2 / (2 - v));
const clampStage = v => Math.max(-6, Math.min(6, v));
const sure = x => (x?.chance ?? 100) >= 100;
const mergeBoosts = list => {
  const out = {};
  for (const b of list) if (b) for (const [k, v] of Object.entries(b)) if (STAGES.includes(k)) out[k] = (out[k] || 0) + v;
  return Object.keys(out).length ? out : null;
};
// Items that are gone after they act: berries, herbs, Seeds, Focus Sash, Gems, Booster Energy.
export const consumable = item => /berry$|herb$|seed$|^focussash$|gem$|^boosterenergy$/.test(id(item));

const regulationOf = formatId => getFormat(formatId).regulation;

// The ability a set battles with (its Mega's when it holds its stone).
export function battleAbility(set, formatId = DEVELOPMENT_FORMAT) {
  try {
    return battleForm({...set, mega: true}, championsEngine(formatId).dex).ability;
  } catch {
    return set.ability || '';
  }
}

function intimidated(attacker, defender, formatId) {
  const boosts = {};
  if (id(battleAbility(defender, formatId)) !== 'intimidate' || id(attacker.item) === 'clearamulet') return boosts;
  const a = id(battleAbility(attacker, formatId));
  if (INTIMIDATE_IMMUNE.has(a)) return boosts;
  boosts.atk = a === 'defiant' ? 1 : -1;
  if (a === 'competitive') boosts.spa = 2;
  return boosts;
}

// Each scored move: expected damage as a share of the defender's HP, and
// what it costs the attacker as a share of its own HP: `recoil` and `drain`
// per share of the defender's HP dealt, `cost` per use (Life Orb, Mind Blown,
// contact chip).
function moveRows(results, attacker, defender, hp, weather, dex, formatId) {
  const rows = [], ratio = hp.defender / hp.attacker;
  const ability = id(battleAbility(attacker, formatId)), item = id(attacker.item);
  const target = id(battleAbility(defender, formatId)), targetItem = id(defender.item);
  const magicGuard = ability === 'magicguard';
  for (const r of results) {
    if (!r || r.status || r.error || !r.rolls || NOT_SCORED.has(id(r.name))) continue;
    let d = r.rolls.reduce((a, b) => a + b, 0) / r.rolls.length / hp.defender;
    d *= r.accuracy == null ? 1 : r.accuracy / 100;
    const m = id(r.name), move = dex.moves.get(r.name);
    if ((m === 'solarbeam' || m === 'solarblade') && weather !== 'Sun') d /= 2;
    if (m === 'electroshot' && weather !== 'Rain') d /= 2;
    if (m === 'meteorbeam' && item !== 'powerherb') d /= 2;
    if (m === 'hyperbeam' || m === 'gigaimpact') d /= 2;
    if (!(d > 0)) continue;
    let recoil = 0, cost = 0;
    if (!magicGuard) {
      if (move.recoil && ability !== 'rockhead') recoil = move.recoil[0] / move.recoil[1] * ratio;
      if (SELF_HALF.has(m)) cost += 0.5;
      const sheerForce = ability === 'sheerforce' && !!(move.secondaries || move.secondary);
      if (item === 'lifeorb' && !sheerForce) cost += 0.1;
      const contact = move.flags?.contact && ability !== 'longreach' && item !== 'protectivepads' && !(item === 'punchingglove' && move.flags?.punch);
      if (contact) cost += (CONTACT_CHIP[target] || 0) + (targetItem === 'rockyhelmet' ? 1 / 6 : 0);
    }
    const drain = move.drain ? move.drain[0] / move.drain[1] * ratio : 0;
    // Stat changes that always happen (Sheer Force drops the secondary ones,
    // Shield Dust and Covert Cloak the ones on the holder).
    const secondaries = ability === 'sheerforce' ? [] : (move.secondaries || []).filter(sure);
    const self = mergeBoosts([sure(move.self) ? move.self?.boosts : null, move.selfBoost?.boosts, ...secondaries.map(x => x.self?.boosts)]);
    const foe = target === 'shielddust' || targetItem === 'covertcloak' ? null : mergeBoosts(secondaries.map(x => x.boosts));
    const physical = r.category === 'Physical';
    rows.push({move: r.name, damage: d, priority: r.priority || 0, recoil, drain, cost, self, foe, hpPower: HP_POWER.has(m),
      offStat: move.overrideOffensiveStat || (physical ? 'atk' : 'spa'), offTarget: move.overrideOffensivePokemon === 'target',
      defStat: move.overrideDefensiveStat || (physical ? 'def' : 'spd')});
  }
  return rows;
}

// The calculator's numbers for each item state that can occur: a side whose
// item is consumable also fights without it.
function itemStates(a, b, weather, formatId) {
  const regulation = regulationOf(formatId), dex = championsEngine(formatId).dex, out = new Map();
  const unburdenA = id(battleAbility(a, formatId)) === 'unburden', unburdenB = id(battleAbility(b, formatId)) === 'unburden';
  for (const ia of consumable(a.item) ? [1, 0] : [1]) for (const ib of consumable(b.item) ? [1, 0] : [1]) {
    const sa = {...a, mega: true, item: ia ? a.item : '', abilityOn: !ia && unburdenA, boosts: intimidated(a, b, formatId)};
    const sb = {...b, mega: true, item: ib ? b.item : '', abilityOn: !ib && unburdenB, boosts: intimidated(b, a, formatId)};
    const r = calculateMatchup({sides: [sa, sb], field: {gameType: 'Doubles', weather}, regulation, brief: true});
    const [hpA, hpB] = r.mons.map(m => m.maxHP);
    out.set(ia * 2 + ib, {a: moveRows(r.results[0], sa, sb, {attacker: hpA, defender: hpB}, weather, dex, formatId),
      b: moveRows(r.results[1], sb, sa, {attacker: hpB, defender: hpA}, weather, dex, formatId),
      speedA: r.mons[0].speed, speedB: r.mons[1].speed});
  }
  return out;
}

// The move a side uses: of those that knock the opponent out, a priority
// move first, then the one that costs the attacker least; else the most damage.
function choose(rows, opponentHP) {
  if (!rows.length) return null;
  let finish = null, best = rows[0];
  const selfCost = x => x.cost + x.recoil * opponentHP - x.drain * opponentHP;
  for (const x of rows) {
    if (x.damage >= opponentHP && (!finish || x.priority > finish.priority ||
      (x.priority === finish.priority && (selfCost(x) < selfCost(finish) - 1e-9 || (Math.abs(selfCost(x) - selfCost(finish)) <= 1e-9 && x.damage > finish.damage))))) finish = x;
    if (x.damage > best.damage) best = x;
  }
  return finish || best;
}

// What a side brings to the fight beyond the calculator's numbers.
function sideInfo(set, other, formatId) {
  const ability = id(battleAbility(set, formatId)), item = id(set.item);
  return {ability, item, consumes: consumable(item), sash: item === 'focussash', whiteHerb: item === 'whiteherb',
    sturdy: ability === 'sturdy', unburden: ability === 'unburden' && consumable(item), base: intimidated(set, other, formatId),
    shield: FULL_HP_SHIELD.has(ability)};
}

function fight(states, info, aFirstOnTie, events = null) {
  const hp = [1, 1], item = [1, 1], stage = [{}, {}];
  for (const st of stage) for (const k of STAGES) st[k] = 0;
  const state = () => states.get(item[0] * 2 + item[1]);
  // Damage of side s's move x now, from the stages since the fight began and
  // both sides' HP (the calculator's numbers are at full HP).
  const scaled = (s, x) => {
    const o = 1 - s, off = x.offTarget ? o : s, b = info[off].base[x.offStat] || 0;
    let d = x.damage * stageMultiplier(clampStage(b + stage[off][x.offStat])) / stageMultiplier(b) / stageMultiplier(stage[o][x.defStat]);
    if (info[o].shield && hp[o] < 1) d *= 2;
    if (x.hpPower) d *= Math.max(hp[s], 1 / 150);
    return d;
  };
  const boost = (k, boosts, fromFoe) => {
    if (!boosts) return;
    const me = info[k];
    let dropped = false;
    for (const [stat, v0] of Object.entries(boosts)) {
      const v = me.ability === 'contrary' ? -v0 : v0;
      if (fromFoe && v < 0 && (DROP_IMMUNE.has(me.ability) || me.item === 'clearamulet' || (stat === 'atk' && me.ability === 'hypercutter') || (stat === 'def' && me.ability === 'bigpecks'))) continue;
      stage[k][stat] = clampStage(stage[k][stat] + v);
      if (fromFoe && v < 0) dropped = true;
    }
    if (dropped && me.ability === 'defiant') stage[k].atk = clampStage(stage[k].atk + 2);
    if (dropped && me.ability === 'competitive') stage[k].spa = clampStage(stage[k].spa + 2);
    if (item[k] && me.whiteHerb && STAGES.some(x => stage[k][x] < 0)) {
      for (const x of STAGES) stage[k][x] = Math.max(0, stage[k][x]);
      item[k] = 0;
    }
  };
  const options = (s, t) => (s === 0 ? t.a : t.b).map(x => ({...x, damage: scaled(s, x)}));
  for (let turn = 0; turn < DUEL_TURNS && hp[0] > 0 && hp[1] > 0; turn++) {
    const t = state(), moves = [choose(options(0, t), hp[1]), choose(options(1, t), hp[0])];
    if (!moves[0] && !moves[1]) break;
    const pa = moves[0] ? moves[0].priority : -9, pb = moves[1] ? moves[1].priority : -9;
    const speedA = t.speedA * stageMultiplier(stage[0].spe), speedB = t.speedB * stageMultiplier(stage[1].spe);
    const aFirst = pa !== pb ? pa > pb : speedA !== speedB ? speedA > speedB : aFirstOnTie;
    const hit = s => {
      const o = 1 - s, move = moves[s], me = info[s], them = info[o];
      if (!move || hp[s] <= 0) return;
      const now = state(), used = (s === 0 ? now.a : now.b).find(x => x.move === move.move) || move;
      let damage = scaled(s, used);
      // A resist berry is used up by the hit it softens.
      if (item[o] && them.consumes && !them.sash) {
        const without = states.get(s === 0 ? item[0] * 2 : item[1]);
        const plain = without && (s === 0 ? without.a : without.b).find(x => x.move === move.move);
        if (plain && plain.damage > used.damage + 1e-9) item[o] = 0;
      }
      if (hp[o] >= 1 && damage >= hp[o] && ((them.sash && item[o]) || them.sturdy)) {
        damage = hp[o] - 0.01;
        if (them.sash) item[o] = 0;
      }
      const dealt = Math.min(hp[o], damage);
      hp[o] = Math.max(0, hp[o] - damage);
      hp[s] = Math.min(1, Math.max(0, hp[s] - dealt * used.recoil + dealt * used.drain - used.cost));
      boost(s, used.self, false);
      if (hp[o] > 0) boost(o, used.foe, true);
      events?.push({turn: turn + 1, side: s, move: used.move, damage, hp: [...hp], stages: stage.map(x => ({...x}))});
      // Unburden: the item is taken to be gone after the first attack (in
      // doubles an opposing Intimidate or the Pokémon's own stat drop sets
      // White Herb off early).
      if (me.unburden) item[s] = 0;
    };
    if (aFirst) { hit(0); hit(1); } else { hit(1); hit(0); }
  }
  return Math.min(1, Math.max(0, (hp[0] - hp[1] + 1) / 2));
}

// Set a against set b in the given weather ('' or one of WEATHER_IDS).
// duel(a, b) + duel(b, a) = 1.
export function duel(a, b, {weather = '', formatId = DEVELOPMENT_FORMAT} = {}) {
  if (!WEATHER_IDS.includes(weather)) throw Error('Unknown weather ' + weather);
  const states = itemStates(a, b, weather, formatId), t = states.get(3), info = [sideInfo(a, b, formatId), sideInfo(b, a, formatId)];
  // Speed ties: both orders, averaged.
  return t.speedA === t.speedB ? (fight(states, info, true) + fight(states, info, false)) / 2 : fight(states, info, true);
}

// The same duel turn by turn, to see why it came out as it did: each fight
// (two on a speed tie) with every hit's move, damage (a share of the
// target's HP), both sides' HP after it and their stat stages.
export function duelTrace(a, b, {weather = '', formatId = DEVELOPMENT_FORMAT} = {}) {
  if (!WEATHER_IDS.includes(weather)) throw Error('Unknown weather ' + weather);
  const states = itemStates(a, b, weather, formatId), t = states.get(3), info = [sideInfo(a, b, formatId), sideInfo(b, a, formatId)];
  const fights = (t.speedA === t.speedB ? [true, false] : [true]).map(aFirstOnTie => {
    const events = [];
    return {aFirstOnTie, value: fight(states, info, aFirstOnTie, events), events};
  });
  return {value: fights.reduce((n, f) => n + f.value, 0) / fights.length, speeds: [t.speedA, t.speedB], fights};
}

// A team's weather: the first setter ability on it (a Mega's counts).
export function teamWeather(sets, formatId = DEVELOPMENT_FORMAT) {
  for (const s of sets) {
    const w = SETTERS[id(battleAbility(s, formatId))];
    if (w) return w;
  }
  return '';
}
// The weather of a match: one side's setter, or none when both set different ones.
export function matchWeather(a, b, formatId = DEVELOPMENT_FORMAT) {
  const x = teamWeather(a, formatId), y = teamWeather(b, formatId);
  if (x && y) return x === y ? x : '';
  return x || y;
}

// A memo of duels keyed by the two sets' contents and the weather. Sets get
// small ids, so a memo entry costs tens of bytes: `limit` pairs at most.
export function duelCache({formatId = DEVELOPMENT_FORMAT, limit = 500000} = {}) {
  const ids = new WeakMap(), byContent = new Map(), memo = new Map();
  const idOf = s => {
    let i = ids.get(s);
    if (i === undefined) {
      const k = JSON.stringify([s.species, s.item, s.ability, s.nature, s.evs, s.moves]);
      i = byContent.get(k);
      if (i === undefined) byContent.set(k, i = byContent.size);
      ids.set(s, i);
    }
    return i;
  };
  const get = (a, b, weather = '') => {
    const w = WEATHER_IDS.indexOf(weather), i = idOf(a), j = idOf(b);
    if (w < 0) throw Error('Unknown weather ' + weather);
    const k = (Math.min(i, j) * 2 ** 22 + Math.max(i, j)) * 8 + w;
    let v = memo.get(k);
    if (v === undefined) {
      v = i === j ? 0.5 : duel(i < j ? a : b, i < j ? b : a, {weather, formatId});
      if (memo.size >= limit) memo.delete(memo.keys().next().value);
      memo.set(k, v);
    }
    return i <= j ? v : 1 - v;
  };
  get.size = () => memo.size;
  return get;
}

// grid[i][j]: team a's i-th set against team b's j-th, in the match's weather.
export function duelGrid(a, b, {formatId = DEVELOPMENT_FORMAT, weather = matchWeather(a, b, formatId), lookup} = {}) {
  const f = lookup || ((x, y, w) => duel(x, y, {weather: w, formatId}));
  return a.map(x => b.map(y => f(x, y, weather)));
}

// The team-vs-team summary: for each opposing Pokémon, the mean of your two
// best duels against it, averaged, minus the same for the opponent. 0 is even.
export function twoAnswers(grid) {
  const topTwo = cols => cols.reduce((n, c) => {
    let x = 0, y = 0;
    for (const v of c) { if (v > x) { y = x; x = v; } else if (v > y) y = v; }
    return n + (x + y) / 2;
  }, 0) / cols.length;
  const mine = grid[0].map((_, j) => grid.map(row => row[j]));
  const theirs = grid.map(row => row.map(v => 1 - v));
  return topTwo(mine) - topTwo(theirs);
}
