// The doubles battle screen (manual matches) and the replay viewer.
//
// The battle view comes from the server's decision view (doubles-session.mjs)
// with manualDetails (doubles-scene.mjs): moveSlots (each active slot's moves
// with PP, type and whether they can be picked), ownDetails, the types of the
// opponents' visible moves and the field timers. Choosing works per slot:
// pick a move, then its target when it has more than one; tick Mega Evolve;
// or open Switch and pick a Pokémon. The joint action is the one in
// v.actions whose parts match both slots.
//
// Replays (renderReplay) show the board at the start of each turn from the
// server's replay frames (replayFrames in doubles-scene.mjs), with that
// turn's commentary below.
//
// Turn playback: once the person locks in their moves, the board stays on
// screen while the opponent decides (heldBattle), and when the next view
// arrives the turn plays out line by line (turn-playback.js): commentary
// lines appear one at a time, HP bars slide, new status, stat stages, Megas
// and field conditions pop in, and Pokémon switching in slide onto the
// field. The last turn of a game plays the same way before the end screen.
// Skip jumps to the end; the speed choice is kept in the browser.
import {formatCommentary} from './battle-commentary.js';
import {startState, playbackSteps, newLines, lastTurnLines} from './turn-playback.js';
import {gameRecap} from './game-recap.js';

const E = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export const TYPE_COLORS = {Normal: '#8a8f86', Fire: '#d0612e', Water: '#3d7fd0', Electric: '#c9a21c', Grass: '#4d9a3c',
  Ice: '#3fa3b4', Fighting: '#b8423d', Poison: '#9150a8', Ground: '#a7783a', Flying: '#7a73c8', Psychic: '#d1487a',
  Bug: '#86982a', Rock: '#9c8640', Ghost: '#6a5a9c', Dragon: '#6a4bd0', Dark: '#5b5260', Steel: '#6f8a99', Fairy: '#c46ea6',
  Stellar: '#337c82'};
const STATUS = {brn: ['BRN', 'Burned'], par: ['PAR', 'Paralyzed'], psn: ['PSN', 'Poisoned'], tox: ['TOX', 'Badly poisoned'],
  slp: ['SLP', 'Asleep'], frz: ['FRZ', 'Frozen']};
const STATS = [['atk', 'Atk'], ['def', 'Def'], ['spa', 'SpA'], ['spd', 'SpD'], ['spe', 'Spe']];
const BOOSTS = {atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', accuracy: 'Acc', evasion: 'Eva'};

export const typeTag = t => `<span class="battle-type" style="background:${TYPE_COLORS[t] || '#47637a'}">${E(t)}</span>`;
export const typeTags = types => (types || []).map(typeTag).join('');
const statusTag = s => (STATUS[s] ? `<span class="status-tag status-${E(s)}" title="${STATUS[s][1]}">${STATUS[s][0]}</span>` : '');
const btn = (label, a, disabled = false, cls = '', title = '') =>
  `<button data-double="${E(a)}" ${disabled ? 'disabled ' : ''}class="${cls}"${title ? ` title="${E(title)}"` : ''}>${E(label)}</button>`;
const boosted = (stat, stage) => Math.floor(stat * (stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage)));
const hpClass = hp => (hp <= 25 ? 'low' : hp <= 50 ? 'mid' : '');
const width = hp => Math.max(0, Math.min(100, Number(hp) || 0));
// from: where the bar starts when it slides to hp (turn playback).
const bar = (hp, from = hp) => (hp == null ? '' : `<div class="bar battle-hp ${hpClass(hp)}"><i style="width:${width(from)}%"${from !== hp ? ` data-hp-to="${width(hp)}"` : ''}></i></div>`);

// ---- Shared pieces: field, conditions, Pokémon cards ----

function timer(c) {
  if (!c) return '';
  const turns = c.left == null ? '' : c.maxLeft ? `${c.left} or ${c.maxLeft} turns` : `${c.left} turn${c.left === 1 ? '' : 's'}`;
  return `<span class="cond${c.fresh ? ' anim-pop' : ''}">${E(c.name)}${c.layers > 1 ? ' ×' + c.layers : ''}${turns ? ` <b>${E(turns)}</b>` : ''}</span>`;
}

// The battle scene's tint: weather fades down from the top, terrain up
// from the bottom (style.css, .scene.wx-* and .scene.tr-*).
const WEATHER_TINT = {RainDance: 'rain', PrimordialSea: 'rain', SunnyDay: 'sun', DesolateLand: 'sun', Sandstorm: 'sand',
  Snow: 'snow', Snowscape: 'snow', Hail: 'snow', DeltaStream: 'wind'};
function fieldTint(t) {
  const wx = WEATHER_TINT[t?.weather?.id];
  const tr = /^(Electric|Grassy|Misty|Psychic) Terrain$/.exec(t?.terrain?.name || '')?.[1].toLowerCase();
  return [wx && 'wx-' + wx, tr && 'tr-' + tr].filter(Boolean).join(' ');
}

function fieldBar(t) {
  if (!t) return '';
  const all = [t.weather && {...t.weather, name: t.weather.name}, t.terrain, ...(t.field || [])].filter(Boolean);
  return `<div class="field-bar"><span class="tiny">Field</span>${all.length ? all.map(timer).join('') : '<span class="muted">Clear</span>'}</div>`;
}

const sideConditions = list => (list?.length ? list.map(timer).join('') : '');

