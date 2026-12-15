// Matches: Bo1 or Bo3, scored game by game.
//
// A game result is the winner's id, or null for a tied game. A match is
// decided as soon as one side has won a majority of `bestOf` games. If every
// game has been played and the sides are level (a tied game in a Bo3, say),
// the match is a draw: winner null. Swiss scores a draw as 1 match point;
// brackets advance the higher seed (see bracket.mjs).
//
// Each game is seeded from the match seed, so a match replays identically
// whichever worker plays it.
import {rng, hash} from '../util.mjs';

export const BEST_OF = Object.freeze([1, 3, 5]);

export function checkBestOf(bestOf) {
  if (!BEST_OF.includes(bestOf)) throw Error('Unsupported best-of: ' + bestOf);
  return bestOf;
}

export const gameSeed = (matchSeed, game) => hash(matchSeed, 'game', game);

// Score of a match so far. games: winner ids (or null) in order.
export function matchScore(a, b, games, bestOf) {
  checkBestOf(bestOf);
  const need = Math.ceil(bestOf / 2);
  let wa = 0, wb = 0;
  for (const g of games) {
    if (g === a) wa++;
    else if (g === b) wb++;
    else if (g !== null) throw Error('Game winner is not in the match: ' + g);
  }
  const decided = wa >= need || wb >= need || games.length >= bestOf;
  const winner = !decided ? undefined : wa > wb ? a : wb > wa ? b : null;
  return {a: wa, b: wb, decided, winner};
}

// Plays games until the match is decided. playGame({game, seed}) returns the
// winner id or null, or a promise of it (real battles are async).
export async function playMatch({a, b, bestOf, seed, playGame}) {
  const games = [];
  for (;;) {
    const score = matchScore(a, b, games, bestOf);
    if (score.decided) return {winner: score.winner, games, score: [score.a, score.b]};
    games.push(await playGame({game: games.length, seed: gameSeed(seed, games.length)}));
  }
}

// Quick resolve: each game goes to `a` with probability p (tied games are
// not modelled). Synchronous and seeded, for NPC matches nobody watches.
export function quickMatch({a, b, bestOf, seed, p}) {
  if (!(p >= 0 && p <= 1)) throw Error('Game win probability must be in [0, 1]: ' + p);
  const games = [];
  for (;;) {
    const score = matchScore(a, b, games, bestOf);
    if (score.decided) return {winner: score.winner, games, score: [score.a, score.b]};
    games.push(rng(gameSeed(seed, games.length))() < p ? a : b);
  }
}

// Chance that `a` wins the match when it wins each game with probability p.
// Bo3: p^2 (3 - 2p).
export function matchWinProbability(p, bestOf) {
  checkBestOf(bestOf);
  const need = Math.ceil(bestOf / 2);
  let total = 0;
  // a wins on game need + k, having lost k of the earlier games.
  for (let k = 0; k < need; k++) total += binomial(need - 1 + k, k) * p ** need * (1 - p) ** k;
  return total;
}

function binomial(n, k) {
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
  return r;
}

// Validates a reported match result against its match: the winner must be one
// of the two players or null (a draw), and any games must add up to it.
export function checkResult(match, result) {
  if (!result || typeof result !== 'object') throw Error('Missing result for ' + match.id);
  const {winner, games} = result;
  if (winner !== null && winner !== match.a && winner !== match.b) throw Error(`Winner ${winner} is not in match ${match.id}`);
  if (games !== undefined) {
    if (!Array.isArray(games)) throw Error('Games must be a list of winners');
    const score = matchScore(match.a, match.b, games, match.bestOf);
    if (!result.forfeit && (!score.decided || score.winner !== winner)) throw Error(`Games do not add up to the result of ${match.id}`);
  }
  return {winner, ...(games ? {games: [...games]} : {}), ...(result.forfeit ? {forfeit: true} : {}), ...(result.full ? {full: true} : {})};
}
