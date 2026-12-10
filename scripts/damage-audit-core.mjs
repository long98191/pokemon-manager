// Offline-only comparison helpers. Fractions are of target maximum HP.
export const DAMAGE_AUDIT_REVISION='alpha6541-audit-1';
const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
export function compareDamage({estimate,maxHP,beforeHP,afterHP,eligible=true}){
 if(!Number.isInteger(maxHP)||maxHP<=0||!Number.isInteger(beforeHP)||!Number.isInteger(afterHP)||beforeHP<0||beforeHP>maxHP||afterHP<0||afterHP>beforeHP)throw Error('Invalid HP observation');
 const observed=beforeHP-afterHP,raw=estimate?.rolls;
 const valid=Array.isArray(raw)&&raw.length>0&&raw.every(x=>Number.isFinite(x)&&x>=0);
 if(!eligible||!valid)return {observed,eligible,available:valid,reason:!eligible?'excluded-observation':'no-valid-rolls'};
 // Raw calc rolls are conditional on hit. Compare integer HP, capped at pre-hit HP.
 const rolls=raw.map(x=>Math.min(beforeHP,Math.round(x*maxHP)));
 const accuracy=estimate.accuracy??1,conditionalKO=rolls.filter(x=>beforeHP>0&&x>=beforeHP).length/rolls.length;
 const min=Math.min(...rolls),max=Math.max(...rolls),distance=Math.min(...rolls.map(x=>Math.abs(x-observed)));
 return {observed,eligible,available:true,min,max,mean:mean(rolls),rollCount:rolls.length,distinctRolls:[...new Set(rolls)].sort((a,b)=>a-b),withinRange:observed>=min&&observed<=max,exactRoll:distance===0,distance,absoluteMeanError:Math.abs(mean(rolls)-observed),conditionalKO,koProbability:conditionalKO*accuracy,observedKO:afterHP===0,accuracy,reportedKO:estimate.ko,reportedMean:estimate.damage};
}
export function summarizeDamage(rows){
 const xs=rows.filter(x=>x.eligible&&x.available);
 return {observations:rows.length,eligible:rows.filter(x=>x.eligible).length,available:xs.length,excluded:rows.filter(x=>!x.eligible).length,unavailable:rows.filter(x=>x.eligible&&!x.available).length,rangeMisses:xs.filter(x=>!x.withinRange).length,rollMisses:xs.filter(x=>!x.exactRoll).length,meanNearestRollErrorHP:mean(xs.map(x=>x.distance)),meanAbsoluteObservedMeanErrorHP:mean(xs.map(x=>x.absoluteMeanError)),conditionalKOBrier:mean(xs.map(x=>(x.conditionalKO-Number(x.observedKO))**2)),falseCertainKO:xs.filter(x=>x.conditionalKO===1&&!x.observedKO).length,missedPossibleKO:xs.filter(x=>x.conditionalKO===0&&x.observedKO).length};
}
