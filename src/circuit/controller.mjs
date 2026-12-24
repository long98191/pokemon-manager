// Plays a circuit career (career.mjs) for the game's server: the human's
// registrations, the season between their events and their own events a wave
// at a time, with saves in between (circuit build step 6).
//
//   const ctrl = new CircuitController({battle, battlePool, validate, load, save, replayDir, startingTeam});
//   ctrl.action('new', {name: 'Long', residence: 'NA'});
//   ctrl.action('register', {event: '2027-NA-regional-1'});
//   ctrl.action('advance');                 // time moves on to the next message worth seeing
//   await ctrl.idle();                      // ... again until view().career.inbox.due is their event
//   ctrl.action('attend');                  // or 'skip'
//   await ctrl.idle();
//   ctrl.action('event', {manual: false});  // plays it (manual: the human picks every move)
//   ctrl.action('ladder');                  // a rated game against a random player (open-ladder.mjs)
//
// Actions that simulate run in the background (busy, progress); view() and
// progressView() can be polled meanwhile, as with the Kanto controller. A
// manual match waits for 'choice' actions (battle view in view().battle).
//
// Time runs on the timeline in timeline.mjs: advancing plays every event dated
// before the next stop, moves state.today there and delivers that day's Inbox
// messages, stopping once there is one (or at the day asked for: {until:
// 'day' | 'week' | a date}). On the way it keeps up to `concurrency` events in
// flight on the battle pool, as playSeason does. The human's event opens when
// they attend it, once every earlier one has closed, so while the human plays
// nothing else is open. Saves during an advance may hold events still in
// flight; they are played again from the start on the next advance, which
// gives the same results (every match is seeded). The human's event is saved
// after each wave and after each of their own matches; a wave cut short is
// played again without the fully simulated matches that had finished.
//
// Regulations change through a career (config.regulations). Every event has
// its own (eventRegulation); state.formatId is the one the human builds teams
// for. Advancing stops on the Monday of a new regulation's first week:
// state.formatId moves on and state.regulationChange tells the human, who may
// change team before advancing again.
import {DEVELOPMENT_FORMAT, getFormat, REGULATIONS, regulationFormat} from '../teams/formats.mjs';
import {initLibrary, libraryAction} from '../teams/library.mjs';
import {DEFAULT_CIRCUIT, eventRegulation, eventFormatId} from './config.mjs';
import {HUMAN_ID, advanceWorld, displayName, flag, battlerProfile, BUILDING_ATTRIBUTES} from './world.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../ai/doubles-policies.mjs';
import {createSeason, openEvent, closeEvent, register, seasonSummary, weekDate} from './season.mjs';
import {nextMatches, reportMatch} from './tournament.mjs';
import {circuitEngine, simulateMatch} from './simulate.mjs';
import {editedSets} from './team-edits.mjs';
import {boardTop, buildParts, speciesTop, speciesForm, GLOBAL, attachRead} from './meta-board.mjs';
import {teamText} from '../teams/team-pool.mjs';
import {loadCircuitTeams} from './teams.mjs';
import {replayArchive, eventReplays} from './replays.mjs';
import {eventFormat} from './formats.mjs';
import {eventRecord, liveEventRecord, writeEventRecord, readEventRecord, recordRows, playerEvents, seasonArchive, writeSeasonArchive,
  readSeasonArchive} from './archive.mjs';
import {usageStats, usageStages, speciesCounts, weeklyUsage} from './usage.mjs';
import {leaderboard, worldsField} from './season.mjs';
import {replayFrames} from '../battle/doubles-scene.mjs';
import {championsEngine} from '../teams/champions-engine.mjs';
import {ensureTimeline, seasonStart, regulationStart, addDays, isDate, nextStop, dueEvent, dueRegulation, deliver, deliverToday, answerEvent,
  metaReportDates, metaMoves} from './timeline.mjs';
import {newLadder, isLadderId, ladderRatings, ladderEvent, attachLadderMeta, recordLadderGame, ladderView} from './open-ladder.mjs';
import {existsSync, readdirSync} from 'node:fs';
import {newCircuitCareer, checkCareer, seasonSeed, addNews, isHumanMatch, waveMatches, matchLabel, labelFromId,
  recordHumanMatch, humanFinish, ordinal, addedSpecies, scheduleRegulations, careerView, leaderboardView, standingsView, regionChoices,
  qualificationView, seasonRecord, payoutBands} from './career.mjs';
import {BATTLING_ATTRIBUTES, PERSONALITY_ATTRIBUTES} from '../ai/battler-profile.mjs';
import {join} from 'node:path';
import {battleRecipe, decisionState, scorePlans, buildReport} from '../report/battle-report.mjs';

// Events whose winners make the news.
const HEADLINE = new Set(['regional', 'international', 'japanChampionship', 'worlds']);
// A pool team's Showdown text, with its edits (team-edits.mjs) if it has any.
const poolText = (team, edits) => (!team ? null : edits?.length ? teamText(editedSets(team.sets, edits)) : team.text ?? null);

