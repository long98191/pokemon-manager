// Screens of the circuit career (Champions mode, circuit build step 6b): the
// new-career form, Home, Inbox and Calendar (timeline-ui.js), Event, Tournaments (closed events of any
// kept season: results, final standings, usage, replays, the human's own
// games), Players (profiles; any player's name links to theirs), Team,
// Damage Calc (public/damage-calc.js), Rankings and History.
//
// app.js owns polling, actions and the battle and team-builder modules; this
// module renders the circuit pages from the server's view (model.career) and
// handles their buttons (data-action="c:..."). Longer lists (a region's
// leaderboard, the event standings, an event's games and replays) are fetched
// when a page needs them and dropped whenever the career changes.
import {installTimelineUI, resetTimelineUI, timelineBar, followAdvance, calendarPage, inboxPage, inboxCard, timelineClick, timelineInput, inDays} from './timeline-ui.js';

const E = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

let ctx = null;
const ui = {meta: {region: null, year: null, hl: null, colors: {}, table: false, note: ''}, tab: 'Home', manual: true, starting: false, form: {name: '', residence: 'NA', nationality: ''},
  rankings: {region: null, offset: 0}, standingsOffset: 0,
  history: {event: null, all: false}, replay: null, revision: -1, cache: {}, loading: new Set(),
  // Tournaments: the season shown, which events and the event open there.
  tournaments: {year: null, filter: 'mine', event: null},
  // The event page shown (Tournaments or Event): its view, standings page,
  // usage scope and whether every game is listed.
  detail: {event: null, view: 'results', offset: 0, scope: 'all', megas: false, games: false},
  // The event in progress: its page ('event') or usage ('usage').
  liveView: 'event',
  // Ladder: whether every kept match is listed.
  ladderAll: false,
  // Players: the profile shown, recently viewed players and the search box.
  players: {id: null, recent: [], query: ''}};

export const TABS = ['Home', 'Inbox', 'Calendar', 'Event', 'Ladder', 'Tournaments', 'Players', 'Meta', 'Team', 'Damage Calc', 'Rankings', 'History'];
const KINDS = {local: 'Local', regional: 'Regional', international: 'International', japanQualifier: 'Qualifier ladder',
  japanChampionship: 'Japan Championships', worlds: 'World Championships'};
const PATHS = {cp: 'Championship Points', invite: 'Direct invite', japan: 'Japan Championships'};

// context: {model(), act(type, payload), get(path) (GET /api/<path>), render(),
// battleView(view), heldBattle() (the battle view to keep showing while the
// person's choice is with the server, or null), team() (the team builder's
// page or null), replayLog(log, names)}.
export function installCircuitUI(context) {
  ctx = context;
  installTimelineUI({ctx, E, button, card, who, ord, record, pct, day, longDay, KINDS, PATHS, qualifiedFor, go: tab => { ui.tab = tab; ui.replay = null; }});
  if (typeof document !== 'undefined' && !installCircuitUI.hover) {
    installCircuitUI.hover = true;
    document.addEventListener('mousemove', usageHover);
    document.addEventListener('mouseout', usageLeave);
    document.addEventListener('mousemove', ladderHover);
    document.addEventListener('mouseout', ladderLeave);
  }
}

export const circuitTab = () => ui.tab;

const button = (label, action, cls = '', disabled = false) =>
  `<button class="${cls}" data-action="c:${E(action)}" ${disabled ? 'disabled' : ''}>${E(label)}</button>`;