// A Pokémon on the board or the bench. m: {species, types, hp, hpText,
// status, fainted, boosts, volatiles, item, ability, stats, moves: [{name,
// type}], mega, label}, and during turn playback anim: what the step changed
// ({hpFrom, curFrom, hit, heal, enter, faint, status, boost, form}) and max
// (its HP when known).
function monCard(m, {compact = false, empty = 'Empty'} = {}) {
  if (!m) return `<div class="scene-mon muted">${E(empty)}</div>`;
  const a = m.anim || {};
  const pop = flag => (flag ? ' anim-pop' : '');
  const boosts = Object.entries(m.fainted ? {} : m.boosts || {}).filter(([, v]) => v)
    .map(([k, v]) => `<span class="boost ${v > 0 ? 'up' : 'down'}${pop(a.boost)}">${E(BOOSTS[k] || k)} ${v > 0 ? '+' : '−'}${Math.abs(v)}</span>`).join('');
  const vol = (m.fainted ? [] : m.volatiles || []).filter(x => !/^(transform|illusion)$/i.test(x)).map(x => `<span class="vol">${E(x)}</span>`).join('');
  const stats = m.stats ? `<div class="stat-line">${STATS.map(([k, label]) => {
    const b = m.fainted ? 0 : m.boosts?.[k] || 0, v = m.stats[k];
    return v == null ? '' : `<span class="${b > 0 ? 'up' : b < 0 ? 'down' : ''}" title="${label} ${v}${b ? ` at ${b > 0 ? '+' : ''}${b}` : ''}">${label} ${b ? boosted(v, b) : v}</span>`;
  }).join('')}</div>` : '';
  const facts = [m.item ? `@ ${m.item}${m.itemRemoved ? ' (gone)' : ''}` : '', m.ability || '', m.nature ? `${m.nature} nature` : ''].filter(Boolean).join(' · ');
  const moves = !compact && m.moves?.length ? `<div class="mon-moves">${m.moves.map(x => `<span style="--type:${TYPE_COLORS[x.type] || '#47637a'}">${E(x.name)}</span>`).join('')}</div>` : '';
  const hp = m.fainted ? 'Fainted' : m.hp == null ? 'Not seen yet' : (m.hpText ? `${m.hpText} · ` : '') + `${m.hp}%`;
  // An HP change slides from where the step began (animatePlayback).
  const now = m.fainted ? 0 : m.hp, slide = a.hpFrom != null && m.hp != null && a.hpFrom !== now;
  const exact = slide && m.hpText && a.curFrom != null && m.max;
  const count = slide ? ` data-count="${E(JSON.stringify({from: a.hpFrom, to: now, curFrom: exact ? a.curFrom : null, curTo: exact ? m.current : null, max: exact ? m.max : null}))}"` : '';
  const shownHp = slide && !m.fainted ? (exact ? `${a.curFrom}/${m.max} · ` : '') + `${a.hpFrom}%` : hp;
  const motion = [a.enter && 'anim-enter', a.hit && 'anim-hit', a.heal && 'anim-heal', a.faint && 'anim-faint'].filter(Boolean).join(' ');
  const status = statusTag(m.status);
  return `<div class="scene-mon ${m.fainted ? 'fainted' : ''} ${m.active ? 'on-field' : ''} ${motion}">
    ${m.label ? `<div class="tiny">${E(m.label)}</div>` : ''}
    <div class="row between"><strong>${E(m.species)}${m.mega ? ` <span class="vol${pop(a.form)}">Mega</span>` : ''}</strong>${a.status ? status.replace('class="status-tag', 'class="status-tag anim-pop') : status}</div>
    <div>${typeTags(m.types)}</div>${bar(now, slide ? a.hpFrom : now)}<small${count}>${E(shownHp)}</small>
    ${boosts || vol ? `<div class="chips">${boosts}${vol}</div>` : ''}
    ${facts && !compact ? `<small class="muted">${E(facts)}</small>` : ''}${compact ? '' : stats}${moves}</div>`;
}

// ---- Live battle ----

let token = null, match = null, pin = null, mode = 'all';
let selection = [];          // team preview picks, in order
let pick = [null, null];     // per slot: {kind: 'move', index, target} | {kind: 'switch', teamSlot}
let mega = [false, false], menu = ['moves', 'moves'];
let ui = null;               // installDoublesUI's ctx
let lastView = null;         // the last live view shown: the start of the next turn's playback
let shown = null;            // the token of the last view handed to renderDoubles
let play = null;             // the turn being played back: {token, base, view, lines, steps, i, done, timer}
let locked = null;           // {view, auto}: the view whose moves were sent, until the next view
let speed = 1;               // playback speed: 1 normal, 2 fast
try { speed = Number(globalThis.localStorage?.getItem('pm-turn-speed')) === 2 ? 2 : 1; } catch { /* no storage */ }

const volatileList = p => Object.keys(p?.volatiles || {});

// The person's Pokémon, by team slot, in card form.
function ownMon(v, p, i, label = '') {
  if (!p) return null;
  const d = v.ownDetails?.[p.teamSlot ?? i];
  return {species: p.species, types: p.types, hp: p.fainted ? 0 : p.hp, hpText: p.current != null && p.max != null ? `${p.current}/${p.max}` : '',
    status: p.status === 'fnt' ? null : p.status, fainted: p.fainted, boosts: p.boosts, volatiles: volatileList(p), item: p.itemName || '',
    itemRemoved: false, ability: d?.ability || '', stats: p.stats, moves: d?.moves, mega: p.mega, active: p.active, label};
}

function oppMon(v, p, label = '') {
  if (!p) return null;
  const names = p.sheet?.moveNames?.length ? p.sheet.moveNames : p.revealedMoves || [];
  return {species: p.species, types: p.types, hp: p.fainted ? 0 : p.hp, status: p.status === 'fnt' ? null : p.status, fainted: p.fainted,
    boosts: p.boosts, volatiles: volatileList(p), item: p.revealedItem || p.sheet?.itemName || '', itemRemoved: p.itemRemoved,
    ability: p.revealedAbility || p.sheet?.abilityName || '', moves: names.map(name => ({name, type: v.moveTypes?.[name]})),
    mega: p.mega, active: p.active, label};
}

// newFrom: during playback, the index (among all events) of the first event
// the current step added; those slide in.
function log(v, newFrom = null) {
  const modes = ['all', 'key', 'raw', ...(Array.isArray(v.debug) ? ['debug'] : [])];
  if (!modes.includes(mode)) mode = 'all';
  let content;
  if (mode === 'raw') content = `<pre class="log">${E(v.log.join('\n'))}</pre>`;
  else if (mode === 'debug') {
    content = '<div class="log">' + (v.debug.length ? v.debug.map(t => `<details open><summary>Turn ${E(t.turn)} · ${E(v.names?.[t.side] || t.side)} · ${E(t.ms.toFixed(2))} ms</summary><p>Selected: ${E(t.decision.actionId)}</p><pre>${E(JSON.stringify({profile: t.decision.profile, config: t.decision.config, weights: t.decision.weights, predictions: t.decision.predictions, speedEstimates: t.decision.speedEstimates, history: t.decision.history, candidates: t.decision.candidates, metrics: t.decision.metrics}, null, 2))}</pre></details>`).join('') : '<p>Resolved-turn traces appear here after the opponent has acted.</p>') + '</div>';
  } else content = commentary(v.log, {perspective: v.perspective, names: v.names}, mode === 'key', newFrom);
  return `<section class="card"><h2>Battle commentary</h2><div class="row wrap">${modes.map(m => btn({all: 'All events', key: 'Key events', raw: 'Raw', debug: 'AI Debug'}[m], 'log:' + m, false, mode === m ? 'primary small' : 'small')).join('')}</div>${content}</section>`;
}

function commentary(lines, opts, key = mode === 'key', newFrom = null) {
  let n = 0;
  return '<div class="log battle-log">' + formatCommentary(lines, opts).map(g => {
    const ev = g.events.map(e => ({...e, fresh: newFrom != null && n++ >= newFrom})).filter(e => !key || e.key);
    return `<div class="battle-turn"><h3>${E(g.title)}</h3>${ev.map(e => `<div class="log-event log-${E(e.kind)}${e.fresh ? ' log-new' : ''}">${E(e.text)}</div>`).join('')}</div>`;
  }).join('') + '</div>';
}

const eventCount = (lines, opts) => formatCommentary(lines, opts).reduce((n, g) => n + g.events.length, 0);

function inspector(v) {
  const p = v.opponent.pokemon.find(q => q.id === pin) || v.activeOpp.find(q => q && !q.fainted) || v.opponent.pokemon[0];
  return `<section class="card"><h2>Opponent's team</h2>${btn('Follow active', 'follow', !pin, 'small')}
    <div class="row wrap section">${v.opponent.pokemon.map(q => btn(q.species + (q.fainted ? ' ✕' : ''), 'inspect:' + q.id, false, q.id === p?.id ? 'primary small' : 'small')).join('')}</div>
    <div class="section">${p ? monCard({...oppMon(v, p), stats: null}) + `<p class="tb-hint">Nature: ${E(p.sheet?.nature || 'Unrevealed')}. ${p.sheet ? 'Moves, item and ability from the open team sheet.' : 'Only what has been revealed.'}</p>` : '<p>Nothing revealed.</p>'}</div></section>`;
}

