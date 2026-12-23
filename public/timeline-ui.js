// The timeline's pages in the circuit career: the header's date and Advance
// button, the month calendar and the Inbox (server side: src/circuit/
// timeline.mjs). circuit-ui.js draws the shell and hands over its helpers;
// buttons are data-action="c:tl-..." and answered by timelineClick.
let h = null; // {ctx, E, button, card, who, ord, record, pct, day, longDay, KINDS, PATHS, qualifiedFor, go(tab), typeTag}
const fresh = () => ({month: null, day: null, scope: 'mine', kind: 'all', message: null, chunk: 'message',
  // While time moves: the messages there before ({seen}, null when attending an
  // event) and the page the person was on (followAdvance).
  from: null});
let ui = fresh();

export function installTimelineUI(helpers) { h = helpers; }
export const resetTimelineUI = () => { ui = fresh(); };

const utc = date => new Date(date + 'T00:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
const plus = (date, n) => iso(new Date(utc(date).getTime() + n * 86400000));
const fmt = (date, options) => utc(date).toLocaleDateString(undefined, {timeZone: 'UTC', ...options});
const weekday = date => (utc(date).getUTCDay() + 6) % 7; // 0: Monday
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const daysAway = (from, to) => Math.round((utc(to) - utc(from)) / 86400000);
export const inDays = (from, to) => { const n = daysAway(from, to); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 14 ? `in ${n} days` : `in ${Math.round(n / 7)} weeks`; };

// ---- Header ----

const CHUNKS = [['message', 'To next message'], ['day', 'One day'], ['week', 'One week']];

// The date and the button that moves it, on every page.
export function timelineBar(c, model, {battle = false} = {}) {
  const {E, button} = h;
  const today = model.busy && model.date ? model.date : c.date;
  const next = battle ? button('In battle', 'tl-none', 'advance', true)
    : model.busy ? button(c.active ? 'Playing…' : 'Advancing…', 'tl-none', 'advance', true)
    : c.active ? button('Go to your event', 'nav:Event', 'primary advance')
    : c.inbox.due ? button('Attend or skip', 'tl-open:' + c.inbox.due.message, 'primary advance due')
    : c.season.complete ? button(`Start ${c.year + 1} season`, 'season', 'primary advance')
    : button('Advance', 'tl-advance', 'primary advance');
  const idle = !battle && !model.busy && !c.active && !c.inbox.due && !c.season.complete;
  const chunk = idle ? `<select id="tl-chunk" aria-label="How far to advance">${CHUNKS.map(([k, label]) => `<option value="${k}" ${ui.chunk === k ? 'selected' : ''}>${label}</option>`).join('')}</select>` : '';
  return `<div class="tl-bar"><div class="tl-date"><strong>${E(fmt(today, {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'}))}</strong><span class="tiny">Season ${c.year}</span></div>${chunk}${next}</div>`;
}

// When an advance ends on a new message, opens it, and the event page once
// the event they attend has opened, unless the person has gone to another
// page meanwhile.
export function followAdvance(c, model, tab) {
  if (!ui.from || model.busy) return;
  const {seen, tab: was} = ui.from;
  ui.from = null;
  if (tab !== was) return;
  if (!seen) { if (c.active) h.go('Event'); return; }
  const m = c.inbox.messages.find(x => !x.read && !seen.has(x.id));
  if (!m) return;
  // The one that needs an answer first.
  open(c.inbox.due?.message ?? m.id);
}

// ---- Calendar ----

const shown = (c, e) => {
  if (ui.kind === 'premier' && e.kind === 'local') return false;
  if (ui.kind === 'local' && e.kind !== 'local') return false;
  const mine = e.mine || e.playing || (e.entry.registered && e.entry.state !== 'blocked' && e.entry.state !== 'qualification' && !(e.entry.state === 'closed' && e.result));
  if (ui.scope === 'registered') return !!mine || (e.entry.state === 'qualification' && h.qualifiedFor(c, e));
  if (ui.scope === 'mine') return mine || e.region === c.human.residence || e.kind !== 'local';
  return true;
};
const isMine = (c, e) => !!e.mine || (e.playing && c.active?.event.id === e.id) || (e.entry.registered && e.entry.state === 'open') || (e.entry.state === 'qualification' && e.entry.registered && h.qualifiedFor(c, e));
// Two-day events, which take Sunday too.
const twoDays = e => e.kind === 'regional' || e.kind === 'international' || e.kind === 'worlds';
const shortName = e => (e.kind === 'local' ? e.name.replace(/^.* (Local \d+)$/, '$1') : e.name);

function chip(c, e, second) {
  const {E, KINDS, ord} = h;
  const mine = isMine(c, e);
  const note = second ? 'Day 2' : e.mine ? `${ord(e.mine.place)} of ${e.mine.field}` : e.playing ? 'Under way' : mine ? (e.entry.state === 'open' ? 'Registered' : 'Qualified')
    : e.result ? (e.result.cancelled ? 'Cancelled' : 'Finished') : e.entry.state === 'open' && e.kind !== 'local' ? 'Open' : '';
  return `<div class="cal-chip ${E(e.kind)}${mine ? ' mine' : ''}${e.result && !e.mine ? ' done' : ''}" title="${E(e.name)} · ${E(KINDS[e.kind])}">
    <small>${E(e.region || 'World')} · ${E({local: 'Local', regional: 'Regional', international: 'International', japanQualifier: 'Qualifier', japanChampionship: 'Championships', worlds: 'Worlds'}[e.kind])}</small>
    <strong>${E(shortName(e).replace(/ (Regional|International)$/, ''))}</strong>${note ? `<em>${E(note)}</em>` : ''}</div>`;
}

export function calendarPage(c, model) {
  const {E, button, card} = h;
  const first = c.calendar[0].date.slice(0, 7), last = c.calendar.at(-1).date.slice(0, 7);
  const low = c.date.slice(0, 7) < first ? c.date.slice(0, 7) : first, high = c.date.slice(0, 7) > last ? c.date.slice(0, 7) : last;
  let month = ui.month || c.date.slice(0, 7);
  month = month < low ? low : month > high ? high : month;
  const step = n => { const d = utc(month + '-01'); d.setUTCMonth(d.getUTCMonth() + n); return iso(d).slice(0, 7); };
  const start = plus(month + '-01', -weekday(month + '-01'));
  const nextMonth = step(1) + '-01';
  const events = new Map(), marks = new Map();
  const add = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
  // The person's own events first, then the biggest.
  const weight = e => (isMine(c, e) ? 0 : 10) + (e.kind === 'local' ? 5 : 0) + (e.region === c.human.residence ? 0 : 1);
  for (const e of [...c.calendar].sort((a, b) => weight(a) - weight(b))) {
    if (!shown(c, e)) continue;
    add(events, e.date, {e});
    if (twoDays(e)) add(events, plus(e.date, 1), {e, second: true});
  }
  for (const m of c.marks) add(marks, m.date, m);
  const cells = [];
  for (let d = start; d < nextMonth || weekday(d) !== 0; d = plus(d, 1)) {
    const list = events.get(d) || [], room = list.length > 4 ? 3 : 4;
    const cls = [d.slice(0, 7) !== month ? 'outside' : '', d < c.date ? 'past' : '', d === c.date ? 'today' : '', d === ui.day ? 'selected' : ''].filter(Boolean).join(' ');
    cells.push(`<div class="cal-day ${cls}" role="button" tabindex="0" data-action="c:tl-day:${d}" aria-label="${E(fmt(d, {day: 'numeric', month: 'long'}))}"><div class="cal-num">${Number(d.slice(8)) === 1 || d === start ? E(fmt(d, {day: 'numeric', month: 'short'})) : Number(d.slice(8))}${d === c.date ? '<span>Today</span>' : ''}</div>
      ${(marks.get(d) || []).map(m => `<div class="cal-mark ${E(m.type)}">${E(m.label)}</div>`).join('')}
      ${list.slice(0, room).map(x => chip(c, x.e, x.second)).join('')}${list.length > room ? `<div class="cal-more">+${list.length - room} more</div>` : ''}</div>`);
  }
  const seg = (key, options) => `<div class="cal-seg">${options.map(([v, label]) => button(label, `tl-filter:${key}:${v}`, ui[key] === v ? 'small on' : 'small')).join('')}</div>`;
  const bar = `<div class="cal-bar">${seg('scope', [['mine', 'Home and premier'], ['all', 'All regions'], ['registered', 'My events']])}
    <h2>${E(fmt(month + '-01', {month: 'long', year: 'numeric'}))}</h2>${button('‹', 'tl-month:' + step(-1), 'small', month <= low)}${button('›', 'tl-month:' + step(1), 'small', month >= high)}${button('Today', 'tl-month:today', 'small')}
    <span class="spacer-x"></span>${seg('kind', [['all', 'All events'], ['premier', 'Premier'], ['local', 'Locals']])}</div>`;
  return `${bar}<div class="cal-scroll"><div class="cal-head">${WEEKDAYS.map(w => `<span>${w}</span>`).join('')}</div><div class="cal-grid">${cells.join('')}</div></div>
    ${ui.day ? `<div class="section" id="tl-day">${dayCard(c, model)}</div>` : '<p class="tiny section">Click a day to see its events, register or advance to it.</p>'}`;
}

// The selected day: every event on it and a button to go there.
function dayCard(c, model) {
  const {E, button, card} = h;
  const d = ui.day;
  const list = c.calendar.filter(e => (e.date === d || (twoDays(e) && plus(e.date, 1) === d)) && shown(c, e))
    .sort((a, b) => (a.kind === 'local') - (b.kind === 'local') || (b.region === c.human.residence) - (a.region === c.human.residence));
  const marks = c.marks.filter(m => m.date === d).map(m => `<div class="listitem"><strong>${E(m.label)}</strong>${m.message ? ' ' + button('Read', 'tl-open:' + m.message, 'small') : ''}</div>`).join('');
  const can = d > c.date && !model.busy && !c.active && !c.inbox.due && !c.season.complete;
  const go = d > c.date ? `<div class="row between"><p>${E(cap(inDays(c.date, d)))}. Advancing there still stops for messages on the way.</p>${button('Advance to this day', 'tl-to:' + d, 'small', !can)}</div>` : '';
  return card(fmt(d, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}), go + marks + (list.length ? list.map(e => eventRow(c, model, e)).join('') : marks ? '' : '<p>No events on this day with these filters.</p>'));
}

