// All alpha.5 tuning lives here. Existing profiles and legacy policies are unchanged.
import {battleKnowledgeRating} from './battler-profile.mjs';
export const DEFAULT_DOUBLES_TUNING=Object.freeze({
 skillFloor:.45,skillCurve:1.15,noviceNoise:.035,eliteNoise:.005,
 damagePrecisionFloor:.45,noviceResponseCap:2,eliteResponseCap:6,
 noviceBeam:12,eliteBeam:32,scenarioCap:8,previewMin:18,
 predictionConfidence:.72,coverageScenarioCap:12,coverageFloor:.8,coverageCeiling:.95,lookaheadWeight:.12,setupValue:.11,megaCost:.005,lowPPCost:.007,resourceWeight:1,
 stagnationTurns:3,stagnationPenalty:.22,switchPenalty:.07,
 incomingWeight:.55,koWeight:.85,progressWeight:.12,
 // Tactical Coordination's counterplay weight at TC 20 (beta*, Alpha.6.5.6.1).
 counterplayWeight:2
});
export const DOUBLES_TUNING_PRESETS=Object.freeze({
 standard:Object.freeze({}),gentle:Object.freeze({skillFloor:.72,skillCurve:.8,noviceNoise:.015,damagePrecisionFloor:.75,noviceResponseCap:3,noviceBeam:22,previewMin:45}),
 challenging:Object.freeze({skillFloor:.25,skillCurve:1.4,noviceNoise:.06,damagePrecisionFloor:.25,noviceResponseCap:1,noviceBeam:8,previewMin:12})
});
const bounded={skillFloor:[0,1],skillCurve:[.25,4],noviceNoise:[0,.2],eliteNoise:[0,.1],damagePrecisionFloor:[0,1],noviceResponseCap:[1,12,1],eliteResponseCap:[1,12,1],noviceBeam:[4,100,1],eliteBeam:[4,100,1],scenarioCap:[1,24,1],previewMin:[1,90,1],predictionConfidence:[0,1],coverageScenarioCap:[1,32,1],coverageFloor:[0,1],coverageCeiling:[0,1],lookaheadWeight:[0,.5],setupValue:[0,.5],megaCost:[0,.2],lowPPCost:[0,.2],resourceWeight:[0,2],stagnationTurns:[1,10,1],stagnationPenalty:[0,1],switchPenalty:[0,.5],incomingWeight:[0,1.5],koWeight:[0,2],progressWeight:[0,.5],counterplayWeight:[0,10]};
export function resolveDoublesTuning(input='standard'){
 const overrides=typeof input==='string'?DOUBLES_TUNING_PRESETS[input]:input;
 if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw Error('Unknown doubles tuning: '+input);
 const t={...DEFAULT_DOUBLES_TUNING};
 for(const [k,v] of Object.entries(overrides)){// Old tuning files may still carry the retired threshold; it has no effect.
 if(k==='lookaheadMin'){if(!Number.isInteger(v)||v<1||v>21)throw Error('Invalid deprecated lookaheadMin');continue;}const b=bounded[k];if(!b||!Number.isFinite(v)||v<b[0]||v>b[1]||(b[2]&&!Number.isInteger(v)))throw Error('Invalid doubles tuning: '+k);t[k]=v;}
 if(t.coverageFloor>t.coverageCeiling||t.noviceBeam>t.eliteBeam||t.noviceResponseCap>t.eliteResponseCap||t.eliteNoise>t.noviceNoise)throw Error('Invalid novice/elite tuning bounds');
 return t;
}
// Damage Calculation perception width: the ± uniform multiplicative error a
// trainer sees on every damage roll in the corrected simulator. Interim
// anchors from the DC ladder until 6.5.4.4 fits each tier by measurement:
// ±35% at DC 1–4, ±10% at DC 9, ±5% at DC 12–13, exact from DC 16. Linear in
// between, so the width never rises with DC. damagePrecisionFloor scales it
// (standard .45 gives these widths, a higher floor narrows them, 1 is exact).
export const DAMAGE_WIDTH_ANCHORS=Object.freeze([[1,.35],[4,.35],[9,.10],[12,.05],[13,.05],[16,0],[20,0]]);
// damagePrecisionFloor scales every perception width (interim anchors and the
// fitted DC ladder), so the gentle and challenging presets keep their direction.
export function damageWidthScale(tuning){const t=resolveDoublesTuning(tuning);return (1-t.damagePrecisionFloor)/(1-DEFAULT_DOUBLES_TUNING.damagePrecisionFloor);}
export function damagePerceptionWidth(rating,tuning){
 const t=resolveDoublesTuning(tuning),dc=Math.max(1,Math.min(20,Number.isFinite(rating)?rating:10)),scale=damageWidthScale(t);
 const i=DAMAGE_WIDTH_ANCHORS.findIndex(([x])=>x>=dc),[x1,w1]=DAMAGE_WIDTH_ANCHORS[i],[x0,w0]=DAMAGE_WIDTH_ANCHORS[Math.max(0,i-1)];
 return Math.max(0,Math.min(.9,scale*(x1===x0?w1:w0+(w1-w0)*(dc-x0)/(x1-x0))));
}
// A switch's matchup gain and Parting Shot's utility are valued with the skill
// of a rating-10 trainer under the tuning in use (Alpha.6.5.5.5).
export const neutralSkill=t=>t.skillFloor+(1-t.skillFloor)*(9/19)**t.skillCurve;
export function alpha5Config(profile,tuning){
 const t=resolveDoublesTuning(tuning),raw=k=>Math.max(0,Math.min(1,(((k==='battleKnowledge'?battleKnowledgeRating(profile?.battling):profile?.battling?.[k])??10)-1)/19)),skill=k=>t.skillFloor+(1-t.skillFloor)*raw(k)**t.skillCurve,personality=k=>Math.max(0,Math.min(1,((profile?.personality?.[k]??10)-1)/19)),range=(a,b,k)=>Math.round(a+(b-a)*raw(k)**t.skillCurve);
 return {t,precision:t.damagePrecisionFloor+(1-t.damagePrecisionFloor)*skill('damageCalculation'),damageWidth:damagePerceptionWidth(profile?.battling?.damageCalculation,t),speed:skill('battleKnowledge'),mechanics:skill('battleKnowledge'),prediction:skill('prediction'),selection:skill('teamSelection'),coordination:skill('tacticalCoordination'),counterplay:t.counterplayWeight*raw('tacticalCoordination'),responseCap:range(t.noviceResponseCap,t.eliteResponseCap,'prediction'),beam:range(t.noviceBeam,t.eliteBeam,'tacticalCoordination'),previewCap:range(t.previewMin,90,'teamSelection'),noise:t.eliteNoise+(t.noviceNoise-t.eliteNoise)*(1-raw('damageCalculation')*.5-raw('tacticalCoordination')*.5),lookahead:t.lookaheadWeight>0,aggression:personality('aggression'),risk:personality('riskTolerance'),anticipation:personality('predictionTendency'),switchPreference:personality('switchingTendency'),setup:personality('setupPreference')};
}
export function alpha5Weights(c){
 // Skill changes estimates/recognition, not preferences.
 return {damage:.9+.2*c.aggression,ko:c.t.koWeight,incoming:c.t.incomingWeight*(1.15-.3*c.risk),friendlyFire:1.05,support:.9+.2*c.setup,position:.85+.3*c.switchPreference,resource:c.t.resourceWeight,progress:c.t.progressWeight};
}

// New default resource costs apply only to alpha.6, leaving historical policies intact.
export function resolveAlpha6Tuning(input='standard'){
 const defaults={megaCost:0,lowPPCost:.003,resourceWeight:.5,switchPenalty:.035};
 const override=typeof input==='string'?DOUBLES_TUNING_PRESETS[input]:input;
 if(!override)throw Error('Unknown doubles tuning: '+input);
 return resolveDoublesTuning({...defaults,...override});
}
