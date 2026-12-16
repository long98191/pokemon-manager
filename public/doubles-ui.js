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
import {formatCommentary} from './battle-commentary.js';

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
const bar = hp => (hp == null ? '' : `<div class="bar battle-hp ${hpClass(hp)}"><i style="width:${Math.max(0, Math.min(100, Number(hp) || 0))}%"></i></div>`);

// ---- Shared pieces: field, conditions, Pokémon cards ----

function timer(c) {
  if (!c) return '';
  const turns = c.left == null ? '' : c.maxLeft ? `${c.left} or ${c.maxLeft} turns` : `${c.left} turn${c.left === 1 ? '' : 's'}`;
  return `<span class="cond">${E(c.name)}${c.layers > 1 ? ' ×' + c.layers : ''}${turns ? ` <b>${E(turns)}</b>` : ''}</span>`;
}

function fieldBar(t) {
  if (!t) return '';
  const all = [t.weather && {...t.weather, name: t.weather.name}, t.terrain, ...(t.field || [])].filter(Boolean);
  return `<div class="field-bar"><span class="tiny">Field</span>${all.length ? all.map(timer).join('') : '<span class="muted">Clear</span>'}</div>`;
}

const sideConditions = list => (list?.length ? list.map(timer).join('') : '');

// A Pokémon on the board or the bench. m: {species, types, hp, hpText,
// status, fainted, boosts, volatiles, item, ability, stats, moves: [{name,
// type}], mega, label}.
function monCard(m, {compact = false, empty = 'Empty'} = {}) {
  if (!m) return `<div class="scene-mon muted">${E(empty)}</div>`;
  const boosts = Object.entries(m.fainted ? {} : m.boosts || {}).filter(([, v]) => v)
    .map(([k, v]) => `<span class="boost ${v > 0 ? 'up' : 'down'}">${E(BOOSTS[k] || k)} ${v > 0 ? '+' : '−'}${Math.abs(v)}</span>`).join('');
  const vol = (m.fainted ? [] : m.volatiles || []).filter(x => !/^(transform|illusion)$/i.test(x)).map(x => `<span class="vol">${E(x)}</span>`).join('');
  const stats = m.stats ? `<div class="stat-line">${STATS.map(([k, label]) => {
    const b = m.fainted ? 0 : m.boosts?.[k] || 0, v = m.stats[k];
    return v == null ? '' : `<span class="${b > 0 ? 'up' : b < 0 ? 'down' : ''}" title="${label} ${v}${b ? ` at ${b > 0 ? '+' : ''}${b}` : ''}">${label} ${b ? boosted(v, b) : v}</span>`;
  }).join('')}</div>` : '';
  const facts = [m.item ? `@ ${m.item}${m.itemRemoved ? ' (gone)' : ''}` : '', m.ability || ''].filter(Boolean).join(' · ');
  const moves = !compact && m.moves?.length ? `<div class="mon-moves">${m.moves.map(x => `<span style="--type:${TYPE_COLORS[x.type] || '#47637a'}">${E(x.name)}</span>`).join('')}</div>` : '';
  const hp = m.fainted ? 'Fainted' : m.hp == null ? 'Not seen yet' : (m.hpText ? `${m.hpText} · ` : '') + `${m.hp}%`;
  return `<div class="scene-mon ${m.fainted ? 'fainted' : ''} ${m.active ? 'on-field' : ''}">
    ${m.label ? `<div class="tiny">${E(m.label)}</div>` : ''}
    <div class="row between"><strong>${E(m.species)}${m.mega ? ' <span class="vol">Mega</span>' : ''}</strong>${statusTag(m.status)}</div>
    <div>${typeTags(m.types)}</div>${bar(m.fainted ? 0 : m.hp)}<small>${E(hp)}</small>
    ${boosts || vol ? `<div class="chips">${boosts}${vol}</div>` : ''}
    ${facts && !compact ? `<small class="muted">${E(facts)}</small>` : ''}${compact ? '' : stats}${moves}</div>`;
}