const cap = x => x[0].toUpperCase() + x.slice(1);

// An event with what the person can do about it: in the calendar's day card
// and in registration messages.
function eventRow(c, model, e) {
  const {E, KINDS} = h;
  return `<div class="listitem tl-event"><div><strong>${E(e.name)}</strong><p>${E(KINDS[e.kind])} · ${E(e.region || 'World')} · Regulation ${E(e.regulation)} · ${E(h.day(e.date))}</p></div><div class="row">${eventStatus(c, model, e)}</div></div>`;
}

const blockLabel = reason => ({'region-locked': 'Residents only', 'home-only': 'Residents only', weekend: 'Weekend taken', 'travel-cap': 'Travel cap reached'}[reason] || reason);

function eventStatus(c, model, e) {
  const {E, button, ord, record, who} = h;
  const s = e.entry, results = e.result && !e.result.cancelled ? button('Results', 'games:' + e.id, 'small') : '';
  if (e.mine) return `<span><strong>${ord(e.mine.place)}</strong> of ${e.mine.field} · ${record(e.mine.record)}${e.mine.cp ? ' · +' + e.mine.cp + ' CP' : ''}</span> ${results}`;
  if (c.active?.event.id === e.id) return button('Go to your event', 'nav:Event', 'small primary');
  if (e.playing) return '<span class="green">Under way</span>';
  if (s.state === 'closed') return e.result ? (e.result.cancelled ? '<span class="muted">Cancelled</span>' : `<span>Won by ${who(e.result.winner)} (${e.result.field})</span> ${results}`) : '<span class="muted">Closed</span>';
  if (s.state === 'qualification') {
    return s.registered ? `<span class="${h.qualifiedFor(c, e) ? 'green' : 'muted'}">${h.qualifiedFor(c, e) ? 'You are in as things stand' : 'By qualification'}</span> ${button('Decline', 'enter:' + e.id + ':0', 'small', model.busy)}`
      : `<span class="amber">Declined</span> ${button('Accept', 'enter:' + e.id + ':1', 'small', model.busy)}`;
  }
  if (s.registered) return `<span class="green">Registered</span> ${button('Withdraw', 'enter:' + e.id + ':0', 'small', model.busy)}`;
  if (s.state === 'blocked') return `<span class="muted" title="${E(s.why)}">${E(blockLabel(s.reason))}</span>`;
  return button('Register', 'enter:' + e.id + ':1', 'small primary', model.busy);
}

