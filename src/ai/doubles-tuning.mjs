// All alpha.5 tuning lives here. Existing profiles and legacy policies are unchanged.
import {battleKnowledgeRating} from './battler-profile.mjs';
export const DEFAULT_DOUBLES_TUNING=Object.freeze({
 skillFloor:.45,skillCurve:1.15,noviceNoise:.035,eliteNoise:.005,
 damagePrecisionFloor:.45,noviceResponseCap:2,eliteResponseCap:6,
 noviceBeam:12,eliteBeam:32,scenarioCap:8,previewMin:18,
 predictionConfidence:.72,lookaheadWeight:.12,setupValue:.11,megaCost:.005,lowPPCost:.007,resourceWeight:1,
 stagnationTurns:3,stagnationPenalty:.22,switchPenalty:.07,
 incomingWeight:.55,koWeight:.85,progressWeight:.12
});
export const DOUBLES_TUNING_PRESETS=Object.freeze({
 standard:Object.freeze({}),gentle:Object.freeze({skillFloor:.72,skillCurve:.8,noviceNoise:.015,damagePrecisionFloor:.75,noviceResponseCap:3,noviceBeam:22,previewMin:45}),
 challenging:Object.freeze({skillFloor:.25,skillCurve:1.4,noviceNoise:.06,damagePrecisionFloor:.25,noviceResponseCap:1,noviceBeam:8,previewMin:12})
});
const bounded={skillFloor:[0,1],skillCurve:[.25,4],noviceNoise:[0,.2],eliteNoise:[0,.1],damagePrecisionFloor:[0,1],noviceResponseCap:[1,12,1],eliteResponseCap:[1,12,1],noviceBeam:[4,100,1],eliteBeam:[4,100,1],scenarioCap:[1,24,1],previewMin:[1,90,1],predictionConfidence:[0,1],lookaheadWeight:[0,.5],setupValue:[0,.5],megaCost:[0,.2],lowPPCost:[0,.2],resourceWeight:[0,2],stagnationTurns:[1,10,1],stagnationPenalty:[0,1],switchPenalty:[0,.5],incomingWeight:[0,1.5],koWeight:[0,2],progressWeight:[0,.5]};
export function resolveDoublesTuning(input='standard'){
 const overrides=typeof input==='string'?DOUBLES_TUNING_PRESETS[input]:input;
 if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw Error('Unknown doubles tuning: '+input);
 const t={...DEFAULT_DOUBLES_TUNING};
 for(const [k,v] of Object.entries(overrides)){// Old tuning files may still carry the retired threshold; it has no effect.
 if(k==='lookaheadMin'){if(!Number.isInteger(v)||v<1||v>21)throw Error('Invalid deprecated lookaheadMin');continue;}const b=bounded[k];if(!b||!Number.isFinite(v)||v<b[0]||v>b[1]||(b[2]&&!Number.isInteger(v)))throw Error('Invalid doubles tuning: '+k);t[k]=v;}
 if(t.noviceBeam>t.eliteBeam||t.noviceResponseCap>t.eliteResponseCap||t.eliteNoise>t.noviceNoise)throw Error('Invalid novice/elite tuning bounds');
 return t;
}
export function alpha5Config(profile,tuning){
 const t=resolveDoublesTuning(tuning),raw=k=>Math.max(0,Math.min(1,(((k==='battleKnowledge'?battleKnowledgeRating(profile?.battling):profile?.battling?.[k])??10)-1)/19)),skill=k=>t.skillFloor+(1-t.skillFloor)*raw(k)**t.skillCurve,personality=k=>Math.max(0,Math.min(1,((profile?.personality?.[k]??10)-1)/19)),range=(a,b,k)=>Math.round(a+(b-a)*raw(k)**t.skillCurve);
 return {t,precision:t.damagePrecisionFloor+(1-t.damagePrecisionFloor)*skill('damageCalculation'),speed:skill('battleKnowledge'),mechanics:skill('battleKnowledge'),prediction:skill('prediction'),switching:skill('switching'),selection:skill('teamSelection'),coordination:skill('tacticalCoordination'),responseCap:range(t.noviceResponseCap,t.eliteResponseCap,'prediction'),beam:range(t.noviceBeam,t.eliteBeam,'tacticalCoordination'),previewCap:range(t.previewMin,90,'teamSelection'),noise:t.eliteNoise+(t.noviceNoise-t.eliteNoise)*(1-raw('damageCalculation')*.5-raw('tacticalCoordination')*.5),lookahead:t.lookaheadWeight>0,aggression:personality('aggression'),risk:personality('riskTolerance'),anticipation:personality('predictionTendency'),switchPreference:personality('switchingTendency'),setup:personality('setupPreference')};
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