// ---- Live battle ----

let token = null, match = null, pin = null, mode = 'all';
let selection = [];          // team preview picks, in order
let pick = [null, null];     // per slot: {kind: 'move', index, target} | {kind: 'switch', teamSlot}
let mega = [false, false], menu = ['moves', 'moves'];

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

function log(v) {
  const modes = ['all', 'key', 'raw', ...(Array.isArray(v.debug) ? ['debug'] : [])];
  if (!modes.includes(mode)) mode = 'all';
  let content;
  if (mode === 'raw') content = `<pre class="log">${E(v.log.join('\n'))}</pre>`;
  else if (mode === 'debug') {
    content = '<div class="log">' + (v.debug.length ? v.debug.map(t => `<details open><summary>Turn ${E(t.turn)} · ${E(v.names?.[t.side] || t.side)} · ${E(t.ms.toFixed(2))} ms</summary><p>Selected: ${E(t.decision.actionId)}</p><pre>${E(JSON.stringify({profile: t.decision.profile, config: t.decision.config, weights: t.decision.weights, predictions: t.decision.predictions, speedEstimates: t.decision.speedEstimates, history: t.decision.history, candidates: t.decision.candidates, metrics: t.decision.metrics}, null, 2))}</pre></details>`).join('') : '<p>Resolved-turn traces appear here after the opponent has acted.</p>') + '</div>';
  } else content = commentary(v.log, {perspective: v.perspective, names: v.names});
  return `<section class="card"><h2>Battle commentary</h2><div class="row wrap">${modes.map(m => btn({all: 'All events', key: 'Key events', raw: 'Raw', debug: 'AI Debug'}[m], 'log:' + m, false, mode === m ? 'primary small' : 'small')).join('')}</div>${content}</section>`;
}

function commentary(lines, opts, key = mode === 'key') {
  return '<div class="log battle-log">' + formatCommentary(lines, opts).map(g => {
    const ev = g.events.filter(e => !key || e.key);
    return `<div class="battle-turn"><h3>${E(g.title)}</h3>${ev.map(e => `<div class="log-event log-${E(e.kind)}">${E(e.text)}</div>`).join('')}</div>`;
  }).join('') + '</div>';
}

function inspector(v) {
  const p = v.opponent.pokemon.find(q => q.id === pin) || v.activeOpp.find(q => q && !q.fainted) || v.opponent.pokemon[0];
  return `<section class="card"><h2>Opponent's team</h2>${btn('Follow active', 'follow', !pin, 'small')}
    <div class="row wrap section">${v.opponent.pokemon.map(q => btn(q.species + (q.fainted ? ' ✕' : ''), 'inspect:' + q.id, false, q.id === p?.id ? 'primary small' : 'small')).join('')}</div>
    <div class="section">${p ? monCard({...oppMon(v, p), stats: null}) + `<p class="tb-hint">Nature: ${E(p.sheet?.nature || 'Unrevealed')}. ${p.sheet ? 'Moves, item and ability from the open team sheet.' : 'Only what has been revealed.'}</p>` : '<p>Nothing revealed.</p>'}</div></section>`;
}

