// Alpha.6.5.10: moves that take a share of the target's current HP.
//
// Super Fang, Nature's Madness and Ruination deal half the target's current HP
// (at least 1), whatever the attacker's stats, type matchups beyond immunity,
// or damage modifiers such as Friend Guard, Helping Hand or a critical hit. The
// pinned @smogon/calc has no rule for them and returns 0 damage, so the AI
// used to score them as doing nothing: Maushold almost never used Super Fang
// (real players: 23.7% of its moves), and when it did, every target tied and
// the tie fell on its own ally.
//
// fixedDamageEstimator wraps any estimator of the {damage, ko, rolls,
// accuracy} shape (doubles-agent.mjs: policy option fixedDamage, primary only).
// The result carries `fraction`, so the turn simulator's HP histogram takes
// that share of each branch's own HP (fractionHP in doubles-hp-distribution.mjs)
// instead of a fixed amount, and `helpingHandApplied`, so Helping Hand does not
// scale it.
import {effectiveAbility} from './doubles-knowledge.mjs';

export const HP_FRACTION_MOVES = Object.freeze({superfang: 0.5, naturesmadness: 0.5, ruination: 0.5});

const hpOf = p => Math.max(0, Math.min(1, (p?.hp ?? 100) / 100));
const alive = p => !!p && !p.fainted && (p.hp ?? 100) > 0;
const typesOf = (dex, p) => p?.types || dex.species.get(p?.species)?.types || [];

// Type immunity only (a Ghost against Super Fang), with Scrappy and Mind's Eye
// letting Normal moves hit Ghosts.
export function hpFractionImmune(dex, p, q, m) {
  if (m.type === 'Normal' && ['scrappy', 'mindseye'].includes(effectiveAbility(p))) return false;
  return typesOf(dex, q).some(t => !dex.getImmunity(m.type, t));
}

// The estimate for one HP-fraction move, or null for any other move.
export function hpFractionDamage(dex, p, q, m) {
  const fraction = HP_FRACTION_MOVES[m?.id];
  if (!fraction) return null;
  if (!alive(p) || !alive(q)) return {damage: 0, ko: 0};
  const accuracy = typeof m.accuracy === 'number' ? m.accuracy / 100 : 1;
  if (hpFractionImmune(dex, p, q, m)) return {damage: 0, ko: 0, rolls: [0], weights: [1], accuracy, fraction: 0, helpingHandApplied: true};
  const x = fraction * hpOf(q);
  return {damage: x * accuracy, ko: 0, rolls: [x], weights: [1], accuracy, fraction, helpingHandApplied: true};
}

export function fixedDamageEstimator(est, dex) {
  return {...est, damage: (p, q, m, ...rest) => hpFractionDamage(dex, p, q, m) ?? est.damage(p, q, m, ...rest)};
}
