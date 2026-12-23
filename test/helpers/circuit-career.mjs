// Shared by the circuit career tests, which are split over several files
// because node runs files side by side but a file's tests one after another.
import {CircuitController} from '../../src/circuit/controller.mjs';

export const canon = x => Array.isArray(x) ? x.map(canon)
  : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x;
export const same = (x, y) => JSON.stringify(canon(x)) === JSON.stringify(canon(y));

// A stand-in for the battle engine: p1 wins odd seeds, p2 even ones. A manual
// player is asked once per game and wins unless they forfeit.
export const fakeBattle = async ({a, b, seed, manualId, onChoice}) => {
  if (manualId) {
    const choice = await onChoice({turn: 1, actions: [{id: 'move 1'}, {id: 'move 2'}], canForfeit: true});
    const other = manualId === a.id ? b.id : a.id;
    return choice === '__forfeit__' ? {winner: other, turns: 1, log: ['|forfeit'], forfeit: true} : {winner: manualId, turns: 2, log: ['|win']};
  }
  const winner = seed % 2 ? a.id : b.id;
  return {winner, turns: 3, log: ['|start', `|win|${winner}`]};
};

// Each regulation keeps its own AI team pool (the default loadTeams), as in the
// game: another regulation's pool holds Pokémon its duel library lacks, and
// working those duels out one by one made these tests take minutes.
export function controller(extra = {}) {
  return new CircuitController({battle: fakeBattle, startingTeam: () => 'starting team',
    saveEveryMs: 0, ...extra});
}

// One press of Advance: time moves to the next message.
export const step = async (ctrl, payload) => { ctrl.action('advance', payload); await ctrl.idle(); };

// Goes to the human's next event and attends it, or to the season's end,
// through the stops for messages on the way.
export const advance = async ctrl => {
  while (!ctrl.error && !ctrl.state.active && !ctrl.state.season.complete) {
    if (ctrl.view().career.inbox.due) { ctrl.action('attend'); await ctrl.idle(); } else await step(ctrl);
  }
};

export const calendarOf = ctrl => ctrl.view().career.calendar;
export const first = (ctrl, region, kind) => calendarOf(ctrl).find(e => e.region === region && e.kind === kind);
