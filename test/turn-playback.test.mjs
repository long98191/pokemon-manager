import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startState, playbackSteps, newLines, lastTurnLines, readCondition, PLAYBACK_PACE} from '../src/battle/turn-playback.mjs';

const board = lines => playbackSteps(startState({perspective: 'p1', own: [], opponent: {pokemon: []}, activeOwn: [], activeOpp: [], phase: 'preview'}), lines);

test('a turn plays in steps: effectiveness lands with the damage, spread damage together, then the faint', () => {
  const lines = ['|', '|switch|p1a: Chomp|Garchomp, L50, F|185/185', '|switch|p1b: Roar|Incineroar, L50, M|202/202',
    '|switch|p2a: Ttar|Tyranitar, L50, M|100/100', '|switch|p2b: Drill|Excadrill, L50, M|100/100', '|turn|1',
    '|', '|move|p2b: Drill|Rock Slide|p1a: Chomp|[spread] p1a,p1b', '|-supereffective|p1b: Roar', '|-damage|p1a: Chomp|150/185', '|-damage|p1b: Roar|0 fnt',
    '|faint|p1b: Roar', '|move|p1a: Chomp|Earthquake|p2a: Ttar', '|-crit|p2a: Ttar', '|-damage|p2a: Ttar|40/100', '|-status|p2a: Ttar|brn',
    '|-unboost|p2b: Drill|atk|1', '|', '|upkeep', '|turn|2'];
  const steps = board(lines);
  // The step that shows a line.
  const at = line => steps.find(s => s.lines > lines.indexOf(line));
  // Both Rock Slide hits and the "super effective" line are one step.
  const slide = at('|-supereffective|p1b: Roar');
  assert.equal(slide, at('|-damage|p1b: Roar|0 fnt'));
  assert.deepEqual(slide.anim['p1|Chomp'], {hpFrom: 100, curFrom: 185, hit: true});
  assert.equal(slide.anim['p1|Roar'].hpFrom, 100);
  assert.equal(slide.state.mons['p1|Roar'].hp, 0);
  assert.equal(slide.state.mons['p1|Roar'].fainted, false, 'the bar empties before the card fades');
  assert.equal(slide.delay, PLAYBACK_PACE.damage);
  const faint = at('|faint|p1b: Roar');
  assert.notEqual(faint, slide);
  assert.deepEqual(faint.anim, {'p1|Roar': {faint: true}});
  assert.equal(faint.state.mons['p1|Roar'].fainted, true);
  const burn = at('|-status|p2a: Ttar|brn');
  assert.equal(burn.anim['p2|Ttar'].status, true);
  assert.equal(steps.at(-1).state.mons['p2|Ttar'].hp, 40);
  assert.equal(steps.at(-1).state.mons['p2|Drill'].boosts.atk, -1);
  assert.equal(steps.at(-1).state.mons['p1|Chomp'].current, 150);
  // upkeep and the next turn line pause nothing.
  assert.equal(steps.at(-1).delay, 0);
});

test('a 100-scale health line keeps only the percentage of a Pokémon whose HP is known', () => {
  const steps = board(['|switch|p1a: Chomp|Garchomp, L50, F|185/185', '|move|p2a: X|Tackle|p1a: Chomp', '|-damage|p1a: Chomp|50/100']);
  const m = steps.at(-1).state.mons['p1|Chomp'];
  assert.equal(m.hp, 50);
  assert.equal(m.current, null);
  assert.equal(m.max, 185);
  assert.deepEqual(readCondition('57/100 par'), {hp: 57, current: 57, max: 100, status: 'par', fainted: false});
  assert.equal(readCondition('0 fnt').fainted, true);
});

