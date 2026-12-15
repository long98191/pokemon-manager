// Plays a circuit career (career.mjs) for the game's server: the human's
// registrations, the season between their events and their own events a wave
// at a time, with saves in between (circuit build step 6).
//
//   const ctrl = new CircuitController({battle, battlePool, validate, load, save, replayDir, startingTeam});
//   ctrl.action('new', {name: 'Long', residence: 'NA'});
//   ctrl.action('register', {event: '2027-NA-regional-1'});
//   ctrl.action('advance');                 // plays the season up to the human's next event
//   await ctrl.idle();
//   ctrl.action('event', {manual: false});  // plays it (manual: the human picks every move)
//
// Actions that simulate run in the background (busy, progress); view() and
// progressView() can be polled meanwhile, as with the Kanto controller. A
// manual match waits for 'choice' actions (battle view in view().battle).
//
// Advancing keeps up to `concurrency` events in flight on the battle pool, as
// playSeason does, and stops before the human's next event: that event opens
// only once every earlier one has closed, so while the human plays nothing
// else is open. Saves during an advance may hold events still in flight; they
// are played again from the start on the next advance, which gives the same
// results (every match is seeded). The human's event is saved after each wave
// and after each of their own matches; a wave cut short is played again
// without the fully simulated matches that had finished.
import {DEVELOPMENT_FORMAT} from '../teams/formats.mjs';
import {initLibrary, libraryAction} from '../teams/library.mjs';
import {loadReplicaTeams} from '../teams/replica-teams.mjs';
import {DEFAULT_CIRCUIT} from './config.mjs';
import {HUMAN_ID, advanceWorld, displayName, flag} from './world.mjs';
import {createSeason, openEvent, closeEvent, register, humanEnters, seasonSummary} from './season.mjs';
import {nextMatches, reportMatch} from './tournament.mjs';
import {circuitEngine} from './simulate.mjs';
import {replayArchive, eventReplays} from './replays.mjs';
import {eventFormat} from './formats.mjs';
import {newCircuitCareer, checkCareer, seasonSeed, addNews, isHumanMatch, waveMatches, matchLabel, labelFromId,
  recordHumanMatch, humanFinish, ordinal, careerView, leaderboardView, standingsView, eventView, regionChoices,
  qualificationView, seasonRecord} from './career.mjs';
import {join} from 'node:path';

// Events whose winners make the news.
const HEADLINE = new Set(['regional', 'international', 'japanChampionship', 'worlds']);

export class CircuitController {
  constructor({battle, battlePool = null, validate = () => {}, load = () => null, save = () => {}, replayDir = null,
    config = DEFAULT_CIRCUIT, loadTeams = () => loadReplicaTeams().teams, ratings, startingTeam = () => '',
    formatId = DEVELOPMENT_FORMAT, concurrency = 8, fidelity = 'hybrid', saveEveryMs = 15000, debug = false} = {}) {
    Object.assign(this, {battle, battlePool, validate, save, replayDir, config, loadTeams, ratings, startingTeam,
      formatId, concurrency, fidelity, saveEveryMs, debug});
    this.state = load();
    if (this.state) { checkCareer(this.state, config); initLibrary(this.state); }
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
    return {revision: this.revision, busy: this.busy, progress: this.progress, error: this.error, battle: this.pending?.view ?? null};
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
    if (this.busy) throw Error('Simulation is running');
    this.error = '';
    if (type.startsWith('library-')) {
      libraryAction(this.state, type, payload, this.validate);
      this.checkpoint();
      return;
    }
    const {season, world} = this.state;
    switch (type) {
      case 'register':
        register(season, world, this.config, HUMAN_ID, String(payload.event), payload.enter !== false);
        this.checkpoint();
        return;
      case 'drop': return this.drop();
      case 'advance':
        if (this.state.active) throw Error('Play your event first');
        if (season.complete) throw Error('The season is over: start the next one');
        return this.start(() => this.advance());
      case 'round': case 'event':
        if (!this.state.active) throw Error('No event in progress');
        this.manual = payload.manual === true;
        return this.start(() => this.playActive(type === 'event'));
      case 'season': return this.nextSeason();
      default: throw Error('Unknown action');
    }
  }

  // Longer lists for the game's pages.
  leaderboard(region, options) { return leaderboardView(this.needState(), this.config, region, options); }
  standings(options) { return standingsView(this.needState(), options); }
  // A closed event of the current season with its fully simulated games
  // (no logs), each with a label and the players' names.
  event(eventId) {
    const view = eventView(this.needState(), eventId);
    const games = this.replayDir ? eventReplays(this.archiveDir(), eventId) : [];
    return {...view, games: games.map(({log, seed, ...g}) => this.describeGame(g, view.event))};
  }

  // One fully simulated game of the current season, with its battle log.
  replay(eventId, match, game) {
    this.needState();
    if (!this.replayDir) throw Error('Replays are not kept');
    const g = eventReplays(this.archiveDir(), eventId).find(x => x.match === match && x.game === Number(game));
    if (!g) throw Error('Replay not found');
    const {seed, ...visible} = g;
    return this.describeGame(visible, this.state.season.calendar.find(e => e.id === eventId));
  }

