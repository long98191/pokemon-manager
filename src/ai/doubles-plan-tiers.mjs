// Plan-building tiers (Alpha.6.5.6.2) for the primary policy.
//
// Tactical Coordination decides which two-Pokémon pairings a trainer thinks
// of before the turn simulator judges its plans: the pair terms in the quick
// score that ranks every legal plan, and the beam slots reserved for role
// pairings (selectRefinedBeam in doubles-alpha62-agent.mjs).
//   1-4    basics     each Pokémon's best moves, combined; reserved slots for
//                     Protect + attack and switch + attack
//   5-8    focus      + focus fire: combined-KO bonus, overkill penalty, both
//                     into one target, Protect to dodge the partner's spread
//   9-12   support    + Fake Out, redirection, Helping Hand, Wide Guard or
//                     Taunt with an attack
//   13-20  speed      + Tailwind, Trick Room, weather, speed drops or setup
//                     with an attack (every pairing, as before 6.5.6.2);
//                     since 6.5.15 also behind Follow Me or Rage Powder
// Every trainer still simulates the same 12 plans. A pairing that a trainer
// does not think of reaches the beam only on its quick score.
export const PLAN_TIERS_REVISION='plan-tiers-1';
// Beam roles, in the order selectRefinedBeam fills them.
export const PLAN_ROLES=Object.freeze(['protect','switch','control','interrupt','double']);
export const PLAN_TIERS=Object.freeze([
 {tier:'basics',from:1,to:4,roles:['protect','switch'],focusFire:false,support:false,combos:false},
 {tier:'focus',from:5,to:8,roles:['protect','switch','double'],focusFire:true,support:false,combos:false},
 {tier:'support',from:9,to:12,roles:['protect','switch','interrupt','double'],focusFire:true,support:true,combos:false},
 {tier:'speed',from:13,to:20,roles:[...PLAN_ROLES],focusFire:true,support:true,combos:true},
].map(t=>Object.freeze({...t,roles:Object.freeze(t.roles)})));
// Every pairing: what the beam and the quick score did before 6.5.6.2.
export const ALL_PLANS=PLAN_TIERS.at(-1);
// Alpha.6.5.15 (option comboPlans): one Pokemon draws the foes' attacks while
// its partner sets up, or sets Tailwind or Trick Room. Neither half is an
// attack, so no role above covers it and it rarely reached the beam. A move
// that would do nothing (effect 0) is not a combo.
export function isRedirectCombo(events){
 return events.length===2&&[0,1].some(i=>{const a=events[i],b=events[1-i];
  return a?.kind==='redirect'&&!!b&&b.effect!==0&&(!!b.setup||b.kind==='tailwind'||b.kind==='trickroom');});
}
// First instinct: each move turn, with this chance, the trainer plays the plan
// with the best quick score (pair terms from its tier) without simulating the
// turn. The chance falls by the same step at every rating, from `max` at TC 1
// to 0 at TC 20. The roll comes from its own random stream
// (doubles-session.mjs), so a turn without it plays exactly as before.
export const PLAN_INSTINCT=Object.freeze({max:.2});
export function instinctChance(rating){
 const x=Number.isFinite(rating)?Math.max(1,Math.min(20,Math.round(rating))):10;
 return Math.round(PLAN_INSTINCT.max*(20-x)/19*1e4)/1e4;
}
export function planTier(rating){
 const x=Number.isFinite(rating)?Math.max(1,Math.min(20,Math.round(rating))):10;
 return PLAN_TIERS.find(t=>x>=t.from&&x<=t.to);
}
