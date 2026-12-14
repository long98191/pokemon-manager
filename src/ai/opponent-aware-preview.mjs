// One independent opponent prediction, then fast matchup. No opening-plan search.
import {rankOwnTeam,chooseOwnPreview,PREVIEW_REVISION} from './own-team-preview.mjs';
import {publicPreviewRoster,inferOpponentSets,OPPONENT_PROFILE_REVISION} from './opponent-team-profile.mjs';
import {PREVIEW_BLUNDERS,expertProfile,pickBlunder} from './preview-blunders.mjs';
import {buildFastMatchupMatrix,opponentMarginals,prepareLeadMatchups,fastConfigurationMatchup,FAST_MATCHUP_REVISION,MATCHUP_WEIGHTS} from './preview-matchup-fast.mjs';
export const OPPONENT_PREVIEW_REVISION='opponent-fast-3';
export const DEFAULT_OPPONENT_SELECTION=10;
const rating=x=>Number.isFinite(x)?Math.max(1,Math.min(20,Math.round(x))):10;
export const opponentInfluence=x=>{const r=rating(x);return r<=10?.05+(r-1)/9*(2/9-.05):2/9+(r-10)/10*(.4-2/9);};
export const ownPreviewOptions=p=>({selection:rating(p?.battling?.teamSelection),risk:rating(p?.personality?.riskTolerance),setup:rating(p?.personality?.setupPreference),aggression:rating(p?.personality?.aggression),switching:rating(p?.personality?.switchingTendency)});
const stores=new WeakMap(),limits={own:256,opponent:256,pair:256,matchup:256,final:2048};
function cacheFor(dex){let c=stores.get(dex);if(!c){c=Object.fromEntries(Object.keys(limits).map(k=>[k,new Map()]));stores.set(dex,c);}return c;}
function get(c,k,key,create){const m=c[k];if(m.has(key))return m.get(key);const v=create();if(m.size>=limits[k])m.delete(m.keys().next().value);m.set(key,v);return v;}
function compactRank(sets,dex,opts){
 const r=rankOwnTeam(sets,dex,opts);
 return {mons:r.mons,temperature:r.temperature,weights:r.weights,componentWeights:r.componentWeights,personality:r.personality,revision:r.revision,rows:r.rows.map(x=>({
  actionId:x.actionId,slots:x.slots,lead:x.lead,reserve:x.reserve,components:x.components,score:x.score,finalScore:x.finalScore,probability:x.probability,
  openingPlan:{name:x.openingPlan.name,actions:x.openingPlan.actions,components:x.openingPlan.components},
  speedStates:x.openingPlan.states.map(s=>({probability:s.probability,room:!!s.field.room,tailwind:!!s.field.tailwind}))
 }))};
}
function opponentFor(roster,dex,c,selection){
 const key=JSON.stringify([OPPONENT_PROFILE_REVISION,PREVIEW_REVISION,roster,selection]);
 const result=get(c,'opponent',key,()=>{
  const profile=inferOpponentSets(roster,dex);if(!profile)return null;
  const ranked=compactRank(profile.sets,dex,{selection});
  return {...profile,ranked,marginals:opponentMarginals(ranked.rows)};
 });
 return {key,result};
}
function ownFor(sets,dex,profile,c){const opts=ownPreviewOptions(profile),key=JSON.stringify([PREVIEW_REVISION,sets,opts]);return {key,ranked:get(c,'own',key,()=>compactRank(sets,dex,opts))};}
function influence(profile,override){
 if(override===undefined)return opponentInfluence(profile?.personality?.predictionTendency);
 if(!Number.isFinite(override)||override<0||override>=1)throw Error('Invalid opponent influence');return override;
}
// Explicit benchmark override; production callers omit this argument.
export function resolveMatchupWeights(value=MATCHUP_WEIGHTS){
 const keys=Object.keys(MATCHUP_WEIGHTS);
 if(!value||typeof value!=='object'||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)||!Number.isFinite(value[k])||value[k]<0)||Math.abs(keys.reduce((s,k)=>s+value[k],0)-1)>1e-12)throw Error('Invalid matchup weights (four nonnegative weights summing to one)');
 return keys.every(k=>value[k]===MATCHUP_WEIGHTS[k])?MATCHUP_WEIGHTS:Object.fromEntries(keys.map(k=>[k,value[k]]));
}
// Exposed for benchmark calibration only; never reads hidden enemy attributes.
export function clearOpponentPreviewCaches(dex){stores.delete(dex);}
export function blendPreviewRows(rows,lambda,baseTemperature){
 if(!Number.isFinite(lambda)||lambda<0||lambda>=1||!Number.isFinite(baseTemperature)||baseTemperature<=0||!rows.length)throw Error('Invalid preview blend');
 const temperature=(1-lambda)*baseTemperature;
 const ranked=rows.map(row=>({...row,finalScore:(1-lambda)*row.ownScore+lambda*row.matchupScore})).sort((a,b)=>b.finalScore-a.finalScore||a.actionId.localeCompare(b.actionId));
 // Exact invariant for zero information: same own probability, not a flatter distribution.
 if(lambda===0||ranked.every(r=>r.matchupScore===ranked[0].matchupScore)){
  for(const r of ranked)r.probability=r.ownProbability;
 }else{
  const max=ranked[0].finalScore,weights=ranked.map(r=>Math.exp((r.finalScore-max)/temperature)),total=weights.reduce((a,b)=>a+b,0);
  ranked.forEach((r,i)=>r.probability=weights[i]/total);
 }
 return {rows:ranked,temperature};
}
export function rankOpponentAwarePreview({sets,view,dex,profile,opponentWeight,opponentSelection=DEFAULT_OPPONENT_SELECTION,matchupWeights}){
 const weights=resolveMatchupWeights(matchupWeights),lambda=influence(profile,opponentWeight),c=cacheFor(dex),{key:ownKey,ranked:own}=ownFor(sets,dex,profile,c),selection=rating(opponentSelection);
 const fallback=reason=>({...own,previewRevision:PREVIEW_REVISION,mode:'own-only',fallback:reason,opponentWeight:0});
 if(lambda===0)return fallback('disabled');
 const roster=publicPreviewRoster(view);if(roster.length!==6)return fallback('incomplete public roster');
 const {key:oppKey,result:opp}=opponentFor(roster,dex,c,selection);if(!opp)return fallback('unavailable opponent inference');
 const matrixKey=JSON.stringify([FAST_MATCHUP_REVISION,sets,oppKey]),matrix=get(c,'pair',matrixKey,()=>buildFastMatchupMatrix(own.mons,opp.ranked.mons));
 const matches=get(c,'matchup',JSON.stringify([matrixKey,ownKey]),()=>{
  const leads=prepareLeadMatchups(own.mons,opp.ranked.mons,matrix,opp.marginals);
  return own.rows.map(row=>fastConfigurationMatchup(row,own.mons,opp.ranked.mons,matrix,opp.marginals,leads));
 });
 const scored=own.rows.map((row,i)=>{
  const m=matches[i];return {...row,ownScore:row.finalScore,ownProbability:row.probability,matchupScore:weights===MATCHUP_WEIGHTS?m.score:Object.entries(weights).reduce((n,[k,w])=>n+w*m.components[k],0),matchupComponents:m.components,teamDefense:m.teamDefense,reserveEntry:m.reserve};
 });
 const {rows,temperature}=blendPreviewRows(scored,lambda,own.temperature);
 return {...own,rows,baseTemperature:own.temperature,temperature,previewRevision:OPPONENT_PREVIEW_REVISION,mode:'fast',opponentWeight:lambda,matchupWeights:weights,opponent:{selection,sets:opp.sets,sources:opp.sources,rows:opp.ranked.rows.map(({actionId,slots,lead,reserve,probability,finalScore})=>({actionId,slots,lead,reserve,probability,finalScore})),marginals:opp.marginals},matrix,work:{pairings:matrix.pairings,leadPairComparisons:225,damageCalls:0}};
}
// blunder (Alpha.6.5.7.1, preview-blunders.mjs): {chance, r}. With that
// chance, drawn from r (the trainer's own blunder stream), the trainer brings
// one of the worst lineups by the TS 20 ranking instead of its normal draw.
// Without a blunder the normal draw below is untouched.
export function chooseOpponentAwarePreview({blunder,...o}){
 if(blunder&&blunder.chance>0&&blunder.r()<blunder.chance)return chooseBlunderPreview({...o,blunderR:blunder.r});
 return chooseRankedPreview(o);
}
function legalRows(rows,actions){
 const legal=new Set(actions.map(a=>a.id)),equivalents=new Map();
 for(const a of actions){
  const slots=a.slots||(/^team [1-6]{4}$/.test(a.id)?a.id.slice(5).split('').map(x=>+x-1):null);if(!slots||slots.length!==4)continue;
  const canonical='team '+[...slots.slice(0,2).sort((x,y)=>x-y),...slots.slice(2).sort((x,y)=>x-y)].map(x=>x+1).join('');
  if(!equivalents.has(canonical))equivalents.set(canonical,a.id);
 }
 return rows.map(x=>({...x,legalId:legal.has(x.actionId)?x.actionId:equivalents.get(x.actionId)})).filter(x=>x.legalId);
}
function chooseBlunderPreview({actions,sets,view,dex,profile,diagnostics=false,opponentWeight,opponentSelection=DEFAULT_OPPONENT_SELECTION,matchupWeights,blunderR}){
 const lambda=influence(profile,opponentWeight),ranked=rankOpponentAwarePreview({sets,view,dex,profile:expertProfile(profile),opponentWeight:lambda,opponentSelection,matchupWeights});
 const rows=legalRows(ranked.rows,actions),chosen=pickBlunder(rows,blunderR);
 return {actionId:chosen.legalId,metrics:{calls:0,fallbacks:0,hits:0,expanded:actions.length,retained:rows.length,responses:0,evaluated:ranked.rows.length,scenarios:0,blunder:1},...(diagnostics?{profile,previewRevision:OPPONENT_PREVIEW_REVISION,mode:ranked.mode,blunder:true,expertRank:rows.indexOf(chosen)+1,selected:ranked.rows.find(x=>x.actionId===chosen.actionId),worst:rows.slice(-PREVIEW_BLUNDERS.worst).map(x=>x.actionId)}:{})};
}
function chooseRankedPreview({actions,sets,view,dex,r,profile,diagnostics=false,opponentWeight,opponentSelection=DEFAULT_OPPONENT_SELECTION,matchupWeights}){
 const weights=resolveMatchupWeights(matchupWeights),lambda=influence(profile,opponentWeight),roster=publicPreviewRoster(view),c=cacheFor(dex),selection=rating(opponentSelection);
 const fallback=reason=>{const d=chooseOwnPreview({actions,sets,dex,r,profile,diagnostics});return {...d,...(diagnostics?{mode:'own-only',fallback:reason,opponentWeight:0,profile}:{})};};
 if(lambda===0||roster.length!==6)return fallback(lambda===0?'disabled':'incomplete public roster');
 const key=JSON.stringify([OPPONENT_PREVIEW_REVISION,OPPONENT_PROFILE_REVISION,PREVIEW_REVISION,FAST_MATCHUP_REVISION,sets,ownPreviewOptions(profile),roster,lambda,selection,weights]),hit=c.final.has(key);
 let full=null;
 const compact=get(c,'final',key,()=>{full=rankOpponentAwarePreview({sets,view,dex,profile,opponentWeight:lambda,opponentSelection:selection,matchupWeights:weights});return {mode:full.mode,fallback:full.fallback,rows:full.rows.map(({actionId,probability})=>({actionId,probability}))};});
 if(compact.mode!=='fast')return fallback(compact.fallback);
 const legal=new Set(actions.map(a=>a.id)),equivalents=new Map(),allLegal=compact.rows.every(x=>legal.has(x.actionId));
 // Normal requests include canonical IDs. Only inspect ordered equivalents
 // if a canonical choice was rejected by the simulator.
 if(!allLegal)for(const a of actions){
  const slots=a.slots||(/^team [1-6]{4}$/.test(a.id)?a.id.slice(5).split('').map(x=>+x-1):null);if(!slots||slots.length!==4)continue;
  const canonical='team '+[...slots.slice(0,2).sort((x,y)=>x-y),...slots.slice(2).sort((x,y)=>x-y)].map(x=>x+1).join('');
  if(!equivalents.has(canonical))equivalents.set(canonical,a.id);
 }
 const rows=allLegal?compact.rows:compact.rows.map(x=>({...x,legalId:legal.has(x.actionId)?x.actionId:equivalents.get(x.actionId)})).filter(x=>x.legalId);
 if(!rows.length)throw Error('No legal opponent-aware preview configuration');
 let u=r()*rows.reduce((n,x)=>n+x.probability,0),chosen=rows.at(-1);for(const x of rows){u-=x.probability;if(u<=0){chosen=x;break;}}
 const recomputed=diagnostics&&!full;if(recomputed)full=rankOpponentAwarePreview({sets,view,dex,profile,opponentWeight:lambda,opponentSelection:selection,matchupWeights:weights});
 return {actionId:chosen.legalId||chosen.actionId,metrics:{calls:0,fallbacks:0,hits:Number(hit),expanded:actions.length,retained:rows.length,responses:0,evaluated:hit?0:90,scenarios:0},...(diagnostics?{profile,previewRevision:OPPONENT_PREVIEW_REVISION,mode:'fast',cacheHit:hit,diagnosticsRecomputed:recomputed,cacheSize:c.final.size,temperature:full.temperature,baseTemperature:full.baseTemperature,opponentWeight:lambda,matchupWeights:weights,selected:full.rows.find(x=>x.actionId===chosen.actionId),candidates:full.rows.filter(x=>legal.has(x.actionId)||equivalents.has(x.actionId)).slice(0,12),opponent:full.opponent,matrix:full.matrix,work:full.work}:{})};
}