function scene(v) {
  const opp = v.perspective === 'p1' ? 'p2' : 'p1';
  const t = v.timers;
  const own = v.activeOwn.map((p, i) => ownMon(v, p, i, i ? 'Right' : 'Left'));
  const foes = v.activeOpp.map((p, i) => oppMon(v, p, i ? 'Right' : 'Left'));
  const oppName = v.opponentTrainer ? `${v.opponentTrainer.flag || ''} ${v.opponentTrainer.name}` : v.names?.[opp] || 'Opponent';
  const bench = list => list.map(m => `<span class="bench-mon ${m.fainted ? 'fainted' : ''}" title="${E(m.species)}">${E(m.species)}${m.fainted ? ' ✕' : m.hp != null && m.hp < 100 ? ' ' + m.hp + '%' : ''}${m.status && m.status !== 'fnt' ? ' ' + statusTag(m.status) : ''}</span>`).join('');
  const oppBench = v.opponent.pokemon.filter(p => !p.active && (p.seen || p.fainted));
  const ownBench = v.own.filter(p => !p.active && p.hp != null);
  return `<section class="card scene">${fieldBar(t)}
    <div class="side opp"><div class="side-head"><strong>${E(oppName)}</strong>${sideConditions(t?.sides?.[opp])}</div>
      <div class="scene-pair">${foes.map(m => monCard(m)).join('')}</div>${oppBench.length ? `<div class="bench">${bench(oppBench)}</div>` : ''}</div>
    <div class="side own"><div class="side-head"><strong>You</strong>${sideConditions(t?.sides?.[v.perspective])}</div>
      <div class="scene-pair">${own.map(m => monCard(m)).join('')}</div>${ownBench.length ? `<div class="bench">${bench(ownBench.map(p => ({...p, status: p.status === 'fnt' ? null : p.status})))}</div>` : ''}</div>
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
  const summary = part ? part.kind === 'switch' ? `Switch to ${v.own[part.teamSlot]?.species || part.species}`
    : `${part.mega ? 'Mega Evolve, ' : ''}${part.name}${part.targetLoc != null ? ' → ' + targetLabel({...v, slotOf: i}, part.targetLoc) : ''}`
    : pick[i]?.kind === 'move' ? 'Pick a target' : 'Pick a move or switch';
  return `<div class="slot-panel ${part ? 'done' : ''}"><div class="row between"><h3>${E(head)}</h3>${megaBox}</div>
    ${switchMenu ? `<div class="bench-grid">${switches.map(benchButton).join('') || '<p class="muted">No one to switch to.</p>'}</div>`
      : `<div class="move-grid">${slotMoves.map(moveButton).join('')}${extra}</div>${targets}`}
    <div class="row slot-foot">${switches.length || switchMenu ? btn(switchMenu ? 'Back to moves' : 'Switch', `menu:${i}`, false, 'small') : ''}<span class="${part ? 'green' : 'muted'}">${E(summary)}</span></div></div>`;
}

export function renderDoubles(v) {
  if (v.ended) return renderGameEnd(v);
  if (match !== v.matchId) { match = v.matchId; pin = null; mode = 'all'; token = null; }
  if (token !== v.token) { token = v.token; selection = []; pick = [null, null]; mega = [false, false]; menu = ['moves', 'moves']; }
  const header = `<section class="notice"><div class="row between"><strong>${E(v.match)}</strong>${btn('Forfeit match', 'forfeit', !v.canForfeit, 'small')}</div>
    <p>Champions Reg M-A · ${E(v.sheetMode || 'closed')} sheets · ${v.phase === 'preview' ? 'Team preview' : 'Turn ' + v.turn}</p>${v.choiceError ? `<p class="red">${E(v.choiceError)}</p>` : ''}</section>`;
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
          // Each opponent tile shares its grid row with one of yours, so the pair is the same height.
          return `<div class="preview-cell own" style="--row:${i + 2}">${mine}</div><div class="preview-cell opponent" style="--row:${i + 2}">${o ? monCard(oppMon(v, o)) : ''}</div>`;
        }).join('')}
      </div>
      <div class="row section">${btn('Confirm four', 'preview', selection.length !== 4 || !v.actions.some(a => a.id === chosen), 'primary')}${btn('Clear', 'clear')}</div></section>`;
  } else {
    const joint = v.actions.find(a => a.parts && a.parts.every((p, i) => p.id === chosenPart(v, i)?.id));
    content = `${scene(v)}<section class="card section"><h2>${v.forced ? 'Choose replacements' : 'Choose your actions'}</h2>
      <div class="slot-grid">${[0, 1].map(i => slotPanel(v, i)).join('')}</div>
      <div class="row section">${btn('Confirm', 'joint', !joint, 'primary')}${btn('Clear', 'clear')}${v.actions.filter(a => a.kind === 'default').map(() => btn('Automatic legal choice', 'automatic', false, 'primary')).join('')}</div></section>`;
  }
  if (v.phase === 'preview') return header + content;
  return header + `<div class="battle-layout"><div>${content}</div><aside class="battle-information">${inspector(v)}<div class="section">${log(v)}</div></aside></div>`;
}