// What the scene shows: the active Pokémon's cards, the benches and the
// field timers. Turn playback builds its own (playbackBoard).
function sceneBoard(v) {
  return {timers: v.timers, own: v.activeOwn.map((p, i) => ownMon(v, p, i, i ? 'Right' : 'Left')),
    foes: v.activeOpp.map((p, i) => oppMon(v, p, i ? 'Right' : 'Left')),
    oppBench: v.opponent.pokemon.filter(p => !p.active && (p.seen || p.fainted)),
    ownBench: v.own.filter(p => !p.active && p.hp != null).map(p => ({...p, status: p.status === 'fnt' ? null : p.status}))};
}

function scene(v, {timers: t, own, foes, oppBench, ownBench} = sceneBoard(v)) {
  const opp = v.perspective === 'p1' ? 'p2' : 'p1';
  const oppName = v.opponentTrainer ? `${v.opponentTrainer.flag || ''} ${v.opponentTrainer.name}` : v.names?.[opp] || 'Opponent';
  const bench = list => list.map(m => `<span class="bench-mon ${m.fainted ? 'fainted' : ''}" title="${E(m.species)}">${E(m.species)}${m.fainted ? ' ✕' : m.hp != null && m.hp < 100 ? ' ' + m.hp + '%' : ''}${m.status && m.status !== 'fnt' ? ' ' + statusTag(m.status) : ''}</span>`).join('');
  return `<section class="card scene ${fieldTint(t)}">${fieldBar(t)}
    <div class="side opp"><div class="side-head"><strong>${E(oppName)}</strong>${sideConditions(t?.sides?.[opp])}</div>
      <div class="scene-pair">${foes.map(m => monCard(m)).join('')}</div>${oppBench.length ? `<div class="bench">${bench(oppBench)}</div>` : ''}</div>
    <div class="side own"><div class="side-head"><strong>You</strong>${sideConditions(t?.sides?.[v.perspective])}</div>
      <div class="scene-pair">${own.map(m => monCard(m)).join('')}</div>${ownBench.length ? `<div class="bench">${bench(ownBench)}</div>` : ''}</div>
  </section>`;
}

// ---- Choosing ----

const moveIndex = part => (part.kind === 'move' ? Number(part.id.split(' ')[1]) : null);

// The part chosen for slot i, or null. A slot with only Pass passes.
function chosenPart(v, i) {
  const list = v.slots?.[i] || [];
  if (list.length === 1 && list[0].kind === 'pass') return list[0];
  const p = pick[i];
  // A replacement with no one left to bring in once the other slot has
  // picked: this slot stays empty.
  if (!p && v.forced && list.some(x => x.kind === 'pass')) {
    const taken = pick[1 - i]?.kind === 'switch' ? pick[1 - i].teamSlot : null;
    if (list.every(x => x.kind === 'pass' || x.teamSlot === taken)) return list.find(x => x.kind === 'pass');
  }
  if (!p) return null;
  if (p.kind === 'switch') return list.find(x => x.kind === 'switch' && x.teamSlot === p.teamSlot) || null;
  if (p.kind === 'pass') return list.find(x => x.kind === 'pass') || null;
  const options = list.filter(x => moveIndex(x) === p.index && !!x.mega === mega[i]);
  if (options.length === 1) return options[0];
  return options.find(x => x.targetLoc === p.target) || null;
}

// Whether part (an id) can go in slot i with what the other slot has chosen.
function fits(v, i, id) {
  const other = chosenPart(v, 1 - i)?.id;
  return v.actions.some(a => a.parts?.[i]?.id === id && (other == null || a.parts[1 - i].id === other));
}

function targetLabel(v, loc) {
  if (loc > 0) return `${v.activeOpp[loc - 1]?.species || 'Foe'} (foe ${loc === 1 ? 'left' : 'right'})`;
  const i = -loc - 1;
  return `${v.activeOwn[i]?.species || 'Ally'} (${i === v.slotOf ? 'self' : 'ally'})`;
}

function describePart(v, i, part) {
  if (part.kind === 'pass') return 'Pass';
  if (part.kind === 'switch') return `Switch to ${v.own[part.teamSlot]?.species || part.species}`;
  return `${part.mega ? 'Mega Evolve, ' : ''}${part.name}${part.targetLoc != null ? ' → ' + targetLabel({...v, slotOf: i}, part.targetLoc) : ''}`;
}

function slotPanel(v, i) {
  const list = v.slots?.[i] || [];
  const me = v.activeOwn[i];
  const head = me ? me.species : `Slot ${i + 1}`;
  if (!list.length || (list.length === 1 && list[0].kind === 'pass')) {
    return `<div class="slot-panel done"><h3>${E(head)}</h3><p class="muted">${v.forced ? 'No replacement needed.' : 'No action this turn.'}</p></div>`;
  }
  const part = chosenPart(v, i);
  const switches = list.filter(x => x.kind === 'switch');
  const canMega = list.some(x => x.mega);
  const other = chosenPart(v, 1 - i);
  const benchButton = x => {
    const p = v.own[x.teamSlot];
    return `<button data-double="switch:${i}:${x.teamSlot}" class="bench-pick ${pick[i]?.kind === 'switch' && pick[i].teamSlot === x.teamSlot ? 'selected' : ''}" ${fits(v, i, x.id) ? '' : 'disabled'}>
      <strong>${E(p?.species || x.species)}</strong><span>${typeTags(p?.types)}</span><small>${p?.hp ?? '?'}%${p?.status && p.status !== 'fnt' ? ' · ' + E(STATUS[p.status]?.[0] || p.status) : ''}</small></button>`;
  };
  if (v.forced) {
    const empty = part?.kind === 'pass';
    return `<div class="slot-panel ${part ? 'done' : ''}"><h3>Replace ${E(head)}</h3><div class="bench-grid">${switches.map(benchButton).join('')}</div>
      ${list.some(x => x.kind === 'pass') ? `<div class="row">${btn('Leave empty', `pass:${i}`, !fits(v, i, 'pass'), empty ? 'small primary' : 'small')}${empty ? '<span class="green">Stays empty</span>' : ''}</div>` : ''}</div>`;
  }
  const slotMoves = v.moveSlots?.[i]?.moves || [];
  const moveButton = m => {
    const parts = list.filter(x => moveIndex(x) === m.index && !!x.mega === mega[i]);
    const ok = parts.some(x => fits(v, i, x.id));
    const why = m.disabled ? 'Disabled' : m.pp === 0 ? 'No PP left' : !parts.length ? 'Unavailable' : '';
    const meta = [m.type, m.category, m.basePower ? m.basePower : ''].filter(Boolean).join(' · ');
    return `<button data-double="move:${i}:${m.index}" class="move-btn ${pick[i]?.kind === 'move' && pick[i].index === m.index ? 'selected' : ''}" style="--type:${TYPE_COLORS[m.type] || '#47637a'}" ${ok ? '' : 'disabled'} title="${E(why)}">
      <strong>${E(m.name)}</strong><small>${E(meta)}</small><small class="pp ${m.pp != null && m.maxpp && m.pp / m.maxpp <= 0.25 ? 'low' : ''}">${m.pp == null ? '' : `PP ${m.pp}/${m.maxpp}`}${why ? ' · ' + why : ''}</small></button>`;
  };
  // Moves the request offers that the move list lacks (Struggle, Recharge).
  const extra = list.filter(x => x.kind === 'move' && !slotMoves.some(m => m.index === moveIndex(x)) && !x.mega)
    .map(x => btn(x.name || x.label, `move:${i}:${moveIndex(x)}`, !fits(v, i, x.id), pick[i]?.index === moveIndex(x) ? 'primary small' : 'small')).join('');
  let targets = '';
  if (pick[i]?.kind === 'move') {
    const options = list.filter(x => moveIndex(x) === pick[i].index && !!x.mega === mega[i]);
    if (options.length > 1) {
      targets = `<div class="target-row"><span class="tiny">Target</span>${options.map(x => btn(targetLabel({...v, slotOf: i}, x.targetLoc), `target:${i}:${x.targetLoc}`, !fits(v, i, x.id),
        pick[i].target === x.targetLoc ? 'primary small' : 'small')).join('')}</div>`;
    }
  }
  const megaBox = canMega ? `<label class="mega-tick ${other?.mega ? 'muted' : ''}"><input type="checkbox" data-double="mega:${i}" ${mega[i] ? 'checked' : ''} ${other?.mega ? 'disabled' : ''}> Mega Evolve</label>` : '';
  const switchMenu = menu[i] === 'switch';
  const summary = part ? describePart(v, i, part) : pick[i]?.kind === 'move' ? 'Pick a target' : 'Pick a move or switch';
  return `<div class="slot-panel ${part ? 'done' : ''}"><div class="row between"><h3>${E(head)}</h3>${megaBox}</div>
    ${switchMenu ? `<div class="bench-grid">${switches.map(benchButton).join('') || '<p class="muted">No one to switch to.</p>'}</div>`
      : `<div class="move-grid">${slotMoves.map(moveButton).join('')}${extra}</div>${targets}`}
    <div class="row slot-foot">${switches.length || switchMenu ? btn(switchMenu ? 'Back to moves' : 'Switch', `menu:${i}`, false, 'small') : ''}<span class="${part ? 'green' : 'muted'}">${E(summary)}</span></div></div>`;
}