// A build's moves as the Meta page lists them: same-type attacks (STAB)
// first, then other attacks, then status moves, and Protect and its kin
// last; otherwise in the order given.
const PROTECTS = new Set(['protect', 'detect', 'spikyshield', 'kingsshield', 'banefulbunker', 'obstruct', 'silktrap', 'burningbulwark']);
export function orderMoves(moves, types) {
  const rank = m => {
    const id = String(m.id || m.name).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (PROTECTS.has(id)) return 3;
    if (m.category === 'Status') return 2;
    return types.includes(m.type) ? 0 : 1;
  };
  return moves.map((m, i) => [rank(m), i, m]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}

export class CircuitController {
  constructor({battle, battlePool = null, validate = () => {}, load = () => null, save = () => {}, replayDir = null,
    config = DEFAULT_CIRCUIT, loadTeams = loadCircuitTeams, ratings, startingTeam = () => '',
    formatId = DEVELOPMENT_FORMAT, concurrency = 8, fidelity = 'hybrid', saveEveryMs = 15000, debug = false} = {}) {
    Object.assign(this, {battle, battlePool, validate, save, replayDir, config, loadTeams, ratings, startingTeam,
      formatId, concurrency, fidelity, saveEveryMs, debug});
    this.state = load();
    if (this.state) {
      checkCareer(this.state, config); initLibrary(this.state); scheduleRegulations(this.state, config);
      // Open events' meta reads are kept out of the save (meta-board.mjs).
      for (const ev of this.state.season?.open || []) attachRead(this.state.season.meta, ev);
      if (!this.state.today) {
        ensureTimeline(this.state);
        deliverToday(this.state, config, {catchUp: true});
      }
    }
    this.busy = false;
    this.pending = null;
    this.progress = '';
    this.error = '';
    this.serial = 0;
    this.revision = 0;
    this.manual = false;
    this.job = Promise.resolve();
    this.cache = {};
  }

  view() {
    return {revision: this.revision, kind: 'circuit', busy: this.busy, progress: this.progress, error: this.error,
      battle: this.pending?.view ?? null, regions: regionChoices(this.config),
      career: this.state ? careerView(this.state, this.config) : null};
  }

  progressView() {
    return {revision: this.revision, busy: this.busy, progress: this.progress, error: this.error, date: this.state?.today ?? null,
      battle: this.pending?.view ?? null};
  }

  checkpoint() {
    this.revision++;
    this.save(this.state);
  }

  // Resolves once the running simulation (if any) has stopped.
  idle() { return this.job; }

  action(type, payload = {}) {
    if (type === 'new') return this.create(payload);
    if (!this.state) throw Error('Start a career first');
    if (type === 'forfeit' || type === 'choice') return this.answer(type, payload);
    if (type === 'read') return this.read(payload);
    if (this.busy) throw Error('Simulation is running');
    this.error = '';
    if (type.startsWith('library-')) {
      libraryAction(this.state, type, payload, this.validate);
      this.checkpoint();
      return;
    }
    const {season, world} = this.state;
    switch (type) {
      case 'register': {
        const id = String(payload.event), enter = payload.enter !== false;
        register(season, world, this.config, HUMAN_ID, id, enter);
        // On the day itself, registering asks whether they attend and
        // withdrawing answers.
        if (!enter) answerEvent(this.state, id, 'skipped');
        else if (dueEvent(this.state, this.config)?.id === id) deliverToday(this.state, this.config);
        this.checkpoint();
        return;
      }
      case 'drop': return this.drop();
      case 'advance': {
        if (this.state.active) throw Error('Play your event first');
        if (season.complete) throw Error('The season is over: start the next one');
        const due = dueEvent(this.state, this.config);
        if (due) throw Error(`${due.name} is today: attend or skip it first`);
        const limit = this.advanceLimit(payload.until);
        return this.start(() => this.advance(limit));
      }
      case 'attend': case 'skip': {
        const due = dueEvent(this.state, this.config);
        if (!due) throw Error('You have no event today');
        if (type === 'attend') {
          this.checkTeam(due);
          return this.start(() => this.attend(due));
        }
        register(season, world, this.config, HUMAN_ID, due.id, false);
        answerEvent(this.state, due.id, 'skipped');
        // Another event of theirs may be the same day (an online one).
        deliverToday(this.state, this.config);
        this.checkpoint();
        return;
      }
      case 'round': case 'event':
        if (!this.state.active) throw Error('No event in progress');
        this.manual = payload.manual === true;
        return this.start(() => this.playActive(type === 'event'));
      case 'ladder': {
        if (this.fidelity === 'quick') throw Error('The ladder needs the AI team pool (not loaded in quick fidelity)');
        this.checkTeam({name: 'the ladder', regulation: getFormat(this.state.formatId).regulation});
        return this.start(() => this.playLadder());
      }
      case 'season': return this.nextSeason();
      default: throw Error('Unknown action');
    }
  }

  // Longer lists for the game's pages.
  leaderboard(region, options) { return leaderboardView(this.needState(), this.config, region, options); }
  standings(options) { return standingsView(this.needState(), options); }
  // A closed event of any kept season: its result, top 8 and bracket, the
  // CP it paid, the human's finish and matches there, whether its final
  // standings and usage are kept, and its fully simulated games (no logs),
  // each with a label and the players' names.
  event(eventId) {
    const s = this.needState();
    const {year, ev, res} = this.closedEvent(eventId);
    const who = id => this.person(id);
    const record = this.replayDir ? readEventRecord(this.seasonDir(year), ev.id) : null;
    const games = this.replayDir ? eventReplays(this.seasonDir(year), ev.id) : [];
    const mine = s.results.find(r => r.event === ev.id && r.year === year) ?? null;
    return {event: ev, year,
      result: res.cancelled ? {cancelled: true, field: res.field} : {field: res.field, top: res.top.map((id, i) => ({place: i + 1, ...who(id)}))},
      payouts: payoutBands(this.config, ev.kind, res.field || 0),
      mine, matches: s.matches.filter(m => m.event === ev.id && m.year === year).map(m => ({...m, opponent: who(m.opponent)})),
      standings: !!record, usage: !!record && record.pool != null, usageStages: record ? usageStages(record) : null,
      bracket: record?.bracket ? {...record.bracket, matches: record.bracket.matches.map(m => ({...m, a: who(m.a), b: who(m.b)}))} : null,
      games: games.map(({log, seed, ...g}) => this.describeGame(g, ev, res))};
  }

  // One fully simulated game of any kept season, with its battle log and the
  // board at the start of every turn (replayFrames).
  replay(eventId, match, game) {
    this.needState();
    if (!this.replayDir) throw Error('Replays are not kept');
    const {year, ev, res} = this.replayedEvent(eventId);
    const g = eventReplays(this.seasonDir(year), ev.id).find(x => x.match === match && x.game === Number(game));
    if (!g) throw Error('Replay not found');
    const {seed, choices, texts, ...visible} = g;
    // AI teams' titles are pool ids, so only the human's team keeps its name.
    if (visible.teams) visible.teams = visible.teams[HUMAN_ID] ? {[HUMAN_ID]: visible.teams[HUMAN_ID]} : {};
    return {...this.describeGame(visible, ev, res), ...replayFrames(g.log, this.dex(ev)), sheets: this.openSheets(eventId, year, [g.p1, g.p2])};
  }

  // ---- In-game reports (src/report/) ----

  // A report on the battle being played (or the game that just ended): its
  // recipe, the person's choices, the log so far and the AI's scored plans
  // for its last move decisions up to the reported turn.
  battleReport({category = 'ai', note = '', turn = null, about = '', commit = null} = {}) {
    const ctx = this.reportContext, v = this.pending?.view;
    if (!ctx || !v?.canReport) throw Error('No battle to report');
    const at = Number.isInteger(turn) && turn >= 0 ? turn : (v.ended ? v.result?.turns : v.turn) ?? 0;
    const ai = ctx.recipe.a.id === HUMAN_ID ? ctx.recipe.b.id : ctx.recipe.a.id;
    const policy = ctx.recipe.agents?.[ai] || PRIMARY_DOUBLES_POLICY;
    const relevant = ctx.decisions.filter(d => d.turn <= at && d.phase === 'move' && !d.forced).slice(-2);
    const aiDecisions = relevant.map(d => { try { return scorePlans(d, policy, {formatId: ctx.recipe.formatId ?? undefined}); } catch (e) { return {turn: d.turn, playerId: d.playerId, chose: d.chose, error: String(e?.message || e), plans: []}; } });
    return buildReport({kind: 'live', category, note, commit, recipe: ctx.recipe, choices: ctx.choices, log: v.ended ? v.replay?.log || ctx.log : v.log || ctx.log, aiDecisions,
      context: {...ctx.context, turn: at, phase: v.ended ? 'ended' : v.phase, about: String(about || '').slice(0, 200)}});
  }

  // A report on a game in the replay viewer: the game's record (seed, log,
  // the person's choices when it was theirs) and the players' teams and
  // current ratings, enough to play it again and check it against the log.
  replayReport({event, match, game, category = 'ai', note = '', turn = null, about = '', commit = null} = {}) {
    this.needState();
    if (!this.replayDir) throw Error('Replays are not kept');
    const {year, ev, res} = this.replayedEvent(String(event));
    const g = eventReplays(this.seasonDir(year), ev.id).find(x => x.match === String(match) && x.game === Number(game));
    if (!g) throw Error('Replay not found');
    const {sheets, text} = this.gameTeams(ev.id, year);
    const side = id => { const p = this.state.world.players.find(x => x.id === id); return {id, name: p ? displayName(p) : id, team: text(id), battlerProfile: p ? battlerProfile(p) : null}; };
    const human = [g.p1, g.p2].includes(HUMAN_ID);
    const recipe = {seed: g.seed, formatId: eventFormatId(ev), sheetMode: sheets, timeoutMs: 60000, a: side(g.p1), b: side(g.p2),
      agents: {[g.p1]: PRIMARY_DOUBLES_POLICY, [g.p2]: PRIMARY_DOUBLES_POLICY}, tuningByPlayer: {[g.p1]: 'standard', [g.p2]: 'standard'},
      manualId: human && g.choices ? HUMAN_ID : null};
    const d = this.describeGame({match: g.match, game: g.game, p1: g.p1, p2: g.p2}, ev, res);
    return buildReport({kind: 'replay', category, note, commit, recipe, choices: g.choices || [], log: g.log,
      context: {career: this.state.id, year, event: ev.id, eventName: ev.name, match: g.match, label: d.label, game: g.game + 1, turn: Number.isInteger(turn) ? turn : null,
        phase: 'replay', about: String(about || '').slice(0, 200), teamsCurrent: true, humanChoicesKept: !!g.choices, players: d.names}});
  }

  // Team texts of an event's players and its sheet mode.
  gameTeams(eventId, year) {
    if (isLadderId(eventId)) {
      const g = eventReplays(this.seasonDir(year), eventId)[0];
      return {sheets: g?.sheets || 'open', text: id => g?.texts?.[id] ?? null};
    }
    if (this.state.active?.event === eventId) {
      const ev = this.state.season.open.find(e => e.id === eventId);
      const teams = this.poolTeams(ev);
      const {team, edits, humanTeam} = this.teamFields(ev);
      return {sheets: ev?.format?.sheets || 'open', text: id => { const i = team(id); return i === -1 ? humanTeam?.text ?? null : i != null ? poolText(teams?.[i], edits(id)) : null; }};
    }
    const record = readEventRecord(this.seasonDir(year), eventId);
    const teams = this.poolTeams(record);
    const rows = new Map(record ? recordRows(record).map(r => [r.id, r]) : []);
    const samePool = record?.pool == null || record.pool === teams?.length;
    return {sheets: record?.format?.sheets || 'open', text: id => { const r = rows.get(id); return r?.team === -1 ? record.humanTeam?.text ?? null : samePool && r?.team != null ? poolText(teams?.[r.team], record.edits?.[id]) : null; }};
  }

  // The open team sheets of players at an event (species, item, ability,
  // nature and moves, as both players see them), or null at a closed-sheet
  // event or when the teams were not kept.
  openSheets(eventId, year, ids) {
    let setsOf, at;
    if (isLadderId(eventId)) {
      const {sheets, text} = this.gameTeams(eventId, year);
      if (sheets !== 'open') return null;
      at = this.replayedEvent(eventId).ev;
      setsOf = id => this.teamSets(text(id), at);
    } else if (this.state.active?.event === eventId) {
      const ev = this.state.season.open.find(e => e.id === eventId);
      if (ev?.format?.sheets !== 'open') return null;
      at = ev;
      const teams = this.poolTeams(ev);
      const {team, edits, humanTeam} = this.teamFields(ev);
      setsOf = id => { const i = team(id); return i === -1 ? this.teamSets(humanTeam?.text, ev) : i != null ? editedSets(teams?.[i]?.sets, edits(id)) : null; };
    } else {
      const record = this.replayDir ? readEventRecord(this.seasonDir(year), eventId) : null;
      if (record?.format?.sheets !== 'open') return null;
      at = record;
      const teams = this.poolTeams(record);
      const rows = new Map(recordRows(record).map(r => [r.id, r]));
      const samePool = record.pool == null || record.pool === teams?.length;
      setsOf = id => { const r = rows.get(id); return r?.team === -1 ? this.teamSets(record.humanTeam?.text, record) : samePool && r?.team != null ? editedSets(teams?.[r.team]?.sets, record.edits?.[id]) : null; };
    }
    const dex = this.dex(at);
    const sheet = sets => sets?.length ? sets.map(x => ({species: dex.species.get(x.species)?.name || x.species, types: dex.species.get(x.species)?.types || [],
      item: x.item || '', ability: x.ability || '', nature: x.nature || '',
      moves: (x.moves || []).map(m => ({name: dex.moves.get(m)?.name || m, type: dex.moves.get(m)?.type || null}))})) : null;
    const out = {};
    for (const id of ids) out[id] = sheet(setsOf(id));
    return Object.values(out).some(Boolean) ? out : null;
  }

  describeGame(g, ev, res) {
    const cut = res?.field ? eventFormat(this.config, ev.kind, res.field).cut : null;
    const names = {};
    for (const id of [g.p1, g.p2]) {
      const p = this.person(id);
      names[id] = `${p.flag} ${p.name}`.trim();
    }
    return {...g, eventName: ev.name, label: labelFromId(g.match, cut), names};
  }

  // ---- Past seasons, final standings, usage and player profiles ----

  seasonDir(year) { return join(this.replayDir, this.state.id, String(year)); }

  // The calendar and results of a season: the current one from the state,
  // a past one from its archive (null if it was not kept).
  seasonData(year) {
    const s = this.needState();
    if (year === s.season.year) return s.season;
    if (!this.replayDir) return null;
    const cache = (this.cache.seasons ??= {});
    if (!(year in cache)) cache[year] = readSeasonArchive(this.seasonDir(year));
    return cache[year];
  }

  // Seasons with pages: the current one and past ones with an archive.
  years() {
    const s = this.needState();
    const past = s.seasons.map(x => x.year).filter(y => this.seasonData(y));
    return [s.season.year, ...past.sort((a, b) => b - a)];
  }

  // A calendar event that has closed (or, with open, is being played).
  closedEvent(eventId, {open = false} = {}) {
    const year = Number(String(eventId).slice(0, 4));
    const data = Number.isInteger(year) ? this.seasonData(year) : null;
    const ev = data?.calendar.find(e => e.id === eventId);
    if (!ev) throw Error('Unknown event: ' + eventId);
    const res = data.results[ev.index] ?? null;
    if (!res && !(open && this.state.active?.event === eventId)) throw Error(`${ev.name} has not finished`);
    const {index, id, name, kind, region, date, week, online} = ev;
    return {year, ev: {index, id, name, kind, region, date, week, regulation: eventRegulation(ev), online: !!online}, res: res || {}};
  }

  // The event of a kept replay: a calendar event, closed or being played, or a
  // game of the open ladder, whose replay file says when it was played.
  replayedEvent(eventId) {
    if (!isLadderId(eventId)) return this.closedEvent(eventId, {open: true});
    const year = Number(eventId.split('-')[0]);
    const g = eventReplays(this.seasonDir(year), eventId)[0];
    if (!g) throw Error('Replay not found');
    return {year, ev: {id: eventId, name: 'Ladder', kind: 'ladder', region: null, date: g.date, regulation: g.regulation}, res: {}};
  }

  // A player (or a retired one) as the pages show them.
  person(id) {
    const people = this.people();
    const p = people.get(id);
    if (!p) return {id, name: id, flag: '', region: null};
    return {id, name: displayName(p), flag: p.nationality ? flag(p.nationality) : '', region: p.residence, ...(p.retired ? {retired: p.retired} : {})};
  }

  people() {
    const w = this.needState().world;
    if (this.cache.people?.world !== w || this.cache.people.size !== w.players.length + w.retired.length) {
      const map = new Map();
      for (const p of w.retired) map.set(p.id, p);
      for (const p of w.players) map.set(p.id, p);
      this.cache.people = {world: w, size: w.players.length + w.retired.length, map};
    }
    return this.cache.people.map;
  }

  // The closed events of a season, newest first, with their winners and the
  // human's finishes.
  events(year) {
    const s = this.needState();
    year = Number(year) || s.season.year;
    const data = this.seasonData(year);
    const years = this.years();
    if (!data) return {year, years, kept: false, events: []};
    const mine = new Map(s.results.filter(r => r.year === year).map(r => [r.event, r]));
    const events = data.calendar.filter(ev => data.results[ev.index]).map(ev => {
      const res = data.results[ev.index];
      const r = mine.get(ev.id);
      return {id: ev.id, name: ev.name, kind: ev.kind, region: ev.region, date: ev.date, regulation: eventRegulation(ev),
        result: res.cancelled ? {cancelled: true, field: res.field} : {field: res.field, winner: this.person(res.winner)},
        mine: r ? {place: r.place, field: r.field, record: r.record, cp: r.cp} : null};
    }).reverse();
    return {year, years, kept: true, events};
  }

  // The human's fully simulated games in a season, newest event first.
  myGames(year) {
    const s = this.needState();
    year = Number(year) || s.season.year;
    if (!this.replayDir) return {year, games: []};
    const data = this.seasonData(year);
    const events = s.results.filter(r => r.year === year).map(r => r.event);
    if (s.active && year === s.season.year) events.push(s.active.event);
    const games = [];
    for (const id of [...new Set(events)].reverse()) {
      const ev = data?.calendar.find(e => e.id === id);
      if (!ev) continue;
      const res = data.results[ev.index] ?? {};
      for (const g of eventReplays(this.seasonDir(year), id)) {
        if (g.p1 !== HUMAN_ID && g.p2 !== HUMAN_ID) continue;
        const {log, seed, choices, ...visible} = g;
        games.push({...this.describeGame(visible, ev, res), event: id, date: ev.date});
      }
    }
    return {year, games};
  }

  // A page of an event's final standings: every entrant's place, record, the
  // round they dropped after and the team they brought.
  finalStandings(eventId, {offset = 0, limit = 50} = {}) {
    const {year, ev} = this.closedEvent(eventId);
    const record = this.replayDir ? readEventRecord(this.seasonDir(year), ev.id) : null;
    if (!record) throw Error(`Final standings of ${ev.name} were not kept`);
    const rows = recordRows(record);
    const teams = record.pool != null && record.pool === this.poolTeams(record)?.length ? this.poolTeams(record) : null;
    const row = r => ({...r, ...this.person(r.id), species: r.team === -1 ? this.teamSpecies(record.humanTeam?.text, record)
      : teams && r.team != null ? teams[r.team].sets.map(x => x.species) : null});
    const at = rows.findIndex(r => r.id === HUMAN_ID);
    return {event: ev, total: rows.length, offset, ladder: record.format?.format === 'ladder',
      rows: rows.slice(offset, offset + limit).map(row), me: at >= 0 ? row(rows[at]) : null};
  }

  // Pokémon usage at a closed event or the event in progress (usage.mjs):
  // scope 'all', 'day2' or 'cut' (once that stage has started), megas to
  // count only Mega Evolutions.
  usage(eventId, {scope = 'all', megas = false} = {}) {
    const s = this.needState();
    const optsFor = at => ({scope, megas: !!megas, teamSets: text => this.teamSets(text, at)});
    if (s.active?.event === eventId) {
      const ev = s.season.open.find(e => e.id === eventId);
      const teams = ev && this.poolTeams(ev);
      if (!teams) throw Error('Usage is not available for this event');
      const record = liveEventRecord(s.active.tournament, ev, this.teamFields(ev));
      return {...usageStats(record, teams, this.dex(ev), optsFor(ev)), name: ev.name};
    }
    const {year, ev} = this.closedEvent(eventId);
    const key = `${eventId}|${scope}|${!!megas}`;
    const cache = (this.cache.usage ??= new Map());
    if (!cache.has(key)) {
      const record = this.replayDir ? readEventRecord(this.seasonDir(year), ev.id) : null;
      if (!record) throw Error(`Usage at ${ev.name} was not kept`);
      cache.set(key, {...usageStats(record, this.poolTeams(record) || [], this.dex(record), optsFor(record)), name: ev.name});
    }
    return cache.get(key);
  }

  // Each Pokémon's usage week by week in a season (usage.mjs): the share of
  // teams at a region's closed events that brought it ('global': every
  // event), for the species most used in any week.
  usageWeeks(region, year = null) {
    const s = this.needState();
    year = Number(year) || s.season.year;
    const data = this.seasonData(year);
    const regions = [...Object.keys(this.config.regions).map(code => ({code, name: this.config.regions[code].name})), {code: GLOBAL, name: 'All regions'}];
    if (!regions.some(r => r.code === region)) throw Error('Unknown region: ' + region);
    const base = {region, regions, year, years: this.years()};
    if (!data || !this.replayDir || this.fidelity === 'quick') return {...base, kept: false, weeks: [], species: []};
    const cache = (this.cache.speciesCounts ??= new Map());
    const events = [];
    for (const ev of data.calendar) {
      const res = data.results[ev.index];
      if (!res || res.cancelled || (region !== GLOBAL && ev.region !== region)) continue;
      const key = `${year}|${ev.id}`;
      if (!cache.has(key)) {
        const record = readEventRecord(this.seasonDir(year), ev.id);
        const counts = record ? speciesCounts(record, this.poolTeams(record) || [], this.dex(record), {teamSets: text => this.teamSets(text, record)}) : null;
        cache.set(key, counts);
      }
      const c = cache.get(key);
      if (c) events.push({week: ev.week, regulation: eventRegulation(ev), ...c});
    }
    const usage = weeklyUsage(events);
    return {...base, kept: true, weeks: usage.weeks.map(w => ({...w, date: weekDate(year, w.week)})), species: usage.species};
  }

  // The next three take an event or event record (at) for its regulation.
  // poolTeams: the regulation's AI team pool, or null when nothing is simulated.
  poolTeams(at) { return this.fidelity === 'quick' ? null : this.regulationTeams(eventFormatId(at)); }

  regulationTeams(formatId) {
    const cache = (this.cache.teams ??= new Map());
    if (!cache.has(formatId)) cache.set(formatId, this.loadTeams(formatId));
    return cache.get(formatId);
  }

  dex(at) { return championsEngine(eventFormatId(at)).dex; }

  teamSets(text, at) {
    if (!text) return [];
    try { return championsEngine(eventFormatId(at)).Teams.import(text) || []; } catch { return []; }
  }

  teamSpecies(text, at) { return this.teamSets(text, at).map(x => x.species); }

  // player id -> their events in a season (playerEvents), cached; the current
  // season's cache is rebuilt when an event closes.
  seasonPlayers(year) {
    if (!this.replayDir) return new Map();
    const dir = this.seasonDir(year);
    const files = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.field.json.gz')).length : 0;
    const cache = (this.cache.players ??= {});
    if (cache[year]?.files !== files) cache[year] = {files, index: playerEvents(dir)};
    return cache[year].index;
  }

  // Players whose name contains q (case and accents ignored), active
  // players first, at most `limit`.
  searchPlayers(q, limit = 20) {
    const fold = x => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const needle = fold(q).trim();
    if (needle.length < 2) return {players: []};
    const out = [];
    for (const p of this.people().values()) {
      if (!fold(displayName(p)).includes(needle)) continue;
      out.push(this.person(p.id));
      if (out.length >= limit) break;
    }
    return {players: out.sort((a, b) => !!a.retired - !!b.retired || (a.name < b.name ? -1 : 1))};
  }

  // A player's profile: who they are, their attributes, this season's CP,
  // rank and events, past seasons and the teams and Pokémon they bring most.
  player(id) {
    const s = this.needState(), config = this.config;
    const p = this.people().get(id);
    if (!p) throw Error('Unknown player: ' + id);
    const retired = !!p.retired;
    const region = config.regions[p.residence];
    const teamOf = e => {
      if (e.team === -1) return {own: true, title: e.teamTitle || 'Own team', species: this.teamSpecies(e.teamText, e)};
      const teams = e.team == null ? null : this.poolTeams(e);
      if (!teams || e.team == null || (e.pool != null && e.pool !== teams.length)) return null;
      const edited = !!e.edits?.length;
      return {title: teams[e.team].title + (edited ? ' (edited)' : ''), index: e.team, edited, species: editedSets(teams[e.team].sets, e.edits).map(x => x.species)};
    };
    const seasonView = year => {
      const data = this.seasonData(year);
      if (!data) return null;
      const byEvent = new Map(data.calendar.map(e => [e.id, e]));
      const events = (this.seasonPlayers(year).get(id) || []).map(e => {
        const ev = byEvent.get(e.event);
        return {event: e.event, name: ev?.name || e.event, kind: e.kind, date: ev?.date || null, regulation: eventRegulation(e), place: e.place, field: e.field,
          record: {w: e.w, l: e.l, d: e.d}, team: teamOf(e)};
      }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const finishes = (data.finishes?.[id] || []).map(([index, place, cp]) => ({event: data.calendar[index].id, name: data.calendar[index].name,
        kind: data.calendar[index].kind, date: data.calendar[index].date, place, cp}));
      let cp = null, rank = null;
      if (region?.worlds.from === 'leaderboard') {
        const rows = year === s.season.year ? leaderboard(s.season, s.world, config, p.residence).map(r => [r.id, r.cp]) : data.leaderboards?.[p.residence] || [];
        const at = rows.findIndex(r => r[0] === id);
        if (at >= 0) { rank = at + 1; cp = rows[at][1]; }
      }
      const field = year === s.season.year ? (s.season.worlds?.field || worldsField(s.season, s.world, config)) : data.worlds?.field || [];
      const worlds = field.find(e => e.id === id)?.path ?? null;
      const worldsEvent = data.calendar.find(e => e.kind === 'worlds');
      const worldsFinish = worldsEvent ? finishes.find(f => f.event === worldsEvent.id)?.place ?? events.find(e => e.event === worldsEvent.id)?.place ?? null : null;
      // worldsFinal: the Worlds field is settled (a past season, or this one once it is drawn).
      const worldsFinal = year !== s.season.year || !!s.season.worlds?.field;
      return {year, cp, rank, worlds, worldsFinal, worldsFinish, finishes, events,
        wins: events.filter(e => e.place === 1).length || finishes.filter(f => f.place === 1).length};
    };
    const seasons = this.years().map(seasonView).filter(Boolean);
    // Favourite teams and Pokémon over every kept event.
    const teamCount = new Map(), speciesCount = new Map();
    let counted = 0;
    for (const season of seasons) {
      for (const e of season.events) {
        if (!e.team?.species?.length) continue;
        counted++;
        const key = e.team.species.join(' / ');
        const t = teamCount.get(key) || {species: e.team.species, title: e.team.title, own: !!e.team.own, events: 0, best: null};
        t.events++;
        t.best = t.best == null ? e.place : Math.min(t.best, e.place);
        teamCount.set(key, t);
        for (const sp of e.team.species) speciesCount.set(sp, (speciesCount.get(sp) || 0) + 1);
      }
    }
    return {id, ...this.person(id), human: !!p.human, retired: retired ? p.retired : null, residence: p.residence,
      regionName: region?.name || p.residence, nationality: p.nationality, joined: p.joined ?? null, tier: p.tier || null,
      battling: p.battling ? BATTLING_ATTRIBUTES.map(k => ({key: k, value: p.battling[k]})) : null,
      building: p.building ? BUILDING_ATTRIBUTES.map(k => ({key: k, value: p.building[k]})) : null,
      personality: p.personality ? PERSONALITY_ATTRIBUTES.map(k => ({key: k, value: p.personality[k]})) : null,
      seasons,
      favourites: {events: counted,
        teams: [...teamCount.values()].sort((a, b) => b.events - a.events || a.best - b.best).slice(0, 3),
        species: [...speciesCount].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 8)
          .map(([name, n]) => ({name, events: n, types: this.latestDex().species.get(name)?.types || []}))}};
  }

  // Knows every Pokémon the career has met: later regulations only add.
  latestDex() { return championsEngine(this.needState().formatId).dex; }

  needState() {
    if (!this.state) throw Error('Start a career first');
    return this.state;
  }

  create({name, residence, nationality, seed} = {}) {
    if (this.busy) throw Error('Simulation is running');
    seed = Number.isInteger(seed) ? seed >>> 0 : Date.now() >>> 0;
    const team = this.startingTeam();
    if (team) this.validate(team, this.formatId);
    const state = newCircuitCareer({name: String(name ?? ''), residence, nationality: nationality || undefined, seed, team,
      config: this.config, formatId: this.formatId, id: `career-${seed.toString(36)}-${Date.now().toString(36)}`});
    this.state = state;
    this.cache = {};
    this.error = '';
    deliver(state, {id: 'season-' + state.season.year, type: 'season', year: state.season.year});
    deliverToday(state, this.config, {catchUp: true});
    this.checkpoint();
  }

  answer(type, payload) {
    const p = this.pending;
    if (type === 'forfeit') {
      if (!p || payload.token !== p.view.token || !p.view.canForfeit) throw Error('No active manual match to forfeit');
      this.pending = null;
      p.resolve('__forfeit__');
      return;
    }
    if (p?.view.ended && payload.token === p.view.token && payload.choice === 'continue') {
      this.pending = null;
      p.resolve('continue');
      return;
    }
    if (!p || payload.token !== p.view.token || p.view.ended || !p.view.actions.some(a => a.id === payload.choice)) throw Error('Choice is not available');
    this.pending = null;
    p.resolve(payload.choice);
  }

  start(job) {
    this.busy = true;
    this.progress = 'Preparing';
    this.job = job().catch(e => {
      this.error = e.message || String(e);
      if (this.debug) console.error(e);
    }).finally(() => {
      this.busy = false;
      this.pending = null;
      this.progress = '';
      this.manual = false;
      this.revision++;
    });
    return undefined;
  }

  // The season's engine (rebuilt when the world changes, between seasons).
  engine() {
    const year = this.state.season.year;
    if (this.cache.engine?.year === year) return this.cache.engine.engine;
    const quick = this.fidelity === 'quick';
    const engine = circuitEngine({world: this.state.world, config: this.config, fidelity: this.fidelity,
      teams: quick ? [] : formatId => this.regulationTeams(formatId), ratings: this.ratings,
      battle: this.battlePool ? this.battlePool.battle : this.battle, followed: [HUMAN_ID],
      onGame: g => this.archive().add(g),
      ownTeam: (ev, id) => id === HUMAN_ID && this.state.active?.event === ev.id
        ? {title: this.state.active.team.name, text: this.state.active.team.text} : null,
      battleOf: (m, ev) => this.manual && isHumanMatch(m) ? this.manualBattle(m, ev) : null});
    this.cache.engine = {year, engine};
    return engine;
  }

  archiveDir() { return join(this.replayDir, this.state.id, String(this.state.season.year)); }

  archive() {
    if (!this.replayDir) return {add() {}, flush() {}, flushWave() {}};
    const dir = this.archiveDir();
    if (this.cache.archive?.dir !== dir) this.cache.archive = replayArchive(dir);
    return this.cache.archive;
  }

  // ---- Advancing the season ----

  // The day an advance stops at whatever happens: tomorrow, a week from today
  // or a later date; null for the next message.
  advanceLimit(until = 'message') {
    const {today} = this.state;
    if (until === 'message') return null;
    if (until === 'day') return addDays(today, 1);
    if (until === 'week') return addDays(today, 7);
    if (!isDate(until) || until <= today) throw Error('Choose a later day to advance to');
    return until;
  }

  // Moves time on to the next day with a message, or to limit.
  async advance(limit) {
    const s = this.state, {season} = s;
    s.regulationChange = null;
    while (!season.complete) {
      const stop = nextStop(s, limit);
      if (!stop || stop > season.calendar.at(-1).date) {
        await this.playUntil(season.calendar.length);
        // Nothing left to open: this marks the season complete.
        openEvent(season, s.world, this.config, {restart: this.metaRestart()});
        s.today = addDays(season.calendar.at(-1).date, 1);
        this.seasonOver();
        break;
      }
      const at = season.calendar.findIndex(e => e.date >= stop);
      await this.playUntil(at);
      s.today = stop;
      const news = this.arrive();
      if (news.length || (limit && stop >= limit)) break;
      this.checkpoint();
    }
    this.checkpoint();
  }

  // What the human finds on a new day: a new regulation, the calendar's
  // reminders and events (timeline.mjs) and the month's meta report.
  arrive() {
    const s = this.state, out = deliverToday(s, this.config);
    if (metaReportDates(s.season).includes(s.today)) {
      const moves = this.metaMoves();
      if (moves) out.push(deliver(s, {id: 'meta-' + s.today, type: 'meta', ...moves}));
    }
    // Last, so that it is the newest message.
    const change = dueRegulation(s);
    if (change) out.push(this.changeRegulation(change));
    return out.filter(Boolean);
  }

  // How the human's region's meta moved in a month, if it is worth a message.
  metaMoves() {
    if (!this.ensureMeta()) return null;
    const region = this.state.world.players.find(p => p.id === HUMAN_ID).residence;
    const moves = metaMoves(this.metaBoard(region));
    return moves && {region, regionName: this.config.regions[region].name, ...moves};
  }

  // Opens and plays every event before calendar index `limit` that has not
  // closed, several at once; none of them is the human's.
  async playUntil(limit) {
    const s = this.state, {season, world} = s, config = this.config;
    const engine = this.engine();
    const running = new Map();
    const play = ev => running.set(ev.id, Promise.resolve(engine.playEvent(ev)).then(t => ({ev, t})));
    let lastSave = Date.now(), closed = 0;
    // Events left in flight by a run that stopped part-way start again.
    for (const ev of season.open) play(ev);
    try {
      for (;;) {
        while (running.size < this.concurrency) {
          const ev = openEvent(season, world, config, {ahead: true, restart: this.metaRestart(), limit});
          if (!ev) break;
          play(ev);
        }
        if (!running.size) break;
        const {ev, t} = await Promise.race(running.values());
        running.delete(ev.id);
        this.closeOne(ev, t);
        closed++;
        const head = season.open[0] || season.calendar[season.next];
        if (head && head.index < limit && head.date > s.today) s.today = head.date;
        this.progress = `${closed} event${closed === 1 ? '' : 's'} played · ${running.size} in play`;
        if (Date.now() - lastSave >= this.saveEveryMs) { this.checkpoint(); lastSave = Date.now(); }
      }
    } catch (e) {
      await Promise.allSettled(running.values());
      throw e;
    }
  }

  // The human goes to their event today: the day's earlier events are played
  // first.
  async attend({id, index, name}) {
    const s = this.state;
    await this.playUntil(index);
    const ev = openEvent(s.season, s.world, this.config, {restart: this.metaRestart(), limit: index + 1});
    answerEvent(s, id, 'attended');
    if (ev) return this.openActive(ev);
    addNews(s, `${name} was cancelled: too few players entered.`);
    this.error = `${name} was cancelled: too few players entered.`;
    this.checkpoint();
  }

  // A message has been read ({id}), or all of them. Allowed while time moves:
  // the next save keeps it.
  read({id = null} = {}) {
    for (const m of this.state.inbox) if (id === null || m.id === id) m.read = true;
    if (this.busy) this.revision++; else this.checkpoint();
  }

  // Moves the career to the regulation that begins with event ev; returns the
  // message about it.
  changeRegulation(ev) {
    const s = this.state;
    const from = getFormat(s.formatId).regulation, to = eventRegulation(ev);
    s.regulationChange = {from, to, date: regulationStart(ev)};
    s.formatId = eventFormatId(ev);
    addNews(s, `Regulation ${to} begins. Check your team before the next event.`);
    return deliver(s, {id: `regulation-${s.season.year}-${to}`, type: 'regulation', from, to, added: addedSpecies(from, to)});
  }

  // The human's registered team must be legal before their event opens.
  checkTeam(ev) {
    const text = this.state.human.team;
    if (!text) throw Error(`Register a team before ${ev.name}`);
    try { this.validate(text, eventFormatId(ev)); } catch (e) {
      throw Error(`Your registered team is not legal for ${ev.name}: ${e.message || e}`);
    }
  }

  openActive(ev) {
    const s = this.state;
    const entry = s.teamLibrary.entries.find(e => e.id === s.teamLibrary.activeId);
    s.active = {event: ev.id, team: {name: entry?.name || 'Registered team', text: s.human.team},
      tournament: this.engine().tournament(ev), wave: null, waves: 0, results: {}};
    addNews(s, `${ev.name}: you are registered with ${ev.players.length} players.`);
    this.checkpoint();
  }

  closeOne(ev, t) {
    const s = this.state;
    const engine = this.ensureMeta();
    const mine = s.active?.event === ev.id ? s.active.team : null;
    const contribution = engine && s.season.meta ? engine.metaContribution(ev, t, id => (id === HUMAN_ID && mine ? this.teamSets(mine.text, ev) : null)) : null;
    const result = closeEvent(s.season, this.config, t, {contribution, restart: engine?.newMeta});
    this.archive().flush(ev.id);
    this.recordEvent(ev, t);
    if (HEADLINE.has(ev.kind)) {
      const w = s.world.players.find(p => p.id === result.winner);
      addNews(s, `${flag(w.nationality)} ${displayName(w)} wins ${ev.name} (${result.field} players).`);
    }
    return result;
  }

  // The season's meta board (meta-board.mjs), started from the pool when the
  // season has none (a new season, or a save from before the board). Returns
  // the engine, or null when teams are not loaded (fidelity 'quick').
  ensureMeta() {
    const s = this.state;
    if (this.fidelity === 'quick') return null;
    const engine = this.engine();
    if (!s.season.meta) s.season.meta = engine.newMeta(eventFormatId(s.season.calendar[0]));
    return engine;
  }

  // How the boards start again at a new regulation (closeEvent, openEvent).
  metaRestart() { return this.ensureMeta()?.newMeta ?? null; }

  // The meta board of a region (or 'global'): its top builds now, their share
  // four weeks before, and when it was last updated.
  metaBoard(region) {
    const s = this.needState();
    this.ensureMeta();
    const meta = s.season.meta;
    if (!meta) throw Error('The meta board needs the AI team pool (not loaded in quick fidelity)');
    const board = meta.boards[region];
    if (!board) throw Error('Unknown meta board: ' + region);
    const dex = championsEngine(meta.formatId).dex;
    // Compared with four weeks before, within the board's current regulation.
    // Weeks saved before the board kept Pokémon shares count their top
    // builds only.
    const since = board.history.slice(board.from || 0);
    const before = since.filter(h => h.week <= board.week - 4).at(-1) || since[0];
    const was = new Map(before.species || []);
    if (!before.species) for (const [key, share] of before.top) { const sp = buildParts(key).species; was.set(sp, (was.get(sp) || 0) + share); }
    const name = (table, id) => table.get(id)?.name || id;
    // One row per Pokémon: its builds' moves, items and abilities by weight
    // (shares of the Pokémon's use), its four most used moves, its builds.
    const rows = speciesTop(board, 30).map((e, i) => {
      const sp = dex.species.get(e.species), types = sp?.types || [];
      const tally = () => new Map();
      const add = (m, k, w) => m.set(k, (m.get(k) || 0) + w);
      const moves = tally(), items = tally(), abilities = tally();
      const builds = e.keys.map(key => ({b: buildParts(key), w: board.w[key]}));
      for (const {b, w} of builds) {
        for (const m of b.moves) add(moves, m, w);
        add(items, b.item, w);
        add(abilities, b.ability, w);
      }
      const ranked = (m, table) => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([id, w]) => ({name: name(table, id), share: w / e.weight}));
      const moveInfo = n => { const x = dex.moves.get(n); return x?.exists ? x : {name: n, type: null, category: 'Status'}; };
      const moveList = ranked(moves, dex.moves).map(m => ({...m, type: moveInfo(m.name).type || null}));
      const top4 = orderMoves(moveList.slice(0, 4).map(m => moveInfo(m.name)), types);
      const itemList = ranked(items, dex.items), abilityList = ranked(abilities, dex.abilities);
      return {rank: i + 1, species: sp?.name || e.species, types, item: itemList[0]?.name || '', ability: abilityList[0]?.name || '',
        moves: top4.map(m => m.name), moveTypes: top4.map(m => m.type || null),
        share: e.share, before: was.has(e.species) ? was.get(e.species) : null, form: board.n ? Math.exp(speciesForm(board, e)) - 1 : null,
        detail: {moves: moveList, items: itemList, abilities: abilityList,
          builds: builds.slice(0, 5).map(({b, w}) => {
            const ms = orderMoves(b.moves.map(moveInfo), types);
            return {item: name(dex.items, b.item), ability: name(dex.abilities, b.ability), moves: ms.map(m => m.name), moveTypes: ms.map(m => m.type || null), share: w / e.weight};
          }), buildCount: builds.length}};
    });
    const regions = [...Object.keys(this.config.regions).map(code => ({code, name: this.config.regions[code].name})), {code: GLOBAL, name: 'Global'}];
    return {region, regions, week: board.week, date: weekDate(s.season.year, board.week), beforeWeek: before.week,
      events: meta.through + 1, regulation: REGULATIONS.find(r => regulationFormat(r) === meta.formatId) ?? null, rows};
  }

  // Keeps the final standings, records and teams of a closed event
  // (archive.mjs) next to its replays.
  recordEvent(ev, t) {
    if (!this.replayDir) return;
    writeEventRecord(this.archiveDir(), eventRecord(t, ev, this.teamFields(ev)));
  }

  // How an event's records name teams: team(id) is a pool index (-1 for the
  // human's own team, kept as humanTeam), with the pool's size.
  teamFields(ev) {
    const teams = this.poolTeams(ev);
    const engine = teams ? this.engine() : null;
    const indexes = (this.cache.teamIndex ??= new Map());
    if (teams && !indexes.has(teams)) indexes.set(teams, new Map(teams.map((x, i) => [x, i])));
    const index = teams && indexes.get(teams);
    const mine = this.state.active?.event === ev.id ? this.state.active.team : null;
    const team = id => (id === HUMAN_ID && mine ? -1 : index ? index.get(engine.teamOf(ev, id)) ?? null : null);
    const edits = id => (id === HUMAN_ID && mine ? null : engine?.editOf(ev, id)?.edits ?? null);
    return {team, edits, poolSize: teams?.length ?? null, humanTeam: mine && {title: mine.name, text: mine.text}};
  }

  seasonOver() {
    const s = this.state;
    const q = qualificationView(s, this.config);
    addNews(s, `The ${s.season.year} season is over.` + (q.cp !== undefined ? ` You finished with ${q.cp} CP.` : ''));
    deliver(s, {id: 'season-over-' + s.season.year, type: 'season-over', year: s.season.year, champion: s.season.worlds?.champion ? this.person(s.season.worlds.champion) : null,
      cp: q.cp ?? null, rank: q.rank ?? null});
  }

  // ---- The human's event ----

  async playActive(all) {
    const s = this.state, a = s.active;
    const ev = s.season.open.find(e => e.id === a.event);
    const t = a.tournament;
    const engine = this.engine();
    const plan = engine.eventPlan(ev, t);
    // Players who have played a fully simulated match bring their edited
    // team; after a reload, work their edits out again (they depend only on
    // the event and the player), so the event's records and the meta board
    // see the same teams as an uninterrupted career.
    for (const id of a.simulated || []) plan.team(id);
    let lastSave = Date.now();
    do {
      if (!a.wave) {
        const ms = nextMatches(t);
        if (!ms) { this.finishActive(ev, t); break; }
        a.wave = {n: a.waves, ids: ms.map(m => m.id), full: ms.filter(m => plan.full(m)).map(m => m.id)};
        const simulated = new Set(a.simulated || []);
        for (const m of ms) if (plan.full(m)) for (const id of [m.a, m.b]) if (id) simulated.add(id);
        a.simulated = [...simulated];
        a.results = {};
        this.checkpoint();
      }
      const ms = waveMatches(t, a.wave.ids);
      const full = new Set(a.wave.full);
      const label = ms.length ? matchLabel(t, ms[0]) : '';
      const todo = ms.filter(m => full.has(m.id) && !a.results[m.id]);
      let done = 0;
      const errors = engine.stats.errors.length;
      this.progress = `${ev.name} · ${label} · ${todo.length} simulated match${todo.length === 1 ? '' : 'es'}`;
      await Promise.all(todo.map(async m => {
        const result = await plan.play(m, {wave: a.wave.n, index: ms.indexOf(m)});
        a.results[m.id] = result;
        done++;
        this.progress = `${ev.name} · ${label} · ${done}/${todo.length} simulated matches done`;
        if (isHumanMatch(m) || Date.now() - lastSave >= this.saveEveryMs) { this.checkpoint(); lastSave = Date.now(); }
      }));
      for (const m of ms) {
        const result = a.results[m.id] ?? plan.resolve(m);
        reportMatch(t, m.id, result);
        if (isHumanMatch(m)) recordHumanMatch(s, ev, t, m, result);
      }
      const failed = engine.stats.errors.slice(errors).filter(e => e.event === ev.id);
      for (const f of failed) {
        if (f.match === ms.find(isHumanMatch)?.id) this.error = `Your match could not be played and was simulated instead: ${f.error}`;
      }
      this.archive().flushWave(ev.id, a.wave.n);
      a.wave = null;
      a.results = {};
      a.waves++;
      this.checkpoint();
      lastSave = Date.now();
    } while (all && s.active);
  }

  // ---- The open ladder (open-ladder.mjs) ----

  // The Ladder page's data.
  ladder() {
    const s = this.needState();
    return {...ladderView(s, this.config, this.ladderRatings(), id => this.person(id)), replays: !!this.replayDir};
  }

  ladderRatings() {
    const {strength} = this.engine();
    if (this.cache.ladder?.strength !== strength) this.cache.ladder = {strength, ratings: ladderRatings(this.state.world, strength, this.config)};
    return this.cache.ladder.ratings;
  }

  // One rated match against a random player, every move picked by the human.
  async playLadder() {
    const s = this.state, config = this.config;
    this.progress = 'Finding an opponent';
    // The first game loads the team pool and duel library: answer the page first.
    await new Promise(resolve => setImmediate(resolve));
    const engine = this.ensureMeta();
    s.ladder ??= newLadder(config);
    const {event: ev, opponent} = ladderEvent(s, config, getFormat(s.formatId).regulation);
    attachLadderMeta(s.season, ev, eventFormatId(ev));
    const team = engine.bringTeam(ev, opponent);
    const text = {[HUMAN_ID]: s.human.team, [opponent]: team.text};
    const m = {id: ev.id, a: HUMAN_ID, b: opponent, bestOf: ev.format.bestOf, seed: ev.seed};
    const side = id => {
      const p = s.world.players.find(x => x.id === id);
      return {id, name: displayName(p), team: text[id], battlerProfile: battlerProfile(p)};
    };
    const games = [];
    let result;
    try {
      result = await simulateMatch(m, {battle: this.manualBattle(m, ev, `Ladder game ${s.ladder.games + 1}`), side, formatId: eventFormatId(ev), sheetMode: ev.format.sheets,
        onGame: g => games.push({event: ev.id, wave: 0, index: 0, date: ev.date, regulation: ev.regulation, sheets: ev.format.sheets, texts: text, ...g})});
    } catch (e) {
      // Not rated; the next game is a new draw, as this one would fail again.
      s.ladder.games++;
      this.checkpoint();
      throw Error(`The ladder game could not be played and does not count: ${e.message || e}`);
    }
    s.ladder.games++;
    recordLadderGame(s, config, HUMAN_ID, {id: ev.id, date: ev.date, regulation: ev.regulation, opponent, opponentRating: this.ladderRatings().get(opponent),
      winner: result.winner, forfeit: games.some(g => g.forfeit), turns: games.reduce((n, g) => n + (g.turns || 0), 0), team: team.sets.map(x => x.species)});
    for (const g of games) this.archive().add(g);
    this.archive().flush(ev.id);
    this.checkpoint();
  }

  // A manual match: the human picks every move on this thread; each game's
  // battle view goes to view().battle until they answer. Forfeiting concedes
  // the match: its remaining games go to the opponent unplayed.
  manualBattle(m, ev, label = matchLabel(this.state.active.tournament, m)) {
    const s = this.state, ladder = ev.kind === 'ladder';
    const opp = m.a === HUMAN_ID ? m.b : m.a;
    const byId = id => s.world.players.find(p => p.id === id);
    const them = byId(opp), me = byId(HUMAN_ID);
    const score = {me: 0, opponent: 0};
    let game = 0, conceded = false;
    return async opts => {
      const g = ++game;
      if (conceded) return {winner: opp, turns: 0, forfeit: true, log: [`|message|${displayName(me)} conceded the match.`]};
      const title = `${displayName(me)} vs ${displayName(them)} · ${label}` + (m.bestOf > 1 ? ` · game ${g} (${score.me}–${score.opponent})` : '');
      // In-game reports (src/report/): the battle's inputs, every choice made
      // and the AI's last few move decisions, kept until the next game.
      const choices = [], decisions = [];
      const report = this.reportContext = {recipe: battleRecipe({...opts, manualId: HUMAN_ID}), choices, decisions, log: [],
        context: {career: this.state.id, year: this.state.season.year, event: ev.id, eventName: ev.name, match: m.id, label, game: g}};
      const r = await this.battle({...opts, manualId: HUMAN_ID, benchmarkDecisionDiagnostics: false,
        onBenchmarkDecision: ctx => { if (ctx.playerId !== HUMAN_ID && ctx.view.phase === 'move' && !ctx.view.forced) { decisions.push(decisionState(ctx)); if (decisions.length > 3) decisions.shift(); } },
        onChoice: view => new Promise(resolve => {
          report.log = view.log || report.log;
          this.pending = {view: {...view, token: ++this.serial, matchId: m.id, event: ev.name, label,
            game: g, bestOf: m.bestOf, score: {...score}, match: title, canReport: true, ladder,
            opponentTrainer: {id: opp, name: displayName(them), flag: flag(them.nationality), region: them.residence}},
          resolve: choice => { choices.push({turn: view.turn ?? 0, phase: view.phase, choice}); resolve(choice); }};
        })});
      this.pending = null;
      report.log = r.log || report.log;
      r.choices = choices;
      if (r.forfeit && r.winner === opp) conceded = true;
      if (r.winner === HUMAN_ID) score.me++; else if (r.winner === opp) score.opponent++;
      // The game is over: show how the last turn played out and the final
      // board until the human continues (a conceded match goes straight on).
      if (!r.forfeit && r.log?.length) {
        const names = {p1: opts.a?.id === HUMAN_ID ? displayName(me) : displayName(them), p2: opts.a?.id === HUMAN_ID ? displayName(them) : displayName(me)};
        const ids = {p1: opts.a?.id ?? null, p2: opts.b?.id ?? null};
        const won = r.winner === HUMAN_ID, matchOver = Math.max(score.me, score.opponent) > m.bestOf / 2;
        await new Promise(resolve => {
          this.pending = {view: {ended: true, gameType: 'doubles', token: ++this.serial, matchId: m.id, event: ev.name, label, game: g, bestOf: m.bestOf, match: title, canReport: true, ladder,
            result: {winner: r.winner === HUMAN_ID ? 'you' : r.winner === opp ? 'opponent' : null, turns: r.turns, score: {...score}, matchOver,
              text: `${r.winner === null ? 'Draw' : won ? 'You won' : `${displayName(them)} won`} game ${g} in ${r.turns} turns${m.bestOf > 1 ? ` · match ${score.me}–${score.opponent}` : ''}.`},
            replay: {event: ev.id, match: m.id, game: g - 1, log: r.log, p1: 'p1', p2: 'p2', perspective: ids.p1 === HUMAN_ID ? 'p1' : 'p2',
              names, winner: r.winner === ids.p1 ? 'p1' : r.winner === ids.p2 ? 'p2' : null, turns: r.turns, ...replayFrames(r.log, this.dex(ev))}}, resolve};
          this.revision++;
        });
        this.pending = null;
      }
      return r;
    };
  }

  // Drops the human from their event's Swiss between rounds.
  drop() {
    const a = this.state.active;
    if (!a) throw Error('No event in progress');
    const t = a.tournament;
    if (t.phase !== 'swiss') throw Error('You can drop only during the Swiss rounds');
    if (a.wave) throw Error('Finish the round first');
    const row = t.swiss.rows[HUMAN_ID];
    if (row.dropped) throw Error('You have already dropped');
    row.dropped = true;
    t.swiss.keep = t.swiss.keep.filter(id => id !== HUMAN_ID);
    addNews(this.state, `You dropped from ${this.state.season.open[0].name} at ${row.w}-${row.l}${row.d ? '-' + row.d : ''}.`);
    this.checkpoint();
  }

  finishActive(ev, t) {
    const s = this.state;
    const finish = humanFinish(s, this.config, ev, t);
    s.results.push(finish);
    this.closeOne(ev, t);
    const rec = `${finish.record.w}-${finish.record.l}${finish.record.d ? '-' + finish.record.d : ''}`;
    addNews(s, `You finished ${ordinal(finish.place)} of ${finish.field} at ${ev.name} (${rec})` + (finish.cp ? `, ${finish.cp} CP.` : '.'));
    deliver(s, {id: 'result-' + ev.id, type: 'result', event: ev.id, name: ev.name, place: finish.place, field: finish.field, record: finish.record, cp: finish.cp});
    s.active = null;
    if (s.season.open.length === 0 && s.season.next >= s.season.calendar.length) {
      openEvent(s.season, s.world, this.config, {restart: this.metaRestart()});
      if (s.season.complete) this.seasonOver();
    }
    deliverToday(s, this.config);
    this.checkpoint();
  }

  // ---- Between seasons ----

  nextSeason() {
    const s = this.state, config = this.config;
    if (!s.season.complete) throw Error('Finish the season first');
    s.seasons.push(seasonRecord(s, seasonSummary(s.season, s.world, config), qualificationView(s, config)));
    if (this.replayDir) writeSeasonArchive(this.archiveDir(), seasonArchive(s.season, s.world, config));
    const {retired, joined} = advanceWorld(s.world, config);
    s.season = createSeason(s.world, config, {seed: seasonSeed(s.seed, s.world.year)});
    this.cache.engine = null;
    s.regulationChange = null;
    s.today = seasonStart(s.world.year);
    this.ensureMeta();
    addNews(s, `The ${s.world.year} season begins: ${retired.length} players retired and ${joined.length} joined.`);
    deliver(s, {id: 'season-' + s.world.year, type: 'season', year: s.world.year, retired: retired.length, joined: joined.length});
    deliverToday(s, config, {catchUp: true});
    this.checkpoint();
  }
}
