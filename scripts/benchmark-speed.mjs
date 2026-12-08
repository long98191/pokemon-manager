// Shadow diagnostics only. Oracle is supplied separately after the decision.
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {championsDex as dex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {attributeProfile,perishSelection,id} from './attribute-benchmark-core.mjs';
import {makeBlocks,canonicalAction,stats,mean} from './preview-competition-core.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview} from '../src/ai/opponent-aware-preview.mjs';
import {observeSpeedBoard,describeSpeedKnowledge,SPEED_REVISION} from '../src/ai/doubles-speed.mjs';
import {observeHistoricalSpeed,SPEED_EVIDENCE_REVISION} from '../src/ai/doubles-speed-evidence.mjs';
import {findRegisteredForm} from '../src/battle/form-identity.mjs';
import {hash,rng} from '../src/util.mjs';
let seeds=2,seed=2027,out='alpha65312-speed.json',verify=false,mode='open',historical=false;
for(let i=2;i<process.argv.length;i++){
 const k=process.argv[i];if(k==='--verify-actions'){verify=true;continue;}if(k==='--historical'){historical=true;continue;}const v=process.argv[++i];
 if(k==='--out'&&v)out=v;else if(k==='--seed'&&/^\d+$/.test(v)&&+v<=4294967295)seed=+v;else if(k==='--seeds'&&/^\d+$/.test(v)&&+v>=1&&+v<=100)seeds=+v;else if(k==='--sheet'&&['open','closed','full'].includes(v))mode=v;else throw Error('Invalid option '+k);
}
if(historical&&out==='alpha65312-speed.json')out='alpha6532-speed.json';
const sig=s=>JSON.stringify([id(s.species),id(s.item),id(s.ability),id(s.nature),s.level||50,(s.moves||[]).map(id),['hp','atk','def','spa','spd','spe'].map(k=>s.evs?.[k]||0)]);
const raw=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8')),profile=attributeProfile(),teams=raw.map(t=>{const team=ChampionsTeams.export(structuredClone(t.sets)).replace(/^Stat Points:/gm,'EVs:'),sets=ChampionsTeams.unpack(showdownValidate(team,DEVELOPMENT_FORMAT));if(sets.length!==6||t.sets.some((s,i)=>sig(s)!==sig(sets[i])))throw Error('Fixture import changed '+t.title);return {...t,team,sets};});
if(teams.length!==6||new Set(teams.map(t=>t.title)).size!==6||!teams.some(t=>t.title==='UB_Slow Perish'))throw Error('Unexpected fixtures');
const view=t=>({sheetMode:'open',opponent:{pokemon:publicSheet(t.sets).map(sheet=>({species:sheet.species,sheet}))}}),ranks=new Map();
function selection(k,opp,b){const forced=perishSelection(teams[k],b);if(forced)return forced.actionId.slice(5);const key=k+':'+opp;let x=ranks.get(key);if(!x){const input={sets:teams[k].sets,view:view(teams[opp]),dex,profile,opponentSelection:10},rank=rankOpponentAwarePreview(input);if(rank.mode!=='fast'||rank.rows.length!==90)throw Error('Invalid preview rank');x={input,actions:rank.rows.map(r=>({id:r.actionId,slots:r.slots}))};ranks.set(key,x);}
return chooseOpponentAwarePreview({...x.input,actions:x.actions,r:rng(hash(b.seed,'R'+k+'-preview'))}).actionId.slice(5);}
const blocks=makeBlocks(6,2*seeds,seed,hash),planned=blocks.length*2,records=[],failures=[],examples=[],times=[],reasons={},mechanics={},allCounts={observations:0,oracleObservations:0,underlyingChecks:0,underlyingMisses:0,effectiveChecks:0,effectiveMisses:0,conditionalEntries:0,conditionalComparisons:0,comparisons:0,supportedComparisons:0,deterministic:0,guaranteedOrder:0,ties:0,falseDeterministic:0,normalizationErrors:0,privacyErrors:0,mutationErrors:0,identityErrors:0,missingReference:0,rejections:0,actionReplayMismatches:0,candidateSum:0,candidateEntries:0,brierSum:0,firstErrorSum:0,oldBrierSum:0,matchedNewBrierSum:0,oldChecks:0,historicalChecks:0,historicalCandidateChecks:0,historicalCandidateMisses:0,historicalReferenceErrors:0,historicalContradictions:0,historicalApplicationErrors:0,historicalNarrowedEntries:0,historicalRemovedCandidates:0,historicalDeterministic:0,historicalNewDeterministic:0,historicalFalseDeterministic:0,historicalNormalizationErrors:0,historicalBaselineSquaredError:0,historicalSquaredError:0,historicalMulticlassBrier:0,historicalEvidence:0,historicalNarrowingEvidence:0};
const historicalTimes=[],evidenceKinds={},skipKinds={},historicalExamples=[];
const started=performance.now(),order=(a,b)=>a===b?'tie':a>b?'faster':'slower';
function increment(o,k,n=1){o[k]=(o[k]||0)+n;}
function validateDist(d,counts){
 const sum=d.candidates.reduce((n,c)=>n+c.probability,0);
 if(!d.candidates.length||Math.abs(sum-1)>1e-9||d.candidates.some(c=>!Number.isInteger(c.speed)||c.speed<0||!Number.isFinite(c.probability)||c.probability<=0))counts.normalizationErrors++;
}
function checkReference(s,truth,counts,details,old,conditional){
 counts.oracleObservations++;
 for(const side of ['own','opponent'])for(let i=0;i<2;i++){
  const x=s[side][i],ref=truth[side][i];if(!x&&!ref)continue;
  if(!x||!ref||id(x.species)!==id(ref.species)||x.name&&ref.name&&id(x.name)!==id(ref.name)){counts.identityErrors++;details.push({type:'reference-identity',side,slot:i,observed:x?.species,reference:ref?.species,registeredSpecies:x?.registeredSpecies,observationId:x?.observationId,turn:truth.turn,playerId:truth.playerId});continue;}
  if(![ref.underlying,ref.effective,ref.actionSpeed].every(Number.isFinite)){counts.missingReference++;continue;}
  validateDist(x.base,counts);validateDist(x.effective,counts);
  counts.candidateSum+=x.base.candidates.length;counts.candidateEntries++;
  if(x.base.unresolved.length===0){counts.underlyingChecks++;if(!x.base.candidates.some(c=>c.speed===ref.underlying)){counts.underlyingMisses++;details.push({type:'underlying',side,slot:i,actual:ref.underlying,base:describeSpeedKnowledge(x.base)});}}
  if(x.effective.unresolved.length){counts.conditionalEntries++;for(const reason of x.effective.unresolved)increment(reasons,reason);conditional.push({turn:truth.turn,playerId:truth.playerId,side,slot:i,species:x.species,registeredSpecies:x.registeredSpecies,observationId:x.observationId,sheetSpecies:x.sheetSpecies??null,nature:x.nature??null,reasons:x.effective.unresolved});continue;}
  counts.effectiveChecks++;for(const e of x.effective.effects)increment(mechanics,e.name);
  if(!x.effective.candidates.some(c=>c.speed===ref.effective)){counts.effectiveMisses++;details.push({type:'effective',side,slot:i,actual:ref.effective,distribution:describeSpeedKnowledge(x.effective)});}
 }
 for(const c of s.comparisons){
  counts.comparisons++;
  if(![c.faster,c.tie,c.slower].every(Number.isFinite)||Math.abs(c.faster+c.tie+c.slower-1)>1e-9){counts.normalizationErrors++;continue;}
  const a=truth.own[c.ownSlot],b=truth.opponent[c.opponentSlot],oa=s.own[c.ownSlot],ob=s.opponent[c.opponentSlot];
  if(!a||!b||id(a.species)!==id(oa.species)||id(b.species)!==id(ob.species)||oa.name&&a.name&&id(oa.name)!==id(a.name)||ob.name&&b.name&&id(ob.name)!==id(b.name)||!Number.isFinite(a.actionSpeed)||!Number.isFinite(b.actionSpeed))continue;
  if(c.unresolved.length){counts.conditionalComparisons++;continue;}
  counts.supportedComparisons++;const actual=order(a.actionSpeed,b.actionSpeed),y=actual==='faster'?1:actual==='tie'?.5:0;
  counts.brierSum+=['faster','tie','slower'].reduce((n,k)=>n+(c[k]-Number(actual===k))**2,0);
  counts.firstErrorSum+=(c.firstProbability-y)**2;
  const es=old?.estimates?.[1]?.[c.opponentSlot],os=old?.estimates?.[0]?.[c.ownSlot]?.[1];
  if(es?.length===3&&Number.isFinite(os)){const weights=mode==='full'?[0,1,0]:old.weights||[.2,.6,.2];const p=es.reduce((n,v,i)=>n+weights[i]*(v===os?.5:(os>v)!==s.trickRoom?1:0),0);counts.oldChecks++;counts.oldBrierSum+=(p-y)**2;counts.matchedNewBrierSum+=(c.firstProbability-y)**2;}
  if(c.deterministic){counts.deterministic++;if(c.order==='tie')counts.ties++;else counts.guaranteedOrder++;if(c.order!==actual){counts.falseDeterministic++;details.push({type:'false-deterministic',comparison:c,actual,a,b});}}
  // Store bounded examples per relation and supported modifier for the eye test.
  const label=c.order+':'+(ob.effective.effects.map(e=>e.name).join('+')||'none');
  if(examples.length<80&&!examples.some(e=>e.label===label&&e.opponent.species===ob.species))examples.push({label,game:truth.game,turn:truth.turn,playerId:truth.playerId,own:{species:oa.species,base:describeSpeedKnowledge(oa.base),effective:describeSpeedKnowledge(oa.effective),reference:a},opponent:{species:ob.species,base:describeSpeedKnowledge(ob.base),effective:describeSpeedKnowledge(ob.effective),reference:b},comparison:c,actual});
 }
}
function checkHistorical(h,baseline,truth,counts,details,truthTeams){
 const s=h.board,old=baseline,side=truth.side,enemy=side==='p1'?'p2':'p1';
 // Offline verification of every persistent domain, including benched/fainted
 // Pokémon. This is never an argument to observeHistoricalSpeed.
 for(const d of h.domains){
  const physical=d.id.split(':')[0],sets=truthTeams[physical],matches=sets.filter(x=>id(x.species)===id(d.registeredSpecies));
  if(matches.length!==1){counts.historicalReferenceErrors++;details.push({type:'historical-reference',id:d.id,species:d.registeredSpecies});continue;}
  const ref=matches[0],n=dex.natures.get(ref.nature),nature=n.plus==='spe'?110:n.minus==='spe'?90:100,sp=ref.evs?.spe||0;
  counts.historicalCandidateChecks++;
  if(!d.candidates.some(c=>c.sp===sp&&c.nature===nature)){counts.historicalCandidateMisses++;details.push({type:'historical-true-investment-eliminated',turn:truth.turn,player:truth.playerId,id:d.id,species:d.registeredSpecies,actual:{sp,nature},remaining:d.candidates.map(c=>[c.sp,c.nature]),evidence:h.evidence.filter(r=>r.earlier===d.id||r.later===d.id).map(r=>({kind:r.kind,raw:r.raw,turn:r.turn,relation:r.relation}))});}
 }
 for(const [i,x] of s.opponent.entries()){if(!x)continue;const before=old.opponent[i];if(x.base.candidates.length<before.base.candidates.length){counts.historicalNarrowedEntries++;counts.historicalRemovedCandidates+=before.base.candidates.length-x.base.candidates.length;}
 for(const d of [x.base,x.effective])if(!d.candidates.length||Math.abs(d.candidates.reduce((n,c)=>n+c.probability,0)-1)>1e-9)counts.historicalNormalizationErrors++;
 }
 for(const c of s.comparisons){
  const bc=old.comparisons.find(x=>x.ownSlot===c.ownSlot&&x.opponentSlot===c.opponentSlot),a=truth.own[c.ownSlot],b=truth.opponent[c.opponentSlot],oa=s.own[c.ownSlot],ob=s.opponent[c.opponentSlot];
  if(!bc||bc.unresolved.length||c.unresolved.length||!a||!b||id(a.species)!==id(oa.species)||id(b.species)!==id(ob.species)||oa.name&&a.name&&id(oa.name)!==id(a.name)||ob.name&&b.name&&id(ob.name)!==id(b.name)||!Number.isFinite(a.actionSpeed)||!Number.isFinite(b.actionSpeed))continue;
  if(![c.faster,c.slower,c.tie].every(Number.isFinite)||Math.abs(c.faster+c.slower+c.tie-1)>1e-9){counts.historicalNormalizationErrors++;continue;}
  const actual=order(a.actionSpeed,b.actionSpeed),y=actual==='faster'?1:actual==='tie'?.5:0;
  counts.historicalChecks++;counts.historicalBaselineSquaredError+=(bc.firstProbability-y)**2;counts.historicalSquaredError+=(c.firstProbability-y)**2;counts.historicalMulticlassBrier+=['faster','tie','slower'].reduce((n,k)=>n+(c[k]-Number(actual===k))**2,0);
  if(c.deterministic){counts.historicalDeterministic++;if(!bc.deterministic)counts.historicalNewDeterministic++;if(c.order!==actual){counts.historicalFalseDeterministic++;details.push({type:'historical-false-deterministic',turn:truth.turn,comparison:c,actual});}}
  if(historicalExamples.length<100&&ob.base.candidates.length<old.opponent[c.opponentSlot].base.candidates.length&&!historicalExamples.some(x=>x.game===truth.game&&x.playerId===truth.playerId&&x.opponent.species===ob.species&&x.comparison.order===c.order)){
    historicalExamples.push({game:truth.game,turn:truth.turn,playerId:truth.playerId,own:{species:oa.species,effective:describeSpeedKnowledge(oa.effective),reference:a},opponent:{species:ob.species,before:describeSpeedKnowledge(old.opponent[c.opponentSlot].base),after:describeSpeedKnowledge(ob.base),effective:describeSpeedKnowledge(ob.effective),reference:b},baseline:bc,comparison:c,actual,evidence:h.evidence.filter(r=>r.earlier===enemy+':'+ob.observationId||r.later===enemy+':'+ob.observationId).map(({earlierSpeeds,laterSpeeds,...r})=>r)});
  }
 }
}

for(const b of blocks){
 const fixedPreview={['R'+b.a]:selection(b.a,b.b,b),['R'+b.b]:selection(b.b,b.a,b)};
 for(const reverse of [false,true]){
 const game=b.id+(reverse?'-reverse':'-normal'),p=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile}),counts=Object.fromEntries(Object.keys(allCounts).map(k=>[k,0])),details=[],conditional=[],errors=[],choices=[],baselineChoices=[],pending=new Map(),latency=[],historicalLatency=[],historyLatest=new Map(),historySeen=new Map(),contradictionsSeen=new Set();
 const args={a:p(reverse?b.b:b.a),b:p(reverse?b.a:b.b),seed:b.seed,fixedPreview,sheetMode:mode,agents:{['R'+b.a]:'attributes',['R'+b.b]:'attributes'},tuningByPlayer:{['R'+b.a]:'standard',['R'+b.b]:'standard'},timeoutMs:60000};
 try{
 const result=await doublesBattle({...args,onChoiceRejection:e=>errors.push(e),onBenchmarkDecision:({playerId,view,sets,decision})=>{
 choices.push([playerId,view.turn,view.phase,decision.actionId]);if(view.phase!=='move')return;
 counts.observations++;
 if(mode!=='full'&&view.activeOpp.some(q=>q&&(q.stats!==undefined||q.sheet?.sp!==undefined)))counts.privacyErrors++;
 const before=JSON.stringify(view),t=performance.now(),s=observeSpeedBoard({dex,view,sets}),ms=performance.now()-t;
 latency.push(ms);times.push(ms);
 if(JSON.stringify(view)!==before)counts.mutationErrors++;
 const center=.4+.2*(decision.config?.speed??0),old=decision.speedEstimates?{estimates:decision.speedEstimates,weights:[(1-center)/2,center,(1-center)/2]}:null;
 let h=null;if(historical){const ht=performance.now();h=observeHistoricalSpeed({dex,view,sets,baseline:s});const hm=performance.now()-ht;historicalTimes.push(hm);historicalLatency.push(hm);if(JSON.stringify(view)!==before)counts.mutationErrors++;historyLatest.set(playerId,h);let seen=historySeen.get(playerId);if(!seen){seen=new Set();historySeen.set(playerId,seen);}for(const e of h.evidence)if(!seen.has(e.id)){seen.add(e.id);counts.historicalEvidence++;if(e.removed)counts.historicalNarrowingEvidence++;increment(evidenceKinds,e.kind);}
 for(const c of h.contradictions){const ck=playerId+':'+c.id;if(!contradictionsSeen.has(ck)){contradictionsSeen.add(ck);counts.historicalContradictions++;details.push({type:'historical-contradiction',playerId,...c});}}
 if(h.applicationErrors.length){counts.historicalApplicationErrors+=h.applicationErrors.length;details.push({type:'historical-application',playerId,turn:view.turn,errors:h.applicationErrors});}}
 pending.set(playerId,{s,old,h,turn:view.turn});
 },onBenchmarkSpeedReference:truth=>{
 const x=pending.get(truth.playerId);if(!x||x.turn!==truth.turn){counts.missingReference++;return;}
 pending.delete(truth.playerId);checkReference(x.s,{...truth,game},counts,details,x.old,conditional);if(x.h)checkHistorical(x.h,x.s,{...truth,game},counts,details,{p1:teams[reverse?b.b:b.a].sets,p2:teams[reverse?b.a:b.b].sets});
 }});
 if(historical)for(const h of historyLatest.values())for(const [reason,n] of Object.entries(h.skipped))increment(skipKinds,reason,n);
 counts.missingReference+=pending.size;counts.rejections=result.aiStats.errors;
 for(const k of [b.a,b.b]){const actual=result.aiStats.byPlayer['R'+k].selection?.slots,expected=fixedPreview['R'+k];if(!actual||canonicalAction(actual)!=='team '+expected)details.push({type:'selection-mismatch',player:k,actual,expected});}
 let replay=null;
 if(verify){const baseline=await doublesBattle({...args,onBenchmarkDecision:({playerId,view,decision})=>baselineChoices.push([playerId,view.turn,view.phase,decision.actionId])});const same=JSON.stringify(choices)===JSON.stringify(baselineChoices)&&result.winner===baseline.winner&&result.turns===baseline.turns&&JSON.stringify(result.log)===JSON.stringify(baseline.log);replay={same,winner:baseline.winner,turns:baseline.turns,rejections:baseline.aiStats.errors};if(!same||baseline.aiStats.errors)counts.actionReplayMismatches++;}
 const record={game,pair:[teams[b.a].title,teams[b.b].title],seed:b.seed,reverse,fixedPreview,winner:result.winner,turns:result.turns,counts,latencyMs:stats(latency),errors,details,conditional,replay,...(historical?{historicalLatencyMs:stats(historicalLatency),historical:[...historyLatest].map(([playerId,h])=>({playerId,domains:h.domains,evidence:h.evidence.map(({earlierSpeeds,laterSpeeds,...r})=>r),skipped:h.skipped,contradictions:h.contradictions}))}:{})};
 records.push(record);for(const k in allCounts)allCounts[k]+=counts[k];
 if(details.length||errors.length||['normalizationErrors','privacyErrors','mutationErrors','missingReference','rejections','actionReplayMismatches','underlyingMisses','effectiveMisses','falseDeterministic','identityErrors','historicalCandidateMisses','historicalReferenceErrors','historicalContradictions','historicalApplicationErrors','historicalFalseDeterministic','historicalNormalizationErrors'].some(k=>counts[k]))failures.push({game,counts,details,errors});
 console.error(records.length+'/'+planned,record.pair.join(' vs '),'coverage',counts.effectiveChecks-counts.effectiveMisses+'/'+counts.effectiveChecks);
 }catch(e){failures.push({game,error:String(e.stack||e),errors});}
 }}
