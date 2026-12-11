// Adapted from ChampTeams.gg, MIT; see LICENSE and UPSTREAM.md.
// Evaluator registry. Add a rule = add an evaluator here.
import { damageEvaluator } from './damage.mjs';
import { immunityEvaluator } from './immunity.mjs';
import { fakeOutEvaluator } from './fakeout.mjs';
import { protectEvaluator } from './protect.mjs';
import { supportEvaluator } from './support.mjs';
import { pivotEvaluator } from './pivot.mjs';
import { megaEvaluator } from './mega.mjs';
import { contactPunishEvaluator } from './contactpunish.mjs';
import { weaknessPolicyEvaluator } from './weaknesspolicy.mjs';
import { focusFireEvaluator } from './focusfire.mjs';
import { winConEvaluator } from './wincon.mjs';

export const ALL_EVALUATORS = {
  [damageEvaluator.name]: damageEvaluator,
  [immunityEvaluator.name]: immunityEvaluator,
  [fakeOutEvaluator.name]: fakeOutEvaluator,
  [protectEvaluator.name]: protectEvaluator,
  [supportEvaluator.name]: supportEvaluator,
  [pivotEvaluator.name]: pivotEvaluator,
  [megaEvaluator.name]: megaEvaluator,
  [contactPunishEvaluator.name]: contactPunishEvaluator,
  [weaknessPolicyEvaluator.name]: weaknessPolicyEvaluator,
};

export const ALL_JOINT_EVALUATORS = {
  [focusFireEvaluator.name]: focusFireEvaluator,
  [winConEvaluator.name]: winConEvaluator,
};

export function getEvaluators(names) {
  return names.map((n) => ALL_EVALUATORS[n]).filter(Boolean);
}

export function getJointEvaluators(names) {
  return names.map((n) => ALL_JOINT_EVALUATORS[n]).filter(Boolean);
}
