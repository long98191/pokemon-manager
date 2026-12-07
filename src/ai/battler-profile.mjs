// Shared format-neutral schema. Singles retains its legacy policy until explicitly migrated.
import {rng,hash} from '../util.mjs';
export const BATTLER_PROFILE_VERSION=3;
export const BATTLING_ATTRIBUTES=Object.freeze(['damageCalculation','battleKnowledge','prediction','switching','teamSelection','tacticalCoordination']);
export const PERSONALITY_ATTRIBUTES=Object.freeze(['aggression','riskTolerance','predictionTendency','switchingTendency','setupPreference']);
const clampAttribute=(value,fallback=10)=>Number.isFinite(value)?Math.max(1,Math.min(20,Math.round(value))):fallback;
// New value wins; otherwise average valid legacy ratings, or retain the sole
// available rating. Round/clamp individual legacy values before averaging.
export function battleKnowledgeRating(battling){
 if(Number.isFinite(battling?.battleKnowledge))return clampAttribute(battling.battleKnowledge);
 const old=[battling?.speedAwareness,battling?.mechanicsKnowledge].filter(Number.isFinite).map(v=>clampAttribute(v));
 return old.length?clampAttribute(old.reduce((a,b)=>a+b,0)/old.length):10;
}
export function makeBattlerProfile(id,seed,legacySkill=3,legacy={}){
 const r=rng(hash(seed,id,'battler-profile-v1')),center=Number.isFinite(legacySkill)?Math.max(1,Math.min(4,legacySkill))*4+1:11;
 const old=legacy.attributes||{},aliases={damageCalculation:'calculation',prediction:'prediction',switching:'switching',teamSelection:'lead'};
 const battling=Object.fromEntries(BATTLING_ATTRIBUTES.map(k=>{// Preserve historical seeded ratings for retained attributes.
 if(k==='tacticalCoordination'){r();r();}
 const generated=clampAttribute(center+Math.floor(r()*9)-4);
 if(k==='battleKnowledge'){
  const mechanics=clampAttribute(center+Math.floor(r()*9)-4);
  return [k,battleKnowledgeRating({speedAwareness:generated,mechanicsKnowledge:mechanics})];
 }
 return [k,clampAttribute(old[aliases[k]],generated)];}));
 const personality=Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k=>[k,5+Math.floor(r()*12)]));
 if(Number.isFinite(legacy.aggression))personality.aggression=clampAttribute(1+19*legacy.aggression);
 if(Number.isFinite(legacy.riskAversion))personality.riskTolerance=clampAttribute(20-19*legacy.riskAversion);
 return {version:BATTLER_PROFILE_VERSION,battling,personality};
}
export function normalizeBattlerProfile(p){
 return {version:BATTLER_PROFILE_VERSION,battling:Object.fromEntries(BATTLING_ATTRIBUTES.map(k=>[k,k==='battleKnowledge'?battleKnowledgeRating(p?.battling):clampAttribute(p?.battling?.[k])])),personality:Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k=>[k,clampAttribute(p?.personality?.[k])]))};
}
export function battlerProfileFor(player,seed=0){return normalizeBattlerProfile(player.battlerProfile||makeBattlerProfile(player.id,seed,player.skill,player.aiProfile));}
export function initBattlerProfiles(state){for(const t of state.trainers){t.battlerProfile=t.battlerProfile?normalizeBattlerProfile(t.battlerProfile):makeBattlerProfile(t.id,state.seed,t.skill,t.aiProfile);}for(const snapshot of Object.values(state.active?.teams||{}))if(snapshot.battlerProfile)snapshot.battlerProfile=normalizeBattlerProfile(snapshot.battlerProfile);}
const unit=v=>(v-1)/19;
// Compatibility for attributes-v4 only: removed ratings are fixed at neutral 10.
export function decisionConfig(profile){
 const {battling:b,personality:p}=normalizeBattlerProfile(profile);
 // Independent skill dimensions, not a global level or CA/PA. Noise is tied to
 // the evaluator in question, not to legality or actual battle mechanics.
 return {calculation:unit(b.damageCalculation),speed:unit(b.battleKnowledge),mechanics:unit(b.battleKnowledge),prediction:unit(b.prediction),switching:unit(b.switching),selection:unit(b.teamSelection),resources:9/19,endgame:9/19,coordination:unit(b.tacticalCoordination),responseCap:1+Math.floor(unit(b.prediction)*5),previewCap:6+Math.floor(unit(b.teamSelection)*84),hypotheses:1+Math.floor(unit(b.damageCalculation)*2),aggression:unit(p.aggression),risk:unit(p.riskTolerance),anticipation:unit(p.predictionTendency),switchPreference:unit(p.switchingTendency),setup:unit(p.setupPreference),conservation:9/19};
}