// ---- Inbox ----

// What a message says: {title, line (a short text for the list), body (HTML)}.
function describe(m, c, model) {
  const {E, button, ord, record, who, pct, longDay, PATHS} = h;
  const ev = id => c.calendar.find(e => e.id === id) ?? null;
  switch (m.type) {
    case 'season': return {title: `The ${m.year} season begins`, line: 'Pick the events you want to play.',
      body: `<p>${m.joined != null ? `${m.retired} players retired and ${m.joined} joined. ` : ''}Register for events in the Calendar. You will get a reminder here 12 days before each home Regional and every International, a message on the day of any event you entered, and a report when the meta moves.</p>
        <div class="row section">${button('Open the calendar', 'nav:Calendar', 'primary')}${button('Check your team', 'nav:Team')}</div>`};
    case 'registration': {
      const events = m.events.map(x => ev(x.id)).filter(Boolean);
      const mine = events.find(e => isMine(c, e));
      const names = m.events[0].name + (m.events.length > 1 ? ` and ${m.events.length - 1} more` : '');
      if (!events.some(e => e.entry.state !== 'closed')) return {title: `Registration closed: ${names}`, line: mine?.mine ? `You finished ${ord(mine.mine.place)} at ${mine.name}.` : 'You did not enter.',
        body: `<p>Played on ${E(longDay(m.on))}.</p>${events.length ? events.map(e => eventRow(c, model, e)).join('') : m.events.map(x => `<div class="listitem">${E(x.name)}</div>`).join('')}`};
      return {title: `Registration open: ${names}`, line: mine ? `You registered for ${mine.name}.` : `On ${h.day(m.on)}. You are not registered.`,
        body: `<p>${events.length > 1 ? `These events take place on ${E(longDay(m.on))}, and you can enter one of them.` : `It takes place on ${E(longDay(m.on))}.`} Registration closes on the day. If you do nothing, time moves past ${events.length > 1 ? 'them' : 'it'} without you.</p>
          ${events.map(e => eventRow(c, model, e)).join('')}`};
    }
    case 'qualification': {
      const e = ev(m.event);
      const title = m.qualified ? `You qualified for the ${m.name}` : `You did not qualify for the ${m.name}`;
      return {title, line: `It takes place on ${h.day(m.on)}.`,
        body: `<p>${m.qualified ? `Your place is reserved for ${E(longDay(m.on))}. You will be asked to attend on the day, or you can decline it now.` : `The field for ${E(longDay(m.on))} is settled and you are not in it. The event goes ahead without you.`}</p>${m.qualified && e ? eventRow(c, model, e) : ''}`};
    }
    case 'event': {
      const e = ev(m.event), due = c.inbox.due?.event === m.event;
      const active = c.active?.event.id === m.event;
      const title = m.answer === 'skipped' ? `You skipped ${m.name}` : m.answer === 'attended' ? `You attended ${m.name}` : `${m.name} is today`;
      const body = due ? `<p>You are registered and the event is about to begin. Your team locks when you attend: <strong>${E(c.human.team || 'your registered team')}</strong>.</p>
          <p>Skip it to advance past it. The event is then played without you, and you earn no Championship Points from it.</p>
          <div class="row section">${button('Attend', 'attend', 'primary', model.busy)}${button('Skip this event', 'skip', '', model.busy)}${button('Change team', 'nav:Team', '', model.busy)}</div>`
        : active ? `<p>The event is under way.</p><div class="row section">${button('Go to your event', 'nav:Event', 'primary')}</div>`
        : m.answer === 'skipped' ? `<p>Confirmed: you did not attend. ${e && !e.result ? 'It goes ahead without you when time moves on.' : 'It was played without you.'}</p>${e ? eventRow(c, model, e) : ''}`
        : e ? eventRow(c, model, e) : '<p>This event is over.</p>';
      return {title, line: due ? 'Attend it, or skip it to move on.' : active ? 'Under way.' : m.answer === 'skipped' ? (e && !e.result ? 'It goes ahead without you.' : 'It was played without you.') : e?.mine ? `You finished ${ord(e.mine.place)}.` : '', body};
    }
    case 'result': return {title: `${ord(m.place)} at ${m.name}`, line: `${record(m.record)}${m.cp ? `, +${m.cp} CP` : ''}`,
      body: `<p>You finished <strong>${ord(m.place)}</strong> of ${m.field} with a ${record(m.record)} record${m.cp ? ` and earned <strong>${m.cp} Championship Points</strong>` : ''}.</p><div class="row section">${button('Full results', 'games:' + m.event, 'primary')}${button('Rankings', 'nav:Rankings')}</div>`};
    case 'regulation': return {title: `Regulation ${m.to} begins`, line: `${m.added.length} new Pokémon. Check your team.`,
      body: `<p>Every event from now on is played in Regulation ${E(m.to)}. Teams built for Regulation ${E(m.from)} are still allowed, but opponents now bring the new Pokémon.</p>
        <div class="row section">${button('Update your team', 'nav:Team', 'primary', model.busy)}${button('Look at the meta', 'nav:Meta')}</div><h3 class="section">${m.added.length} new Pokémon</h3><p>${E(m.added.join(', '))}</p>`};
    case 'meta': {
      const top = m.movers[0], up = top.share >= top.before;
      const lead = m.leader !== m.was ? `${m.leader} is now the most used Pokémon` : `${top.species} ${up ? 'rises' : 'falls'} to ${pct(top.share)}`;
      return {title: `Meta report: ${lead}`, line: `${m.regionName}, compared with four weeks ago`,
        body: `<p>The biggest moves in ${E(m.regionName)} over the last four weeks, as the share of teams that bring each Pokémon.${m.leader !== m.was ? ` ${E(m.leader)} has overtaken ${E(m.was)}.` : ` ${E(m.leader)} is still the most used.`}</p>
          <div class="tablewrap"><table><thead><tr><th>Pokémon</th><th>Four weeks ago</th><th>Now</th><th>Change</th></tr></thead><tbody>${m.movers.map(r => `<tr><td><strong>${E(r.species)}</strong></td><td>${pct(r.before)}</td><td>${pct(r.share)}</td>
            <td class="${r.share >= r.before ? 'green' : 'red'}">${r.share >= r.before ? '+' : '−'}${Math.abs(100 * (r.share - r.before)).toFixed(1)} pts</td></tr>`).join('')}</tbody></table></div>
          <div class="row section">${button('Open the Meta page', 'nav:Meta', 'primary')}</div>`};
    }
    case 'season-over': return {title: `The ${m.year} season is over`, line: m.champion ? `${m.champion.name} is World Champion.` : '',
      body: `<p>${m.champion ? `${who(m.champion)} won the World Championships. ` : ''}${m.cp != null ? `You finished with ${m.cp} CP${m.rank ? `, ranked #${m.rank} in ${E(c.human.regionName)}` : ''}.` : ''}</p>
        ${c.season.complete && c.year === m.year ? `<div class="row section">${button(`Start the ${c.year + 1} season`, 'season', 'primary', model.busy)}</div>` : ''}`};
    default: return {title: 'Message', line: '', body: ''};
  }
}