test('field conditions start and end by name', () => {
  const steps = board(['|switch|p1a: Peli|Pelipper, L50, F|150/150', '|-weather|RainDance|[from] ability: Drizzle|[of] p1a: Peli',
    '|move|p1a: Peli|Tailwind|p1a: Peli', '|-sidestart|p1: Me|move: Tailwind', '|-fieldstart|move: Trick Room|[of] p2a: X', '|-fieldstart|move: Psychic Terrain']);
  const f = steps.at(-1).state.field;
  assert.deepEqual(f, {weather: 'Rain', terrain: 'Psychic Terrain', field: ['Trick Room'], sides: {p1: ['Tailwind'], p2: []}});
  assert.ok(steps.some(s => s.field.includes('Tailwind')));
});

test('only a log that continues the last one is played', () => {
  assert.deepEqual(newLines(['|a', '|b'], ['|a', '|b', '|c']), ['|c']);
  assert.equal(newLines(['|a', '|b'], ['|a', '|x', '|c']), null);
  assert.equal(newLines(['|a'], ['|a']), null);
  assert.deepEqual(lastTurnLines(['|turn|1', '|x', '|turn|2', '|y', '|win|p1'], 2), ['|y', '|win|p1']);
  assert.equal(lastTurnLines(['|turn|1', '|x', '|turn|2', '|y'], 1), null);
});

// Every turn of a real game, played from the board the person chose on,
// ends on the board of the next decision view; the last turn ends the game.
test('playback of every turn of a real game ends on the next view\'s board', {timeout: 120000}, async () => {
  const {doublesBattle} = await import('../src/battle/doubles-session.mjs');
  const {teamText} = await import('../src/teams/team-pool.mjs');
  const pool = JSON.parse(readFileSync(new URL('../data/competitive/reg-ma/team-pool.json', import.meta.url), 'utf8')).teams;
  const profile = {battling: {damageCalculation: 12, battleKnowledge: 12, prediction: 12, teamSelection: 12, tacticalCoordination: 12},
    personality: {aggression: 10, riskTolerance: 10, predictionTendency: 10, switchingTendency: 10, setupPreference: 10}};
  const views = [];
  const result = await doublesBattle({a: {id: 'me', name: 'Me', team: teamText(pool[5].sets), battlerProfile: profile},
    b: {id: 'ai', name: 'AI', team: teamText(pool[233].sets), battlerProfile: profile}, seed: 5, sheetMode: 'open', manualId: 'me',
    fixedPreview: {ai: '1234'}, timeoutMs: 120000, benchmarkDecisionDiagnostics: false,
    onChoice: v => { views.push(structuredClone(v)); return v.phase === 'preview' ? 'team 1234' : v.actions[0].id; }});
  assert.ok(views.length >= 6);
  const sameBoard = (got, want, where) => {
    assert.deepEqual(got.board, want.board, where);
    assert.deepEqual(got.field, want.field, where);
    for (const [k, w] of Object.entries(want.mons)) {
      const g = got.mons[k];
      assert.ok(g, where + ' ' + k);
      for (const prop of ['species', 'hp', 'status', 'fainted']) assert.deepEqual(g[prop], w[prop], `${where} ${k} ${prop}`);
      const set = b => Object.entries(b).filter(([, v]) => v).sort();
      assert.deepEqual(set(g.boosts), set(w.boosts), `${where} ${k} boosts`);
    }
  };
  for (let i = 1; i < views.length; i++) {
    const steps = playbackSteps(startState(views[i - 1]), newLines(views[i - 1].log, views[i].log));
    assert.ok(steps.some(s => s.delay), 'turn ' + i + ' pauses');
    sameBoard(steps.at(-1).state, startState(views[i]), 'view ' + i);
  }
  const last = lastTurnLines(result.log, views.at(-1).turn);
  assert.ok(last.at(-1).startsWith('|win|'));
  const end = playbackSteps(startState(views.at(-1)), last).at(-1).state;
  const loser = result.winner === 'me' ? 'p2' : 'p1';
  assert.ok(Object.values(end.mons).filter(m => m.side === loser && m.seen !== false).every(m => m.fainted || !end.board[loser].some(k => end.mons[k] === m)));
  assert.ok(end.board[loser].every(k => !k || end.mons[k].fainted));
});
