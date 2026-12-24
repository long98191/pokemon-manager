import test from 'node:test';
import assert from 'node:assert/strict';
import {CircuitController, orderMoves} from '../src/circuit/controller.mjs';
import {weeklyUsage} from '../src/circuit/usage.mjs';
import {installCircuitUI, renderCircuit, circuitClick, TABS, abbreviateMove} from '../public/circuit-ui.js';

// The circuit pages render from a real career view, and their buttons send
// the controller's actions.
test('circuit pages render every tab of a career', async () => {
  const ctrl = new CircuitController({battle: async () => ({}), startingTeam: () => 'team', fidelity: 'quick'});
  let model = ctrl.view();
  // Quick fidelity loads no teams, so the Meta page reads a hybrid career's board.
  const metaCtrl = new CircuitController({battle: async () => ({}), startingTeam: () => 'team'});
  metaCtrl.action('new', {name: 'Long', residence: 'NA', seed: 4});
  await metaCtrl.idle();
  // Weekly usage needs kept final standings: a season's worth, made up.
  const regions = metaCtrl.metaBoard('NA').regions.map(r => ({...r, name: r.code === 'global' ? 'All regions' : r.name}));
  const metaUsage = region => ({region, regions, year: 2027, years: [2027], kept: true,
    ...weeklyUsage([1, 2, 4].map((week, i) => ({week, teams: 100, regulation: week < 4 ? 'M-A' : 'M-B',
      counts: new Map([['Sneasler', 40 + i], ['Incineroar', 30 - i * 5], ['Amoonguss', 10 * i]])}))),
    weeks: [1, 2, 4].map(week => ({week, teams: 100, events: 1, regulation: week < 4 ? 'M-A' : 'M-B', date: '2027-01-0' + week}))});
  const sent = [];
  let ladderPage = null;
  const act = async (type, payload) => { sent.push(type); ctrl.action(type, payload); await ctrl.idle(); model = ctrl.view(); };
  const get = async path => {
    const u = new URL(path, 'http://x/');
    const n = k => Number(u.searchParams.get(k)) || 0;
    switch (u.pathname) {
      case '/leaderboard': return ctrl.leaderboard(u.searchParams.get('region'), {offset: n('offset'), limit: n('limit') || 50});
      case '/ladder': return ladderPage ?? ctrl.ladder();
      case '/standings': return ctrl.standings({offset: n('offset'), limit: n('limit') || 50});
      case '/event': return ctrl.event(u.searchParams.get('id'));
      case '/events': return ctrl.events(n('year') || null);
      case '/my-games': return ctrl.myGames(n('year') || null);
      case '/final-standings': return ctrl.finalStandings(u.searchParams.get('event'), {offset: n('offset'), limit: n('limit') || 50});
      case '/usage': return ctrl.usage(u.searchParams.get('event'), {scope: u.searchParams.get('scope'), megas: u.searchParams.get('megas') === '1'});
      case '/player': return ctrl.player(u.searchParams.get('id'));
      case '/players': return ctrl.searchPlayers(u.searchParams.get('q'));
      case '/meta': return metaCtrl.metaBoard(u.searchParams.get('region'));
      case '/meta-usage': return metaUsage(u.searchParams.get('region'));
      default: throw Error('Unknown path ' + path);
    }
  };
  installCircuitUI({model: () => model, act, get, render: () => {}, battleView: () => '<battle>', team: () => '<team builder>', replayLog: () => '<log>'});
  const settle = () => new Promise(r => setTimeout(r, 0));
  const page = async () => { renderCircuit(model, ''); await settle(); return renderCircuit(model, ''); };

  assert.match(await page(), /Enter the circuit/);
  await act('new', {name: 'Long', residence: 'NA', seed: 4});
  for (const tab of TABS) {
    await circuitClick('c:nav:' + tab);
    const html = await page();
    assert.match(html, new RegExp(`<h1>${tab}</h1>`));
    assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/, tab);
  }
  // The Ladder page before and after a few games.
  await circuitClick('c:nav:Ladder');
  let ladder = await page();
  assert.match(ladder, /Elo rating<\/div><div class="metric">1500/);
  assert.match(ladder, /data-action="c:ladder"/);
  const foe = {id: 'x1', name: 'Ann Lee', flag: ''}, six = ['A', 'B', 'C', 'D', 'E', 'F'];
  const game = (n, result, change, rating) => ({id: '2027-ladder-' + n, date: '2026-09-01', opponent: foe, opponentRating: 1540, team: six, result, change, rating});
  ladderPage = {...ctrl.ladder(), rating: 1503, peak: 1518, played: 2, w: 1, l: 1, rank: 8000, streak: {result: 'l', games: 1}, replays: true,
    matches: [game(2, 'l', -15, 1503), game(1, 'w', 18, 1518)]};
  await act('read');
  ladder = await page();
  assert.doesNotMatch(ladder, /undefined|NaN|\[object Object\]/);
  assert.match(ladder, /Your rating: 1518 → <strong>1503<\/strong> \(−15\)/);
  assert.match(ladder, /class="uc-line"/);
  assert.match(ladder, /c:watch:2027-ladder-2:2027-ladder-2:0/);
  // The Meta page shows the home board, then the global one.
  await circuitClick('c:nav:Meta');
  let meta = await page();
  assert.match(meta, /Meta · North America/);
  assert.match(meta, /Sneasler/);
  assert.match(meta, /data-action="c:meta:global"/);
  await circuitClick('c:meta:global');
  meta = await page();
  assert.match(meta, /Meta · Global/);
  // Moves: same-type attacks first, then other attacks, status moves, and Protect last.
  const mv = (name, type, category = 'Physical') => ({name, type, category});
  assert.deepEqual(orderMoves([mv('Protect', 'Normal', 'Status'), mv('Tailwind', 'Flying', 'Status'), mv('Low Kick', 'Fighting'), mv('Kowtow Cleave', 'Dark')], ['Dark', 'Steel'])
    .map(m => m.name), ['Kowtow Cleave', 'Low Kick', 'Tailwind', 'Protect']);
  assert.ok(metaCtrl.metaBoard('NA').rows.every(r => !r.moves.includes('Protect') || r.moves.at(-1) === 'Protect'));
  // Moves are tags in their type's colour, long names shortened.
  assert.match(meta, /class="move-tag" title="Protect \(Normal\)"/);
  assert.deepEqual(['Protect', 'Kowtow Cleave', 'Wordddd1 Wordddd2 Wordddd3', 'Supercalifragilistic'].map(m => abbreviateMove(m)),
    ['Protect', 'K. Cleave', 'W. W. Wordd…', 'Supercalifr…']);
  // One row per Pokémon, clickable for its moves, items, abilities and builds.
  assert.equal((meta.match(/<details class="meta-row">/g) || []).length, 30);
  const board = metaCtrl.metaBoard('NA');
  assert.equal(new Set(board.rows.map(r => r.species)).size, board.rows.length);
  assert.ok(board.rows.every(r => r.moves.length <= 4 && r.detail.builds.length >= 1 && r.detail.moves.slice(0, 4).every(m => r.moves.includes(m.name))));
  assert.ok(board.rows.some(r => r.detail.buildCount > 1));
  // Usage by week: a line per Pokémon, the latest week's top three highlighted, the rest toggled by name.
  meta = await page();
  assert.match(meta, /Usage by week · All regions · 2027/);
  assert.equal((meta.match(/class="uc-line/g) || []).length, 3);
  assert.equal((meta.match(/class="uc-name on"/g) || []).length, 3);
  assert.match(meta, />M-B</);
  await circuitClick('c:meta-hl:Amoonguss');
  meta = await page();
  assert.equal((meta.match(/class="uc-name on"/g) || []).length, 2);
  assert.doesNotMatch(meta, /uc-name on"[^>]*data-action="c:meta-hl:Amoonguss"/);
  await circuitClick('c:meta-table');
  meta = await page();
  assert.match(meta, /<th>Sneasler<\/th>/);
  await circuitClick('c:meta-table');
  // Register from the calendar and play the event.
  await circuitClick('c:nav:Calendar');
  let html = await page();
  // A month of days, Monday first, with today and its events marked.
  assert.match(html, /<h2>August 2026<\/h2>/);
  assert.equal((html.match(/class="cal-day/g) || []).length % 7, 0);
  assert.match(html, /cal-day today[^>]*c:tl-day:2026-08-31/);
  await circuitClick('c:tl-month:2026-09');
  await circuitClick('c:tl-day:2026-09-05');
  html = await page();
  assert.match(html, /data-action="c:enter:2027-NA-local-1:1"/);
  assert.match(html, /data-action="c:tl-to:2026-09-05"/);
  await circuitClick('c:enter:2027-NA-local-1:1');
  html = await page();
  assert.match(html, /Registered/);
  assert.match(html, /cal-chip local mine/);
  for (const action of ['c:tl-filter:scope:all', 'c:tl-filter:kind:premier', 'c:tl-filter:scope:registered', 'c:tl-filter:kind:all', 'c:tl-filter:scope:mine']) {
    await circuitClick(action);
    assert.doesNotMatch(await page(), /undefined|NaN|\[object Object\]/, action);
  }
  // Advancing opens the message it stopped for: the event asks for an answer.
  await circuitClick('c:tl-advance');
  html = await page();
  assert.match(html, /<h1>Inbox<\/h1>/);
  assert.match(html, /North America Local 1 is today/);
  assert.match(html, /data-action="c:skip"/);
  assert.match(html, /Attend or skip/);
  await circuitClick('c:attend');
  html = await page();
  assert.match(html, /<h1>Event<\/h1>/);
  assert.match(html, /North America Local 1/);
  assert.match(html, /Play round/);
  await circuitClick('c:round');
  html = await page();
  assert.match(html, /Your matches/);
  assert.match(html, /Drop/);
  assert.match(html, /Next stage/);
  assert.match(html, /CP payouts/);
  // Usage of the event in progress, the top cut not open yet.
  await circuitClick('c:live-view:usage');
  html = await page();
  assert.match(html, /Pokémon usage · whole field|Usage is not available/);
  assert.match(html, /data-action="c:usage-scope:cut"[^>]*disabled/);
  assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/);
  await circuitClick('c:live-view:event');
  await circuitClick('c:event');
  // After the event its final results stay on the Event page.
  html = await page();
  assert.match(html, /Your last event/);
  assert.match(html, /North America Local 1/);
  await circuitClick('c:nav:History');
  await circuitClick('c:games:2027-NA-local-1');
  html = await page();
  assert.match(html, /<h1>Tournaments<\/h1>/);
  assert.match(html, /North America Local 1/);
  assert.match(html, /You finished/);
  for (const view of ['standings', 'usage', 'replays', 'results']) {
    await circuitClick('c:ev-view:' + view);
    assert.doesNotMatch(await page(), /undefined|NaN|\[object Object\]/, view);
    if (view !== 'usage') continue;
    for (const action of ['c:usage-megas', 'c:usage-scope:cut', 'c:usage-megas', 'c:usage-scope:all']) {
      await circuitClick(action);
      assert.doesNotMatch(await page(), /undefined|NaN|\[object Object\]/, action);
    }
  }
  await circuitClick('c:ev-close');
  for (const filter of ['mine', 'premier', 'all', 'games']) {
    await circuitClick('c:tour-filter:' + filter);
    assert.doesNotMatch(await page(), /undefined|NaN|\[object Object\]/, filter);
  }
  // Names link to profiles.
  const winner = /data-action="c:player:([^"]+)"/.exec(html)?.[1];
  assert.ok(winner);
  await circuitClick('c:player:' + winner);
  html = await page();
  assert.match(html, /<h1>Players<\/h1>/);
  assert.match(html, /Battling attributes/);
  assert.match(html, /CP by season/);
  assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/);
  await circuitClick('c:nav:Rankings');
  html = await page();
  assert.match(html, /players with CP/);
  assert.doesNotMatch(html, /undefined|NaN/);
  await circuitClick('c:nav:Home');
  html = await page();
  assert.match(html, /Your season/);
  assert.match(html, /North America Local 1/);
  // Every kind of message reads well.
  for (let i = 0; i < 6; i++) await circuitClick('c:tl-advance');
  await circuitClick('c:nav:Inbox');
  for (const m of model.career.inbox.messages) {
    await circuitClick('c:tl-open:' + m.id);
    assert.doesNotMatch(await page(), /undefined|NaN|\[object Object\]/, m.id);
  }
  assert.match(await page(), /All read/);
  assert.deepEqual(sent.filter(x => x !== 'read'), ['new', 'register', 'advance', 'attend', 'round', 'event', ...Array(6).fill('advance')]);
});
