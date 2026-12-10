// Offline-only comparison helpers. Fractions are of target maximum HP.
import {weightedDamage} from '../src/ai/damage-distribution.mjs';
export const DAMAGE_AUDIT_REVISION='alpha65411-audit-2';
const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
export function compareDamage({estimate,maxHP,beforeHP,afterHP,eligible=true}){
 if(!Number.isInteger(maxHP)||maxHP<=0||!Number.isInteger(beforeHP)||!Number.isInteger(afterHP)||beforeHP<0||beforeHP>maxHP||afterHP<0||afterHP>beforeHP)throw Error('Invalid HP observation');
 const observed=beforeHP-afterHP,raw=estimate?.rolls;
 const valid=Array.isArray(raw)&&raw.length>0&&raw.every(x=>Number.isFinite(x)&&x>=0);
 if(!eligible||!valid)return {observed,eligible,available:valid,reason:!eligible?'excluded-observation':'no-valid-rolls'};
 // Raw calc rolls are conditional on hit. Compare integer HP, capped at pre-hit HP.
 const rolls=raw.map(x=>Math.min(beforeHP,Math.round(x*maxHP)));
 const accuracy=estimate.accuracy??1,weighted=weightedDamage(rolls,estimate.weights),conditionalKO=estimate.weights?weighted.reduce((n,x)=>n+(beforeHP>0&&x.damage>=beforeHP?x.weight:0),0):rolls.filter(x=>beforeHP>0&&x>=beforeHP).length/rolls.length,predictedMean=estimate.weights?weighted.reduce((n,x)=>n+x.damage*x.weight,0):mean(rolls);
 const min=Math.min(...rolls),max=Math.max(...rolls),distance=Math.min(...rolls.map(x=>Math.abs(x-observed)));
 return {observed,eligible,available:true,min,max,mean:predictedMean,rollCount:rolls.length,distinctRolls:[...new Set(rolls)].sort((a,b)=>a-b),withinRange:observed>=min&&observed<=max,exactRoll:distance===0,distance,absoluteMeanError:Math.abs(predictedMean-observed),normalizedMeanError:Math.abs(predictedMean-observed)/maxHP,assumedMaxHP:estimate.maxHP??null,uncappedPredictedMeanHP:estimate.maxHP?weightedDamage(raw,estimate.weights).reduce((n,x)=>n+x.damage*x.weight*estimate.maxHP,0):null,conditionalKO,koProbability:conditionalKO*accuracy,observedKO:afterHP===0,accuracy,reportedKO:estimate.ko,reportedMean:estimate.damage};
}
export function summarizeDamage(rows){
 const xs=rows.filter(x=>x.eligible&&x.available);
 return {observations:rows.length,eligible:rows.filter(x=>x.eligible).length,available:xs.length,excluded:rows.filter(x=>!x.eligible).length,unavailable:rows.filter(x=>x.eligible&&!x.available).length,rangeMisses:xs.filter(x=>!x.withinRange).length,rollMisses:xs.filter(x=>!x.exactRoll).length,meanNearestRollErrorHP:mean(xs.map(x=>x.distance)),meanAbsoluteObservedMeanErrorHP:mean(xs.map(x=>x.absoluteMeanError)),uncertainKO:xs.filter(x=>x.conditionalKO>1e-9&&x.conditionalKO<1-1e-9).length,conditionalKOBrier:mean(xs.map(x=>(x.conditionalKO-Number(x.observedKO))**2)),falseCertainKO:xs.filter(x=>x.conditionalKO>=1-1e-9&&!x.observedKO).length,missedPossibleKO:xs.filter(x=>x.conditionalKO<=1e-9&&x.observedKO).length};
}