const ICONS = {season: '★', registration: '✎', qualification: '★', event: '!', result: '●', regulation: '§', meta: '↗', 'season-over': '★'};

function listRow(m, c, model, selected) {
  const {E} = h, v = describe(m, c, model), due = c.inbox.due?.message === m.id;
  return `<button class="inbox-row${m.read ? '' : ' unread'}${selected ? ' selected' : ''}${due ? ' due' : ''}" data-action="c:tl-open:${E(m.id)}"><i class="${E(m.type)}">${ICONS[m.type] || '●'}</i>
    <span><strong>${E(v.title)}</strong><small>${E(v.line)}</small></span><time>${E(h.day(m.date))}</time></button>`;
}

export function inboxPage(c, model) {
  const {E, button, longDay} = h;
  const {messages, unread} = c.inbox;
  if (!messages.length) return h.card('Inbox', '<p>No messages yet. Reminders, event days and meta reports arrive here as time moves on.</p>');
  const m = messages.find(x => x.id === ui.message) || messages.find(x => x.id === c.inbox.due?.message) || messages[0];
  const v = describe(m, c, model);
  return `<div class="inbox"><section class="inbox-list"><div class="inbox-head"><span>${unread ? `${unread} unread` : 'All read'}</span>${button('Mark all read', 'tl-read-all', 'small', !unread)}</div>
    <div class="inbox-rows">${messages.map(x => listRow(x, c, model, x === m)).join('')}</div></section>
    <section class="card inbox-message"><div class="tiny">${E(longDay(m.date))}</div><h2>${E(v.title)}</h2>${v.body}</section></div>`;
}

