// Damage calculator tab: two Pokémon and a field, like calc.pokemonshowdown.com.
// The server calculates (POST /api/calc, @smogon/calc's Champions generation);
// lists come from the team builder's catalog and species endpoints, common
// builds from the AI team pool (GET /api/calc/sets).
import {typeTags} from './doubles-ui.js';

const E = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const LABEL = {hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe'};
const NATURE_STATS = {Lonely: ['atk', 'def'], Brave: ['atk', 'spe'], Adamant: ['atk', 'spa'], Naughty: ['atk', 'spd'], Bold: ['def', 'atk'], Relaxed: ['def', 'spe'],
  Impish: ['def', 'spa'], Lax: ['def', 'spd'], Timid: ['spe', 'atk'], Hasty: ['spe', 'def'], Jolly: ['spe', 'spa'], Naive: ['spe', 'spd'], Modest: ['spa', 'atk'],
  Mild: ['spa', 'def'], Quiet: ['spa', 'spe'], Rash: ['spa', 'spd'], Calm: ['spd', 'atk'], Gentle: ['spd', 'def'], Sassy: ['spd', 'spe'], Careful: ['spd', 'spa']};
const NATURES = ['Hardy', 'Docile', 'Serious', 'Bashful', 'Quirky', ...Object.keys(NATURE_STATS)];
const STATUS = [['', 'Healthy'], ['brn', 'Burned'], ['par', 'Paralyzed'], ['psn', 'Poisoned'], ['tox', 'Badly poisoned'], ['slp', 'Asleep'], ['frz', 'Frozen']];
const WEATHER = [['', 'None'], ['Sun', 'Sun'], ['Rain', 'Rain'], ['Sand', 'Sand'], ['Snow', 'Snow']];
const TERRAIN = [['', 'None'], ['Electric', 'Electric'], ['Grassy', 'Grassy'], ['Psychic', 'Psychic'], ['Misty', 'Misty']];
const SIDE_FLAGS = [['isHelpingHand', 'Helping Hand'], ['isReflect', 'Reflect'], ['isLightScreen', 'Light Screen'], ['isAuroraVeil', 'Aurora Veil'],
  ['isFriendGuard', 'Friend Guard'], ['isBattery', 'Battery'], ['isPowerSpot', 'Power Spot'], ['isSteelySpirit', 'Steely Spirit'], ['isTailwind', 'Tailwind']];
const REGULATIONS = ['M-A', 'M-B', 'M-C', 'M-D'];
const SP_MAX = 32, SP_TOTAL = 66;
// Abilities that set the weather or terrain on entry: picking one sets the field, as on the Showdown calc.
const SETS_WEATHER = {Drought: 'Sun', 'Orichalcum Pulse': 'Sun', Drizzle: 'Rain', 'Sand Stream': 'Sand', 'Snow Warning': 'Snow'};
const SETS_TERRAIN = {'Electric Surge': 'Electric', 'Hadron Engine': 'Electric', 'Grassy Surge': 'Grassy', 'Psychic Surge': 'Psychic', 'Misty Surge': 'Misty'};

const blankMoves = () => [0, 1, 2, 3].map(() => ({name: '', crit: false}));
const mon = (species, nature, evs, moves, ability = '', item = '') => ({species, ability, item, nature, evs: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...evs},
  boosts: {atk: 0, def: 0, spa: 0, spd: 0, spe: 0}, status: '', hpPct: 100, mega: false,
  moves: [...moves.map(name => ({name, crit: false})), ...blankMoves()].slice(0, 4)});