  describeGame(g, ev) {
    const res = this.state.season.results[ev.index];
    const cut = res?.field ? eventFormat(this.config, ev.kind, res.field).cut : null;
    const names = {};
    for (const id of [g.p1, g.p2]) {
      const p = this.state.world.players.find(x => x.id === id);
      names[id] = p ? `${flag(p.nationality)} ${displayName(p)}` : id;
    }
    return {...g, label: labelFromId(g.match, cut), names};
  }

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
    if (!p || payload.token !== p.view.token || !p.view.actions.some(a => a.id === payload.choice)) throw Error('Choice is not available');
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
      teams: quick ? [] : (this.cache.teams ??= this.loadTeams()), ratings: this.ratings,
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

  async advance() {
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
          const next = season.calendar[season.next];
          if (!next) break;
          const mine = humanEnters(season, world, config, HUMAN_ID, next);
          // The human's event waits for every earlier event to close.
          if (mine && running.size) break;
          if (mine) this.checkTeam(next);
          const ev = openEvent(season, world, config, {ahead: true});
          if (!ev) break;
          if (ev.players.includes(HUMAN_ID)) {
            if (running.size) throw Error('The human\'s event opened while others were in flight');
            this.openActive(ev);
            return;
          }
          play(ev);
        }
        if (!running.size) break;
        const {ev, t} = await Promise.race(running.values());
        running.delete(ev.id);
        this.closeOne(ev, t);
        closed++;
        const head = season.open[0] || season.calendar[season.next];
        this.progress = `${head ? head.date : 'Season end'} · ${closed} event${closed === 1 ? '' : 's'} played · ${running.size} in play`;
        if (Date.now() - lastSave >= this.saveEveryMs) { this.checkpoint(); lastSave = Date.now(); }
      }
    } catch (e) {
      await Promise.allSettled(running.values());
      throw e;
    }
    // Nothing left to open or play: this marks the season complete.
    openEvent(season, world, config);
    if (season.complete) this.seasonOver();
    this.checkpoint();
  }

  // The human's registered team must be legal before their event opens.
  checkTeam(ev) {
    const text = this.state.human.team;
    if (!text) throw Error(`Register a team before ${ev.name}`);
    try { this.validate(text, this.formatId); } catch (e) {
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
    const result = closeEvent(s.season, this.config, t);
    this.archive().flush(ev.id);
    if (HEADLINE.has(ev.kind)) {
      const w = s.world.players.find(p => p.id === result.winner);
      addNews(s, `${flag(w.nationality)} ${displayName(w)} wins ${ev.name} (${result.field} players).`);
    }
    return result;
  }

  seasonOver() {
    const s = this.state;
    const q = qualificationView(s, this.config);
    addNews(s, `The ${s.season.year} season is over.` + (q.cp !== undefined ? ` You finished with ${q.cp} CP.` : ''));
  }

  // ---- The human's event ----

  async playActive(all) {
    const s = this.state, a = s.active;
    const ev = s.season.open.find(e => e.id === a.event);
    const t = a.tournament;
    const engine = this.engine();
    const plan = engine.eventPlan(ev, t);
    let lastSave = Date.now();
    do {
      if (!a.wave) {
        const ms = nextMatches(t);
        if (!ms) { this.finishActive(ev, t); break; }
        a.wave = {n: a.waves, ids: ms.map(m => m.id), full: ms.filter(m => plan.full(m)).map(m => m.id)};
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

  // A manual match: the human picks every move on this thread; each game's
  // battle view goes to view().battle until they answer. Forfeiting concedes
  // the match: its remaining games go to the opponent unplayed.
  manualBattle(m, ev) {
    const s = this.state, t = s.active.tournament;
    const opp = m.a === HUMAN_ID ? m.b : m.a;
    const byId = id => s.world.players.find(p => p.id === id);
    const them = byId(opp), me = byId(HUMAN_ID);
    const label = matchLabel(t, m);
    const score = {me: 0, opponent: 0};
    let game = 0, conceded = false;
    return async opts => {
      const g = ++game;
      if (conceded) return {winner: opp, turns: 0, forfeit: true, log: [`|message|${displayName(me)} conceded the match.`]};
      const title = `${displayName(me)} vs ${displayName(them)} · ${label}` + (m.bestOf > 1 ? ` · game ${g} (${score.me}–${score.opponent})` : '');
      const r = await this.battle({...opts, manualId: HUMAN_ID, onChoice: view => new Promise(resolve => {
        this.pending = {view: {...view, token: ++this.serial, matchId: m.id, event: ev.name, label,
          game: g, bestOf: m.bestOf, score: {...score}, match: title,
          opponentTrainer: {id: opp, name: displayName(them), flag: flag(them.nationality), region: them.residence}}, resolve};
      })});
      this.pending = null;
      if (r.forfeit && r.winner === opp) conceded = true;
      if (r.winner === HUMAN_ID) score.me++; else if (r.winner === opp) score.opponent++;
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
    s.active = null;
    if (s.season.open.length === 0 && s.season.next >= s.season.calendar.length) {
      openEvent(s.season, s.world, this.config);
      if (s.season.complete) this.seasonOver();
    }
    this.checkpoint();
  }

  // ---- Between seasons ----

  nextSeason() {
    const s = this.state, config = this.config;
    if (!s.season.complete) throw Error('Finish the season first');
    s.seasons.push(seasonRecord(s, seasonSummary(s.season, s.world, config), qualificationView(s, config)));
    const {retired, joined} = advanceWorld(s.world, config);
    s.season = createSeason(s.world, config, {seed: seasonSeed(s.seed, s.world.year)});
    this.cache.engine = null;
    addNews(s, `The ${s.world.year} season begins: ${retired.length} players retired and ${joined.length} joined.`);
    this.checkpoint();
  }
}
