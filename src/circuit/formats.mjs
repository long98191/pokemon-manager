// Rounds and cuts for any field size, from "Fast Swiss tournament format".
//
//   Field         Day 1                   Day 2      Cut
//   up to 160     ceil(log2 N) rounds     none       top 4
//   161 to 256    ceil(log2 N) rounds     none       top 8
//   257 to 512    8 rounds, 6-2 advances  4 rounds   top 8
//   513 to 1,024  9 rounds, 7-2 advances  4 rounds   top 8
//   above 1,024   10 rounds, 8-2 advances 4 rounds   top 8
//
// Above 256 players Day 1 is one round shorter than ceil(log2 N), as in the
// doc's table of simulated cut lines, and never more than 10 rounds.
// Everyone with Day 1 rounds - 2 wins or better (in match points: 3 per win)
// plays Day 2; records carry over.
//
// Drops: an NPC leaves as soon as it can no longer qualify, which roughly
// halves the matches of a large event and never changed who qualified in the
// doc's simulation: at 3 Day 1 losses when Day 2 takes X-2, at 3 total losses
// in Day 2, and at 2 losses in an event without Day 2.
import {checkBestOf} from './match.mjs';

export function swissPlan(n) {
  if (!Number.isInteger(n) || n < 2) throw Error('A Swiss event needs at least 2 players: ' + n);
  const log = Math.ceil(Math.log2(n));
  if (n <= 256) return {rounds: log, day2: null, cut: largestPowerOfTwo(Math.min(n, n <= 160 ? 4 : 8)), drop: {day1: 2, day2: null}};
  const rounds = Math.min(10, log - 1);
  return {rounds, day2: {advanceWins: rounds - 2, rounds: 4}, cut: 8, drop: {day1: 3, day2: 3}};
}

export function largestPowerOfTwo(n) {
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}

// The format of one event: its Swiss plan, best-of and top cut.
// kind is an eventKinds key of the circuit config; field is the number of
// players who actually entered.
export function eventFormat(config, kind, field) {
  const k = config.eventKinds[kind];
  if (!k) throw Error('Unknown event kind: ' + kind);
  if (k.format === 'ladder') return {kind, format: 'ladder', bestOf: checkBestOf(k.bestOf), sheets: k.sheets,
    sessions: k.sessions, minGames: k.minGames, qualify: Math.min(k.qualify, field)};
  const swiss = {...swissPlan(field), ...(k.swiss || {})};
  const cutSize = largestPowerOfTwo(Math.min(swiss.cut, field));
  return {kind, format: 'swiss', bestOf: checkBestOf(k.bestOf), sheets: k.sheets, swiss: {...swiss, cut: cutSize},
    cut: {kind: k.cut?.kind || 'single', size: cutSize, bestOf: checkBestOf(k.cut?.bestOf ?? k.bestOf), bestOfFrom: k.cut?.bestOfFrom || null}};
}