// ---- End of a game ----

// The final board and how the last turn played out, until the person
// continues. They can step back through the game like a replay.
function renderGameEnd(v) {
  const r = v.replay, res = v.result;
  const head = `<section class="notice"><div class="row between"><div><strong>${E(v.match)}</strong><p>${E(res.text)}</p></div>
    ${btn(res.matchOver ? 'Finish match' : `Continue to game ${v.game + 1}`, 'continue', false, 'primary')}</div></section>`;
  return head + `<div class="section">${renderReplay(r, null, {startAtEnd: true})}</div>`;
}

// ---- Replays ----

const replay = {key: null, frame: 0, playing: null, all: false};

// r: the server's replay ({frames, moveTypes, log, names, p1, p2, winner,
// turns, label, game, teams}). close: the action that closes the viewer.
export function renderReplay(r, close, {startAtEnd = false} = {}) {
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
    <input type="range" min="0" max="${frames.length - 1}" value="${replay.frame}" data-double="rp:seek" aria-label="Turn"><span class="tiny">${E(title)}</span></div>`;
  return `${controls}<div class="battle-layout section"><div><section class="card scene">${fieldBar(f.timers)}${side('p2')}${side('p1')}</section></div>
    <aside class="battle-information"><section class="card"><div class="row between"><h2>${replay.all ? 'Whole game' : E(heading)}</h2>${btn(replay.all ? 'This turn' : 'Whole game', 'rp:all', false, 'small')}</div>
    ${replay.all ? commentary(r.log, {names}, false) : f.turn === 0 && !f.end ? `<p class="muted">${r.sheets ? 'Both players see each other\'s open team sheets below.' : 'The players pick their four.'} Step forward to see the leads.</p>`
      : (f.end ? endSummary(r) : '') + commentary(events, {names}, false)}</section>${close ? `<div class="section">${close}</div>` : ''}</aside></div>
    ${r.sheets ? `<section class="card section"><h2>Open team sheets</h2><div class="grid">${['p1', 'p2'].map(s => sheetList(names[s], r.sheets[r[s]])).join('')}</div></section>` : ''}`;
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
// (the replay being shown, or null)}.
export function installDoublesUI(ctx) {
  document.addEventListener('change', e => {
    const el = e.target.closest?.('[data-double="rp:seek"]');
    if (el) replayAction('rp:seek', ctx, el);
  });
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-double]');
    if (!el || el.disabled) return;
    const a = el.dataset.double;
    if (a.startsWith('rp:')) { if (a !== 'rp:seek') replayAction(a, ctx, el); return; }
    const v = ctx.battle();
    if (!v || v.gameType !== 'doubles') return;
    if (v.ended) { if (a === 'continue') await ctx.choose(v.token, 'continue'); return; }
    if (a === 'forfeit') { if (confirm('Forfeit this match? This records a loss.')) await ctx.forfeit(v.token); return; }
    const [kind, x, y] = a.split(':');
    const i = Number(x);
    switch (kind) {
      case 'follow': pin = null; break;
      case 'inspect': pin = a.slice(8); break;
      case 'log': mode = x; break;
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
        if (v.actions.some(q => q.id === id)) await ctx.choose(v.token, id);
        return;
      }
      case 'joint': {
        const q = v.actions.find(o => o.parts && o.parts.every((p, j) => p.id === chosenPart(v, j)?.id));
        if (q) await ctx.choose(v.token, q.id);
        return;
      }
      case 'automatic': await ctx.choose(v.token, 'default'); return;
      default: return;
    }
    ctx.render();
  });
}
