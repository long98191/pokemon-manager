// Alpha 6.5.3.4.1: diagnostic-only attribute-dependent Speed cognition.
// No chooser imports, no opponent private stats, no new personality attribute.
import {battleKnowledgeRating} from './battler-profile.mjs';
import {observeSpeedBoard} from './doubles-speed.mjs';
import {extractSpeedEvidence,conditionSpeedEvidence} from './doubles-speed-evidence.mjs';
import {PRIOR_LAYERS,reweightSpeedBoard} from './doubles-speed-priors.mjs';
export const BATTLE_KNOWLEDGE_SPEED_REVISION='speed-cognition-1';
export const KNOWLEDGE_RATINGS=Object.freeze([1,3,5,8,10,11,13,15,16,20]);
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const anchors=[[5,[0,1,0,0,0]],[9,[0,0,1,0,0]],[13,[0,0,0,1,0]],[17,[0,0,0,.25,.75]],[20,[0,0,0,0,1]]];
const rating=k=>battleKnowledgeRating({battleKnowledge:k});
export function knowledgeSpeedConfig(k){
 k=rating(k);
 const mode=k<3?'ignored':k<5?'base-stat':'probabilistic';
 let weights=null;
 if(k>=5){
  const a=anchors.findLast(x=>x[0]<=k),b=anchors.find(x=>x[0]>k)||a;
  weights=Object.fromEntries(PRIOR_LAYERS.map((l,i)=>[l,a===b?a[1][i]:a[1][i]+(b[1][i]-a[1][i])*(k-a[0])/(b[0]-a[0])]));
 }
 return {rating:k,mode,weights,evidenceTier:k<5?0:k<8?5:k<11?8:k<13?11:k<16?13:16};
}
// Classify only certified relations, never raw unvalidated move messages.
// Compare effective maps to registered underlying candidates to distinguish
// simple order from stable modifiers. Form/timing changes are advanced.
export function evidenceRecognitionRating(r){
 if(r.kind==='move-order'){
  if(r.nonconsecutive||r.changedAfterDispatch?.length||id(r.earlierSpecies)!==id(r.earlierRegistered)||id(r.laterSpecies)!==id(r.laterRegistered))return 16;
  const maps=[r.earlierSpeeds,r.laterSpeeds];
  if(!r.trickRoom&&r.domains?.length===2&&r.domains.every((d,i)=>d.candidates.length&&d.candidates.every(c=>maps[i]?.[c.nature+':'+c.sp]===c.speed)))return 5;
  return 8;
 }
 if(['opening-intimidate','entry-ability','replacement-ability'].includes(r.kind))return 11;
 if(r.kind==='residual-order')return 13;
 return 16;
}
function blendBoard(board,team,weights){
 const active=PRIOR_LAYERS.filter(l=>weights[l]>0);
 if(active.length===1)return reweightSpeedBoard(board,team,active[0]);
 const mixed=Object.fromEntries(Object.entries(team).map(([k,p])=>[k,{...p,distributions:{...p.distributions,build:Array.from({length:33},(_,i)=>active.reduce((n,l)=>n+weights[l]*p.distributions[l][i],0))}}]));
 return reweightSpeedBoard(board,mixed,'build');
}
function heuristicComparisons(dex,baseline,mode){
 return baseline.comparisons.map(c=>{
  const a=dex.species.get(baseline.own[c.ownSlot].species).baseStats?.spe,b=dex.species.get(baseline.opponent[c.opponentSlot].species).baseStats?.spe;
  // No inferred tie mass, no hard certainty, no nature/SP/modifiers.
  // 0.75/0.25 is an initial heuristic, not a calibrated probability.
  const firstProbability=mode==='ignored'||!Number.isFinite(a)||!Number.isFinite(b)||a===b?.5:a>b?.75:.25;
  return {ownSlot:c.ownSlot,opponentSlot:c.opponentSlot,firstProbability,faster:null,tie:null,slower:null,deterministic:false,order:mode,unresolved:[]};
 });
}
// Public inputs only. One extraction shared by all requested ratings; one
// solve per distinct historical tier. Never re-use higher-tier domains.
export function observeBattleKnowledgeSpeed({dex,view,sets=[],priorTeam={},ratings=KNOWLEDGE_RATINGS,baseline,evidenceCache,runtime}){
 let ts=performance.now();const configs=ratings.map(knowledgeSpeedConfig),original=baseline||observeSpeedBoard({dex,view,sets});if(runtime)runtime.legalBoardMs=performance.now()-ts;ts=performance.now();
 const cacheBefore=runtime&&evidenceCache?.metrics?{...evidenceCache.metrics}:null,args={dex,view,sets,baseline:original},extracted=configs.some(c=>c.evidenceTier)?(evidenceCache?evidenceCache.extract(args):extractSpeedEvidence(args)):null;
 if(runtime){runtime.extractionMs=performance.now()-ts;if(cacheBefore)runtime.evidenceCache=Object.fromEntries(Object.entries(cacheBefore).map(([k,v])=>[k,evidenceCache.metrics[k]-v]));}
 const classified=extracted?.relations.map(r=>({id:r.id,kind:r.kind,minimum:evidenceRecognitionRating(r),turn:r.turn,raw:r.raw}))||[];
 const histories=new Map(),results={};
 for(const config of configs){
  const k=config.rating;
  if(!config.evidenceTier){results[k]={config,board:null,comparisons:heuristicComparisons(dex,original,config.mode),recognized:[],ignored:classified,contradictions:[],applicationErrors:[]};continue;}
  ts=performance.now();if(!histories.has(config.evidenceTier))histories.set(config.evidenceTier,conditionSpeedEvidence(args,extracted,r=>evidenceRecognitionRating(r)<=config.evidenceTier,runtime));if(runtime)runtime.conditionMs=(runtime.conditionMs||0)+performance.now()-ts;ts=performance.now();
  const h=histories.get(config.evidenceTier),board=blendBoard(h.board,priorTeam,config.weights);
  if(runtime)runtime.reweightMs=(runtime.reweightMs||0)+performance.now()-ts;
  results[k]={config,board,comparisons:board.comparisons,recognized:classified.filter(r=>r.minimum<=config.evidenceTier),ignored:classified.filter(r=>r.minimum>config.evidenceTier),accepted:h.evidence.map(r=>r.id),relations:extracted.relations.filter(r=>h.evidence.some(e=>e.id===r.id)),domains:h.domains,contradictions:h.contradictions,applicationErrors:h.applicationErrors};
 }
 return {revision:BATTLE_KNOWLEDGE_SPEED_REVISION,results,extractedCount:classified.length};
}
