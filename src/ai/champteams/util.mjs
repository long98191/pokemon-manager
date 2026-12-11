// Adapted from ChampTeams.gg, MIT; see LICENSE and UPSTREAM.md.
// Shared helpers for the rule evaluators — immunity detection, KO math, and a
// few VGC predicates. Kept dependency-light so evaluators stay declarative.

import { estimateDamagePct } from './evaluators/damage.mjs';

/** Absorbing abilities: ability id -> the move type it nullifies (deals 0). */
export const ABILITY_IMMUNE = {
  levitate: 'Ground', eartheater: 'Ground',
  flashfire: 'Fire', wellbakedbody: 'Fire',
  waterabsorb: 'Water', stormdrain: 'Water', dryskin: 'Water',
  voltabsorb: 'Electric', lightningrod: 'Electric', motordrive: 'Electric',
  sapsipper: 'Grass',
};
/** Held items that grant a type immunity. */
const ITEM_IMMUNE = { airballoon: 'Ground' };

const PROTECT_MOVES = new Set([
  'protect', 'detect', 'kingsshield', 'spikyshield', 'banefulbunker',
  'silktrap', 'burningbulwark', 'maxguard', 'obstruct',
]);
export const isProtectMove = (id) => !!id && PROTECT_MOVES.has(id);

const hpPct = (p) => (p.maxhp ? (p.hp / p.maxhp) * 100 : 0);
export const aliveFoes = (foe) => foe.active.filter((p) => !!p && p.hp > 0);

/** getStat that never throws. `getStat('atk'|'spa')` runs the mon's onModifyAtk/
 *  onModifySpA ability hooks, and some (Blaze / Torrent / Overgrow / Swarm) read
 *  `this.activeMove.type` — which is NULL during the bot's out-of-turn probing, so
 *  they throw "Cannot read properties of null (reading 'type')" that the engine
 *  surfaces as "Parent event: ModifySpA". Any bot code that reads a stat outside a
 *  real move MUST go through this, or a single Blaze mon on the field crashes the
 *  whole decision. Falls back to the pre-modifier stored stat. */
export const safeStat = (p, stat) => {
  try { return p.getStat(stat); } catch { return p.storedStats[stat]; }
};
export const spe = (p) => safeStat(p, 'spe');

/** The foe(s) a move would actually hit (spread = both, else the chosen one). */
export function foeTargetsOf(
  foe,
  action,
  move,
) {
  const spread = move.target === 'allAdjacent' || move.target === 'allAdjacentFoes';
  if (spread) return aliveFoes(foe);
  if (action.targetFoe != null && foe.active[action.targetFoe]?.hp) return [foe.active[action.targetFoe]];
  return [];
}

/** Is `target` immune to a `moveType` hit (type chart, absorbing ability, or
 *  Air Balloon)? Used to stop the bot throwing moves that do literally nothing. */
export function isImmuneTo(target, moveType) {
  if (!target.battle.dex.getImmunity(moveType, target.getTypes())) return true;
  if (ABILITY_IMMUNE[target.ability] === moveType) return true;
  if (ITEM_IMMUNE[target.item] === moveType) return true;
  return false;
}

/** Max % damage `attacker` can deal to `defender` across its damaging moves. Pass
 *  `mega` (from `itemMegaFormeCtx`) to score the attacker at its Mega forme — its
 *  Mega STAB types and scaled offensive stat — which the team-select/bring reasoning
 *  needs because a stone-holder enters battle in its weak BASE form. */
export function bestDamageOn(attacker, defender, mega) {
  let best = 0;
  for (const ms of attacker.moveSlots) {
    const move = attacker.battle.dex.moves.get(ms.id);
    if (!move || move.category === 'Status' || !move.basePower) continue;
    if (isImmuneTo(defender, move.type)) continue;
    const spread = move.target === 'allAdjacent' || move.target === 'allAdjacentFoes';
    best = Math.max(best, estimateDamagePct(attacker, defender, ms.id, spread, mega));
  }
  return best;
}

/** Can any alive foe OHKO `self` this turn (by its best damaging move)? */
export function foeCanKO(self, foe) {
  let best = 0; let by = null;
  for (const f of aliveFoes(foe)) {
    const pct = bestDamageOn(f, self);
    if (pct > best) { best = pct; by = f; }
  }
  return { can: best >= hpPct(self), by, pct: best };
}

export { hpPct };
