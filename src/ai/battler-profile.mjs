// Shared format-neutral schema. Singles retains its legacy policy until explicitly migrated.
import {rng,hash} from '../util.mjs';
export const BATTLING_ATTRIBUTES=Object.freeze(['damageCalculation','speedAwareness','mechanicsKnowledge','prediction','switching','teamSelection','resourceManagement','endgamePlanning','tacticalCoordination']);
export const PERSONALITY_ATTRIBUTES=Object.freeze(['aggression','riskTolerance','predictionTendency','switchingTendency','setupPreference','resourceConservatism']);
const clampAttribute=(value,fallback=10)=>Number.isFinite(value)?Math.max(1,Math.min(20,Math.round(value))):fallback;
export function makeBattlerProfile(id,seed,legacySkill=3,legacy={}){
 const r=rng(hash(seed,id,'battler-profile-v1')),center=Number.isFinite(legacySkill)?Math.max(1,Math.min(4,legacySkill))*4+1:11;
 const old=legacy.attributes||{},aliases={damageCalculation:'calculation',prediction:'prediction',switching:'switching',teamSelection:'lead',resourceManagement:'resources',endgamePlanning:'endgame'};
 const battling=Object.fromEntries(BATTLING_ATTRIBUTES.map(k=>{const generated=clampAttribute(center+Math.floor(r()*9)-4);return [k,clampAttribute(old[aliases[k]],generated)];}));
 const personality=Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k=>[k,5+Math.floor(r()*12)]));
 if(Number.isFinite(legacy.aggression))personality.aggression=clampAttribute(1+19*legacy.aggression);
 if(Number.isFinite(legacy.riskAversion))personality.riskTolerance=clampAttribute(20-19*legacy.riskAversion);
 return {version:1,battling,personality};
}
export function normalizeBattlerProfile(p){
 return {version:1,battling:Object.fromEntries(BATTLING_ATTRIBUTES.map(k=>[k,clampAttribute(p?.battling?.[k])])),personality:Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k=>[k,clampAttribute(p?.personality?.[k])]))};
}
export function battlerProfileFor(player,seed=0){return normalizeBattlerProfile(player.battlerProfile||makeBattlerProfile(player.id,seed,player.skill,player.aiProfile));}
export function initBattlerProfiles(state){for(const t of state.trainers){t.battlerProfile=t.battlerProfile?normalizeBattlerProfile(t.battlerProfile):makeBattlerProfile(t.id,state.seed,t.skill,t.aiProfile);}}
const unit=v=>(v-1)/19;
export function decisionConfig(profile){
 const {battling:b,personality:p}=normalizeBattlerProfile(profile);
 // Independent skill dimensions, not a global level or CA/PA. Noise is tied to
 // the evaluator in question, not to legality or actual battle mechanics.
 return {calculation:unit(b.damageCalculation),speed:unit(b.speedAwareness),mechanics:unit(b.mechanicsKnowledge),prediction:unit(b.prediction),switching:unit(b.switching),selection:unit(b.teamSelection),resources:unit(b.resourceManagement),endgame:unit(b.endgamePlanning),coordination:unit(b.tacticalCoordination),responseCap:1+Math.floor(unit(b.prediction)*5),previewCap:6+Math.floor(unit(b.teamSelection)*84),hypotheses:1+Math.floor(unit(b.damageCalculation)*2),aggression:unit(p.aggression),risk:unit(p.riskTolerance),anticipation:unit(p.predictionTendency),switchPreference:unit(p.switchingTendency),setup:unit(p.setupPreference),conservation:unit(p.resourceConservatism)};
}
