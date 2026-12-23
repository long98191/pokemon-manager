// Team edits in the circuit (Team builder.4). A fully simulated player brings
// their pool team (pickTeamQuality, teamPicker) edited for the field they
// expect: up to two swaps from the duel library by the team builder
// (src/teams/team-builder.mjs), with its support role penalty. Quick-resolved
// matches keep the pool team: quick resolve already prices a player's team
// quality, and editing every entrant's team would cost minutes an event.
//
// How well a player reads the field is their Team Building: the builder
// scores edits against SCOUT_SIZE teams the player expects to meet. Each is,
// with chance metaSight(rating) (0 at rating 1, 1 at 20), drawn from the meta
// (Evolving meta.3: six builds drawn by their share of the player's meta
// board, the event's read, so the builds winning lately, edits included),
// and otherwise a random pool team: a low rater builds against the pool at
// large, a high rater against the builds on the rise. Without a board (its
// first week, or no meta) the meta is the event's own field, the pool teams
// its players bring, as in Team builder.4. Every draw is seeded from the
// event seed and the player, so a player's edit is the same on any worker
// and after a reload.
import {rng, hash} from '../util.mjs';
import {teamText} from '../teams/team-pool.mjs';

export const SCOUT_SIZE = 8;
// The builder's edit settings: two swaps from the 1,000 most used library
// builds (the engine test's setting), at the default role penalty.
export const EDIT_SWAPS = 2;
export const EDIT_CANDIDATES = 1000;

// Each player has their own taste in builds: a fixed Elo bonus per library
// build (SD TASTE_SD), drawn from their id, that breaks the choice between
// swaps the builder rates as real gains. Without it every player who edits
// reaches for the same few attackers.
export const TASTE_SD = 40;

export function playerTaste(id, size, sd = TASTE_SD) {
  const r = rng(hash('taste', id)), out = new Float64Array(size);
  if (!sd) return out;
  for (let i = 0; i < size; i++) out[i] = sd * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  return out;
}

export const metaSight = rating => (Math.max(1, Math.min(20, rating)) - 1) / 19;

// The teams (arrays of sets) a player with this Team Building rating expects
// at the event: fieldTeams are the pool teams the event's other players
// bring, poolTeams the whole pool, board the player's meta board as
// {sets, weights} (its builds' sets and shares) or null.
export function scoutField({fieldTeams, poolTeams, rating, seed, size = SCOUT_SIZE, board = null}) {
  const r = rng(seed), sight = metaSight(rating), out = [];
  const meta = board?.sets.length >= 6;
  for (let k = 0; k < size; k++) {
    if (meta && r() < sight) { out.push(boardTeam(board, r)); continue; }
    const from = !meta && fieldTeams.length && r() < sight ? fieldTeams : poolTeams;
    out.push(from[Math.floor(r() * from.length)].sets);
  }
  return out;
}

// Six of a board's builds, drawn without replacement by share.
function boardTeam({sets, weights}, r) {
  const w = [...weights], team = [];
  let total = w.reduce((a, b) => a + b, 0);
  while (team.length < 6 && total > 0) {
    let u = r() * total, i = 0;
    while (i < w.length - 1 && (u -= w[i]) >= 0) i++;
    team.push(sets[i]);
    total -= w[i];
    w[i] = 0;
  }
  return team;
}

// edit(ev, id, team, rating, fieldTeams, board) -> {title, text, sets, base,
// edits} where edits lists [slot, set] for each swapped slot (empty if none);
// board as for scoutField.
export function teamEditor({builder, poolTeams, size = SCOUT_SIZE, swaps = EDIT_SWAPS, candidates = EDIT_CANDIDATES, tasteSd = TASTE_SD}) {
  candidates = Math.min(candidates, builder.library.size);
  return function edit(ev, id, team, rating, fieldTeams, board = null) {
    const seen = scoutField({fieldTeams, poolTeams, rating, seed: hash(ev.seed, 'scout', id), size, board});
    const result = builder.edit(team.sets, builder.field(seen), {swaps, candidates, taste: playerTaste(id, candidates, tasteSd)});
    const gain = result.after.elo - result.before.elo;
    if (!result.steps.length) return {...team, base: team, edits: [], gain};
    const edits = [];
    result.sets.forEach((s, i) => { if (s !== team.sets[i]) edits.push([i, s]); });
    return {title: `${team.title} (edited)`, text: teamText(result.sets), sets: result.sets, base: team, edits, gain};
  };
}

// A recorded team's sets with its edits ([slot, set] pairs) applied.
export function editedSets(sets, edits) {
  if (!edits?.length) return sets;
  const out = [...sets];
  for (const [slot, set] of edits) out[slot] = set;
  return out;
}