// The newest messages, for Home.
export function inboxCard(c, model) {
  const list = c.inbox.messages.slice(0, 5);
  return h.card(`Inbox${c.inbox.unread ? ` (${c.inbox.unread} unread)` : ''}`, `<div class="inbox-rows">${list.map(m => listRow(m, c, model, false)).join('') || '<p>No messages yet.</p>'}</div><div class="spacer"></div>${h.button('Open the Inbox', 'nav:Inbox', 'small')}`);
}

// ---- Buttons ----

function open(id) {
  ui.message = id;
  h.go('Inbox');
  const m = h.ctx.model().career?.inbox.messages.find(x => x.id === id);
  if (m && !m.read) { m.read = true; h.ctx.model().career.inbox.unread--; return h.ctx.act('read', {id}); }
  return null;
}

async function advance(until, tab) {
  ui.from = {seen: new Set(h.ctx.model().career.inbox.messages.map(m => m.id)), tab};
  Object.assign(ui, {month: null, day: null});
  await h.ctx.act('advance', {until});
}

// Handles c:tl-..., attend and skip. Returns true when it was one of ours.
export async function timelineClick(kind, rest, tab) {
  const render = () => h.ctx.render(true);
  switch (kind) {
    case 'tl-advance': await advance(ui.chunk, tab); return true;
    case 'tl-to': await advance(rest[0], tab); return true;
    case 'attend':
      ui.from = {seen: null, tab};
      await h.ctx.act('attend');
      return true;
    case 'skip': await h.ctx.act('skip'); return true;
    case 'tl-open': await open(rest.join(':')); render(); return true;
    case 'tl-read-all': await h.ctx.act('read'); return true;
    case 'tl-filter': ui[rest[0]] = rest[1]; render(); return true;
    case 'tl-month': ui.month = rest[0] === 'today' ? null : rest[0]; ui.day = null; render(); return true;
    case 'tl-day':
      ui.day = ui.day === rest[0] ? null : rest[0];
      render();
      if (ui.day && typeof document !== 'undefined') document.getElementById('tl-day')?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
      return true;
    case 'tl-none': return true;
    default: return false;
  }
}

export function timelineInput(target) {
  if (target.id !== 'tl-chunk') return false;
  ui.chunk = target.value;
  return true;
}