const header = (v, label, forfeit = v.canForfeit) => `<section class="notice"><div class="row between"><strong>${E(v.match)}</strong><span class="row">${v.canReport ? reportButton({source: 'live', turn: v.phase === 'move' && v.turn > 1 ? v.turn - 1 : v.turn}) : ''}${btn('Forfeit match', 'forfeit', !forfeit, 'small')}</span></div>
    <p>Champions Reg ${/regm([a-z])$/.test(v.formatId || '') ? 'M-' + v.formatId.at(-1).toUpperCase() : 'M-A'} · ${E(v.sheetMode || 'closed')} sheets · ${E(label)}</p>${v.choiceError ? `<p class="red">${E(v.choiceError)}</p>` : ''}</section>${report.open && report.target?.source === 'live' ? reportPanel() : ''}`;

// ---- Reports ----

// The Report button opens a form under the battle header (live battles and
// the game-end view) or above a replay. Sending it saves the report in
// saves/reports/ and, with a token set, files a GitHub issue
// (src/report/, server route /api/report).
const report = {open: false, target: null, category: 'ai', note: '', about: '', turn: '', sending: false, result: null, error: null};
const reportTargets = new Map();
function reportButton(target) {
  const key = JSON.stringify(target);
  reportTargets.set(key, target);
  return btn('Report', 'report:open:' + key, false, 'small', 'Report a bug or odd AI behaviour');
}
function reportPanel() {
  const r = report, t = r.target;
  const result = r.result ? `<p class="green">Saved to <code>${E(r.result.file)}</code>.${r.result.issue ? ` Filed as <a href="${E(r.result.issue.url)}" target="_blank" rel="noopener">issue #${E(r.result.issue.number)}</a>.` : ''}</p>
      ${r.result.issueError ? `<p class="amber">GitHub issue not filed: ${E(r.result.issueError)}</p>` : !r.result.issue ? '<p class="muted">No GitHub issue: set POKEMON_REPORT_TOKEN to file one.</p>' : ''}` : '';
  return `<section class="card report-panel"><div class="row between"><h2>Report ${t.source === 'replay' ? 'this replay' : 'this battle'}</h2>${btn('Close', 'report:close', r.sending, 'small')}</div>
    <p class="muted">Saves the battle so far, your choices and the AI's plans, so the turn can be played again exactly.</p>
    <div class="row wrap"><label>Kind <select data-report="category">${[['ai', 'AI behaviour'], ['bug', 'Bug']].map(([k, l]) => `<option value="${k}" ${r.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Turn <input type="number" min="0" data-report="turn" value="${E(r.turn)}" style="width:5em"></label>
    <label>About <input data-report="about" value="${E(r.about)}" placeholder="Pokémon or move (optional)"></label></div>
    <textarea data-report="note" rows="4" placeholder="What looks wrong? What did you expect?">${E(r.note)}</textarea>
    <div class="row">${btn(r.sending ? 'Sending…' : 'Send report', 'report:send', r.sending, 'primary small')}</div>
    ${r.error ? `<p class="red">${E(r.error)}</p>` : ''}${result}</section>`;
}
async function reportAction(a, ctx) {
  if (a.startsWith('report:open:')) {
    const target = reportTargets.get(a.slice('report:open:'.length));
    if (!target) return;
    Object.assign(report, {open: true, target, turn: target.turn ?? '', note: '', about: '', result: null, error: null});
  } else if (a === 'report:close') {
    report.open = false;
  } else if (a === 'report:send' && report.open && !report.sending) {
    if (!report.note.trim()) { report.error = 'Write what looks wrong first.'; ctx.render(); return; }
    const t = report.target, turn = report.turn === '' ? null : Number(report.turn);
    report.sending = true; report.error = null; ctx.render();
    try {
      report.result = await ctx.report({...t, turn: Number.isInteger(turn) ? turn : null, category: report.category, note: report.note, about: report.about});
      report.note = '';
    } catch (e) { report.error = e.message; }
    report.sending = false;
  }
  ctx.render();
}

// v.locked: the person's choice is sent and the opponent is deciding
// (heldBattle). The view shows as it was, with a waiting panel in place of
// the choices.
export function renderDoubles(v) {
  if (!v.locked && shown !== v.token) {
    shown = v.token;
    if (locked && locked.view.token !== v.token) locked = null;
    play = startPlayback(lastView, v);
    lastView = v.ended ? null : v;
  }
  if (!v.locked && play?.token === v.token && !play.done) return renderPlayback(play);
  if (v.ended) return renderGameEnd(v);
  if (match !== v.matchId) { match = v.matchId; pin = null; mode = 'all'; token = null; }
  if (token !== v.token) { token = v.token; selection = []; pick = [null, null]; mega = [false, false]; menu = ['moves', 'moves']; }
  const top = header(v, v.phase === 'preview' ? 'Team preview' : 'Turn ' + v.turn, v.canForfeit && !v.locked);
  let content;
  if (v.phase === 'preview') {
    const chosen = 'team ' + selection.map(i => i + 1).join('');
    content = `<section class="card"><h2>Choose four Pokémon</h2><p>Click in order: lead left, lead right, then two in the back. Click again to deselect.</p>
      <div class="preview-teams">
        <h3 class="preview-head own">Your team <span class="muted">${selection.length}/4 chosen</span></h3>
        <h3 class="preview-head opponent">Opponent's team <span class="muted">${E(v.sheetMode || 'closed')} sheet</span></h3>
        ${Array.from({length: Math.max(v.own.length, v.opponent.pokemon.length)}, (_, i) => {
          const j = selection.indexOf(i), p = v.own[i], o = v.opponent.pokemon[i];
          const mine = p ? `<button class="doubles-pick ${j >= 0 ? 'selected' : ''}" data-double="pick:${i}">${monCard(ownMon(v, p, i, j < 0 ? 'Not selected' : j < 2 ? `Lead ${j ? 'right' : 'left'}` : `Back ${j - 1}`))}</button>` : '';
          // Open sheets show natures (publicSheet), so the preview lists them.
          // Each opponent tile shares its grid row with one of yours, so the pair is the same height.
          return `<div class="preview-cell own" style="--row:${i + 2}">${mine}</div><div class="preview-cell opponent" style="--row:${i + 2}">${o ? monCard({...oppMon(v, o), nature: o.sheet?.nature}) : ''}</div>`;
        }).join('')}
      </div>
      ${v.locked ? waiting(v, 'Team locked in') : `<div class="row section">${btn('Confirm four', 'preview', selection.length !== 4 || !v.actions.some(a => a.id === chosen), 'primary')}${btn('Clear', 'clear')}</div>`}</section>`;
  } else {
    const joint = v.actions.find(a => a.parts && a.parts.every((p, i) => p.id === chosenPart(v, i)?.id));
    content = v.locked ? `${scene(v)}<section class="card section">${waiting(v, v.forced ? 'Replacements locked in' : 'Moves locked in')}</section>` : `${scene(v)}<section class="card section"><h2>${v.forced ? 'Choose replacements' : 'Choose your actions'}</h2>
      <div class="slot-grid">${[0, 1].map(i => slotPanel(v, i)).join('')}</div>
      <div class="row section">${btn('Confirm', 'joint', !joint, 'primary')}${btn('Clear', 'clear')}${v.actions.filter(a => a.kind === 'default').map(() => btn('Automatic legal choice', 'automatic', false, 'primary')).join('')}</div></section>`;
  }
  if (v.phase === 'preview') return top + content;
  return top + `<div class="battle-layout"><div>${content}</div><aside class="battle-information">${inspector(v)}<div class="section">${log(v)}</div></aside></div>`;
}

// ---- Turn playback ----

// What the person locked in, while the opponent decides.
function waiting(v, title) {
  const parts = locked?.auto ? ['Automatic legal choice'] : v.phase === 'preview' ? []
    : [0, 1].map(i => {
      const part = chosenPart(v, i);
      return part && part.kind !== 'pass' ? `${v.activeOwn[i]?.species || 'Slot ' + (i + 1)}: ${describePart(v, i, part)}` : null;
    }).filter(Boolean);
  return `<div class="locked-in"><h2>${E(title)}</h2>${parts.map(x => `<p>${E(x)}</p>`).join('')}
    <p class="muted">Waiting for ${E(v.opponentTrainer?.name || 'your opponent')}…</p><div class="progress"><i></i></div></div>`;
}

// The view to show while the person's choice is with the server, or null.
export function heldBattle() {
  return locked ? {...locked.view, locked: true} : null;
}

// Plays the lines that take base (the view the person chose on) to v (the
// next view, or the end of the game). null when there is nothing to play.
function startPlayback(base, v) {
  if (play) clearTimeout(play.timer);
  if (!base || !v || base.matchId !== v.matchId || base.game !== v.game || (!v.ended && v.phase === 'preview')) return null;
  const lines = v.ended ? lastTurnLines(v.replay?.log, base.turn) : newLines(base.log, v.log);
  if (!lines?.length) return null;
  const steps = playbackSteps(startState(base), lines);
  if (!steps.some(x => x.delay)) return null;
  const p = {token: v.token, base, view: v, lines, steps, i: 0, done: false, timer: null};
  const next = () => {
    p.timer = setTimeout(() => {
      if (play !== p || p.done) return;
      if (p.i >= p.steps.length - 1) p.done = true;
      else { p.i++; next(); }
      ui?.render();
    }, p.steps[p.i].delay / speed);
  };
  next();
  return p;
}

// The scene at a playback step: cards from the views (types, item, ability,
// moves, stats) with the step's HP, status, stat stages and form.
function playbackBoard(p, step) {
  const {base, view} = p, s = step.state, own = s.perspective, opp = own === 'p1' ? 'p2' : 'p1';
  const sources = view.ended ? [base] : [base, view];
  const listOf = (v, side) => (side === own ? v.own : v.opponent?.pokemon) || [];
  const find = m => {
    for (const v of sources) {
      const list = listOf(v, m.side), i = list.findIndex(q => (q.name != null ? q.name === m.name : q.species === m.species));
      if (i >= 0) return {v, q: list[i], i};
    }
    return null;
  };
  const typesOf = species => {
    for (const v of sources) for (const q of [...(v.own || []), ...(v.opponent?.pokemon || []), ...(v.activeOpp || [])]) if (q?.species === species) return q.types;
    return null;
  };
  const card = (key, label) => {
    const m = s.mons[key];
    if (!m) return null;
    const hit = find(m);
    const c = hit ? (m.side === own ? ownMon(hit.v, hit.q, hit.i, label) : oppMon(hit.v, hit.q, label)) : {species: m.species, types: []};
    const exact = m.side === own && m.current != null && m.max;
    return {...c, species: m.species, types: typesOf(m.species) || c.types, hp: m.fainted ? 0 : m.hp, hpText: exact ? `${m.current}/${m.max}` : '',
      current: exact ? m.current : null, max: exact ? m.max : null, status: m.status, fainted: m.fainted, boosts: m.boosts,
      volatiles: m.volatiles, mega: m.mega, active: true, label, anim: step.anim[key] || null};
  };
  // Your bench is the four you brought (the preview lists all six).
  const brought = view.ended ? null : new Set(view.own.map(q => q.name));
  const bench = side => Object.entries(s.mons).filter(([k, m]) => m.side === side && !s.board[side].includes(k) && (m.seen || m.fainted)
    && (side !== own || !brought || brought.has(m.name))).map(([, m]) => ({species: m.species, hp: m.fainted ? 0 : m.hp, status: m.status, fainted: m.fainted}));
  const t = base.timers || {}, before = [t.weather, t.terrain, ...(t.field || []), ...(t.sides?.p1 || []), ...(t.sides?.p2 || [])].filter(Boolean);
  const fresh = new Set(step.field);
  const timer = name => ({...(before.find(c => c.name === name) || {name}), fresh: fresh.has(name)});
  return {timers: {weather: s.field.weather ? timer(s.field.weather) : null, terrain: s.field.terrain ? timer(s.field.terrain) : null,
    field: s.field.field.map(timer), sides: {p1: s.field.sides.p1.map(timer), p2: s.field.sides.p2.map(timer)}},
  own: s.board[own].map((k, i) => card(k, i ? 'Right' : 'Left')), foes: s.board[opp].map((k, i) => card(k, i ? 'Right' : 'Left')),
  ownBench: bench(own), oppBench: bench(opp)};
}

function renderPlayback(p) {
  const {base, view} = p, step = p.steps[p.i];
  const opts = {perspective: base.perspective, names: base.names};
  const shownLines = [...base.log, ...p.lines.slice(0, step.lines)];
  const newFrom = eventCount([...base.log, ...p.lines.slice(0, p.i ? p.steps[p.i - 1].lines : 0)], opts);
  const what = base.phase === 'preview' ? 'Leads' : base.phase === 'switch' ? 'Replacements' : `Turn ${base.turn}`;
  const panel = `<section class="card section playback"><div class="row between"><h2>${E(what)}</h2>
    <div class="row">${btn(speed === 2 ? 'Speed: fast' : 'Speed: normal', 'play:speed', false, 'small')}${btn('Skip', 'play:skip', false, 'small primary')}</div></div>
    <div class="bar playback-progress"><i style="width:${Math.round(100 * (p.i + 1) / p.steps.length)}%"></i></div></section>`;
  animatePlayback();
  return header(view.ended ? base : view, what, !view.ended && view.canForfeit)
    // The commentary goes first while the turn plays, so its newest lines
    // stay beside the board.
    + `<div class="battle-layout"><div>${scene(base, playbackBoard(p, step))}${panel}</div>
    <aside class="battle-information">${log({...base, log: shownLines}, newFrom)}<div class="section">${inspector(base)}</div></aside></div>`;
}

// Once a playback step is on the page: slide its HP bars and count its HP.
function animatePlayback() {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => {
    for (const el of document.querySelectorAll('[data-hp-to]')) {
      el.style.transitionDuration = 0.6 / speed + 's';
      el.getBoundingClientRect();
      el.style.width = el.dataset.hpTo + '%';
    }
    for (const el of document.querySelectorAll('[data-count]')) {
      const c = JSON.parse(el.dataset.count), start = performance.now(), ms = 600 / speed;
      const frame = now => {
        const k = Math.min(1, (now - start) / ms), e = 1 - (1 - k) ** 2;
        const at = (a, b) => Math.round(a + (b - a) * e);
        if (!el.isConnected) return;
        el.textContent = (c.max ? `${at(c.curFrom, c.curTo)}/${c.max} · ` : '') + `${at(c.from, c.to)}%`;
        if (k < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
  });
}

function playAction(a) {
  if (a === 'play:speed') {
    speed = speed === 2 ? 1 : 2;
    try { globalThis.localStorage?.setItem('pm-turn-speed', String(speed)); } catch { /* no storage */ }
  }
  if (a === 'play:skip' && play) { clearTimeout(play.timer); play.done = true; }
  ui?.render();
}

// ---- End of a game ----

// The final board and how the last turn played out, until the person
// continues. They can step back through the game like a replay.
function renderGameEnd(v) {
  const r = v.replay, res = v.result;
  const head = `<section class="notice"><div class="row between"><div><strong>${E(v.match)}</strong><p>${E(res.text)}</p></div>
    <span class="row">${v.canReport ? reportButton({source: 'live', turn: res.turns}) : ''}${btn(res.matchOver ? 'Finish match' : `Continue to game ${v.game + 1}`, 'continue', false, 'primary')}</span></div></section>`;
  return head + (report.open && report.target?.source === 'live' ? reportPanel() : '') + `<div class="section">${renderReplay(r, null, {startAtEnd: true, reportable: false})}</div>`;
}

// ---- Replays ----

const replay = {key: null, frame: 0, playing: null, all: false};

// r: the server's replay ({frames, moveTypes, log, names, p1, p2, winner,
// turns, label, game, teams}). close: the action that closes the viewer.
export function renderReplay(r, close, {startAtEnd = false, reportable = !!ui?.report} = {}) {
  const key = `${r.event}|${r.match}|${r.game}${startAtEnd ? '|end' : ''}`;
  if (replay.key !== key) { stopReplay(); Object.assign(replay, {key, frame: startAtEnd ? Math.max(0, (r.frames?.length || 1) - 1) : 0, all: false}); }
  const frames = r.frames || [];
  if (!frames.length) return '<p>This replay has no turns to show.</p>';
  replay.frame = Math.max(0, Math.min(frames.length - 1, replay.frame));
  const f = frames[replay.frame], next = frames[replay.frame + 1];
  const names = {p1: r.names?.[r.p1] || 'Player 1', p2: r.names?.[r.p2] || 'Player 2'};
  const side = s => {
    const d = f.sides[s];
    const sheet = r.sheets?.[r[s]] || null;
    const mons = d.mons.map((m, i) => withSheet({...m, moves: (m.moves || []).map(name => ({name, type: r.moveTypes?.[name]})), active: d.active.includes(i)}, sheet));
    const bench = mons.filter(m => !m.active && (m.seen || m.fainted));
    const unseen = mons.filter(m => !m.seen && !m.fainted).length;
    return `<div class="side ${s === 'p2' ? 'opp' : 'own'}"><div class="side-head"><strong>${E(names[s])}</strong>${r.teams?.[r[s]] ? `<span class="muted">${E(r.teams[r[s]])}</span>` : ''}${sideConditions(f.timers?.sides?.[s])}</div>
      <div class="scene-pair">${d.active.map((i, slot) => monCard(i == null ? null : {...mons[i], label: slot ? 'Right' : 'Left'})).join('')}</div>
      <div class="bench">${bench.map(m => `<span class="bench-mon ${m.fainted ? 'fainted' : ''}">${E(m.species)}${m.fainted ? ' ✕' : m.hp != null && m.hp < 100 ? ' ' + m.hp + '%' : ''}${m.status ? ' ' + statusTag(m.status) : ''}</span>`).join('')}${unseen ? `<span class="bench-mon muted">${unseen} not shown</span>` : ''}</div></div>`;
  };
  const title = f.end ? 'End of the game' : f.turn === 0 ? 'Team preview' : `Start of turn ${f.turn}`;
  // What led to this board: the previous frame's turn (the leads before
  // turn 1, the last turn and the result at the end).
  const prev = frames[replay.frame - 1];
  const events = prev ? r.log.slice(prev.from, f.from) : [];
  const heading = f.end ? `Turn ${prev?.turn ?? f.turn} and the result` : f.turn === 0 ? 'Team preview' : f.turn === 1 ? 'Leads' : `Turn ${f.turn - 1}`;
  const controls = `<div class="row replay-controls">${btn('⏮', 'rp:first', replay.frame === 0, 'small', 'First')}${btn('◀ Prev', 'rp:prev', replay.frame === 0, 'small')}
    ${btn(replay.playing ? 'Pause' : 'Play', 'rp:play', false, 'small primary')}${btn('Next ▶', 'rp:next', replay.frame >= frames.length - 1, 'small')}${btn('⏭', 'rp:last', replay.frame >= frames.length - 1, 'small', 'Last')}
    <input type="range" min="0" max="${frames.length - 1}" value="${replay.frame}" data-double="rp:seek" aria-label="Turn"><span class="tiny">${E(title)}</span>
    ${reportable && r.event && r.match != null ? reportButton({source: 'replay', event: r.event, match: r.match, game: r.game, turn: f.end ? (prev?.turn ?? f.turn) : Math.max(0, f.turn - 1)}) : ''}</div>
    ${reportable && report.open && report.target?.source === 'replay' ? reportPanel() : ''}`;
  return `${controls}<div class="battle-layout section"><div><section class="card scene ${fieldTint(f.timers)}">${fieldBar(f.timers)}${side('p2')}${side('p1')}</section></div>
    <aside class="battle-information"><section class="card"><div class="row between"><h2>${replay.all ? 'Whole game' : E(heading)}</h2>${btn(replay.all ? 'This turn' : 'Whole game', 'rp:all', false, 'small')}</div>
    ${replay.all ? commentary(r.log, {names}, false) : f.turn === 0 && !f.end ? `<p class="muted">${r.sheets ? 'Both players see each other\'s open team sheets below.' : 'The players pick their four.'} Step forward to see the leads.</p>`
      : (f.end ? endSummary(r) : '') + commentary(events, {names}, false)}</section>${f.end ? recapCard(r, names, key) : ''}${close ? `<div class="section">${close}</div>` : ''}</aside></div>
    ${r.sheets ? `<section class="card section"><h2>Open team sheets</h2><div class="grid">${['p1', 'p2'].map(s => sheetList(names[s], r.sheets[r[s]])).join('')}</div></section>` : ''}`;
}

// ---- Game recap (the last frame of a replay) ----

// Damage dealt and received, boosts given to its own side and drops given to
// opponents, per Pokémon (game-recap.mjs). Hovering or selecting a row splits
// its bars by the Pokémon on the other end.
const recapState = {tab: 'damage', sel: null, key: null};
// Breakdown colours by Pokémon, kept clear of the Dealt and Received bars' blue and orange.
const RECAP_SERIES = ['#00a888', '#d28e05', '#e24d8b', '#9887ef'];
const RECAP_SELF = '#b7c4cc', RECAP_REST = '#6f7f8c';
const RECAP_TABS = [['damage', 'Damage'], ['boosts', 'Boosts to allies'], ['drops', 'Drops to foes']];
const STAT_SHORT = {atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', accuracy: 'Acc', evasion: 'Eva'};

function recapCard(r, names, key) {
  if (recapState.key !== key) Object.assign(recapState, {key, sel: null});
  const rc = gameRecap(r.log);
  const by = new Map(rc.mons.map(m => [m.id, m]));
  const mine = r.perspective || 'p1';
  const order = [mine, mine === 'p1' ? 'p2' : 'p1'];
  // Each side's Pokémon keep one colour in every breakdown, in the order they appeared.
  const color = new Map();
  for (const s of order) rc.mons.filter(m => m.side === s).forEach((m, i) => color.set(m.id, RECAP_SERIES[i % RECAP_SERIES.length]));
  const label = id => id === 'self' ? 'Itself' : id === 'other' ? 'Weather, status, hazards' : by.get(id)?.species || id;
  const swatch = id => color.get(id) || (id === 'self' ? RECAP_SELF : RECAP_REST);
  const tab = recapState.tab;
  const fmt = v => Math.round(v) + (tab === 'damage' ? '%' : '');
  // parts: [[id, value]] largest first; the bar splits into them when open.
  const barOf = (total, parts, max, cls) => {
    const w = max ? 100 * total / max : 0;
    const segs = parts.filter(([, v]) => v > 0).map(([id, v]) => `<i style="flex:${v};--c:${swatch(id)}" title="${E(label(id))}: ${fmt(v)}"></i>`).join('');
    return `<div class="recap-bar ${cls}"><span class="recap-track"><span class="recap-fill" style="width:${w.toFixed(1)}%">${segs}</span></span><b>${fmt(total)}</b></div>`;
  };
  const sorted = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
  // One row per Pokémon in a shared grid, so every list's names line up in one column.
  const list = (title, parts) => parts.map(([id, v], i) => `<span class="recap-head">${i ? '' : E(title)}</span><span class="recap-key"><i style="background:${swatch(id)}"></i>${E(label(id))}</span><b>${fmt(v)}</b>`).join('');
  const stats = o => sorted(o).map(([k, v]) => `${STAT_SHORT[k] || k} ${tab === 'drops' ? '−' : '+'}${v}`).join(', ');
  let max = 0;
  for (const m of rc.mons) max = Math.max(max, tab === 'damage' ? Math.max(m.dealt, m.received) : tab === 'boosts' ? m.boosts : m.drops);
  const rows = order.map(s => {
    const ms = rc.mons.filter(m => m.side === s);
    if (!ms.length) return '';
    return `<div class="recap-side">${E(names[s])}</div>` + ms.map(m => {
      const on = recapState.sel === m.id;
      let bars, detail;
      if (tab === 'damage') {
        bars = barOf(m.dealt, sorted(m.dealtTo), max, 'dealt') + barOf(m.received, sorted(m.receivedFrom), max, 'received');
        const dealt = list('Dealt to', sorted(m.dealtTo)), got = list('Received from', sorted(m.receivedFrom));
        detail = dealt + (dealt && got ? '<hr class="recap-sep">' : '') + got;
      } else {
        const to = tab === 'boosts' ? m.boostsTo : m.dropsTo, total = tab === 'boosts' ? m.boosts : m.drops;
        bars = barOf(total, sorted(to), max, tab);
        detail = total ? list(tab === 'boosts' ? 'Given to' : 'Taken from', sorted(to).map(([id, v]) => [id === m.id ? 'self' : id, v]))
          + `<hr class="recap-sep"><span class="recap-head">Stats</span><span class="muted recap-stats">${stats(tab === 'boosts' ? m.boostStats : m.dropStats)}</span>` : '';
      }
      return `<button class="recap-row${on ? ' on' : ''}" data-double="rp:recap-sel:${E(m.id)}" aria-pressed="${on}"><span class="recap-name">${E(m.species)}</span><span class="recap-bars">${bars}</span>
        ${detail ? `<span class="recap-detail">${detail}</span>` : ''}</button>`;
    }).join('');
  }).join('');
  const legend = tab === 'damage' ? `<div class="recap-legend"><span><i class="dealt"></i>Dealt</span><span><i class="received"></i>Received</span></div>` : '';
  const note = {damage: 'HP taken off, in % of the target\'s max HP: 100% is one full HP bar. Click a Pokémon to split its bars by who took or dealt the damage.',
    boosts: 'Stat stages raised on itself or its partner (moves, abilities, items). Click a Pokémon for who got them.',
    drops: 'Stat stages lowered on opponents (moves and abilities such as Intimidate). Click a Pokémon for who lost them.'}[tab];
  return `<section class="card section recap"><div class="row between"><h2>Game recap</h2></div>
    <div class="row recap-tabs" role="tablist">${RECAP_TABS.map(([k, t]) => btn(t, 'rp:recap-tab:' + k, false, k === tab ? 'small primary' : 'small')).join('')}</div>
    <p class="tb-hint">${note}</p>${legend}<div class="recap-chart">${rows}</div></section>`;
}

// A replay Pokémon with what its player's open team sheet shows filled in
// (item, ability, all four moves), as both players see it.
function withSheet(m, sheet) {
  const base = name => String(name || '').replace(/-Mega(-[XY])?$/, '');
  const entry = sheet?.find(x => x.species === m.species || base(x.species) === base(m.species));
  if (!entry) return m;
  const known = new Set((m.moves || []).map(x => x.name));
  return {...m, item: m.item || entry.item, ability: m.ability || entry.ability,
    moves: [...(m.moves || []), ...entry.moves.filter(x => !known.has(x.name))]};
}

// One player's open team sheet.
function sheetList(name, sheet) {
  if (!sheet) return `<div><h3>${E(name)}</h3><p class="muted">Not kept.</p></div>`;
  return `<div><h3>${E(name)}</h3>${sheet.map(x => `<div class="sheet-mon"><div class="row between"><strong>${E(x.species)}</strong><span>${typeTags(x.types)}</span></div>
    <small class="muted">${E([x.item && '@ ' + x.item, x.ability, x.nature && x.nature + ' nature'].filter(Boolean).join(' · '))}</small>
    <div class="mon-moves">${x.moves.map(m => `<span style="--type:${TYPE_COLORS[m.type] || '#47637a'}">${E(m.name)}</span>`).join('')}</div></div>`).join('')}</div>`;
}

// The last frame's panel: who won and how the game ended.
function endSummary(r) {
  const name = id => r.names?.[id] || id;
  const winner = r.winner ? `<strong>${E(name(r.winner))}</strong> won` : 'The game ended in a draw';
  const fainted = s => r.frames.at(-1).sides[s].mons.filter(m => m.fainted).length;
  const how = r.forfeit ? ' by forfeit' : r.turns ? ` after ${r.turns} turns` : '';
  const ko = r.winner ? ` Fainted: ${E(name(r.p1))} ${fainted('p1')}, ${E(name(r.p2))} ${fainted('p2')}.` : '';
  return `<p>${winner}${how}.${ko}</p>`;
}

function stopReplay() {
  if (replay.playing) clearInterval(replay.playing);
  replay.playing = null;
}

function replayAction(a, ctx, el) {
  const frames = ctx.replay?.()?.frames || [];
  const last = Math.max(0, frames.length - 1);
  if (a.startsWith('rp:recap-tab:')) { recapState.tab = a.slice(13); recapState.sel = null; ctx.render(); return true; }
  if (a.startsWith('rp:recap-sel:')) { const id = a.slice(13); recapState.sel = recapState.sel === id ? null : id; ctx.render(); return true; }
  switch (a) {
    case 'rp:first': replay.frame = 0; break;
    case 'rp:prev': replay.frame = Math.max(0, replay.frame - 1); break;
    case 'rp:next': replay.frame = Math.min(last, replay.frame + 1); break;
    case 'rp:last': replay.frame = last; break;
    case 'rp:seek': replay.frame = Math.max(0, Math.min(last, Number(el.value) || 0)); break;
    case 'rp:all': replay.all = !replay.all; break;
    case 'rp:play':
      if (replay.playing) { stopReplay(); break; }
      if (replay.frame >= last) replay.frame = 0;
      replay.playing = setInterval(() => {
        const now = ctx.replay?.()?.frames || [];
        if (!now.length || replay.frame >= now.length - 1) stopReplay();
        else replay.frame++;
        ctx.render();
      }, 1600);
      break;
    default: return false;
  }
  if (a !== 'rp:play') stopReplay();
  ctx.render();
  return true;
}

// ---- Events ----

// ctx: {battle(), render(), choose(token, choice), forfeit(token), replay()
// (the replay being shown, or null), report(payload) (sends a report; circuit
// career only)}.
export function installDoublesUI(ctx) {
  ui = ctx;
  // Report form fields are kept as typed, without a re-render.
  const field = e => { const el = e.target.closest?.('[data-report]'); if (el) report[el.dataset.report] = el.value; };
  document.addEventListener('input', field);
  document.addEventListener('change', e => {
    field(e);
    const el = e.target.closest?.('[data-double="rp:seek"]');
    if (el) replayAction('rp:seek', ctx, el);
  });
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-double]');
    if (!el || el.disabled) return;
    const a = el.dataset.double;
    if (a.startsWith('report:')) { await reportAction(a, ctx); return; }
    if (a.startsWith('rp:')) { if (a !== 'rp:seek') replayAction(a, ctx, el); return; }
    if (a.startsWith('play:')) { playAction(a); return; }
    const [kind, x, y] = a.split(':');
    // The commentary and the opponent panel work during playback and while
    // waiting too.
    if (kind === 'follow' || kind === 'inspect' || kind === 'log') {
      if (kind === 'log') mode = x; else pin = kind === 'inspect' ? a.slice(8) : null;
      ctx.render();
      return;
    }
    const v = ctx.battle();
    if (!v || v.gameType !== 'doubles') return;
    if (v.ended) { if (a === 'continue') await ctx.choose(v.token, 'continue'); return; }
    if (a === 'forfeit') {
      if (confirm('Forfeit this match? This records a loss.')) { locked = null; if (play) play.done = true; await ctx.forfeit(v.token); }
      return;
    }
    const i = Number(x);
    switch (kind) {
      case 'clear': selection = []; pick = [null, null]; mega = [false, false]; menu = ['moves', 'moves']; break;
      case 'pick': selection = selection.includes(i) ? selection.filter(j => j !== i) : selection.length < 4 ? [...selection, i] : selection; break;
      case 'move': {
        const index = Number(y);
        const options = (v.slots?.[i] || []).filter(p => moveIndex(p) === index && !!p.mega === mega[i]);
        const fitting = options.filter(p => fits(v, i, p.id));
        // One possible target (or none to pick): it is chosen with the move.
        pick[i] = {kind: 'move', index, target: fitting.length === 1 ? fitting[0].targetLoc : null};
        break;
      }
      case 'target': if (pick[i]?.kind === 'move') pick[i] = {...pick[i], target: y === 'null' ? null : Number(y)}; break;
      case 'mega': mega[i] = !mega[i]; if (mega[i]) mega[1 - i] = false; break;
      case 'menu': menu[i] = menu[i] === 'switch' ? 'moves' : 'switch'; break;
      case 'switch': pick[i] = {kind: 'switch', teamSlot: Number(y)}; break;
      case 'pass': pick[i] = {kind: 'pass'}; break;
      case 'preview': {
        const id = 'team ' + selection.map(j => j + 1).join('');
        if (v.actions.some(q => q.id === id)) { locked = {view: v}; await ctx.choose(v.token, id); }
        return;
      }
      case 'joint': {
        const q = v.actions.find(o => o.parts && o.parts.every((p, j) => p.id === chosenPart(v, j)?.id));
        if (q) { locked = {view: v}; await ctx.choose(v.token, q.id); }
        return;
      }
      case 'automatic': locked = {view: v, auto: true}; await ctx.choose(v.token, 'default'); return;
      default: return;
    }
    ctx.render();
  });
}