const c=allCounts,ratio=(a,b)=>b?a/b:null,report={version:historical?'alpha.6.5.3.2':'alpha.6.5.3.1.2',revision:SPEED_REVISION,format:DEVELOPMENT_FORMAT,mode,seed,seeds,planned,completed:records.length,verifyActions:verify,elapsedMs:performance.now()-started,profile,counts:c,summary:{underlyingCoverage:ratio(c.underlyingChecks-c.underlyingMisses,c.underlyingChecks),effectiveCoverage:ratio(c.effectiveChecks-c.effectiveMisses,c.effectiveChecks),deterministicRate:ratio(c.deterministic,c.supportedComparisons),conditionalRate:ratio(c.conditionalComparisons,c.comparisons),meanCandidates:ratio(c.candidateSum,c.candidateEntries),multiclassBrier:ratio(c.brierSum,c.supportedComparisons),firstProbabilitySquaredError:ratio(c.firstErrorSum,c.supportedComparisons),legacyFirstProbabilitySquaredError:ratio(c.oldBrierSum,c.oldChecks),matchedNewFirstProbabilitySquaredError:ratio(c.matchedNewBrierSum,c.oldChecks),diagnosticMs:stats(times)},unresolvedEffects:reasons,mechanicCoverage:mechanics,failures,examples,records,notes:['Uniform SP prior; no usage calibration. Reference is actual simulator storedStats/getStat/getActionSpeed, captured after chooser, never part of input.','Comparisons concern current equal-priority Speed only, not actual turn order of different priorities or mid-turn effects. Unknown effects are excluded from certified effective coverage.','Brier against the exact three-way Speed relation; first-probability squared error uses .5 for a true tie. Repeated decisions and side swaps are not independent samples.','Legacy comparison uses diagnostic central/lower/upper weights, not a reconstruction of the full joint-action scenario generator.','Replay when enabled compares commands, winners, turns and spectator log with no Speed observer or oracle. Diagnostic runtime excludes reference and serialization.']};
if(historical)report.historical={revision:SPEED_EVIDENCE_REVISION,evidenceKinds,skipKinds,examples:historicalExamples,summary:{candidateCoverage:ratio(c.historicalCandidateChecks-c.historicalCandidateMisses,c.historicalCandidateChecks),baselineFirstProbabilitySquaredError:ratio(c.historicalBaselineSquaredError,c.historicalChecks),firstProbabilitySquaredError:ratio(c.historicalSquaredError,c.historicalChecks),multiclassBrier:ratio(c.historicalMulticlassBrier,c.historicalChecks),deterministicRate:ratio(c.historicalDeterministic,c.historicalChecks),newDeterministic:c.historicalNewDeterministic,diagnosticMs:stats(historicalTimes)},notes:['Hard feasibility only, uniform mass on surviving candidates; opponent joint posterior is not enumerated.','Evidence from ordinary same-priority moves with stable order context and simultaneous opening Intimidate only. Other residual order is counted but not certified.','Evidence counts deduplicated per battle perspective; only observations available before the decision are used. Final decision ledger may omit the last resolved turn.']};
report.passed=(!historical||c.historicalEvidence>0&&c.historicalCandidateChecks>0&&c.historicalChecks>0)&&records.length===planned&&!failures.length&&c.underlyingChecks>0&&c.effectiveChecks>0&&c.supportedComparisons>0&&c.oracleObservations===c.observations;
writeFileSync(out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(out+'.tmp',out);console.log(JSON.stringify({...report,records:undefined,examples:undefined,...(report.historical?{historical:{...report.historical,examples:undefined}}:{})},null,2));if(!report.passed)process.exitCode=1;
