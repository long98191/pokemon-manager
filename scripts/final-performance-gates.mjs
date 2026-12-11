// Readiness is distinct from a successful benchmark execution. A smoke run
// cannot approve production, and approximation modes need independent accuracy.
export const FINAL_TARGETS=Object.freeze({laterMeanMs:100,laterP95Ms:150,meanKOError:.02,p95KOError:.05,exactTolerance:1e-8,minGames:36,minAuditStates:24,minAccuracyStates:24});
export function finalReadiness({complete,passed,games,auditStates,accuracyStates,accuracyRows,later,comparison,targets=FINAL_TARGETS}){
 const checks={complete:!!complete,regression:!!passed,gameCoverage:games>=targets.minGames,sequenceAuditCoverage:auditStates>=targets.minAuditStates,accuracyCoverage:accuracyStates>=targets.minAccuracyStates&&accuracyRows.some(x=>x.conditional)&&accuracyRows.some(x=>x.models?.fixed8?.thresholds?.[0]?.uncertain)&&accuracyRows.length>=targets.minAccuracyStates};
 const candidates={};
 for(const mode of ['fixed8','conditional4']){
  const s=later[mode]?.completeTurnMs,errors=accuracyRows.map(x=>x.models?.[mode]?.thresholds?.[0]?.error),valid=errors.length>0&&errors.every(Number.isFinite),sorted=valid?errors.slice().sort((a,b)=>a-b):[],mean=valid?sorted.reduce((n,x)=>n+x,0)/sorted.length:null,p95=valid?sorted[Math.ceil(sorted.length*.95)-1]:null;
  const exact=accuracyRows.filter(x=>x.conditional),equivalent=exact.length>0&&exact.every(x=>Number.isFinite(x.exactConditional?.wasserstein)&&Number.isFinite(x.exactConditional?.thresholds?.[0]?.error)&&x.exactConditional.wasserstein<=targets.exactTolerance&&x.exactConditional.thresholds[0].error<=targets.exactTolerance);
  const gates={laterMean:Number.isFinite(s?.mean)&&s.mean<targets.laterMeanMs,laterP95:Number.isFinite(s?.p95)&&s.p95<targets.laterP95Ms,meanKO:valid&&mean<targets.meanKOError,p95KO:valid&&p95<targets.p95KOError,exactConditional:equivalent,pairedActions:comparison[mode]?.actionAgreement===1};
  candidates[mode]={gates,meanKOError:mean,p95KOError:p95,eligibleForIntegrationReview:Object.values(checks).every(Boolean)&&Object.values(gates).every(Boolean)};
 }
 return {targets,checks,candidates,productionEnabled:false,requiresManualReview:true};
}