let ctx = null, catalog = null, error = '', result = null, seq = 0, timer = null, importOpen = [false, false], importText = ['', ''];
const details = new Map(), poolSets = new Map(), teamSets = new Map();
const state = {
  regulation: 'M-A',
  sides: [mon('Garchomp', 'Jolly', {hp: 2, atk: 32, spe: 32}, ['Earthquake', 'Dragon Claw', 'Rock Slide', 'Protect'], 'Rough Skin'),
    mon('Incineroar', 'Careful', {hp: 32, def: 14, spd: 20}, ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot'], 'Intimidate')],
  field: {gameType: 'Doubles', weather: '', terrain: '', isGravity: false, isMagicRoom: false, isWonderRoom: false, sides: [{spikes: 0}, {spikes: 0}]},
  selected: {side: 0, move: 0}
};

async function get(path) { const r = await fetch(path); const j = await r.json(); if (!r.ok) throw Error(j.error); return j; }
async function post(path, body) {
  const r = await fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json(); if (!r.ok) throw Error(j.error); return j;
}

// ---- Data ----

const regulationQuery = sep => sep + 'regulation=' + encodeURIComponent(state.regulation);
async function speciesInfo(name) {
  if (!name) return null;
  const loaded = details;
  if (!loaded.has(name)) loaded.set(name, get('/api/builder/species?name=' + encodeURIComponent(name) + regulationQuery('&')).catch(e => { loaded.delete(name); throw e; }));
  return loaded.get(name);
}
async function commonSets(name) {
  if (!name) return null;
  if (!poolSets.has(name)) poolSets.set(name, get('/api/calc/sets?species=' + encodeURIComponent(name) + regulationQuery('&')).catch(() => ({sets: []})));
  return poolSets.get(name);
}
// Your library teams' sets, read once per team text.
async function librarySets() {
  const out = [];
  for (const t of ctx.library?.() || []) {
    if (!teamSets.has(t.text)) teamSets.set(t.text, post('/api/builder/import', {text: t.text}).then(r => r.sets).catch(() => []));
    for (const s of await teamSets.get(t.text)) out.push({team: t.name, set: s});
  }
  return out;
}
// Loaded values, for rendering without waiting.
const ready = {details: new Map(), pool: new Map()};
const cached = (map, key) => (map === details ? ready.details : ready.pool).get(key) || null;

async function loadSide(i) {
  const s = state.sides[i];
  try {
    const info = await speciesInfo(s.species); if (info) ready.details.set(s.species, info);
    if (info && !s.ability) s.ability = info.abilities.find(a => !a.banned)?.name || info.abilities[0]?.name || '';
    const pool = await commonSets(s.species); if (pool) ready.pool.set(s.species, pool);
  } catch (e) { error = e.message; }
}

// ---- Calculation ----

function payload() {
  return {regulation: state.regulation, sides: state.sides.map(s => ({species: s.species, ability: s.ability, item: s.item, nature: s.nature, evs: s.evs, boosts: s.boosts,
    status: s.status, hpPct: s.hpPct, mega: s.mega, moves: s.moves.map(m => ({name: m.name, crit: m.crit}))})), field: state.field};
}
function schedule(full = false) {
  clearTimeout(timer);
  timer = setTimeout(() => void compute(full), 120);
}
// A newly chosen weather or terrain ability sets the field once; the field
// can still be changed by hand afterwards.
const lastAbility = [null, null];
function entryAbilities(r) {
  let changed = false;
  r.mons.forEach((m, i) => {
    if (lastAbility[i] === m.ability) return;
    const first = lastAbility[i] === null; lastAbility[i] = m.ability;
    if (first) return;
    const w = SETS_WEATHER[m.ability], t = SETS_TERRAIN[m.ability];
    if (w && state.field.weather !== w) { state.field.weather = w; changed = true; }
    if (t && state.field.terrain !== t) { state.field.terrain = t; changed = true; }
  });
  return changed;
}
async function compute(full = false) {
  const n = ++seq;
  try {
    const r = await post('/api/calc', payload());
    if (n !== seq) return;
    result = r; error = '';
    // A Mega forme fixes the ability shown.
    r.mons.forEach((m, i) => { if (m.mega) state.sides[i].ability = m.ability; });
    if (entryAbilities(r)) return compute(true);
  } catch (e) { if (n === seq) { error = e.message; result = null; } }
  if (n === seq) full ? redraw() : patch();
}

// ---- Rendering ----

const opt = (v, label, cur) => `<option value="${E(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${E(label)}</option>`;
const sel = (key, opts, cur, cls = '') => `<select data-dc="${E(key)}" class="${cls}">${opts.map(([v, l]) => opt(v, l, cur)).join('')}</select>`;
const field = (label, body) => `<label class="dc-field"><span>${E(label)}</span>${body}</label>`;
const check = (key, label, on) => `<label class="dc-check"><input type="checkbox" data-dc="${E(key)}" ${on ? 'checked' : ''}> ${E(label)}</label>`;
const natureLabel = n => NATURE_STATS[n] ? `${n} (+${LABEL[NATURE_STATS[n][0]]} −${LABEL[NATURE_STATS[n][1]]})` : n;
const spLeft = s => SP_TOTAL - STATS.reduce((n, k) => n + (Number(s.evs[k]) || 0), 0);
const pctText = m => m.status ? 'Status move' : m.error ? m.error : m.max === 0 ? 'No damage' : `${m.minPct} – ${m.maxPct}%`;

function moveButtons(i) {
  const s = state.sides[i], res = result?.results?.[i] || [];
  return s.moves.map((m, j) => {
    if (!m.name) return '';
    const r = res[j], on = state.selected.side === i && state.selected.move === j;
    return `<button class="dc-move ${on ? 'active' : ''}" data-dc-pick="${i}:${j}"><span>${E(r?.name || m.name)}${m.crit ? ' (crit)' : ''}</span><strong>${r ? E(pctText(r)) : '…'}</strong></button>`;
  }).join('') || '<p class="tb-hint">No moves entered.</p>';
}
function mainResult() {
  if (error) return `<p class="red">${E(error)}</p>`;
  if (!result) return '<p class="tb-hint">Calculating…</p>';
  const {side, move} = state.selected, r = result.results[side]?.[move];
  if (!r) return '<p class="tb-hint">Pick a move to see its full result.</p>';
  if (r.error) return `<p class="red">${E(r.name)}: ${E(r.error)}</p>`;
  const who = result.mons[side].species;
  if (r.status) return `<p><strong>${E(who)}'s ${E(r.name)}</strong> is a status move: it deals no direct damage.</p>`;
  return `<p class="dc-desc">${E(r.desc)}</p>${r.extras?.length ? `<p class="tb-hint">Also counted: ${r.extras.map(E).join(', ')}</p>` : ''}<p class="tb-hint">Possible damage amounts: (${r.rolls.map(E).join(', ')})${r.accuracy ? ` · ${r.accuracy}% accuracy` : ''}${r.priority ? ` · priority ${r.priority > 0 ? '+' : ''}${r.priority}` : ''}</p>`;
}
function resultsCard() {
  const name = i => E(result?.mons?.[i]?.species || state.sides[i].species || 'Pokémon ' + (i + 1));
  return `<div class="dc-results"><div class="dc-col"><div class="tiny">${name(0)}'s moves</div><div id="dc-moves-0">${moveButtons(0)}</div></div>
    <div class="dc-main" id="dc-main">${mainResult()}</div>
    <div class="dc-col"><div class="tiny">${name(1)}'s moves</div><div id="dc-moves-1">${moveButtons(1)}</div></div></div>`;
}

function setOptions(i) {
  const s = state.sides[i], pool = cached(poolSets, s.species), mine = cachedLibrary;
  const rows = ['<option value="">Load a set…</option>'];
  if (mine.length) rows.push(`<optgroup label="Your teams">${mine.map((x, k) => `<option value="lib:${k}">${E(x.team)}: ${E(x.set.species)}</option>`).join('')}</optgroup>`);
  if (pool?.sets?.length) rows.push(`<optgroup label="Team pool: ${E(pool.species)} (${pool.total} sets)">${pool.sets.map((x, k) =>
    `<option value="pool:${k}">${E(x.share)}% · ${E(x.set.item || 'No item')} · ${E(x.set.nature)} · ${E(STATS.map(st => x.set.evs?.[st] || 0).join('/'))}</option>`).join('')}</optgroup>`);
  return `<select data-dc-load="${i}">${rows.join('')}</select>`;
}
let cachedLibrary = [];

function statRows(i) {
  const s = state.sides[i], m = result?.mons?.[i], plus = NATURE_STATS[s.nature]?.[0], minus = NATURE_STATS[s.nature]?.[1];
  return STATS.map(k => `<tr><th class="${k === plus ? 'green' : k === minus ? 'red' : ''}">${LABEL[k]}</th><td class="tb-hint">${m ? m.baseStats[k] : ''}</td>
    <td><input type="number" min="0" max="${SP_MAX}" data-dc="${i}.evs.${k}" value="${E(s.evs[k])}"></td>
    <td>${k === 'hp' ? '' : sel(`${i}.boosts.${k}`, Array.from({length: 13}, (_, n) => [n - 6, n > 6 ? '+' + (n - 6) : String(n - 6)]), s.boosts[k], 'dc-boost')}</td>
    <td id="dc-stat-${i}-${k}"><strong>${m ? m.stats[k] : ''}</strong></td></tr>`).join('');
}
function hpLine(i) {
  const m = result?.mons?.[i];
  return m ? `${m.curHP} / ${m.maxHP} HP · Speed ${m.speed}` : '';
}

function panel(i) {
  const s = state.sides[i], info = cached(details, s.species), m = result?.mons?.[i];
  const abilities = (info?.abilities || []).map(a => [a.name, a.name]);
  if (s.ability && !abilities.some(a => a[0] === s.ability)) abilities.unshift([s.ability, s.ability]);
  const moveList = `dc-movelist-${i}`;
  return `<section class="card dc-panel"><div class="row between"><h2>Pokémon ${i + 1}</h2>${setOptions(i)}</div>
    <div class="dc-grid">
      ${field('Species', `<input data-dc="${i}.species" list="dc-species" value="${E(s.species)}" autocomplete="off">`)}
      <div class="dc-field"><span>Type</span><div class="dc-types">${typeTags(m?.types || info?.types || [])}${m?.mega ? ' <span class="tiny">Mega</span>' : ''}</div></div>
      ${field('Ability', m?.mega ? `<input disabled value="${E(m.ability)}">` : sel(`${i}.ability`, abilities.length ? abilities : [['', '—']], s.ability))}
      ${field('Item', `<input data-dc="${i}.item" list="dc-items" value="${E(s.item)}" autocomplete="off" placeholder="No item">`)}
      ${field('Nature', sel(`${i}.nature`, NATURES.map(n => [n, natureLabel(n)]), s.nature))}
      ${field('Status', sel(`${i}.status`, STATUS, s.status))}
      ${field('Current HP %', `<input type="number" min="0" max="100" data-dc="${i}.hpPct" value="${E(s.hpPct)}">`)}
      <div class="dc-field"><span>&nbsp;</span>${m?.canMega || s.mega ? check(`${i}.mega`, 'Mega Evolve', s.mega) : '<span class="tb-hint">No Mega Stone held</span>'}</div>
    </div>
    <table class="dc-stats"><thead><tr><th></th><th>Base</th><th>SP</th><th>Boost</th><th>Stat</th></tr></thead><tbody>${statRows(i)}</tbody></table>
    <p class="tb-hint"><span id="dc-left-${i}">${spLeft(s)} of ${SP_TOTAL} stat points left</span> · <span id="dc-hp-${i}">${hpLine(i)}</span></p>
    <div class="tiny section">Moves</div>
    ${s.moves.map((mv, j) => `<div class="dc-moverow"><input data-dc="${i}.moves.${j}.name" list="${moveList}" value="${E(mv.name)}" autocomplete="off" placeholder="Move ${j + 1}">${check(`${i}.moves.${j}.crit`, 'Crit', mv.crit)}</div>`).join('')}
    <datalist id="${moveList}">${(info?.moves || []).map(x => `<option value="${E(x.name)}">${E(x.type)} · ${E(x.category)}${x.power ? ' · ' + x.power : ''}</option>`).join('')}</datalist>
    <div class="spacer"></div>
    ${importOpen[i] ? `<textarea data-dc-import="${i}" rows="7" placeholder="Paste a Showdown set">${E(importText[i])}</textarea><div class="row"><button class="small primary" data-dc-act="import:${i}">Import</button><button class="small" data-dc-act="import-close:${i}">Cancel</button></div>`
      : `<button class="small" data-dc-act="import-open:${i}">Import a Showdown set</button>`}
  </section>`;
}

function fieldPanel() {
  const f = state.field, sideBox = i => `<div><div class="tiny">${E(state.sides[i].species || 'Pokémon ' + (i + 1))}'s side</div>
    ${SIDE_FLAGS.map(([k, l]) => check(`field.sides.${i}.${k}`, l, f.sides[i][k])).join('')}</div>`;
  return `<section class="card dc-panel dc-fieldpanel"><div class="row between"><h2>Field</h2><button class="small" data-dc-act="swap">Swap sides</button></div>
    <div class="dc-grid">
      ${field('Regulation', `<select data-dc-regulation>${REGULATIONS.map(r => opt(r, r, state.regulation)).join('')}</select>`)}
      ${field('Format', sel('field.gameType', [['Doubles', 'Doubles'], ['Singles', 'Singles']], f.gameType))}
      ${field('Weather', sel('field.weather', WEATHER, f.weather))}
      ${field('Terrain', sel('field.terrain', TERRAIN, f.terrain))}
      <div class="dc-field"><span>Rooms</span>${check('field.isGravity', 'Gravity', f.isGravity)}${check('field.isMagicRoom', 'Magic Room', f.isMagicRoom)}${check('field.isWonderRoom', 'Wonder Room', f.isWonderRoom)}</div>
    </div>
    <div class="dc-grid">${sideBox(0)}${sideBox(1)}</div>
    <p class="tb-hint">Spread moves hit for 75% in doubles. Picking a weather or terrain ability sets the field; Intimidate and other entry effects are not applied, so set the boost by hand.</p>
  </section>`;
}

function inner() {
  return `<section class="card">${resultsCard()}</section>
    <div class="dc-layout section">${panel(0)}${fieldPanel()}${panel(1)}</div>
    <datalist id="dc-species">${(catalog?.species || []).filter(x => !x.banned).map(x => `<option value="${E(x.name)}">`).join('')}</datalist>
    <datalist id="dc-items">${(catalog?.items || []).filter(x => !x.banned).map(x => `<option value="${E(x.name)}">`).join('')}</datalist>`;
}

// The whole tab. The first call loads the lists and runs the first calculation.
let started = false;
export function renderDamageCalc() {
  if (!started) {
    started = true;
    // Opens on the career's regulation.
    const current = ctx?.regulation?.();
    if (REGULATIONS.includes(current)) state.regulation = current;
    void start();
  }
  return `<div id="dc-root">${inner()}</div>`;
}
async function start() {
  try { catalog = await get('/api/builder/catalog' + regulationQuery('?')); } catch (e) { error = e.message; }
  await Promise.all([loadSide(0), loadSide(1), refreshLibrary()]);
  await compute(true);
}
// Another regulation has its own Pokémon, items, moves and common sets. The two
// Pokémon stay as entered.
async function changeRegulation(value) {
  if (!REGULATIONS.includes(value) || value === state.regulation) return;
  state.regulation = value; error = ''; result = null;
  for (const m of [details, poolSets, ready.details, ready.pool]) m.clear();
  redraw(); await start();
}
async function refreshLibrary() { try { cachedLibrary = await librarySets(); } catch { cachedLibrary = []; } }

function redraw() {
  const root = document.getElementById('dc-root');
  if (!root) return;
  const active = document.activeElement?.dataset?.dc, caret = document.activeElement?.selectionStart;
  root.innerHTML = inner();
  if (active) {
    const el = root.querySelector(`[data-dc="${CSS.escape(active)}"]`);
    if (el) { el.focus(); try { if (caret != null) el.setSelectionRange(caret, caret); } catch {} }
  }
}
// Only the results and computed numbers, so the field being typed in keeps focus.
function patch() {
  const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  set('dc-main', mainResult()); set('dc-moves-0', moveButtons(0)); set('dc-moves-1', moveButtons(1));
  for (const i of [0, 1]) {
    const m = result?.mons?.[i];
    for (const k of STATS) set(`dc-stat-${i}-${k}`, `<strong>${m ? m.stats[k] : ''}</strong>`);
    set(`dc-left-${i}`, `${spLeft(state.sides[i])} of ${SP_TOTAL} stat points left`); set(`dc-hp-${i}`, hpLine(i));
  }
}

// ---- Input ----

function assign(path, value) {
  const keys = path.split('.'), obj = keys[0] === 'field' ? state.field : state.sides[Number(keys[0])];
  let o = obj; for (const k of keys.slice(1, -1)) o = o[k];
  o[keys.at(-1)] = value;
}
function clampPoints(s, k, v) {
  const others = STATS.reduce((n, x) => n + (x === k ? 0 : Number(s.evs[x]) || 0), 0);
  return Math.max(0, Math.min(SP_MAX, SP_TOTAL - others, Math.trunc(Number(v) || 0)));
}
function fromSet(set) {
  return mon(set.species, set.nature || 'Serious', set.evs || {}, set.moves || [], set.ability || '', set.item || '');
}
async function replaceSide(i, next) {
  state.sides[i] = next; if (state.selected.side === i) state.selected.move = 0;
  redraw(); await loadSide(i); redraw(); schedule(true);
}

async function onChange(el, typing) {
  const path = el.dataset.dc, [head, key, sub] = path.split('.');
  let value = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.classList.contains('dc-boost') ? Number(el.value) : el.value;
  if (head !== 'field' && key === 'species') {
    if (typing) return;
    const name = catalog?.species?.find(x => x.name.toLowerCase() === String(value).trim().toLowerCase())?.name;
    if (!name) { error = 'Unknown Pokémon: ' + value; patch(); return; }
    if (name === state.sides[head].species) return;
    error = '';
    return replaceSide(Number(head), mon(name, 'Serious', {}, []));
  }
  if (head !== 'field' && key === 'evs') { value = clampPoints(state.sides[head], sub, value); if (!typing || String(value) !== el.value) el.value = value; }
  if (head !== 'field' && key === 'hpPct') value = Math.max(0, Math.min(100, value || 0));
  if (head !== 'field' && key === 'item' && state.sides[head].mega) state.sides[head].mega = false;
  if (head !== 'field' && key === 'mega' && !value) state.sides[head].ability = '';
  if (head !== 'field' && key === 'mega' && !value) { assign(path, value); await loadSide(Number(head)); return schedule(true); }
  if (typing && el.list) return; // datalist text fields commit on change
  assign(path, value);
  schedule(!typing);
}

export function installDamageCalc(context) {
  ctx = context;
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset?.dcImport != null) { importText[Number(el.dataset.dcImport)] = el.value; return; }
    if (el.dataset?.dc && (el.type === 'number')) void onChange(el, true);
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset?.dc) return void onChange(el, false);
    if (el.dataset?.dcRegulation != null) return void changeRegulation(el.value);
    if (el.dataset?.dcLoad != null) {
      const i = Number(el.dataset.dcLoad), [kind, k] = el.value.split(':');
      const set = kind === 'lib' ? cachedLibrary[Number(k)]?.set : kind === 'pool' ? cached(poolSets, state.sides[i].species)?.sets?.[Number(k)]?.set : null;
      if (set) void replaceSide(i, fromSet(set));
    }
  });
  document.addEventListener('click', async e => {
    const pick = e.target.closest('[data-dc-pick]');
    if (pick) { const [side, move] = pick.dataset.dcPick.split(':').map(Number); state.selected = {side, move}; patch(); return; }
    const act = e.target.closest('[data-dc-act]');
    if (!act) return;
    const [kind, n] = act.dataset.dcAct.split(':'), i = Number(n);
    if (kind === 'swap') {
      state.sides.reverse(); state.field.sides.reverse(); lastAbility.reverse();
      state.selected.side = 1 - state.selected.side; result = null; redraw(); schedule(true); return;
    }
    if (kind === 'import-open') { importOpen[i] = true; redraw(); return; }
    if (kind === 'import-close') { importOpen[i] = false; redraw(); return; }
    if (kind === 'import') {
      try {
        const {sets} = await post('/api/builder/import' + regulationQuery('?'), {text: importText[i]});
        if (!sets.length) throw Error('Paste a set to import');
        importOpen[i] = false; importText[i] = ''; error = '';
        await replaceSide(i, fromSet(sets[0]));
      } catch (err) { error = err.message; patch(); }
    }
  });
}
// Library teams may change between visits to the tab.
export function refreshDamageCalc() { void refreshLibrary().then(redraw); }
