// Screens of the circuit career (Champions mode, circuit build step 6b): the
// new-career form, Home, Calendar, Event, Team, Rankings and History.
//
// app.js owns polling, actions and the battle and team-builder modules; this
// module renders the circuit pages from the server's view (model.career) and
// handles their buttons (data-action="c:..."). Longer lists (a region's
// leaderboard, the event standings, an event's games and replays) are fetched
// when a page needs them and dropped whenever the career changes.
const E = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

let ctx = null;
const ui = {tab: 'Home', manual: true, starting: false, form: {name: '', residence: 'NA', nationality: ''},
  calendar: {scope: 'mine', kind: 'all'}, rankings: {region: null, offset: 0}, standingsOffset: 0,
  history: {event: null, all: false}, replay: null, revision: -1, cache: {}, loading: new Set()};

export const TABS = ['Home', 'Calendar', 'Event', 'Team', 'Rankings', 'History'];
const KINDS = {local: 'Local', regional: 'Regional', international: 'International', japanQualifier: 'Qualifier ladder',
  japanChampionship: 'Japan Championships', worlds: 'World Championships'};
const PATHS = {cp: 'Championship Points', invite: 'Direct invite', japan: 'Japan Championships'};

// context: {model(), act(type, payload), get(path) (GET /api/<path>), render(),
// battleView(view), team() (the team builder's page or null), replayLog(log, names)}.
export function installCircuitUI(context) { ctx = context; }

export const circuitTab = () => ui.tab;

const button = (label, action, cls = '', disabled = false) =>
  `<button class="${cls}" data-action="c:${E(action)}" ${disabled ? 'disabled' : ''}>${E(label)}</button>`;
