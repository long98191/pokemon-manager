// The open ladder (Ladder page): the human plays one-off games against random
// circuit players between, or during, events, for an Elo rating of their own.
// (ladder.mjs is another thing: the Japan qualifier's event format.)
//
// Each game is a small event of its own, made by ladderEvent: a random
// opponent, a field of random entrants around them and the meta boards as an
// event this week would read them. The opponent picks their team for it by the
// tournament rule (circuitEngine's bringTeam): a pool team by their Team
// Building and the draw of the game, leaning to builds in form, with the edits
// they would make for the field they expect.
//
// Opponents' ratings are their strength in quick resolve (battling attributes
// and usual team quality, in Elo), moved so that the average player has
// startRating. They do not change with the human's games, so the human's
// rating settles where the circuit's own strength scale puts them. The ladder
// touches nothing else: no CP, no meta, no date.
//
//   state.ladder  {games, rating, peak, w, l, d, matches: [...]}, newest match
//                 last; games counts games started (it seeds the next one).
import {rng, hash} from '../util.mjs';
import {metaRead, attachRead} from './meta-board.mjs';

// Matches kept in the save; the totals count every game.
export const LADDER_KEPT = 200;

export const newLadder = config => ({games: 0, rating: config.ladder.startRating, peak: config.ladder.startRating, w: 0, l: 0, d: 0, matches: []});

const LADDER_ID = /^(\d+)-ladder-(\d+)$/;
export const ladderId = (year, n) => `${year}-ladder-${n}`;
export const isLadderId = id => LADDER_ID.test(String(id));

// Every AI player's ladder rating: strength is playerStrengths' map.
export function ladderRatings(world, strength, config) {
  const ids = world.players.filter(p => !p.human).map(p => p.id);
  const mean = ids.reduce((a, id) => a + strength.get(id), 0) / (ids.length || 1);
  return new Map(ids.map(id => [id, Math.round(config.ladder.startRating + strength.get(id) - mean)]));
}

export const expectedScore = (mine, theirs) => 1 / (1 + 10 ** ((theirs - mine) / 400));

// Game n of the ladder: {event, opponent}. The same save always draws the same
// game n, so leaving a game half-way and coming back is not a new draw.
export function ladderEvent(state, config, regulation) {
  const {season, world} = state, n = state.ladder.games + 1;
  const seed = hash(state.seed, 'open-ladder', n), r = rng(seed);
  const pool = world.players.filter(p => !p.human);
  const size = Math.min(config.ladder.field, pool.length), players = new Set();
  while (players.size < size) players.add(pool[Math.floor(r() * pool.length)].id);
  const {week} = season.calendar[season.next] ?? season.calendar.at(-1);
  const event = {id: ladderId(season.year, n), name: 'Ladder', kind: 'ladder', region: null, week, date: state.today, regulation, seed,
    players: [...players], format: {bestOf: config.ladder.bestOf, sheets: config.ladder.sheets}};
  return {event, opponent: event.players[0]};
}

// Hands a ladder event the meta read of an event in its week, if it has one.
export function attachLadderMeta(season, event, formatId) {
  const read = metaRead(season.meta, season.calendar, event.week, formatId);
  return read ? attachRead(season.meta, Object.assign(event, {read: read.through})) : event;
}

// Rates a finished game: winner is the human's id, the opponent's or null (a
// draw). info: what the match list shows besides. Returns the match.
export function recordLadderGame(state, config, humanId, {winner, opponentRating, ...info}) {
  const l = state.ladder;
  const score = winner === null ? 0.5 : winner === humanId ? 1 : 0;
  const before = Math.round(l.rating);
  l.rating += config.ladder.k * (score - expectedScore(l.rating, opponentRating));
  l.peak = Math.max(l.peak, l.rating);
  l[score === 1 ? 'w' : score === 0 ? 'l' : 'd']++;
  const rating = Math.round(l.rating);
  const match = {...info, opponentRating, result: score === 1 ? 'w' : score === 0 ? 'l' : 'd', rating, change: rating - before};
  l.matches.push(match);
  if (l.matches.length > LADDER_KEPT) l.matches.splice(0, l.matches.length - LADDER_KEPT);
  return match;
}

// The Ladder page: rating, rank among every player, record and the matches
// kept, newest first. person(id) gives a player as the pages show them.
export function ladderView(state, config, ratings, person) {
  const l = state.ladder ?? newLadder(config), rating = Math.round(l.rating);
  let above = 0;
  for (const x of ratings.values()) if (x > rating) above++;
  let streak = 0;
  const last = l.matches.at(-1)?.result;
  for (let i = l.matches.length - 1; i >= 0 && l.matches[i].result === last; i--) streak++;
  return {rating, peak: Math.round(l.peak), start: config.ladder.startRating, played: l.w + l.l + l.d, w: l.w, l: l.l, d: l.d,
    rank: above + 1, players: ratings.size + 1, streak: last ? {result: last, games: streak} : null,
    bestOf: config.ladder.bestOf, sheets: config.ladder.sheets,
    matches: l.matches.map(m => ({...m, opponent: person(m.opponent)})).reverse()};
}