const card = (title, body, extra = '') => `<section class="card ${extra}"><h2>${E(title)}</h2>${body}</section>`;
const table = (headers, rows) => `<div class="tablewrap"><table><thead><tr>${headers.map(h => `<th>${E(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const tr = (cells, cls = '') => `<tr class="${cls}">${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
const stat = (label, value, sub = '') => `<div class="card"><div class="tiny">${E(label)}</div><div class="metric">${E(value)}</div><p>${E(sub)}</p></div>`;
// A player's name, linking to their profile.
const who = p => p ? (p.id ? `<button class="linklike" data-action="c:player:${E(p.id)}">${E(p.flag)} ${E(p.name)}</button>` : `${E(p.flag)} ${E(p.name)}`) : '–';
const TYPE_COLORS = {Normal: '#8a8f86', Fire: '#d0612e', Water: '#3d7fd0', Electric: '#c9a21c', Grass: '#4d9a3c', Ice: '#3fa3b4',
  Fighting: '#b8423d', Poison: '#9150a8', Ground: '#a7783a', Flying: '#7a73c8', Psychic: '#d1487a', Bug: '#86982a', Rock: '#9c8640',
  Ghost: '#6a5a9c', Dragon: '#6a4bd0', Dark: '#5b5260', Steel: '#6f8a99', Fairy: '#c46ea6'};
const typeTag = t => `<span class="battle-type" style="background:${TYPE_COLORS[t] || '#47637a'}">${E(t)}</span>`;
const pct = x => (100 * x).toFixed(x >= 0.1 ? 0 : 1) + '%';
const team = species => (species?.length ? `<span class="team-line">${species.map(E).join(' · ')}</span>` : '<span class="muted">–</span>');
const places = (from, to) => (from === to ? ord(from) : `${ord(from)}–${ord(to)}`);
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const record = r => r ? `${r.w}–${r.l}${r.d ? '–' + r.d : ''}` : '–';
const day = date => new Date(date + 'T00:00:00Z').toLocaleDateString(undefined, {month: 'short', day: 'numeric', timeZone: 'UTC'});
const longDay = date => new Date(date + 'T00:00:00Z').toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC'});

// Fetches a list once per career revision and re-renders when it arrives.
function fetched(key, path) {
  const model = ctx.model();
  if (ui.revision !== model.revision) { ui.revision = model.revision; ui.cache = {}; }
  if (key in ui.cache) return ui.cache[key];
  if (!ui.loading.has(key)) {
    ui.loading.add(key);
    ctx.get(path).then(v => { ui.cache[key] = v; }, e => { ui.cache[key] = {error: e.message}; })
      .finally(() => { ui.loading.delete(key); ctx.render(true); });
  }
  return null;
}

// ---- New career ----

export function renderStart(model, notices) {
  const regions = model.regions;
  const region = regions.find(r => r.code === ui.form.residence) || regions[0];
  if (!region.nationalities.some(n => n.code === ui.form.nationality)) ui.form.nationality = region.nationalities[0].code;
  const lock = region.regionLocked
    ? `<p class="amber">${E(region.name)} is region-locked: you play its qualifier ladder and qualify for Worlds through the Japan Championships (top ${region.worlds.spots}). You may still travel to other regions' Regionals and Internationals.</p>`
    : `<p>Your home Locals, Regionals and International earn Championship Points on the ${E(region.name)} leaderboard; the top ${region.worlds.spots} go to Worlds.</p>`;
  return `<style>.start select.c-field{display:block;width:100%;margin:10px 0 15px}</style><main class="start"><div class="row"><div class="mark"></div><div class="tiny">Competitive circuit · Champions doubles, starting in Regulation M-A</div></div>
    <h1 class="cover">Enter the circuit.<br>Make Worlds.</h1>
    <p>About 17,000 players in four regions chase Championship Points through Locals, Regionals and Internationals. You are one of them.</p>
    <div class="spacer"></div>${notices}
    <label for="c-name">Trainer name</label><input id="c-name" maxlength="32" placeholder="Your name" value="${E(ui.form.name)}">
    <label for="c-residence">Where you live</label><select id="c-residence" class="c-field">${regions.map(r => `<option value="${E(r.code)}" ${r.code === region.code ? 'selected' : ''}>${E(r.name)}</option>`).join('')}</select>
    <label for="c-nationality">Nationality (your flag)</label><select id="c-nationality" class="c-field">${region.nationalities.map(n => `<option value="${E(n.code)}" ${n.code === ui.form.nationality ? 'selected' : ''}>${E(n.flag)} ${E(n.code)}</option>`).join('')}</select>
    ${lock}<div class="spacer"></div><div class="row">${button('Start career', 'new', 'primary')}${model.career ? button('Cancel', 'cancel-new') : ''}</div>
    ${model.career ? '<p class="amber">Starting a new career replaces the current one and its save.</p>' : ''}</main>`;
}

// ---- Pages ----

export function renderCircuit(model, notices) {
  const c = model.career;
  if (!c || ui.starting) return renderStart(model, notices);
  // Between locking in moves and the next battle view the server has no
  // battle to show; the battle screen stays up meanwhile.
  const battle = model.battle || (model.busy ? ctx.heldBattle?.() : null);
  if (battle) ui.tab = battle.ladder ? 'Ladder' : 'Event';
  else followAdvance(c, model, ui.tab);
  const page = battle ? ctx.battleView(battle) : ui.replay ? replayPage() : ({Home: home, Inbox: inboxPage, Calendar: calendarPage,
    Event: event, Ladder: ladder, Tournaments: tournaments, Players: players, Team: () => ctx.team() || card('Team', '<p>Loading the team builder…</p>'),
    'Damage Calc': () => ctx.calc?.() || card('Damage Calc', '<p>Loading the damage calculator…</p>'),
    Rankings: rankings, History: history, Meta: meta}[ui.tab])(c, model);
  const busy = model.busy && !battle ? `<div class="notice">${E(model.progress || 'Working')}<div class="progress"><i></i></div></div>` : '';
  return `<div class="shell"><aside class="sidebar"><div class="brand"><div class="mark"></div><div>POKÉMON<br>MANAGER<div class="tiny">${E(c.human.regionName)} circuit</div></div></div>
    ${TABS.map(t => `<button class="${ui.tab === t ? 'active' : ''}" data-action="c:nav:${t}" ${battle ? 'disabled' : ''}>${E(t)}${t === 'Event' && c.active ? ' ●' : ''}${t === 'Inbox' && c.inbox.unread ? `<span class="nav-count">${c.inbox.unread}</span>` : ''}</button>`).join('')}
    <div class="foot">${E(c.human.flag)} ${E(c.human.name)}<br>Season ${c.year}<br><div class="spacer"></div>${button('New career', 'reset', 'small', model.busy)}</div></aside>
    <main class="main"><header class="top"><div><div class="tiny">${E(c.human.name)} / ${E(c.human.regionName)}</div><h1>${battle ? 'Battle center' : ui.replay ? 'Replay' : E(ui.tab)}</h1></div>
    <div>${timelineBar(c, model, {battle: !!battle})}<div class="tiny tl-reg">${regulationLine(c)}</div></div></header>
    ${notices}${busy}${page}</main></div>`;
}

// A new regulation: what it adds, and the team to take into it. Shown from the
// change until the human advances again.
function regulationCard(c, model) {
  const g = c.regulation.change;
  if (!g) return '';
  const team = g.updated ? `<strong class="green">${E(c.human.team || 'Your team')}</strong> is registered for Regulation ${E(g.to)}.`
    : `<strong>${E(c.human.team || 'Your team')}</strong> was built for Regulation ${E(g.from)}. You may keep it, but opponents now bring the new Pokémon.`;
  return `<div class="section">${card(`Regulation ${g.to} begins`, `<p>From ${E(longDay(g.date))}, every event is played in Regulation ${E(g.to)}.</p>
    <div class="listitem"><strong>${g.added.length} new Pokémon</strong><p>${E(g.added.join(', '))}</p></div><p>${team}</p><div class="spacer"></div>
    <div class="row">${button('Update your team', 'nav:Team', g.updated ? '' : 'primary', model.busy)}</div>`)}</div>`;
}

const regulationLine = c => 'Regulation ' + E(c.regulation.current) + (c.regulation.next ? ` until ${E(day(c.regulation.next.date))}, then ${E(c.regulation.next.regulation)}` : '');

function nextUp(c, model) {
  if (c.active) {
    const a = c.active;
    return `<div class="tiny green">Your event is under way</div><h1>${E(a.event.name)}</h1><p>${a.event.field} players · ${progressLine(a)}</p><div class="spacer"></div>${button('Go to the event', 'nav:Event', 'primary')}`;
  }
  if (c.season.complete) {
    return `<div class="tiny green">Season complete</div><h1>${c.year} is in the books.</h1><p>Players retire, newcomers join and everyone's form moves on before the next season.</p><div class="spacer"></div>${button('Start ' + (c.year + 1), 'season', 'primary', model.busy)}`;
  }
  const mine = c.calendar.find(e => e.entry.state !== 'closed' && e.entry.registered && (e.entry.state === 'open' || qualifiedFor(c, e)));
  if (c.inbox.due) {
    return `<div class="tiny green">Today</div><h1>${E(c.inbox.due.name)}</h1><p>You are registered. Attend it, or skip it to move on.</p><div class="spacer"></div><div class="row">${button('Attend', 'attend', 'primary', model.busy)}${button('Skip this event', 'skip', '', model.busy)}</div>`;
  }
  if (mine) {
    return `<div class="tiny">Your next event · ${E(KINDS[mine.kind])}</div><h1>${E(mine.name)}</h1><p>${E(longDay(mine.date))}, ${E(inDays(c.date, mine.date))}. Press Advance to move time on; it stops for new messages.</p><div class="spacer"></div>${button('Calendar', 'nav:Calendar')}`;
  }
  return `<div class="tiny">No events registered</div><h1>Pick your events.</h1><p>Register in the calendar, or press Advance and wait for a reminder in your Inbox.</p><div class="spacer"></div>${button('Open the calendar', 'nav:Calendar', 'primary')}`;
}

// Japan Championships and Worlds: entered by qualifying.
function qualifiedFor(c, ev) {
  const q = c.qualification;
  if (ev.kind === 'worlds') return !!q.qualified;
  if (ev.kind === 'japanChampionship') return q.qualifier === true;
  return false;
}

function progressLine(a) {
  if (a.phase === 'ladder') return `session ${a.round} of ${a.rounds}`;
  if (a.phase === 'cut') return 'top cut';
  return a.round ? `round ${a.round} of ${a.rounds}${a.stage === 'day2' ? ' (Day 2)' : ''}` : 'registration closed, round 1 next';
}

function qualificationCard(c) {
  const q = c.qualification;
  const invite = q.invite ? `<div class="listitem"><strong class="green">Direct invite</strong><p>${E(ord(q.invite.place))} at ${E(q.invite.event)}.</p></div>` : '';
  if (q.path === 'japan') {
    const status = x => x === null ? 'Not decided yet' : x ? 'Qualified' : 'Not qualified';
    return card('Road to Worlds', `<div class="listitem"><div class="row between"><strong>Japan qualifier ladder</strong><span>${E(status(q.qualifier))}</span></div><p>Top 128 go to the Japan Championships.</p></div>
      <div class="listitem"><div class="row between"><strong>Japan Championships</strong><span>${E(status(q.championship))}</span></div><p>Top ${q.spots} go to Worlds.</p></div>${invite}`);
  }
  const line = q.cutoff === null ? 'Fewer than ' + q.spots + ' players have CP yet' : `Last spot as things stand: ${q.cutoff} CP`;
  return card('Road to Worlds', `<div class="listitem"><div class="row between"><strong>${q.rank ? '#' + q.rank : 'Unranked'} · ${q.cp} CP</strong>
    <span class="${q.qualified ? 'green' : 'amber'}">${q.qualified ? 'In the Worlds field (' + E(PATHS[q.qualified]) + ')' : 'Outside the Worlds field'}</span></div>
    <p>Top ${q.spots} on the ${E(c.human.regionName)} leaderboard qualify. ${E(line)}. Your best 3 Regionals and Internationals and best 6 Locals count.</p></div>${invite}`);
}

function home(c, model) {
  const q = c.qualification;
  const results = c.results;
  const cp = q.path === 'japan' ? '–' : q.cp;
  return `<div class="stats">${stat('Championship Points', cp, q.rank ? 'Rank #' + q.rank + ' in ' + c.human.regionName : 'No CP yet')}
    ${stat('Worlds', q.qualified ? 'Qualified' : 'Not yet', q.qualified ? PATHS[q.qualified] : (q.path === 'japan' ? 'Through the Japan Championships' : 'Top ' + q.spots + ' by CP'))}
    ${stat('Events played', results.length, results.length ? 'Best finish ' + ord(Math.min(...results.map(r => r.place))) : 'This season')}
    ${stat('Season', c.season.closed + ' / ' + c.season.events, 'events finished')}</div>
    ${regulationCard(c, model)}<div class="grid${c.regulation.change ? ' section' : ''}">${card('Career HQ', nextUp(c, model))}${qualificationCard(c)}</div>
    <div class="grid section">${inboxCard(c, model)}${card('Circuit news', c.news.slice(0, 8).map(n => `<div class="listitem">${E(n)}</div>`).join('') || '<p>No news yet.</p>')}</div>
    <div class="grid section">${c.leaderboard ? card(c.human.regionName + ' leaderboard', (c.leaderboard.rows.length ? table(['#', 'Player', 'CP'], c.leaderboard.rows.map(r => tr([r.rank, who(r), r.cp], r.id === 'p' ? 'me' : ''))) : '<p>Nobody has earned CP yet.</p>')
      + (c.leaderboard.me && c.leaderboard.me.rank > c.leaderboard.rows.length ? table(['#', 'Player', 'CP'], [tr([c.leaderboard.me.rank, who(c.leaderboard.me), c.leaderboard.me.cp], 'me')]) : '')
      + `<div class="spacer"></div>${button('Full rankings', 'nav:Rankings', 'small')}`) : ''}${resultsCard(c)}</div>`;
}

function resultsCard(c) {
  return card('Your season', c.results.length ? table(['Date', 'Event', 'Finish', 'Record', 'CP'],
    [...c.results].reverse().map(r => tr([E(day(r.date)), E(r.name), `${ord(r.place)} of ${r.field}`, record(r.record), r.cp ? '+' + r.cp : '–'])))
    : '<p>No events played yet this season.</p>');
}

function event(c, model) {
  const a = c.active;
  if (!a) {
    const none = card('No event in progress', `<p>${c.season.complete ? 'The season is over.' : 'Register for events in the calendar, then advance to the day of your next one.'}</p><div class="spacer"></div>${button('Home', 'nav:Home', 'primary')}`);
    const last = c.results.at(-1);
    return last ? `${none}<div class="section"><div class="tiny">Your last event: final results</div></div>${eventDetail(last.event, {close: false})}` : none;
  }
  const f = a.event.format;
  const format = f.format === 'ladder' ? `${f.sessions} sessions, best of ${f.bestOf}, top ${f.qualify} qualify`
    : `${f.swiss.rounds} Swiss rounds${f.swiss.day2 ? ` + ${f.swiss.day2.rounds} on Day 2 (X-2 advance)` : ''}, top ${f.cut.size} cut (${f.cut.kind} elimination), best of ${f.bestOf}`;
  const canDrop = a.phase === 'swiss' && !a.wave && a.round > 0 && a.me && !a.me.dropped;
  const controls = `<div class="row"><label><input id="c-manual" type="checkbox" ${ui.manual ? 'checked' : ''} ${model.busy ? 'disabled' : ''}> Play my matches</label>
    ${button(a.wave ? 'Finish this round' : a.phase === 'ladder' ? 'Play session' : 'Play round', 'round', 'primary', model.busy)}${button('Play to the end', 'event', '', model.busy)}${canDrop ? button('Drop', 'drop', 'small', model.busy) : ''}</div>`;
  const me = a.me;
  const status = me ? (a.phase === 'ladder' ? `#${me.standing} · ${me.rating} rating · ${record(me)}` : `#${me.standing} · ${record(me)}${me.dropped ? ' · dropped' : ''}${me.inCut === true ? ' · in the top cut' : ''}${me.eliminated ? ' · eliminated' : ''}`) : '';
  const pairing = a.pairing ? `<div class="listitem"><div class="tiny">${E(a.pairing.label)}${a.pairing.table ? ' · table ' + a.pairing.table : ''} · best of ${a.pairing.bestOf}</div><h3>vs ${who(a.pairing.opponent)}</h3><p>${a.pairing.done ? 'Played' : 'Waiting for your match'}</p></div>` : '';
  const matches = a.matches.length ? table(['Match', 'Opponent', 'Result', 'Games'], [...a.matches].reverse().map(m => tr([E(m.label), who(m.opponent),
    m.winner === 'p' ? '<span class="green">Won</span>' : m.winner === null ? 'Draw' : '<span class="red">Lost</span>',
    m.games ? m.games.map(g => g === 'p' ? 'W' : g === null ? 'D' : 'L').join(' ') : '–']))) : '<p>No matches yet.</p>';
  const page = fetched('standings:' + ui.standingsOffset, `standings?offset=${ui.standingsOffset}&limit=25`);
  const rows = page?.rows || a.standings;
  const cols = a.phase === 'ladder' ? ['#', 'Player', 'Rating', 'W–L'] : ['#', 'Player', 'Record', 'OWP'];
  const dropped = r => (r.dropped ? ` <span class="muted">dropped after R${E(r.droppedAfter ?? '?')}</span>` : '');
  const standing = r => a.phase === 'ladder' ? [r.standing, who(r), r.rating, record(r)] : [r.standing, who(r) + dropped(r), record(r), r.owp === undefined ? '' : (100 * r.owp).toFixed(1) + '%'];
  const pager = page ? `<div class="row">${button('Previous', 'standings:' + Math.max(0, ui.standingsOffset - 25), 'small', ui.standingsOffset === 0)}
    ${button('Next', 'standings:' + (ui.standingsOffset + 25), 'small', ui.standingsOffset + 25 >= page.total)}${me ? button('Find me', 'standings:' + Math.floor((me.standing - 1) / 25) * 25, 'small') : ''}</div>` : '';
  const liveTabs = a.usageStages ? `<div class="row section">${button('Event', 'live-view:event', ui.liveView === 'usage' ? 'small' : 'small primary')}${button('Usage', 'live-view:usage', ui.liveView === 'usage' ? 'small primary' : 'small')}</div>` : '';
  const goal = a.nextStage ? `<div class="next-stage ${E(a.nextStage.stage)}"><span class="tiny">Next stage</span><strong>${E(a.nextStage.text)}</strong></div>` : '';
  return `${card(a.event.name, `<div class="row between"><div><div class="tiny green">${E(progressLine(a))}</div><p>${a.event.field} players · Regulation ${E(a.event.regulation)} · ${E(format)} · team: ${E(a.team)}</p><p><strong>${E(status)}</strong></p></div>${controls}</div>
    ${goal}${a.wave ? `<p class="tiny">This round: ${a.wave.full} fully simulated matches (${a.wave.done} done) and ${a.wave.matches - a.wave.full} quick results.</p>` : ''}${liveTabs}`)}
    ${ui.liveView === 'usage' && a.usageStages ? `<div class="section">${usageCard(a.event.id, a.usageStages, {live: true})}</div>` : `<div class="grid section">${card('Your matches', pairing + matches)}${card('Standings', table(cols, rows.map(r => tr(standing(r), r.id === 'p' ? 'me' : ''))) + pager)}</div>
    ${a.bracket ? `<div class="section">${bracketCard(a.bracket)}</div>` : ''}
    <div class="section">${payoutsCard(a.event.kind, a.payouts, a.phase === 'ladder' ? null : me?.standing)}</div>`}`;
}

// What an event pays in CP by placement; `standing` highlights the band of
// the human's place as things stand.
function payoutsCard(kind, payouts, standing = null) {
  if (!payouts?.length) {
    const why = {japanQualifier: 'The top 128 qualify for the Japan Championships.', japanChampionship: 'The top 64 qualify for Worlds.',
      worlds: 'The World Championships pay no CP.'}[kind] || 'This event pays no Championship Points.';
    return card('CP payouts', `<p>${E(why)}</p>`);
  }
  return card('CP payouts', table(['Place', 'CP'], payouts.map(b => tr([places(b.from, b.to), b.cp],
    standing && standing >= b.from && standing <= b.to ? 'me' : ''))) + (standing ? '<p class="tiny section">Highlighted: your place as things stand.</p>' : ''));
}

function bracketCard(b) {
  const rows = b.matches.map(m => tr([E(m.label), who(m.a), who(m.b), m.winner ? (m.winner === m.a.id ? who(m.a) : who(m.b)) : 'Pending',
    m.games ? m.games.map(g => g === m.a.id ? 'A' : g === m.b.id ? 'B' : 'D').join(' ') : ''], m.a.id === 'p' || m.b.id === 'p' ? 'me' : ''));
  return card(`Top ${b.size} (${b.type} elimination)`, table(['Match', 'Player A', 'Player B', 'Winner', 'Games'], rows));
}

function rankings(c) {
  const regions = ctx.model().regions.filter(r => r.worlds.from === 'leaderboard');
  const region = ui.rankings.region || (regions.some(r => r.code === c.human.residence) ? c.human.residence : regions[0].code);
  const offset = ui.rankings.offset;
  const page = fetched(`board:${region}:${offset}`, `leaderboard?region=${region}&offset=${offset}&limit=50`);
  const tabs = `<div class="row">${regions.map(r => button(r.name, 'board:' + r.code + ':0', r.code === region ? 'small primary' : 'small')).join('')}</div>`;
  if (!page) return card('Rankings', tabs + '<p>Loading…</p>');
  if (page.error) return card('Rankings', tabs + `<p class="red">${E(page.error)}</p>`);
  const worlds = path => path ? `<span class="green">${E(PATHS[path])}</span>` : '';
  const rows = page.rows.map(r => tr([r.rank, who(r), r.cp, r.best, worlds(r.worlds)], (r.id === 'p' ? 'me ' : '') + (r.rank === page.spots ? 'highlight' : '')));
  const mine = page.me && !page.rows.some(r => r.id === 'p') ? `<p class="section">You: #${page.me.rank} with ${page.me.cp} CP ${button('Show', 'board:' + region + ':' + Math.floor((page.me.rank - 1) / 50) * 50, 'small')}</p>` : '';
  const pager = `<div class="row">${button('Previous', `board:${region}:${Math.max(0, offset - 50)}`, 'small', offset === 0)}${button('Next', `board:${region}:${offset + 50}`, 'small', offset + 50 >= page.total)}<span class="tiny">${page.total} players with CP · top ${page.spots} qualify</span></div>`;
  return card(`Rankings · ${regions.find(r => r.code === region).name}`, tabs + '<div class="spacer"></div>' + table(['#', 'Player', 'CP', 'Best finish', 'Worlds'], rows) + mine + pager)
    + (c.qualification.path === 'japan' ? `<div class="section">${qualificationCard(c)}</div>` : '');
}

// A move as a fixed-size tag in its type's colour. A name too long for the
// tag keeps its last word and shortens the ones before to initials
// ("Kowtow Cleave" -> "K. Cleave"), then is cut with an ellipsis.
const MOVE_TAG_CHARS = 12;
export function abbreviateMove(name, max = MOVE_TAG_CHARS) {
  if (name.length <= max) return name;
  const words = name.split(' ');
  const short = words.length > 1 ? [...words.slice(0, -1).map(w => w[0] + '.'), words.at(-1)].join(' ') : name;
  return short.length <= max ? short : short.slice(0, max - 1).trimEnd() + '…';
}
const moveTag = (name, type) => `<span class="move-tag" title="${E(name)}${type ? ' (' + E(type) + ')' : ''}" style="background:${TYPE_COLORS[type] || '#47637a'}">${E(abbreviateMove(name))}</span>`;

// The meta board: the builds winning lately in a region, and how they moved.
function meta(c) {
  const region = ui.meta.region || (c.human.residence || 'global');
  const v = fetched('meta:' + region, 'meta?region=' + encodeURIComponent(region));
  const tabs = v?.regions ? `<div class="row">${v.regions.map(r => button(r.name, 'meta:' + r.code, r.code === region ? 'small primary' : 'small')).join('')}</div>` : '';
  if (!v) return card('Meta', '<p>Loading…</p>');
  if (v.error) return card('Meta', `<p class="red">${E(v.error)}</p>`);
  const move = r => r.before == null ? '<span class="green">new</span>' : r.share - r.before >= 0.005 ? `<span class="green">+${pct(r.share - r.before)}</span>`
    : r.before - r.share >= 0.005 ? `<span class="red">−${pct(r.before - r.share)}</span>` : '<span class="muted">–</span>';
  const form = r => r.form == null ? '<span class="muted">–</span>' : r.form >= 0.005 ? `<span class="green">+${pct(r.form)}</span>`
    : r.form <= -0.005 ? `<span class="red">−${pct(-r.form)}</span>` : '<span class="muted">0%</span>';
  const list = items => items.map(x => `<div>${E(x.name)} <span class="muted">${pct(x.share)}</span></div>`).join('');
  const tags = (moves, types) => `<span class="move-tags">${moves.map((m, i) => moveTag(m, types?.[i])).join('')}</span>`;
  const rows = v.rows.map(r => {
    const d = r.detail;
    const builds = d ? d.builds.map(b => `<div class="meta-build">${tags(b.moves, b.moveTypes)}<span>${E(b.item)} · ${E(b.ability)}</span><span class="muted">${pct(b.share)}</span></div>`).join('') : '';
    return `<details class="meta-row"><summary><span class="muted">${r.rank}</span><span><strong>${E(r.species)}</strong> ${r.types.map(typeTag).join('')}</span>
      <span>${E(r.item)}</span><span>${E(r.ability)}</span>${tags(r.moves, r.moveTypes)}<span>${pct(r.share)}</span><span>${move(r)}</span><span>${form(r)}</span></summary>
      ${d ? `<div class="usage-detail meta-detail"><div><div class="tiny">Moves</div>${list(d.moves)}</div><div><div class="tiny">Items</div>${list(d.items)}</div>
      <div><div class="tiny">Abilities</div>${list(d.abilities)}</div>
      <div class="meta-builds"><div class="tiny">${d.buildCount > d.builds.length ? `Top ${d.builds.length} of ${d.buildCount} builds` : d.buildCount === 1 ? 'Its build' : `Its ${d.buildCount} builds`}</div>${builds}</div></div>` : ''}</details>`;
  }).join('');
  const note = `<p class="tb-hint">Builds weighted by results (entering, Day 2, top cut, titles), older results fading by half every 4 weeks. Each row is a Pokémon over all its builds: share of teams that bring it, its most used moves, item and ability. Form is results per team against the board's average: players copy builds in form. Click a Pokémon for its moves, items, abilities and builds. Regulation ${E(v.regulation)}: the board started again from its pool when the regulation began. Updated ${E(day(v.date))} after ${v.events} events; change since week ${v.beforeWeek}.</p>`;
  return USAGE_STYLE + card(`Meta · ${E(v.regions.find(r => r.code === region)?.name || region)}`, tabs + '<div class="spacer"></div>' + note
    + `<div class="meta-board"><div class="meta-scroll"><div class="meta-head"><span>#</span><span>Pokémon</span><span>Top item</span><span>Top ability</span><span>Top moves</span><span>Share</span><span>Change</span><span>Form</span></div>${rows}</div></div>`)
    + '<div class="section"></div>' + weeklyUsageCard(region);
}

// ---- Usage by week (Meta page) ----

// Categorical series colours for the dark surface, in fixed order: a
// highlighted Pokémon keeps its colour until it is cleared.
const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const MAX_HIGHLIGHT = SERIES.length;

function toggleHighlight(name) {
  const m = ui.meta, hl = m.hl || [];
  if (hl.includes(name)) {
    m.hl = hl.filter(x => x !== name);
    delete m.colors[name];
    m.note = '';
    return;
  }
  if (hl.length >= MAX_HIGHLIGHT) { m.note = `Up to ${MAX_HIGHLIGHT} at once: clear one first.`; return; }
  const used = new Set(Object.values(m.colors));
  m.colors[name] = SERIES.findIndex((_, i) => !used.has(i));
  m.hl = [...hl, name];
  m.note = '';
}

// Chart geometry (SVG units; the SVG scales to the card's width).
const UC = {w: 900, h: 330, l: 44, r: 118, t: 14, b: 34};
let usageData = null;

function weeklyUsageCard(region) {
  const year = ui.meta.year;
  const v = fetched(`meta-usage:${region}:${year || ''}`, `meta-usage?region=${encodeURIComponent(region)}${year ? '&year=' + year : ''}`);
  if (!v) return card('Usage by week', '<p>Loading…</p>');
  if (v.error) return card('Usage by week', `<p class="red">${E(v.error)}</p>`);
  const where = v.regions.find(r => r.code === region)?.name || region;
  const years = v.years.length > 1 ? `<div class="row">${v.years.map(y => button(String(y), 'meta-year:' + y, y === v.year ? 'small primary' : 'small')).join('')}</div><div class="spacer"></div>` : '';
  if (!v.kept) return card(`Usage by week · ${E(where)}`, years + '<p>Usage needs the events\' final standings, which this career does not keep.</p>');
  if (!v.weeks.length) return card(`Usage by week · ${E(where)} · ${v.year}`, years + '<p>No events have finished yet this season.</p>');
  const names = new Set(v.species.map(x => x.name));
  if (ui.meta.hl === null) {
    // Start with the three most used Pokémon of the latest week.
    ui.meta.hl = [];
    for (const x of [...v.species].sort((a, b) => b.last - a.last).slice(0, 3)) toggleHighlight(x.name);
  }
  const hl = ui.meta.hl.filter(n => names.has(n));
  const color = n => SERIES[ui.meta.colors[n]];
  // The names, in a scrollable panel beside the chart: latest week's usage first.
  const list = [...v.species].sort((a, b) => b.last - a.last || (a.name < b.name ? -1 : 1)).map(x => {
    const on = hl.includes(x.name);
    return `<button class="uc-name${on ? ' on' : ''}" data-action="c:meta-hl:${E(x.name)}" aria-pressed="${on}"><i${on ? ` style="background:${color(x.name)};border-color:${color(x.name)}"` : ''}></i><span>${E(x.name)}</span><b>${pct(x.last)}</b></button>`;
  }).join('');
  const side = `<div class="uc-side"><div class="uc-list"><div class="uc-head"><span>Pokémon</span><span>Week ${v.weeks.at(-1).week}</span></div>${list}</div></div>`;
  const controls = `<div class="row">${button(ui.meta.table ? 'Chart' : 'Table', 'meta-table', 'small')}${button('Clear highlights', 'meta-clear', 'small', !hl.length)}<span class="tb-hint">${E(ui.meta.note || 'Click a line, or a name in the list, to highlight it (up to 8).')}</span></div>`;
  const note = `<p class="tb-hint">Share of teams that brought each Pokémon at ${region === 'global' ? 'every' : E(where) + "'s"} finished events of the week, Locals to Worlds (${v.weeks.reduce((n, w) => n + w.teams, 0).toLocaleString()} teams in ${v.weeks.reduce((n, w) => n + w.events, 0)} events). Mega Evolutions count as their base Pokémon. The ${v.species.length} Pokémon most used in any week are listed, by usage in the latest week.</p>`;
  const body = ui.meta.table ? usageTable(v, hl.length ? hl : v.species.slice(0, 8).map(x => x.name)) : usageChart(v, hl, color);
  return card(`Usage by week · ${E(where)} · ${v.year}`, years + note + '<div class="spacer"></div>' + controls + `<div class="uc-layout"><div class="uc-main">${body}</div>${side}</div>`);
}

function usageTable(v, shown) {
  const by = new Map(v.species.map(x => [x.name, x]));
  return table(['Week', 'Date', 'Teams', ...shown], v.weeks.map((w, i) => tr([w.week, E(day(w.date)), w.teams.toLocaleString(), ...shown.map(n => pct(by.get(n).shares[i]))])));
}

function usageChart(v, hl, color) {
  const {w, h, l, r, t, b} = UC, weeks = v.weeks;
  const lo = weeks[0].week, hi = Math.max(weeks.at(-1).week, lo + 1);
  const top = Math.max(0.1, Math.ceil(Math.max(...v.species.map(x => x.peak)) * 10) / 10);
  const X = week => l + (week - lo) / (hi - lo) * (w - l - r), Y = share => t + (1 - share / top) * (h - t - b);
  const step = top > 0.5 ? 0.2 : top > 0.2 ? 0.1 : 0.05;
  let grid = '';
  for (let y = 0; y <= top + 1e-9; y += step) grid += `<line x1="${l}" x2="${w - r}" y1="${Y(y)}" y2="${Y(y)}" class="uc-grid"/><text x="${l - 6}" y="${Y(y) + 4}" text-anchor="end" class="uc-axis">${Math.round(y * 100)}%</text>`;
  const every = hi - lo > 30 ? 5 : hi - lo > 12 ? 2 : 1;
  for (const wk of weeks) if (wk.week % every === 0) grid += `<text x="${X(wk.week)}" y="${h - b + 18}" text-anchor="middle" class="uc-axis">W${wk.week}</text>`;
  // Regulation changes.
  weeks.forEach((wk, i) => {
    if (i && wk.regulation !== weeks[i - 1].regulation) {
      const x = (X(wk.week) + X(weeks[i - 1].week)) / 2;
      grid += `<line x1="${x}" x2="${x}" y1="${t}" y2="${h - b}" class="uc-reg"/><text x="${x + 4}" y="${t + 10}" class="uc-axis">${E(wk.regulation)}</text>`;
    }
  });
  const path = x => x.shares.map((sh, i) => `${i ? 'L' : 'M'}${X(weeks[i].week).toFixed(1)},${Y(sh).toFixed(1)}`).join('');
  const back = v.species.filter(x => !hl.includes(x.name));
  const front = hl.map(n => v.species.find(x => x.name === n)).filter(Boolean);
  const lines = back.map(x => `<path d="${path(x)}" class="uc-line uc-back"/>`).join('')
    + front.map(x => `<path d="${path(x)}" class="uc-line" style="stroke:${color(x.name)}"/>`).join('');
  // Wide invisible strokes take the clicks.
  const hits = [...back, ...front].map(x => `<path d="${path(x)}" class="uc-hit" data-action="c:meta-hl:${E(x.name)}"><title>${E(x.name)}</title></path>`).join('');
  // Names at the line ends when few are highlighted, nudged apart.
  let labels = '';
  if (front.length && front.length <= 4) {
    const ends = front.map(x => ({x, y: Y(x.shares.at(-1))})).sort((a, c) => a.y - c.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
    labels = ends.map(e => `<circle cx="${X(weeks.at(-1).week)}" cy="${Y(e.x.shares.at(-1))}" r="4" style="fill:${color(e.x.name)}" class="uc-dot"/><text x="${X(weeks.at(-1).week) + 8}" y="${e.y + 4}" class="uc-label">${E(e.x.name)}</text>`).join('');
  }
  usageData = {v, front: front.map(x => ({name: x.name, color: color(x.name), shares: x.shares})), X, Y};
  return `<div class="uc-wrap"><svg class="uc-plot" viewBox="0 0 ${w} ${h}" role="img" aria-label="Usage by week">
    <rect x="0" y="0" width="${w}" height="${h}" class="uc-bg"/>${grid}${lines}${labels}
    <line class="uc-cross" x1="0" x2="0" y1="${t}" y2="${h - b}" visibility="hidden"/><g class="uc-marks"></g>${hits}</svg><div class="uc-tip" hidden></div></div>`;
}

// The hover layer: a crosshair at the nearest week and its numbers.
function usageHover(e) {
  const wrap = e.target.closest?.('.uc-wrap');
  if (!wrap || !usageData) return;
  const svg = wrap.querySelector('svg'), tip = wrap.querySelector('.uc-tip'), cross = wrap.querySelector('.uc-cross'), marks = wrap.querySelector('.uc-marks');
  const box = svg.getBoundingClientRect(), sx = (e.clientX - box.left) * UC.w / box.width;
  const {v, front, X, Y} = usageData;
  let i = 0;
  v.weeks.forEach((wk, k) => { if (Math.abs(X(wk.week) - sx) < Math.abs(X(v.weeks[i].week) - sx)) i = k; });
  const wk = v.weeks[i], x = X(wk.week);
  cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
  const rows = front.length ? front.map(f => ({name: f.name, color: f.color, share: f.shares[i]}))
    : v.species.map(s => ({name: s.name, color: null, share: s.shares[i]})).sort((a, c) => c.share - a.share).slice(0, 5);
  marks.innerHTML = front.map(f => `<circle cx="${x}" cy="${Y(f.shares[i])}" r="4.5" style="fill:${f.color}" class="uc-dot"/>`).join('');
  tip.innerHTML = `<strong>Week ${wk.week} · ${E(day(wk.date))}</strong><small>${wk.teams.toLocaleString()} teams · ${E(wk.regulation)}${front.length ? '' : ' · most used'}</small>`
    + [...rows].sort((a, c) => c.share - a.share).map(r => `<div>${r.color ? `<i style="background:${r.color}"></i>` : ''}${E(r.name)}<b>${pct(r.share)}</b></div>`).join('');
  tip.hidden = false;
  const px = x * box.width / UC.w;
  tip.style.left = (px > box.width * 0.6 ? px - tip.offsetWidth - 12 : px + 12) + 'px';
  tip.style.top = '8px';
}

function usageLeave(e) {
  const wrap = e.target.closest?.('.uc-wrap');
  if (!wrap || wrap.contains(e.relatedTarget)) return;
  wrap.querySelector('.uc-tip').hidden = true;
  wrap.querySelector('.uc-cross').setAttribute('visibility', 'hidden');
  wrap.querySelector('.uc-marks').innerHTML = '';
}

const USAGE_STYLE = `<style>.uc-wrap{position:relative;margin:10px 0}.uc-plot{width:100%;height:auto;display:block}.uc-bg{fill:transparent}
.uc-grid{stroke:#24323d;stroke-width:1}.uc-reg{stroke:#4a5d6b;stroke-width:1;stroke-dasharray:4 4}.uc-axis{fill:var(--muted);font-size:11px}
.uc-line{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}.uc-back{stroke:#3b4d5a;stroke-width:1.25}.uc-hit{fill:none;stroke:transparent;stroke-width:10;cursor:pointer}
.uc-hit:hover{stroke:#ffffff14}.uc-cross{stroke:#92a5b5;stroke-width:1}.uc-dot{stroke:var(--panel);stroke-width:2}.uc-label{fill:var(--text);font-size:12px;font-weight:600}
.uc-tip{position:absolute;pointer-events:none;background:#101a22;border:1px solid #415464;border-radius:7px;padding:8px 10px;font-size:12px;min-width:170px;box-shadow:0 6px 20px #0008}
.uc-tip strong,.uc-tip small{display:block}.uc-tip small{color:var(--muted);margin-bottom:4px}.uc-tip div{display:flex;align-items:center;gap:6px}.uc-tip b{margin-left:auto;padding-left:12px;font-variant-numeric:tabular-nums}
.uc-tip i{width:9px;height:9px;border-radius:50%;display:inline-block}
.meta-scroll{max-height:380px;overflow:auto;border:1px solid var(--line);border-radius:8px;margin-top:10px;font-size:12px}.meta-head,.meta-row>summary{display:grid;grid-template-columns:26px minmax(150px,1.2fr) minmax(90px,.8fr) minmax(90px,.8fr) 380px 52px 52px 52px;gap:8px;align-items:center;padding:6px 8px;min-width:900px}.meta-head{position:sticky;top:0;z-index:1;background:var(--panel);font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.6px;font-weight:650;border-bottom:1px solid var(--line)}.meta-row{border-bottom:1px solid var(--line)}.meta-row>summary{cursor:pointer;list-style:none}.meta-row>summary::-webkit-details-marker{display:none}.meta-row>summary:hover,.meta-row[open]>summary{background:#1b2a35}.meta-detail{grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,2.2fr);font-size:12px;padding-left:42px}.meta-build{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;margin:3px 0 6px}
.meta-board th,.meta-board td{padding:6px 8px}.move-tags{display:inline-flex;gap:4px}.move-tag{display:inline-block;width:92px;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:600;line-height:16px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}.meta-board thead th{position:sticky;top:0;z-index:1;background:var(--panel)}
.uc-layout{display:grid;grid-template-columns:minmax(0,1fr) 230px;gap:14px;align-items:stretch}.uc-main{min-width:0}
.uc-side{position:relative;min-height:240px}.uc-list{position:absolute;inset:10px 0 0 0;overflow-y:auto;border:1px solid var(--line);border-radius:8px;background:#142029}
.uc-head{position:sticky;top:0;display:flex;justify-content:space-between;padding:8px 10px;background:#142029;border-bottom:1px solid var(--line);font-size:11px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:var(--muted)}
.uc-name{display:flex;align-items:center;gap:8px;width:100%;text-align:left;border:0;border-radius:0;background:transparent;padding:6px 10px;font-size:13px}
.uc-name i{flex:none;width:10px;height:10px;border-radius:50%;border:1.5px solid #4a5d6b}.uc-name span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.uc-name b{font-weight:400;color:var(--muted);font-variant-numeric:tabular-nums}.uc-name.on{background:#233541}.uc-name.on b{color:var(--text)}
@media(max-width:900px){.uc-layout{grid-template-columns:1fr}.uc-side{min-height:0}.uc-list{position:static;max-height:260px}}</style>`;

// ---- Ladder ----

const signed = n => (n > 0 ? '+' + n : n < 0 ? '−' + -n : '±0');
const RESULTS = {w: '<span class="green">Won</span>', l: '<span class="red">Lost</span>', d: 'Draw'};
const LADDER_ROWS = 20;

function ladder(c, model) {
  const v = fetched('ladder', 'ladder');
  if (!v) return card('Ladder', '<p>Loading…</p>');
  if (v.error) return card('Ladder', `<p class="red">${E(v.error)}</p>`);
  const share = Math.max(1, Math.ceil(100 * v.rank / v.players));
  const stats = `<div class="stats">${stat('Elo rating', v.rating, `Peak ${v.peak}`)}
    ${stat('Rank', v.played ? '#' + v.rank.toLocaleString() : '–', v.played ? `${share <= 50 ? `Top ${share}% of` : 'Of'} ${v.players.toLocaleString()} players` : 'Play a game to be ranked')}
    ${stat('Record', record(v), v.played ? `${Math.round(100 * v.w / v.played)}% won` : 'No games yet')}
    ${stat('Streak', v.streak ? `${v.streak.games} ${{w: 'won', l: 'lost', d: 'drawn'}[v.streak.result]}` : '–', '')}</div>`;
  const last = v.matches[0];
  const lastLine = last ? `<div class="listitem"><div class="tiny">Last game</div><h3>${RESULTS[last.result]} vs ${who(last.opponent)} <span class="muted">(${last.opponentRating})</span></h3>
    <p>Your rating: ${last.rating - last.change} → <strong>${last.rating}</strong> (${signed(last.change)})</p></div>` : '';
  const play = card('Play', `<p>A best-of-${v.bestOf} game with ${E(v.sheets)} team sheets against a random player of the circuit, in Regulation ${E(c.regulation.current)}. They pick a team as they would for a tournament this week. No Championship Points, and the date does not move.</p>
    <p>Your team: <strong>${E(c.human.team || 'none registered')}</strong> ${button('Change', 'nav:Team', 'small')}</p><div class="spacer"></div>
    ${button(v.played ? 'Find next opponent' : 'Find an opponent', 'ladder', 'primary', model.busy || !c.human.registeredTeam)}${lastLine ? '<div class="spacer"></div>' + lastLine : ''}`);
  const chart = card('Your rating', v.matches.length ? ladderChart(v) + `<p class="tb-hint">The average player is rated ${v.start}. Opponents' ratings come from their attributes and usual team quality, and do not change with your games.</p>`
    : `<p>You start at ${v.start}, the rating of the circuit's average player. Beating stronger players earns more.</p>`);
  const shown = ui.ladderAll ? v.matches : v.matches.slice(0, LADDER_ROWS);
  const rows = shown.map(m => tr([E(day(m.date)), who(m.opponent), m.opponentRating, team(m.team), RESULTS[m.result] + (m.forfeit ? ' <span class="muted">forfeit</span>' : ''), signed(m.change), m.rating,
    v.replays ? button('Watch', `watch:${m.id}:${m.id}:0`, 'small') : '']));
  const more = v.matches.length > LADDER_ROWS ? `<div class="spacer"></div>${button(ui.ladderAll ? 'Show fewer' : `Show all ${v.matches.length}`, 'ladder-all', 'small')}` : '';
  return `${USAGE_STYLE}${stats}<div class="grid section">${play}${chart}</div>
    <div class="section">${card('Your games', rows.length ? table(['Date', 'Opponent', 'Rating', 'Their team', 'Result', 'Change', 'Your rating', ''], rows) + more : '<p>No ladder games yet.</p>')}</div>`;
}

// The rating after each kept game, one line, with a crosshair on hover. The
// match table below it has the same numbers.
const LC = {w: 620, h: 240, l: 44, r: 52, t: 14, b: 28};
let ladderData = null;

function ladderChart(v) {
  const {w, h, l, r, t, b} = LC, games = [...v.matches].reverse(), first = v.played - games.length;
  const points = [{n: first, rating: games[0].rating - games[0].change}, ...games.map((m, i) => ({n: first + i + 1, rating: m.rating, m}))];
  const values = points.map(p => p.rating), low = Math.min(...values), high = Math.max(...values);
  const step = high - low > 240 ? 100 : high - low > 90 ? 50 : 20;
  const lo = Math.floor((low - 5) / step) * step, hi = Math.max(lo + 2 * step, Math.ceil((high + 5) / step) * step);
  const X = n => l + (n - first) / (points.length - 1) * (w - l - r), Y = x => t + (hi - x) / (hi - lo) * (h - t - b);
  let grid = '';
  for (let y = lo; y <= hi; y += step) grid += `<line x1="${l}" x2="${w - r}" y1="${Y(y)}" y2="${Y(y)}" class="uc-grid"/><text x="${l - 6}" y="${Y(y) + 4}" text-anchor="end" class="uc-axis">${y}</text>`;
  const every = Math.max(1, Math.ceil(games.length / 8));
  for (let n = first + every; n <= v.played; n += every) grid += `<text x="${X(n)}" y="${h - b + 18}" text-anchor="middle" class="uc-axis">${n}</text>`;
  const end = points.at(-1);
  ladderData = {points, X, Y};
  return `<div class="lc-wrap" style="position:relative;margin:10px 0"><svg class="uc-plot" viewBox="0 0 ${w} ${h}" role="img" aria-label="Your rating after each game, now ${end.rating}">
    <rect x="0" y="0" width="${w}" height="${h}" class="uc-bg"/>${grid}<path d="${points.map((p, i) => `${i ? 'L' : 'M'}${X(p.n).toFixed(1)},${Y(p.rating).toFixed(1)}`).join('')}" class="uc-line" style="stroke:${SERIES[0]}"/>
    <circle cx="${X(end.n)}" cy="${Y(end.rating)}" r="4.5" class="uc-dot" style="fill:${SERIES[0]}"/><text x="${X(end.n) + 9}" y="${Y(end.rating) + 4}" class="uc-label">${end.rating}</text>
    <line class="uc-cross" x1="0" x2="0" y1="${t}" y2="${h - b}" visibility="hidden"/><g class="uc-marks"></g></svg><div class="uc-tip" hidden></div></div>`;
}

function ladderHover(e) {
  const wrap = e.target.closest?.('.lc-wrap');
  if (!wrap || !ladderData) return;
  const {points, X, Y} = ladderData, box = wrap.querySelector('svg').getBoundingClientRect(), sx = (e.clientX - box.left) * LC.w / box.width;
  const p = points.reduce((a, q) => (Math.abs(X(q.n) - sx) < Math.abs(X(a.n) - sx) ? q : a)), x = X(p.n);
  const cross = wrap.querySelector('.uc-cross'), tip = wrap.querySelector('.uc-tip');
  cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
  wrap.querySelector('.uc-marks').innerHTML = `<circle cx="${x}" cy="${Y(p.rating)}" r="4.5" style="fill:${SERIES[0]}" class="uc-dot"/>`;
  tip.innerHTML = p.m ? `<strong>Game ${p.n} · ${E(day(p.m.date))}</strong><small>${RESULTS[p.m.result]} vs ${E(p.m.opponent.name)} (${p.m.opponentRating})</small><div>Rating<b>${p.rating} (${signed(p.m.change)})</b></div>`
    : `<strong>${p.n ? `After game ${p.n}` : 'Start'}</strong><div>Rating<b>${p.rating}</b></div>`;
  tip.hidden = false;
  const px = x * box.width / LC.w;
  tip.style.left = (px > box.width * 0.5 ? px - tip.offsetWidth - 12 : px + 12) + 'px';
  tip.style.top = '8px';
}

function ladderLeave(e) {
  const wrap = e.target.closest?.('.lc-wrap');
  if (!wrap || wrap.contains(e.relatedTarget)) return;
  wrap.querySelector('.uc-tip').hidden = true;
  wrap.querySelector('.uc-cross').setAttribute('visibility', 'hidden');
  wrap.querySelector('.uc-marks').innerHTML = '';
}

function history(c) {
  const seasons = c.seasons.length ? table(['Season', 'World champion', 'Your CP', 'Rank', 'Events', 'Wins', 'Worlds', ''], [...c.seasons].reverse().map(s => tr([s.year, who(s.champion),
    s.human.cp ?? '–', s.human.rank ? '#' + s.human.rank : '–', s.human.events, s.human.wins, s.human.worlds ? (s.human.worldsFinish ? ord(s.human.worldsFinish) : 'Qualified') : '–',
    button('Tournaments', 'tour-year:' + s.year, 'small')])))
    : '<p>Finish a season to see it here.</p>';
  return `<div class="grid">${resultsCardWithGames(c)}${card('Past seasons', seasons)}</div>`;
}

function resultsCardWithGames(c) {
  return card('Your events this season', c.results.length ? table(['Date', 'Event', 'Finish', 'Record', 'CP', ''],
    [...c.results].reverse().map(r => tr([E(day(r.date)), E(r.name), `${ord(r.place)} of ${r.field}`, record(r.record), r.cp ? '+' + r.cp : '–', button('Games', 'games:' + r.event, 'small')])))
    : '<p>No events played yet this season.</p>');
}

// A closed event: its results, final standings, usage and replays.
// close: show a Close button (back to the season's events).
function eventDetail(id, {close = true} = {}) {
  const v = fetched('event:' + id, 'event?id=' + encodeURIComponent(id));
  if (!v) return card('Event', '<p>Loading…</p>');
  if (v.error) return card('Event', `<p class="red">${E(v.error)}</p>`);
  const t = ui.detail;
  if (t.event !== id) ui.detail = Object.assign(t, {event: id, view: 'results', offset: 0, scope: 'all', games: false});
  const views = [['results', 'Results'], ['standings', 'Final standings'], ['usage', 'Usage'], ['replays', `Replays (${v.games.length})`]];
  const tabs = `<div class="row">${views.map(([k, label]) => button(label, 'ev-view:' + k, t.view === k ? 'small primary' : 'small')).join('')}</div>`;
  const mine = v.mine ? `<p>You finished <strong>${ord(v.mine.place)}</strong> of ${v.mine.field} · ${record(v.mine.record)}${v.mine.cp ? ` · +${v.mine.cp} CP` : ''}</p>` : '';
  const head = card(`${v.event.name} · ${day(v.event.date)}`, `<div class="row between"><div>${v.result?.field ? `<p>${v.result.field} players · ${E(KINDS[v.event.kind])} · Regulation ${E(v.event.regulation)}${v.result.top ? ` · won by ${who(v.result.top[0])}` : ''}</p>` : ''}${mine}</div>
    ${close ? button('All events', 'ev-close', 'small') : ''}</div><div class="spacer"></div>${tabs}`);
  let body;
  if (t.view === 'standings') body = finalStandingsCard(v);
  else if (t.view === 'usage') body = usageCard(v.event.id, v.usage ? v.usageStages : null);
  else if (t.view === 'replays') body = replaysCard(v, id);
  else {
    const top = v.result?.top ? card('Top 8', table(['Place', 'Player'], v.result.top.map(p => tr([ord(p.place), who(p)], p.id === 'p' ? 'me' : '')))) : card('Results', '<p>Cancelled.</p>');
    const yours = v.matches.length ? card('Your matches', table(['Match', 'Opponent', 'Result', 'Games'], v.matches.map(m => tr([E(m.label), who(m.opponent),
      m.winner === 'p' ? '<span class="green">Won</span>' : m.winner === null ? 'Draw' : '<span class="red">Lost</span>',
      m.games ? m.games.map(g => g === 'p' ? 'W' : g === null ? 'D' : 'L').join(' ') : '–'])))) : '';
    body = `<div class="grid">${top}${payoutsCard(v.event.kind, v.payouts)}</div>${v.bracket ? `<div class="section">${bracketCard(v.bracket)}</div>` : ''}${yours ? `<div class="section">${yours}</div>` : ''}`;
  }
  return `${head}<div class="section">${body}</div>`;
}

function finalStandingsCard(v) {
  if (!v.standings) return card('Final standings', '<p>Final standings were not kept for this event (it finished before they were recorded).</p>');
  const t = ui.detail;
  const page = fetched(`final:${v.event.id}:${t.offset}`, `final-standings?event=${encodeURIComponent(v.event.id)}&offset=${t.offset}&limit=50`);
  if (!page) return card('Final standings', '<p>Loading…</p>');
  if (page.error) return card('Final standings', `<p class="red">${E(page.error)}</p>`);
  const cols = page.ladder ? ['Place', 'Player', 'Rating', 'W–L', 'Team'] : ['Place', 'Player', 'Record', 'Team'];
  const row = r => tr(page.ladder ? [ord(r.place), who(r), r.rating ?? '–', record(r), team(r.species)]
    : [ord(r.place), who(r) + (r.dropped != null ? ` <span class="muted">dropped after R${E(r.dropped)}</span>` : ''), record(r), team(r.species)], r.id === 'p' ? 'me' : '');
  const pager = `<div class="row">${button('Previous', 'final:' + Math.max(0, t.offset - 50), 'small', t.offset === 0)}${button('Next', 'final:' + (t.offset + 50), 'small', t.offset + 50 >= page.total)}
    ${page.me ? button('Find me', 'final:' + Math.floor((page.me.place - 1) / 50) * 50, 'small') : ''}<span class="tiny">${page.total} players</span></div>`;
  return card('Final standings', table(cols, page.rows.map(row)) + pager);
}

// Pokémon usage at an event: the whole field, Day 2 and the top cut (each
// once it has started), with a filter for Mega Evolutions. stages: which
// scopes the event has; live: the event in progress.
function usageCard(eventId, stages, {live = false} = {}) {
  if (!stages) return card('Usage', '<p>Usage was not kept for this event.</p>');
  const t = ui.detail;
  const scope = stages[t.scope] ? t.scope : 'all';
  const q = `event=${encodeURIComponent(eventId)}&scope=${scope}${t.megas ? '&megas=1' : ''}`;
  const u = fetched(`usage:${q}`, `usage?${q}`);
  const scopeNames = {all: 'Whole field', day2: 'Day 2', cut: 'Top cut'};
  const scopes = `<div class="row">${Object.entries(scopeNames).filter(([k]) => k in stages).map(([k, label]) => button(label, 'usage-scope:' + k, scope === k ? 'small primary' : 'small', !stages[k])).join('')}
    <span class="spacer-x"></span>${button('Megas only', 'usage-megas', t.megas ? 'small primary' : 'small')}</div>`;
  const later = [stages.day2 === false ? 'Day 2' : null, stages.cut === false ? 'the top cut' : null].filter(Boolean);
  if (!u) return card('Usage', scopes + '<p>Loading…</p>');
  if (u.error) return card('Usage', scopes + `<p class="red">${E(u.error)}</p>`);
  const list = (items, n) => items.slice(0, n).map(x => `${E(x.name)} <span class="muted">${pct(x.share)}</span>`).join(', ');
  const showCut = u.cut && scope !== 'cut';
  const rows = u.species.map((sp, i) => `<details class="usage-row"><summary><span class="muted">${i + 1}</span><span><strong>${E(sp.name)}</strong> ${sp.types.map(typeTag).join('')}</span>
      <span>${pct(sp.share)}</span><span>${showCut ? `${sp.cut} in top ${u.cut}` : ''}</span><span class="muted">${list(sp.items, 2)}</span></summary>
      <div class="usage-detail"><div><div class="tiny">Moves</div>${sp.moves.map(x => `<div>${E(x.name)} <span class="muted">${pct(x.share)}</span></div>`).join('')}</div>
      <div><div class="tiny">Items</div>${sp.items.map(x => `<div>${E(x.name)} <span class="muted">${pct(x.share)}</span></div>`).join('')}</div>
      <div><div class="tiny">Abilities</div>${sp.abilities.map(x => `<div>${E(x.name)} <span class="muted">${pct(x.share)}</span></div>`).join('')}
      <div class="tiny section">Natures</div>${sp.natures.map(x => `<div>${E(x.name)} <span class="muted">${pct(x.share)}</span></div>`).join('')}
      ${sp.averagePlace ? `<div class="tiny section">Average finish</div><div>${ord(Math.round(sp.averagePlace))} of ${u.field}</div>` : ''}</div></div></details>`).join('');
  const what = {all: 'whole field', day2: 'Day 2', cut: 'top ' + u.cut}[scope] + (u.megas ? ' · Megas' : '');
  const teamsLine = `${u.teams} teams${u.unknown ? ` (${u.unknown} not known)` : ''}${u.megas ? '; share of teams running each Mega' : ''}${live ? '; updates as the event goes on' : ''}.`;
  return card(`Pokémon usage · ${what}`, `${scopes}${later.length ? `<p class="muted">Usage for ${later.join(' and ')} opens when ${later.length > 1 ? 'each' : 'it'} starts.</p>` : ''}<p class="section">${teamsLine} Click a Pokémon for its moves, items, abilities and natures.</p>
    ${u.species.length ? `<div class="usage-head"><span>#</span><span>Pokémon</span><span>Usage</span><span>${showCut ? 'Top cut' : ''}</span><span>Items</span></div>${rows}` : '<p>No Pokémon to show.</p>'}`);
}

function replaysCard(v, id) {
  const t = ui.detail;
  const shown = t.games ? v.games : v.games.filter(g => g.p1 === 'p' || g.p2 === 'p' || /-cut-/.test(g.match));
  const toggle = v.games.length > shown.length || t.games
    ? `<div class="row">${button('Yours and the top cut', 'games-all:0', t.games ? 'small' : 'small primary')}${button(`All ${v.games.length} games`, 'games-all:1', t.games ? 'small primary' : 'small')}</div><div class="spacer"></div>` : '';
  return card('Replays', shown.length ? toggle + gamesTable(shown, id) : toggle + '<p>No fully simulated games were kept for this event.</p>');
}

const gamesTable = (games, eventId) => table(['Match', 'Game', 'Players', 'Winner', 'Turns', ''], games.map(g => tr([E(g.label || g.match), g.game + 1,
  `${E(g.names[g.p1])} vs ${E(g.names[g.p2])}`, E(g.winner ? g.names[g.winner] : 'Draw'), g.turns,
  button('Watch', `watch:${eventId || g.event}:${g.match}:${g.game}`, 'small')], g.p1 === 'p' || g.p2 === 'p' ? 'me' : '')));

// ---- Tournaments ----

function tournaments(c) {
  const t = ui.tournaments;
  if (t.event) return eventDetail(t.event);
  const year = t.year || c.year;
  const v = fetched('events:' + year, 'events?year=' + year);
  const years = v?.years || [c.year];
  const yearTabs = `<div class="row">${years.map(y => button(String(y), 'tour-year:' + y, y === year ? 'small primary' : 'small')).join('')}</div>`;
  const filters = `<div class="row">${[['mine', 'Mine'], ['premier', 'Premier'], ['all', 'All events'], ['games', 'My games']]
    .map(([k, label]) => button(label, 'tour-filter:' + k, t.filter === k ? 'small primary' : 'small')).join('')}</div>`;
  const head = `<div class="row between">${yearTabs}${filters}</div><div class="spacer"></div>`;
  if (t.filter === 'games') {
    const g = fetched('mygames:' + year, 'my-games?year=' + year);
    if (!g) return card('My games', head + '<p>Loading…</p>');
    if (g.error) return card('My games', head + `<p class="red">${E(g.error)}</p>`);
    return card(`My games · ${year}`, head + (g.games.length ? table(['Event', 'Match', 'Game', 'Opponent', 'Result', 'Turns', ''], g.games.map(x => {
      const opp = x.p1 === 'p' ? x.p2 : x.p1;
      return tr([E(x.eventName), E(x.label || x.match), x.game + 1, E(x.names[opp]), x.winner === 'p' ? '<span class="green">Won</span>' : x.winner ? '<span class="red">Lost</span>' : 'Draw',
        x.turns, button('Watch', `watch:${x.event}:${x.match}:${x.game}`, 'small')]);
    })) : '<p>No games of yours were kept this season.</p>'));
  }
  if (!v) return card('Tournaments', head + '<p>Loading…</p>');
  if (v.error) return card('Tournaments', head + `<p class="red">${E(v.error)}</p>`);
  if (!v.kept) return card('Tournaments', head + '<p>This season finished before past tournaments were kept.</p>');
  const rows = v.events.filter(e => t.filter === 'all' || (t.filter === 'mine' ? e.mine : e.kind !== 'local'));
  return card(`Tournaments · ${year}`, head + (rows.length ? table(['Date', 'Event', 'Region', 'Type', 'Reg.', 'Winner', 'You', ''], rows.map(e => tr([E(day(e.date)), E(e.name),
    E(e.region || 'World'), E(KINDS[e.kind]), E(e.regulation), e.result.cancelled ? '<span class="muted">Cancelled</span>' : `${who(e.result.winner)} <span class="muted">(${e.result.field})</span>`,
    e.mine ? `${ord(e.mine.place)} · ${record(e.mine.record)}` : '', e.result.cancelled ? '' : button('Open', 'games:' + e.id, 'small')], e.mine ? 'me' : '')))
    : `<p>${t.filter === 'mine' ? 'You have not played an event this season yet.' : 'No events have finished yet.'}</p>`));
}

// ---- Players ----

const ATTRIBUTE_NAMES = {damageCalculation: 'Damage Calculation', battleKnowledge: 'Battle Knowledge', prediction: 'Prediction',
  teamSelection: 'Team Selection', tacticalCoordination: 'Tactical Coordination', aggression: 'Aggression', riskTolerance: 'Risk Tolerance',
  predictionTendency: 'Prediction Tendency', switchingTendency: 'Switching Tendency', setupPreference: 'Setup Preference',
  teamBuilding: 'Team Building'};
const TIERS = {grinder: 'Grinder: plays most events', regular: 'Regular', casual: 'Casual', human: 'You'};

function players(c) {
  const p = ui.players;
  const id = p.id || 'p';
  const search = `<div class="row"><input id="c-player-search" placeholder="Find a player by name" value="${E(p.query)}">${button('Search', 'player-search', 'small')}
    ${id !== 'p' ? button('My profile', 'player:p', 'small') : ''}</div>`;
  let found = '';
  if (p.query.trim().length >= 2) {
    const r = fetched('search:' + p.query.trim().toLowerCase(), 'players?q=' + encodeURIComponent(p.query.trim()));
    found = !r ? '<p>Searching…</p>' : r.error ? `<p class="red">${E(r.error)}</p>`
      : r.players.length ? `<div class="row wrap section">${r.players.map(x => who(x) + ` <span class="muted">${E(x.region)}</span>`).join(' · ')}</div>` : '<p class="section">No players found.</p>';
  }
  const recent = p.recent.filter(x => x.id !== id);
  const top = card('Players', search + found + (recent.length ? `<div class="row wrap section"><span class="tiny">Recently viewed</span>${recent.map(who).join(' · ')}</div>` : ''));
  const v = fetched('player:' + id, 'player?id=' + encodeURIComponent(id));
  if (!v) return top + '<div class="section">' + card('Profile', '<p>Loading…</p>') + '</div>';
  if (v.error) return top + '<div class="section">' + card('Profile', `<p class="red">${E(v.error)}</p>`) + '</div>';
  if (!p.recent.some(x => x.id === v.id)) p.recent = [{id: v.id, name: v.name, flag: v.flag}, ...p.recent].slice(0, 8);
  return top + '<div class="section">' + profile(v, c) + '</div>';
}

const bar20 = n => `<span class="attr-bar"><i style="width:${Math.max(0, Math.min(20, n)) * 5}%"></i></span>`;

function profile(v, c) {
  const now = v.seasons.find(s => s.year === c.year) || v.seasons[0];
  const attrs = (title, list, note = '') => card(title, list ? list.map(a => `<div class="attr"><span>${E(ATTRIBUTE_NAMES[a.key] || a.key)}</span>${bar20(a.value)}<strong>${a.value}</strong></div>`).join('') + note : '<p>Not known.</p>');
  const facts = [`${E(v.regionName)}`, v.nationality ? `nationality ${E(v.flag)} ${E(v.nationality)}` : '', v.tier ? E(TIERS[v.tier] || v.tier) : '',
    v.joined ? `on the circuit since ${v.joined}` : '', v.retired ? `<span class="amber">retired after ${v.retired}</span>` : ''].filter(Boolean).join(' · ');
  const worlds = (path, final = true) => (path ? `<span class="green">${E(PATHS[path] || path)}</span>${final ? '' : ' <span class="muted">so far</span>'}` : '–');
  const head = card(`${v.flag} ${v.name}`, `<p>${facts}</p>` + (now ? `<div class="stats section">${stat('CP this season', now.cp ?? '–', now.rank ? '#' + now.rank + ' in ' + v.regionName : 'No CP yet')}
    ${stat('Worlds', now.worlds ? (now.worldsFinal ? 'Qualified' : 'In a spot') : 'Not yet', now.worlds ? (PATHS[now.worlds] || now.worlds) + (now.worldsFinal ? '' : ', as things stand') : '')}${stat('Events this season', now.events.length || now.finishes.length, now.wins ? now.wins + ' won' : '')}
    ${stat('Seasons kept', v.seasons.length, '')}</div>` : ''));
  const human = v.human ? '<p class="tb-hint">Your unattended matches are played by a stand-in AI with these attributes.</p>' : '';
  const history = v.seasons.flatMap(s => s.events.map(e => ({...e, year: s.year})));
  const finishes = v.seasons.flatMap(s => s.events.length ? [] : s.finishes.map(f => ({...f, year: s.year})));
  const histRows = [...history.map(e => tr([e.year, E(day(e.date)), `<button class="linklike" data-action="c:games:${E(e.event)}">${E(e.name)}</button>`,
    `${ord(e.place)} of ${e.field}`, record(e.record), team(e.team?.species)], e.place === 1 ? 'highlight' : '')),
    ...finishes.map(f => tr([f.year, E(day(f.date)), E(f.name), ord(f.place), '–', '–']))];
  const cpRows = v.seasons.map(s => tr([s.year, s.cp ?? '–', s.rank ? '#' + s.rank : '–', worlds(s.worlds, s.worldsFinal), s.worldsFinish ? ord(s.worldsFinish) : '–', s.wins || 0]));
  const fav = v.favourites;
  const favs = fav.events ? `<div class="row wrap">${fav.species.map(x => `<span class="fav-mon">${E(x.name)} ${x.types.map(typeTag).join('')} <span class="muted">${x.events}×</span></span>`).join('')}</div>
    <h3 class="section">Teams</h3>${fav.teams.map(t => `<div class="listitem">${team(t.species)}<p>${t.own ? E(t.title) + ' · ' : ''}${t.events} event${t.events === 1 ? '' : 's'} · best ${ord(t.best)}</p></div>`).join('')}`
    : '<p>No teams recorded yet.</p>';
  return `${head}<div class="grid section">${attrs('Battling attributes', v.battling, human)}${attrs('Personality', v.personality)}${v.human ? card('Team building', '<p>You build your own teams.</p>') : attrs('Team building', v.building, '<p class="tb-hint">Decides how good the teams they bring are. It never affects battling.</p>')}</div>
    <div class="grid section">${card('CP by season', table(['Season', 'CP', 'Rank', 'Worlds', 'Worlds finish', 'Titles'], cpRows))}${card(`Favourite Pokémon${fav.events ? ` (${fav.events} event${fav.events === 1 ? '' : 's'})` : ''}`, favs)}</div>
    <div class="section">${card('Tournament history', histRows.length ? table(['Season', 'Date', 'Event', 'Finish', 'Record', 'Team'], histRows) : '<p>No events recorded yet.</p>')}</div>`;
}

function replayPage() {
  const r = ui.replay;
  const names = {p1: r.names[r.p1], p2: r.names[r.p2]};
  const title = `${r.eventName ? r.eventName + ' · ' : ''}${r.label || r.match}${String(r.event).includes('-ladder-') ? '' : ` · game ${r.game + 1}`}`;
  const viewer = ctx.replayView && r.frames ? ctx.replayView(r) : `<div class="spacer"></div>${ctx.replayLog(r.log, names)}`;
  return card(title, `<div class="row between"><p>${E(names.p1)} vs ${E(names.p2)} · Winner: ${E(r.winner ? r.names[r.winner] : 'Draw')} · ${r.turns} turns</p>${button('Close replay', 'close-replay', 'small')}</div><div class="spacer"></div>${viewer}`);
}

// The replay being shown (for the replay viewer's controls).
export const currentReplay = () => ui.replay;

// ---- Buttons ----

// Handles a data-action="c:..." click. Returns true when it was one of ours.
export async function circuitClick(action) {
  if (!action.startsWith('c:')) return false;
  const [kind, ...rest] = action.slice(2).split(':');
  const model = ctx.model();
  if (await timelineClick(kind, rest, ui.tab)) return true;
  switch (kind) {
    case 'nav':
      if (ui.tab === rest[0] && rest[0] === 'Tournaments') ui.tournaments.event = null;
      if (rest[0] === 'Players' && ui.tab !== 'Players') ui.players.id = ui.players.id || 'p';
      ui.tab = rest[0]; ui.replay = null; ctx.render(true); return true;
    case 'player':
      ui.players.id = rest.join(':'); ui.tab = 'Players'; ui.replay = null; ctx.render(true); return true;
    case 'player-search': {
      const el = document.getElementById('c-player-search');
      if (el) ui.players.query = el.value;
      ctx.render(true);
      return true;
    }
    case 'tour-year': Object.assign(ui.tournaments, {year: Number(rest[0]), event: null}); ui.tab = 'Tournaments'; ui.replay = null; ctx.render(true); return true;
    case 'tour-filter': ui.tournaments.filter = rest[0]; ctx.render(true); return true;
    case 'ev-view': ui.detail.view = rest[0]; ctx.render(true); return true;
    case 'ev-close': ui.tournaments.event = null; ctx.render(true); return true;
    case 'final': ui.detail.offset = Number(rest[0]) || 0; ctx.render(true); return true;
    case 'usage-scope': ui.detail.scope = ['cut', 'day2'].includes(rest[0]) ? rest[0] : 'all'; ctx.render(true); return true;
    case 'usage-megas': ui.detail.megas = !ui.detail.megas; ctx.render(true); return true;
    case 'live-view': ui.liveView = rest[0] === 'usage' ? 'usage' : 'event'; ctx.render(true); return true;
    case 'new': {
      readForm();
      if (model.career && !confirm('Replace the current career? Its save will be overwritten.')) return true;
      const before = model.career?.id;
      await ctx.act('new', {name: ui.form.name || 'Rookie', residence: ui.form.residence, nationality: ui.form.nationality});
      if (ctx.model().career && ctx.model().career.id !== before) {
        Object.assign(ui, {starting: false, tab: 'Inbox', cache: {}, replay: null, standingsOffset: 0});
        resetTimelineUI();
        ui.history.event = null;
        ui.rankings = {region: null, offset: 0};
        ui.tournaments = {year: null, filter: 'mine', event: null};
        ui.detail = {event: null, view: 'results', offset: 0, scope: 'all', megas: false, games: false};
        ui.players = {id: null, recent: [], query: ''};
      }
      ctx.render(true);
      return true;
    }
    case 'reset': ui.starting = true; ctx.render(true); return true;
    case 'cancel-new': ui.starting = false; ctx.render(true); return true;
    case 'enter': await ctx.act('register', {event: rest[0], enter: rest[1] === '1'}); return true;
    case 'season': await ctx.act('season'); resetTimelineUI(); ui.tab = 'Inbox'; ctx.render(true); return true;
    case 'round': case 'event': await ctx.act(kind, {manual: ui.manual}); return true;
    case 'ladder': await ctx.act('ladder'); return true;
    case 'ladder-all': ui.ladderAll = !ui.ladderAll; ctx.render(true); return true;
    case 'drop': if (confirm('Drop from the event? You keep your finish so far.')) await ctx.act('drop'); return true;
    case 'meta': ui.meta.region = rest[0]; ctx.render(true); return true;
    case 'meta-year': ui.meta.year = Number(rest[0]) || null; ctx.render(true); return true;
    case 'meta-table': ui.meta.table = !ui.meta.table; ctx.render(true); return true;
    case 'meta-clear': ui.meta.hl = []; ui.meta.colors = {}; ui.meta.note = ''; ctx.render(true); return true;
    case 'meta-hl': {
      // Keep the names panel where it was scrolled to.
      const scroll = typeof document !== 'undefined' ? document.querySelector('.uc-list')?.scrollTop : null;
      toggleHighlight(rest.join(':'));
      ctx.render(true);
      if (scroll) { const el = document.querySelector('.uc-list'); if (el) el.scrollTop = scroll; }
      return true;
    }
    case 'board': ui.rankings = {region: rest[0], offset: Number(rest[1]) || 0}; ctx.render(true); return true;
    case 'standings': ui.standingsOffset = Number(rest[0]) || 0; ctx.render(true); return true;
    case 'games-all': ui.detail.games = rest[0] === '1'; ctx.render(true); return true;
    case 'games': {
      const id = rest.join(':') || null;
      // An event's page: in Tournaments, on the season it belongs to.
      if (id) Object.assign(ui.tournaments, {event: id, year: Number(id.slice(0, 4)) || null});
      else ui.tournaments.event = null;
      ui.tab = 'Tournaments';
      ui.replay = null;
      ctx.render(true);
      return true;
    }
    case 'watch': {
      const [event, match, game] = rest;
      ui.replay = await ctx.get(`replay?event=${encodeURIComponent(event)}&match=${encodeURIComponent(match)}&game=${game}`);
      ctx.render(true);
      return true;
    }
    case 'close-replay': ui.replay = null; ctx.render(true); return true;
    default: return !!model;
  }
}

function readForm() {
  const q = id => document.getElementById(id);
  if (q('c-name')) ui.form.name = q('c-name').value.trim();
  if (q('c-residence')) ui.form.residence = q('c-residence').value;
  if (q('c-nationality')) ui.form.nationality = q('c-nationality').value;
}

// Form fields that change the page as they change.
export function circuitInput(target) {
  if (timelineInput(target)) return true;
  if (target.id === 'c-manual') { ui.manual = target.checked; return true; }
  if (target.id === 'c-name') { ui.form.name = target.value; return true; }
  if (target.id === 'c-player-search') { ui.players.query = target.value; return true; }
  if (target.id === 'c-residence' || target.id === 'c-nationality') { readForm(); ctx.render(true); return true; }
  return false;
}