const card = (title, body, extra = '') => `<section class="card ${extra}"><h2>${E(title)}</h2>${body}</section>`;
const table = (headers, rows) => `<div class="tablewrap"><table><thead><tr>${headers.map(h => `<th>${E(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const tr = (cells, cls = '') => `<tr class="${cls}">${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
const stat = (label, value, sub = '') => `<div class="card"><div class="tiny">${E(label)}</div><div class="metric">${E(value)}</div><p>${E(sub)}</p></div>`;
const who = p => p ? `${E(p.flag)} ${E(p.name)}` : '–';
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
  return `<style>.start select.c-field{display:block;width:100%;margin:10px 0 15px}</style><main class="start"><div class="row"><div class="mark"></div><div class="tiny">Competitive circuit · Champions Reg M-A doubles</div></div>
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
  if (model.battle) ui.tab = 'Event';
  const page = model.battle ? ctx.battleView(model.battle) : ui.replay ? replayPage() : ({Home: home, Calendar: calendar,
    Event: event, Team: () => ctx.team() || card('Team', '<p>Loading the team builder…</p>'), Rankings: rankings, History: history}[ui.tab])(c, model);
  const busy = model.busy && !model.battle ? `<div class="notice">${E(model.progress || 'Working')}<div class="progress"><i></i></div></div>` : '';
  return `<div class="shell"><aside class="sidebar"><div class="brand"><div class="mark"></div><div>POKÉMON<br>MANAGER<div class="tiny">${E(c.human.regionName)} circuit</div></div></div>
    ${TABS.map(t => `<button class="${ui.tab === t ? 'active' : ''}" data-action="c:nav:${t}" ${model.battle ? 'disabled' : ''}>${E(t)}${t === 'Event' && c.active ? ' ●' : ''}</button>`).join('')}
    <div class="foot">${E(c.human.flag)} ${E(c.human.name)}<br>Season ${c.year}<br><div class="spacer"></div>${button('New career', 'reset', 'small', model.busy)}</div></aside>
    <main class="main"><header class="top"><div><div class="tiny">${E(c.human.name)} / ${E(c.human.regionName)}</div><h1>${model.battle ? 'Battle center' : ui.replay ? 'Replay' : E(ui.tab)}</h1></div>
    <div><div class="tiny">Season ${c.year}</div><strong>${c.season.complete ? 'Season finished' : E(longDay(c.date))}</strong></div></header>
    ${notices}${busy}${page}</main></div>`;
}

function nextUp(c, model) {
  if (c.active) {
    const a = c.active;
    return `<div class="tiny green">Your event is under way</div><h1>${E(a.event.name)}</h1><p>${a.event.field} players · ${progressLine(a)}</p><div class="spacer"></div>${button('Go to the event', 'nav:Event', 'primary')}`;
  }
  if (c.season.complete) {
    return `<div class="tiny green">Season complete</div><h1>${c.year} is in the books.</h1><p>Players retire, newcomers join and everyone's form moves on before the next season.</p><div class="spacer"></div>${button('Start ' + (c.year + 1), 'season', 'primary', model.busy)}`;
  }
  const mine = c.calendar.find(e => e.entry.state !== 'closed' && e.entry.registered && (e.entry.state === 'open' || qualifiedFor(c, e)));
  if (mine) {
    return `<div class="tiny">Your next event · ${E(KINDS[mine.kind])}</div><h1>${E(mine.name)}</h1><p>${E(longDay(mine.date))} · the circuit plays on until then.</p><div class="spacer"></div><div class="row">${button('Advance to ' + mine.name, 'advance', 'primary', model.busy)}${button('Calendar', 'nav:Calendar')}</div>`;
  }
  return `<div class="tiny">No events registered</div><h1>Pick your events.</h1><p>Register in the calendar, or let the rest of the season play out.</p><div class="spacer"></div><div class="row">${button('Open the calendar', 'nav:Calendar', 'primary')}${button('Play to the end of the season', 'advance', '', model.busy)}</div>`;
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
    <div class="grid">${card('Career HQ', nextUp(c, model))}${qualificationCard(c)}</div>
    <div class="grid section">${card('Circuit news', c.news.slice(0, 8).map(n => `<div class="listitem">${E(n)}</div>`).join('') || '<p>No news yet.</p>')}
    ${c.leaderboard ? card(c.human.regionName + ' leaderboard', (c.leaderboard.rows.length ? table(['#', 'Player', 'CP'], c.leaderboard.rows.map(r => tr([r.rank, who(r), r.cp], r.id === 'p' ? 'me' : ''))) : '<p>Nobody has earned CP yet.</p>')
      + (c.leaderboard.me && c.leaderboard.me.rank > c.leaderboard.rows.length ? table(['#', 'Player', 'CP'], [tr([c.leaderboard.me.rank, who(c.leaderboard.me), c.leaderboard.me.cp], 'me')]) : '')
      + `<div class="spacer"></div>${button('Full rankings', 'nav:Rankings', 'small')}`) : resultsCard(c)}</div>
    ${c.leaderboard ? `<div class="section">${resultsCard(c)}</div>` : ''}`;
}

function resultsCard(c) {
  return card('Your season', c.results.length ? table(['Date', 'Event', 'Finish', 'Record', 'CP'],
    [...c.results].reverse().map(r => tr([E(day(r.date)), E(r.name), `${ord(r.place)} of ${r.field}`, record(r.record), r.cp ? '+' + r.cp : '–'])))
    : '<p>No events played yet this season.</p>');
}

function calendar(c, model) {
  const home = c.human.residence;
  const f = ui.calendar;
  const rows = c.calendar.filter(e => {
    if (f.kind === 'premier' && (e.kind === 'local')) return false;
    if (f.kind === 'local' && e.kind !== 'local') return false;
    if (f.scope === 'mine') return e.entry.registered && e.entry.state !== 'blocked' || e.region === home || e.region === null || e.kind !== 'local';
    if (f.scope === 'registered') return e.entry.registered && (e.entry.state === 'open' || e.entry.state === 'closed' && e.mine);
    return true;
  });
  const choice = (key, value, label) => button(label, `cal:${key}:${value}`, f[key] === value ? 'small primary' : 'small');
  const filters = `<div class="row">${choice('scope', 'mine', 'Home and premier')}${choice('scope', 'all', 'All regions')}${choice('scope', 'registered', 'Mine')}
    <span class="tiny"> </span>${choice('kind', 'all', 'All events')}${choice('kind', 'premier', 'Premier')}${choice('kind', 'local', 'Locals')}</div>`;
  const status = e => {
    const s = e.entry;
    if (e.mine) return `<strong>${ord(e.mine.place)}</strong> of ${e.mine.field} · ${record(e.mine.record)}${e.mine.cp ? ' · +' + e.mine.cp + ' CP' : ''}`;
    if (e.playing) return '<span class="green">Under way</span>';
    if (s.state === 'closed') return e.result ? (e.result.cancelled ? '<span class="muted">Cancelled</span>' : `Won by ${who(e.result.winner)} (${e.result.field})`) : '<span class="muted">Closed</span>';
    if (s.state === 'qualification') {
      return s.registered ? `<span class="tiny">By qualification</span> ${button('Decline', 'enter:' + e.id + ':0', 'small', model.busy)}`
        : `<span class="amber">Declined</span> ${button('Accept', 'enter:' + e.id + ':1', 'small', model.busy)}`;
    }
    if (s.registered) return `<span class="green">Registered</span> ${button('Withdraw', 'enter:' + e.id + ':0', 'small', model.busy)}`;
    if (s.state === 'blocked') return `<span class="muted" title="${E(s.why)}">${E(blockLabel(s.reason))}</span>`;
    return button('Register', 'enter:' + e.id + ':1', 'small primary', model.busy);
  };
  return card(`${c.year} season calendar`, filters + '<div class="spacer"></div>' + table(['Date', 'Event', 'Region', 'Type', 'Status'],
    rows.map(e => tr([E(day(e.date)), E(e.name) + (e.result && !e.result.cancelled ? ' ' + button('Results', 'games:' + e.id, 'small') : ''),
      E(e.region || 'World'), E(KINDS[e.kind]), status(e)], e.entry.registered && e.entry.state !== 'qualification' || e.mine ? 'me' : ''))));
}

const blockLabel = reason => ({'region-locked': 'Residents only', 'home-only': 'Residents only', weekend: 'Weekend taken', 'travel-cap': 'Travel cap reached'}[reason] || reason);

function event(c, model) {
  const a = c.active;
  if (!a) return card('No event in progress', `<p>${c.season.complete ? 'The season is over.' : 'Register for events in the calendar, then advance to your next one from Home.'}</p><div class="spacer"></div>${button('Home', 'nav:Home', 'primary')}`);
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
  const standing = r => a.phase === 'ladder' ? [r.standing, who(r), r.rating, record(r)] : [r.standing, who(r) + (r.dropped ? ' <span class="muted">(drop)</span>' : ''), record(r), r.owp === undefined ? '' : (100 * r.owp).toFixed(1) + '%'];
  const pager = page ? `<div class="row">${button('Previous', 'standings:' + Math.max(0, ui.standingsOffset - 25), 'small', ui.standingsOffset === 0)}
    ${button('Next', 'standings:' + (ui.standingsOffset + 25), 'small', ui.standingsOffset + 25 >= page.total)}${me ? button('Find me', 'standings:' + Math.floor((me.standing - 1) / 25) * 25, 'small') : ''}</div>` : '';
  return `${card(a.event.name, `<div class="row between"><div><div class="tiny green">${E(progressLine(a))}</div><p>${a.event.field} players · ${E(format)} · team: ${E(a.team)}</p><p><strong>${E(status)}</strong></p></div>${controls}</div>
    ${a.wave ? `<p class="tiny">This round: ${a.wave.full} fully simulated matches (${a.wave.done} done) and ${a.wave.matches - a.wave.full} quick results.</p>` : ''}`)}
    <div class="grid section">${card('Your matches', pairing + matches)}${card('Standings', table(cols, rows.map(r => tr(standing(r), r.id === 'p' ? 'me' : ''))) + pager)}</div>
    ${a.bracket ? `<div class="section">${bracketCard(a.bracket)}</div>` : ''}`;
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

function history(c) {
  const seasons = c.seasons.length ? table(['Season', 'World champion', 'Your CP', 'Rank', 'Events', 'Wins', 'Worlds'], [...c.seasons].reverse().map(s => tr([s.year, who(s.champion),
    s.human.cp ?? '–', s.human.rank ? '#' + s.human.rank : '–', s.human.events, s.human.wins, s.human.worlds ? (s.human.worldsFinish ? ord(s.human.worldsFinish) : 'Qualified') : '–'])))
    : '<p>Finish a season to see it here.</p>';
  const ev = ui.history.event;
  const detail = ev ? eventDetail(ev) : '';
  return `${detail}<div class="grid ${detail ? 'section' : ''}">${resultsCardWithGames(c)}${card('Past seasons', seasons)}</div>`;
}

function resultsCardWithGames(c) {
  return card('Your events this season', c.results.length ? table(['Date', 'Event', 'Finish', 'Record', 'CP', ''],
    [...c.results].reverse().map(r => tr([E(day(r.date)), E(r.name), `${ord(r.place)} of ${r.field}`, record(r.record), r.cp ? '+' + r.cp : '–', button('Games', 'games:' + r.event, 'small')])))
    : '<p>No events played yet this season.</p>');
}

function eventDetail(id) {
  const v = fetched('event:' + id, 'event?id=' + encodeURIComponent(id));
  if (!v) return card('Event', '<p>Loading…</p>');
  if (v.error) return card('Event', `<p class="red">${E(v.error)}</p>`);
  const top = v.result?.top ? table(['Place', 'Player'], v.result.top.map(p => tr([ord(p.place), who(p)], p.id === 'p' ? 'me' : ''))) : '';
  const shown = ui.history.all ? v.games : v.games.filter(g => g.p1 === 'p' || g.p2 === 'p' || /-cut-/.test(g.match));
  const toggle = v.games.length > shown.length || ui.history.all
    ? `<div class="row">${button('Yours and the top cut', 'games-all:0', ui.history.all ? 'small' : 'small primary')}${button(`All ${v.games.length} games`, 'games-all:1', ui.history.all ? 'small primary' : 'small')}</div><div class="spacer"></div>` : '';
  const games = shown.length ? toggle + table(['Match', 'Game', 'Players', 'Winner', 'Turns', ''], shown.map(g => tr([E(g.label || g.match), g.game + 1,
    `${E(g.names[g.p1])} vs ${E(g.names[g.p2])}`, E(g.winner ? g.names[g.winner] : 'Draw'), g.turns, button('Watch', `watch:${id}:${g.match}:${g.game}`, 'small')], g.p1 === 'p' || g.p2 === 'p' ? 'me' : '')))
    : toggle + '<p>No fully simulated games were kept for this event.</p>';
  return `<div class="grid">${card(v.event.name + ' · ' + day(v.event.date), (v.result?.field ? `<p>${v.result.field} players${v.mine ? ` · you finished ${ord(v.mine.place)}` : ''}</p>` : '') + top + `<div class="spacer"></div>${button('Close', 'games:', 'small')}`)}${card('Replays', games)}</div>`;
}

function replayPage() {
  const r = ui.replay;
  const names = {p1: r.names[r.p1], p2: r.names[r.p2]};
  return card(`${r.label || r.match} · game ${r.game + 1}`, `<div class="row between"><p>${E(names.p1)} vs ${E(names.p2)} · Winner: ${E(r.winner ? r.names[r.winner] : 'Draw')} · ${r.turns} turns</p>${button('Close replay', 'close-replay', 'small')}</div><div class="spacer"></div>${ctx.replayLog(r.log, names)}`);
}

// ---- Buttons ----

// Handles a data-action="c:..." click. Returns true when it was one of ours.
export async function circuitClick(action) {
  if (!action.startsWith('c:')) return false;
  const [kind, ...rest] = action.slice(2).split(':');
  const model = ctx.model();
  switch (kind) {
    case 'nav': ui.tab = rest[0]; ui.replay = null; ctx.render(true); return true;
    case 'new': {
      readForm();
      if (model.career && !confirm('Replace the current career? Its save will be overwritten.')) return true;
      const before = model.career?.id;
      await ctx.act('new', {name: ui.form.name || 'Rookie', residence: ui.form.residence, nationality: ui.form.nationality});
      if (ctx.model().career && ctx.model().career.id !== before) {
        Object.assign(ui, {starting: false, tab: 'Calendar', cache: {}, replay: null, standingsOffset: 0});
        ui.history.event = null;
        ui.rankings = {region: null, offset: 0};
      }
      ctx.render(true);
      return true;
    }
    case 'reset': ui.starting = true; ctx.render(true); return true;
    case 'cancel-new': ui.starting = false; ctx.render(true); return true;
    case 'enter': await ctx.act('register', {event: rest[0], enter: rest[1] === '1'}); return true;
    case 'advance': await ctx.act('advance'); ui.tab = 'Home'; return true;
    case 'season': await ctx.act('season'); ui.tab = 'Calendar'; return true;
    case 'round': case 'event': await ctx.act(kind, {manual: ui.manual}); return true;
    case 'drop': if (confirm('Drop from the event? You keep your finish so far.')) await ctx.act('drop'); return true;
    case 'cal': ui.calendar[rest[0]] = rest[1]; ctx.render(true); return true;
    case 'board': ui.rankings = {region: rest[0], offset: Number(rest[1]) || 0}; ctx.render(true); return true;
    case 'standings': ui.standingsOffset = Number(rest[0]) || 0; ctx.render(true); return true;
    case 'games-all': ui.history.all = rest[0] === '1'; ctx.render(true); return true;
    case 'games': ui.history.event = rest.join(':') || null; if (ui.history.event) ui.tab = 'History'; ctx.render(true); return true;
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
  if (target.id === 'c-manual') { ui.manual = target.checked; return true; }
  if (target.id === 'c-name') { ui.form.name = target.value; return true; }
  if (target.id === 'c-residence' || target.id === 'c-nationality') { readForm(); ctx.render(true); return true; }
  return false;
}
