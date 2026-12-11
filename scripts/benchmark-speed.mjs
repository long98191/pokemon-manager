// Shadow diagnostics only. Oracle is supplied separately after the decision.
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {speedReferenceIdentity} from './speed-benchmark-identity.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {championsDex as dex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {attributeProfile,perishSelection,id} from './attribute-benchmark-core.mjs';
import {makeBlocks,canonicalAction,stats,mean} from './preview-competition-core.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview} from '../src/ai/opponent-aware-preview.mjs';
import {observeSpeedBoard,describeSpeedKnowledge,SPEED_REVISION} from '../src/ai/doubles-speed.mjs';
import {createHistoricalSpeedEngine,SPEED_EVIDENCE_REVISION} from '../src/ai/doubles-speed-evidence.mjs';
import {observeHistoricalSpeed as observeV22} from '../src/ai/doubles-speed-evidence-v2.2.mjs';
import {observeHistoricalSpeed as observeV1} from '../src/ai/baselines/doubles-speed-evidence-v1.mjs';
import {BRACKET_SOURCE} from '../src/ai/doubles-speed-brackets.mjs';
import {findRegisteredForm} from '../src/battle/form-identity.mjs';
import {PRIOR_REVISION,PRIOR_LAYERS,excludeEvaluationTeams,createSpeedPriorModel,reweightSpeedBoard} from '../src/ai/doubles-speed-priors.mjs';
import {hash,rng} from '../src/util.mjs';
import {observeBattleKnowledgeSpeed,KNOWLEDGE_RATINGS,knowledgeSpeedConfig,BATTLE_KNOWLEDGE_SPEED_REVISION} from '../src/ai/doubles-speed-cognition.mjs';
let seeds=2,seed=2027,out='reports/alpha65312-speed.json',verify=false,mode='open',historical=false,compareV1=true,compareV22=false,compareLadder=false,battleKnowledge=false,priors=false,fixtures=false,teamsPerSide=10,sampleSeed=null;
for(let i=2;i<process.argv.length;i++){
 const k=process.argv[i];if(k==='--battle-knowledge'){battleKnowledge=true;priors=true;historical=true;continue;}if(k==='--verify-actions'){verify=true;continue;}if(k==='--historical'){historical=true;continue;}if(k==='--priors'){priors=true;historical=true;continue;}if(k==='--compare-ladder'){compareLadder=true;priors=true;historical=true;continue;}if(k==='--no-v1'){compareV1=false;continue;}if(k==='--compare-v22'){compareV22=true;historical=true;continue;}if(k==='--fixtures'){fixtures=true;continue;}const v=process.argv[++i];
 if(k==='--out'&&v)out=v;else if(k==='--seed'&&/^\d+$/.test(v)&&+v<=4294967295)seed=+v;else if(k==='--seeds'&&/^\d+$/.test(v)&&+v>=1&&+v<=100)seeds=+v;else if(k==='--sheet'&&['open','closed','full'].includes(v))mode=v;else if(k==='--teams-per-side'&&/^\d+$/.test(v)&&+v>=1&&+v<=100)teamsPerSide=+v;else if(k==='--sample-seed'&&/^\d+$/.test(v)&&+v<=4294967295)sampleSeed=+v;else throw Error('Invalid option '+k);
}
if(historical&&out==='reports/alpha65312-speed.json')out=priors?'reports/alpha6533521-speed.json':'reports/alpha65321-speed.json';
if(battleKnowledge&&out==='reports/alpha6533521-speed.json')out='reports/alpha65341-knowledge.json';
sampleSeed??=seed;
const profile=attributeProfile();
const prepare=prepareSpeedBenchmarkTeam;
let raw,teams,sampling;
const data=(!fixtures||priors)?await import('./speed-prior-data.mjs'):null;
if(fixtures){
 raw=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8'));teams=raw.map(prepare);
 if(teams.length!==6||new Set(teams.map(t=>t.title)).size!==6||!teams.some(t=>t.title==='UB_Slow Perish'))throw Error('Unexpected fixtures');
 sampling={mode:'legacy-fixtures',pairing:'all-unordered-pairs',teams:raw.map(t=>t.title),matchups:15};
}else{
 // Use only simulator-ready registered teams. Archived battle-only forms remain
 // available for prior training, but cannot be silently converted for evaluation.
 const eligible=[],excluded=[];
 for(const t of data.audit.accepted){
  try{
   if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('Explicit battle-only form; registered ability may be ambiguous');
   eligible.push(prepare(t));
  }catch(e){excluded.push({title:t.title,source:t.source??null,reason:String(e.message||e),...(e.changes?{changes:e.changes}:{})});}
 }
 const {groupA,groupB}=sampleSpeedTeams(eligible,teamsPerSide,sampleSeed);
 teams=[...groupA,...groupB];
 const selected=new Set(teams.map(t=>t.title));raw=data.audit.accepted.filter(t=>selected.has(t.title));
 if(raw.length!==2*teamsPerSide)throw Error('Incomplete evaluation holdout');
 const describe=t=>({title:t.title,source:t.source??null});
 sampling={mode:'replica-random',pairing:'cross-group-round-robin',sampleSeed,teamsPerSide,matchups:teamsPerSide**2,sourceTeams:data.replicaTeams.length,legalTeams:data.audit.accepted.length,eligibleTeams:eligible.length,excludedTeams:excluded,rejectedTeams:data.audit.rejected,sourceSha256:createHash('sha256').update(readFileSync(data.sourceURL)).digest('hex'),groupA:groupA.map(describe),groupB:groupB.map(describe)};
 console.error('Sampled '+teamsPerSide+' + '+teamsPerSide+' teams from '+eligible.length+' eligible replica teams (sample seed '+sampleSeed+')');
}
let priorModel=null,baselinePriorModel=null,partialPriorModel=null,priorTraining=null;const priorTimes={cold:[],warm:[],weighting:[]},priorExamples=[],priorRecords=[],ladderRecords=[];
if(priors){const {audit,databaseFor,partialLadder}=data;const split=excludeEvaluationTeams(audit.accepted,raw,dex),db=databaseFor(split.teams);if(!db.setCount)throw Error('No training builds after holdout');priorModel=createSpeedPriorModel({dex,database:db});if(compareLadder){baselinePriorModel=createSpeedPriorModel({dex,database:databaseFor(split.teams,{ladderWeight:0})});partialPriorModel=createSpeedPriorModel({dex,database:databaseFor(split.teams,{},partialLadder)});}priorTraining={acceptedTeams:audit.accepted.length,rejectedTeams:audit.rejected,trainingTeams:db.teamCount,trainingSets:db.setCount,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets,effectiveCount:db.effectiveCount,profiles:Object.keys(db.profiles).length,aliases:Object.keys(db.aliases).length,config:db.config,ladder:db.ladder,partialLadder:partialLadder.metadata};}
const view=t=>({sheetMode:'open',opponent:{pokemon:publicSheet(t.sets).map(sheet=>({species:sheet.species,sheet}))}}),ranks=new Map();
function selection(k,opp,b){const forced=fixtures?perishSelection(teams[k],b):null;if(forced)return forced.actionId.slice(5);const key=k+':'+opp;let x=ranks.get(key);if(!x){const input={sets:teams[k].sets,view:view(teams[opp]),dex,profile,opponentSelection:10},rank=rankOpponentAwarePreview(input);if(rank.mode!=='fast'||rank.rows.length!==90)throw Error('Invalid preview rank');x={input,actions:rank.rows.map(r=>({id:r.actionId,slots:r.slots}))};ranks.set(key,x);}
return chooseOpponentAwarePreview({...x.input,actions:x.actions,r:rng(hash(b.seed,'R'+k+'-preview'))}).actionId.slice(5);}
const blocks=fixtures?makeBlocks(6,2*seeds,seed,hash):crossSpeedBlocks(teamsPerSide,seeds,seed),planned=blocks.length*2,records=[],failures=[],examples=[],times=[],reasons={},mechanics={},allCounts={observations:0,oracleObservations:0,underlyingChecks:0,underlyingMisses:0,effectiveChecks:0,effectiveMisses:0,conditionalEntries:0,conditionalComparisons:0,comparisons:0,supportedComparisons:0,deterministic:0,guaranteedOrder:0,ties:0,falseDeterministic:0,normalizationErrors:0,privacyErrors:0,mutationErrors:0,identityErrors:0,identityAmbiguities:0,missingReference:0,rejections:0,actionReplayMismatches:0,candidateSum:0,candidateEntries:0,brierSum:0,firstErrorSum:0,oldBrierSum:0,matchedNewBrierSum:0,oldChecks:0,historicalChecks:0,historicalCandidateChecks:0,historicalCandidateMisses:0,historicalReferenceErrors:0,historicalContradictions:0,historicalApplicationErrors:0,historicalNarrowedEntries:0,historicalRemovedCandidates:0,historicalDeterministic:0,historicalNewDeterministic:0,historicalFalseDeterministic:0,historicalNormalizationErrors:0,historicalBaselineSquaredError:0,historicalSquaredError:0,historicalMulticlassBrier:0,historicalEvidence:0,historicalNarrowingEvidence:0,historicalRelationChecks:0,historicalRelationMisses:0,historicalNonconsecutive:0,historicalChangedAfterDispatch:0,v1MatchedChecks:0,v1SquaredError:0,expandedMatchedSquaredError:0,v1Deterministic:0,v1Evidence:0,v1NarrowingEvidence:0,priorChecks:0,priorErrors:0,cognitionErrors:0,cognitionChecks:0,v22Checks:0,v22Mismatches:0,v22CombinedMismatches:0,repeatedChecks:0,repeatedMismatches:0};
const referenceTimes=[],repeatTimes=[],phaseTimes={validation:[],extraction:[],solving:[],application:[]},turnLatency={},engineMetrics={},historicalTimes=[],evidenceKinds={},skipKinds={},historicalExamples=[],announcements={},residualCandidates={},bracketKinds={},v1Times=[];
const cognitionRecords=[],cognitionExamples=[],cognitionTimes=[];
const newLedgerTags=new Set(['','-block','-immune','-fail','-message','-hint','-singleturn','-singlemove','-fieldactivate']);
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
  const identity=speedReferenceIdentity(x,ref,side);
  if(identity==='mismatch'){counts.identityErrors++;details.push({type:'reference-identity',side,slot:i,observed:x?.species,reference:ref?.species,registeredSpecies:x?.registeredSpecies,observationId:x?.observationId,turn:truth.turn,playerId:truth.playerId,illusion:ref?.illusion??null});continue;}
  if(identity==='conditional-illusion')counts.identityAmbiguities++;
  if(![ref.underlying,ref.effective,ref.actionSpeed].every(Number.isFinite)){counts.missingReference++;continue;}
  validateDist(x.base,counts);validateDist(x.effective,counts);
  counts.candidateSum+=x.base.candidates.length;counts.candidateEntries++;
  if(identity==='exact'&&x.base.unresolved.length===0){counts.underlyingChecks++;if(!x.base.candidates.some(c=>c.speed===ref.underlying)){counts.underlyingMisses++;details.push({type:'underlying',side,slot:i,actual:ref.underlying,base:describeSpeedKnowledge(x.base)});}}
  if(x.effective.unresolved.length){counts.conditionalEntries++;for(const reason of x.effective.unresolved)increment(reasons,reason);conditional.push({turn:truth.turn,playerId:truth.playerId,side,slot:i,species:x.species,registeredSpecies:x.registeredSpecies,observationId:x.observationId,sheetSpecies:x.sheetSpecies??null,nature:x.nature??null,reasons:x.effective.unresolved});continue;}
  counts.effectiveChecks++;for(const e of x.effective.effects)increment(mechanics,e.name);
  if(!x.effective.candidates.some(c=>c.speed===ref.effective)){counts.effectiveMisses++;details.push({type:'effective',side,slot:i,actual:ref.effective,distribution:describeSpeedKnowledge(x.effective)});}
 }
 for(const c of s.comparisons){
  counts.comparisons++;
  if(![c.faster,c.tie,c.slower].every(Number.isFinite)||Math.abs(c.faster+c.tie+c.slower-1)>1e-9){counts.normalizationErrors++;continue;}
  const a=truth.own[c.ownSlot],b=truth.opponent[c.opponentSlot],oa=s.own[c.ownSlot],ob=s.opponent[c.opponentSlot];
  const ownIdentity=speedReferenceIdentity(oa,a,'own'),opponentIdentity=speedReferenceIdentity(ob,b,'opponent');
  if(ownIdentity==='mismatch'||opponentIdentity==='mismatch'||!Number.isFinite(a.actionSpeed)||!Number.isFinite(b.actionSpeed))continue;
  if(c.unresolved.length||opponentIdentity==='conditional-illusion'){counts.conditionalComparisons++;continue;}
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
function checkHistorical(h,baseline,truth,counts,details,truthTeams,v1){
 const s=h.board,old=baseline,side=truth.side,enemy=side==='p1'?'p2':'p1';
 const registered=(key,species)=>{const matches=truthTeams[key.split(':')[0]].filter(x=>id(x.species)===id(species));if(matches.length!==1)return null;const ref=matches[0],n=dex.natures.get(ref.nature),nature=n.plus==='spe'?110:n.minus==='spe'?90:100;return nature+':'+(ref.evs?.spe||0);};
 // Marginal feasibility is insufficient: every accepted edge must also hold
 // for the actual joint assignment, even if both individual domains survived.
 for(const e of h.evidence){const a=registered(e.earlier,e.earlierRegistered),b=registered(e.later,e.laterRegistered),x=e.earlierSpeeds[a],y=e.laterSpeeds[b];counts.historicalRelationChecks++;if(!a||!b||!Number.isFinite(x)||!Number.isFinite(y)||(e.trickRoom?x>y:x<y)){counts.historicalRelationMisses++;details.push({type:'historical-false-relation',turn:truth.turn,player:truth.playerId,id:e.id,raw:e.raw,actualCandidates:[a,b],effective:[x,y],relation:e.relation,bracket:e.bracket,kind:e.kind});}}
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
  const vc=v1?.board.comparisons.find(x=>x.ownSlot===c.ownSlot&&x.opponentSlot===c.opponentSlot);if(vc&&!vc.unresolved.length&&Number.isFinite(vc.firstProbability)){counts.v1MatchedChecks++;counts.v1SquaredError+=(vc.firstProbability-y)**2;counts.expandedMatchedSquaredError+=(c.firstProbability-y)**2;counts.v1Deterministic+=Number(vc.deterministic);}
  counts.historicalChecks++;counts.historicalBaselineSquaredError+=(bc.firstProbability-y)**2;counts.historicalSquaredError+=(c.firstProbability-y)**2;counts.historicalMulticlassBrier+=['faster','tie','slower'].reduce((n,k)=>n+(c[k]-Number(actual===k))**2,0);
  if(c.deterministic){counts.historicalDeterministic++;if(!bc.deterministic)counts.historicalNewDeterministic++;if(c.order!==actual){counts.historicalFalseDeterministic++;details.push({type:'historical-false-deterministic',turn:truth.turn,comparison:c,actual});}}
  if(historicalExamples.length<100&&ob.base.candidates.length<old.opponent[c.opponentSlot].base.candidates.length&&!historicalExamples.some(x=>x.game===truth.game&&x.playerId===truth.playerId&&x.opponent.species===ob.species&&x.comparison.order===c.order)){
    historicalExamples.push({game:truth.game,turn:truth.turn,playerId:truth.playerId,own:{species:oa.species,effective:describeSpeedKnowledge(oa.effective),reference:a},opponent:{species:ob.species,before:describeSpeedKnowledge(old.opponent[c.opponentSlot].base),after:describeSpeedKnowledge(ob.base),effective:describeSpeedKnowledge(ob.effective),reference:b},baseline:bc,comparison:c,actual,evidence:h.evidence.filter(r=>r.earlier===enemy+':'+ob.observationId||r.later===enemy+':'+ob.observationId).map(({earlierSpeeds,laterSpeeds,...r})=>r)});
  }
 }
}


function comparePriors(models,truth,counts,details,game,eye,team,turnStats,ladderStats){
 const uniform=models.uniform,history=models.history;
 const labels=Object.keys(models);
 for(const c of uniform.comparisons){
  const a=truth.own[c.ownSlot],b=truth.opponent[c.opponentSlot],oa=uniform.own[c.ownSlot],ob=uniform.opponent[c.opponentSlot];if(!a||!b||id(a.species)!==id(oa.species)||id(b.species)!==id(ob.species)||oa.name&&a.name&&id(a.name)!==id(oa.name)||ob.name&&b.name&&id(ob.name)!==id(b.name)||!Number.isFinite(a.actionSpeed)||!Number.isFinite(b.actionSpeed))continue;
  const cs=Object.fromEntries(labels.map(l=>[l,models[l].comparisons.find(x=>x.ownSlot===c.ownSlot&&x.opponentSlot===c.opponentSlot)]));
  if(Object.values(cs).some(x=>!x||x.unresolved.length||!Number.isFinite(x.firstProbability)))continue;
  const actual=order(a.actionSpeed,b.actionSpeed),y=actual==='faster'?1:actual==='tie'?.5:0,stage=truth.turn===1?'turn1':'later';
  const group=turnStats[stage]??(turnStats[stage]={n:0,models:{}});group.n++;const p=team[id(ob.registeredSpecies)],covered=p?.ladder?'covered':'uncovered',sub=ladderStats[covered]??(ladderStats[covered]={n:0,models:{}});sub.n++;
  for(const [l,x] of Object.entries(cs)){
   const m=group.models[l]??(group.models[l]={firstError:0,brier:0,deterministic:0});
   const err=(x.firstProbability-y)**2,brier=['faster','tie','slower'].reduce((n,k)=>n+(x[k]-Number(actual===k))**2,0);m.firstError+=err;m.brier+=brier;m.deterministic+=Number(x.deterministic);const sm=sub.models[l]??(sub.models[l]={firstError:0,brier:0,deterministic:0});sm.firstError+=err;sm.brier+=brier;sm.deterministic+=Number(x.deterministic);if(l.startsWith('baseline')&&!p?.ladder){const other=cs[l[8].toLowerCase()+l.slice(9)];if(!isDeepStrictEqual(x,other)){counts.priorErrors++;details.push({type:'uncovered-ladder-change',label:l,turn:truth.turn,species:ob.species});}}
   const dist=models[l].opponent[c.opponentSlot];
   const ref=l==='combined'||l==='baselineCombined'||l==='partialCombined'||l==='history'?history.opponent[c.opponentSlot]:ob;
   for(const k of ['base','effective']){
    const d=dist[k],r=ref[k],same=d.candidates.length===r.candidates.length&&d.candidates.every((z,i)=>z.sp===r.candidates[i].sp&&z.nature===r.candidates[i].nature&&z.speed===r.candidates[i].speed);
    if(!same||Math.abs(d.candidates.reduce((n,z)=>n+z.probability,0)-1)>1e-9||d.candidates.some(z=>!(z.probability>0)||!Number.isFinite(z.probability))){counts.priorErrors++;details.push({type:'prior-support-or-normalization',label:l,turn:truth.turn,species:dist.species});}
   }
   if(x.deterministic&&x.order!==actual){counts.priorErrors++;details.push({type:'prior-false-deterministic',label:l,turn:truth.turn,comparison:x,actual});}
  }
  counts.priorChecks++;
  if(!c.deterministic&&eye.length<240&&!eye.some(e=>e.game===game&&e.turn===truth.turn&&e.opponent.species===ob.species&&e.own.species===oa.species)){
   const p=team[id(ob.registeredSpecies)];eye.push({game,turn:truth.turn,playerId:truth.playerId,own:{species:oa.species,reference:a},opponent:{species:ob.species,registeredSpecies:ob.registeredSpecies,reference:b,public:p?.public,count:p?.count,natureCount:p?.natureCount,effectiveCount:p?.effectiveCount,similarityMass:p?.similarityMass,ladder:p?.ladder??null,initialPrior:p?.distributions},actual,comparisons:cs,distributions:Object.fromEntries(labels.map(l=>[l,describeSpeedKnowledge(models[l].opponent[c.opponentSlot].effective)]))});
  }
 }
}
// Paired ratings on the same supported observations; simulator truth used
// only here, after the cognition predictions have already been constructed.
function compareCognition(cognition,baseline,truth,counts,details,game,groups){
 for(const c of baseline.comparisons){
  const oa=baseline.own[c.ownSlot],ob=baseline.opponent[c.opponentSlot],a=truth.own[c.ownSlot],b=truth.opponent[c.opponentSlot];
  if(c.unresolved.length||speedReferenceIdentity(oa,a,'own')!=='exact'||speedReferenceIdentity(ob,b,'opponent')!=='exact'||!Number.isFinite(a?.actionSpeed)||!Number.isFinite(b?.actionSpeed))continue;
  const actual=order(a.actionSpeed,b.actionSpeed),y=actual==='faster'?1:actual==='tie'?.5:0,stage=truth.turn===1?'turn1':'later',g=groups[stage]??(groups[stage]={n:0,models:{}});
  g.n++;counts.cognitionChecks++;
  let previous=null,example={};for(const k of KNOWLEDGE_RATINGS){
   const v=cognition.results[k],x=v.comparisons.find(x=>x.ownSlot===c.ownSlot&&x.opponentSlot===c.opponentSlot),m=g.models[k]??(g.models[k]={firstError:0,recognized:0,ignored:0,certified:0,candidates:0,boardChecks:0,brier:0,brierN:0});
   const fail=reason=>{counts.cognitionErrors++;details.push({type:'speed-cognition',reason,rating:k,turn:truth.turn,player:truth.playerId});};
   if(!x||!Number.isFinite(x.firstProbability)||x.firstProbability<0||x.firstProbability>1){fail('probability');continue;}
   if(previous&&previous.recognized.some(r=>!v.recognized.some(s=>s.id===r.id)))fail('recognition-not-nested');
   if(v.contradictions.length||v.applicationErrors.length)fail('historical-error');
   if(x.deterministic&&x.order!==actual)fail('false-deterministic');
   if(v.board){
    const d=v.board.opponent[c.opponentSlot],prev=previous?.board?.opponent[c.opponentSlot]||ob;
    for(const [part,actualSpeed] of [['base',b.underlying],['effective',b.effective]]){
     const z=d[part].candidates,source=prev[part].candidates;
     if(!z.length||z.some(q=>!Number.isFinite(q.probability)||q.probability<=0||!source.some(s=>s.sp===q.sp&&s.nature===q.nature&&s.speed===q.speed))||Math.abs(z.reduce((n,q)=>n+q.probability,0)-1)>1e-9||!z.some(q=>q.speed===actualSpeed))fail('support-or-truth');
    }
    m.candidates+=d.base.candidates.length;m.boardChecks++;
    if([x.faster,x.tie,x.slower].every(Number.isFinite)){m.brier+=['faster','tie','slower'].reduce((n,l)=>n+(x[l]-Number(l===actual))**2,0);m.brierN++;}
   }else if(x.deterministic||v.recognized.length)fail('heuristic-certification');
   m.firstError+=(x.firstProbability-y)**2;m.recognized+=v.recognized.length;m.ignored+=v.ignored.length;m.certified+=Number(x.deterministic);
   example[k]={firstProbability:x.firstProbability,order:x.order,weights:v.config.weights,recognized:v.recognized,ignored:v.ignored,candidates:v.board?.opponent[c.opponentSlot].base.candidates.map(({sp,nature,speed,probability})=>({sp,nature,speed,probability}))??null};
   previous=v;
  }
  if(cognitionExamples.length<120&&cognition.results[20].recognized.length&&Math.abs(example[5]?.firstProbability-example[20]?.firstProbability)>.1&&!cognitionExamples.some(x=>x.opponent===ob.species&&x.own===oa.species))cognitionExamples.push({game,turn:truth.turn,player:truth.playerId,own:oa.species,opponent:ob.species,actual,actualSpeeds:[a.actionSpeed,b.actionSpeed],ratings:example});
 }
}
function summarizeCognition(records){
 const out={};
 for(const record of records)for(const [stage,g] of Object.entries(record))for(const label of [stage,'all']){
  const dest=out[label]??(out[label]={n:0,models:{}});dest.n+=g.n;
  for(const [k,m] of Object.entries(g.models)){const d=dest.models[k]??{};for(const [f,v] of Object.entries(m))d[f]=(d[f]||0)+v;dest.models[k]=d;}
 }
 for(const g of Object.values(out))for(const [k,m] of Object.entries(g.models))g.models[k]={firstProbabilitySquaredError:m.firstError/g.n,multiclassBrier:m.brierN?m.brier/m.brierN:null,meanRecognizedEvidence:m.recognized/g.n,meanIgnoredEvidence:m.ignored/g.n,certifiedRate:m.certified/g.n,meanCandidates:m.boardChecks?m.candidates/m.boardChecks:null};
 return out;
}

function mergePriorStats(records){
 const out={};for(const r of records)for(const [stage,g] of Object.entries(r)) {const a=out[stage]??(out[stage]={n:0,models:{}});a.n+=g.n;for(const [l,m] of Object.entries(g.models)){const x=a.models[l]??(a.models[l]={firstError:0,brier:0,deterministic:0});for(const k of Object.keys(x))x[k]+=m[k];}}
 const total={n:0,models:{}};for(const g of Object.values(out)){total.n+=g.n;for(const [l,m] of Object.entries(g.models)){const x=total.models[l]??(total.models[l]={firstError:0,brier:0,deterministic:0});for(const k of Object.keys(x))x[k]+=m[k];}}
 out.all=total;for(const g of Object.values(out))for(const [l,x] of Object.entries(g.models))g.models[l]={firstProbabilitySquaredError:x.firstError/g.n,multiclassBrier:x.brier/g.n,deterministicRate:x.deterministic/g.n};
 return out;
}

for(const b of blocks){
 const fixedPreview={['R'+b.a]:selection(b.a,b.b,b),['R'+b.b]:selection(b.b,b.a,b)};
 for(const reverse of [false,true]){
 const game=b.id+(reverse?'-reverse':'-normal'),p=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile}),counts=Object.fromEntries(Object.keys(allCounts).map(k=>[k,0])),details=[],conditional=[],errors=[],choices=[],baselineChoices=[],pending=new Map(),latency=[],historicalLatency=[],historyLatest=new Map(),historySeen=new Map(),contradictionsSeen=new Set(),v1Latest=new Map(),v1Seen=new Map(),priorByPlayer=new Map(),baselinePriorByPlayer=new Map(),partialPriorByPlayer=new Map(),priorTurnStats={},ladderTurnStats={},cognitionGroups={},historyEngines=new Map();
 const args={a:p(reverse?b.b:b.a),b:p(reverse?b.a:b.b),seed:b.seed,fixedPreview,sheetMode:mode,agents:{['R'+b.a]:'attributes-speed-legacy',['R'+b.b]:'attributes-speed-legacy'},tuningByPlayer:{['R'+b.a]:'standard',['R'+b.b]:'standard'},timeoutMs:60000};
 try{
 const result=await doublesBattle({...args,...(priors?{onBenchmarkPreview:({playerId,view,sheet})=>{if(priorByPlayer.has(playerId))return;const pt=performance.now(),hits=priorModel.metrics.hits,publicView=mode==='closed'?view:{sheetMode:mode,opponent:{pokemon:sheet.map(s=>({species:s.species,sheet:s}))}},team=priorModel.getTeam(publicView);priorTimes[priorModel.metrics.hits>hits?'warm':'cold'].push(performance.now()-pt);priorByPlayer.set(playerId,team);if(baselinePriorModel)baselinePriorByPlayer.set(playerId,baselinePriorModel.getTeam(publicView));if(partialPriorModel)partialPriorByPlayer.set(playerId,partialPriorModel.getTeam(publicView));}}:{}),onChoiceRejection:e=>errors.push(e),onBenchmarkDecision:({playerId,view,sets,decision})=>{
 choices.push([playerId,view.turn,view.phase,decision.actionId]);if(view.phase!=='move')return;
 counts.observations++;
 if(mode!=='full'&&view.activeOpp.some(q=>q&&(q.stats!==undefined||q.sheet?.sp!==undefined)))counts.privacyErrors++;
 const before=JSON.stringify(view),t=performance.now(),s=observeSpeedBoard({dex,view,sets}),ms=performance.now()-t;
 latency.push(ms);times.push(ms);
 if(JSON.stringify(view)!==before)counts.mutationErrors++;
 const center=.4+.2*(decision.config?.speed??0),old=decision.speedEstimates?{estimates:decision.speedEstimates,weights:[(1-center)/2,center,(1-center)/2]}:null;
 let h=null,v1=null,ref22=null;if(historical){
 let engine=historyEngines.get(playerId);if(!engine){engine=createHistoricalSpeedEngine({dex});historyEngines.set(playerId,engine);}
 const input={view,sets,baseline:s},runReference=()=>{const t=performance.now();ref22=observeV22({dex,...input});return performance.now()-t;};
 // Alternate timing order on identical snapshots, excluding parity comparison
 // and optional repeated-request measurement from the timed calls.
 let rm=null;if(compareV22&&counts.observations%2===0)rm=runReference();
 const ht=performance.now();h=engine.observe(input);const hm=performance.now()-ht;
 if(compareV22&&rm===null)rm=runReference();
 historicalTimes.push(hm);historicalLatency.push(hm);
 for(const k of Object.keys(phaseTimes))phaseTimes[k].push(engine.last[k]);
 const stage=view.turn<=1?'turn1':view.turn<=5?'turn2to5':view.turn<=10?'turn6to10':'turn11plus',g=turnLatency[stage]??(turnLatency[stage]={optimized:[],reference:[]});g.optimized.push(hm);
 if(compareV22){
  referenceTimes.push(rm);g.reference.push(rm);counts.v22Checks++;
  const diff=Object.keys(ref22).filter(k=>k!=='revision'&&!isDeepStrictEqual(h[k],ref22[k]));
  if(diff.length){counts.v22Mismatches++;details.push({type:'v22-parity',turn:view.turn,playerId,fields:diff});}
  if(counts.observations%10===1){const t=performance.now(),repeat=engine.observe(input);repeatTimes.push(performance.now()-t);counts.repeatedChecks++;if(!isDeepStrictEqual(h,repeat)){counts.repeatedMismatches++;details.push({type:'repeated-request-parity',turn:view.turn,playerId});}}
 }if(JSON.stringify(view)!==before)counts.mutationErrors++;historyLatest.set(playerId,h);let seen=historySeen.get(playerId);if(!seen){seen=new Set();historySeen.set(playerId,seen);}for(const e of h.evidence)if(!seen.has(e.id)){seen.add(e.id);counts.historicalEvidence++;if(e.removed)counts.historicalNarrowingEvidence++;increment(evidenceKinds,e.kind);if(e.bracket)increment(bracketKinds,e.bracket.key||e.bracket.category+':'+e.bracket.priority);if(e.nonconsecutive)counts.historicalNonconsecutive++;if(e.changedAfterDispatch?.length)counts.historicalChangedAfterDispatch++;}
 for(const c of h.contradictions){const ck=playerId+':'+c.id;if(!contradictionsSeen.has(ck)){contradictionsSeen.add(ck);counts.historicalContradictions++;details.push({type:'historical-contradiction',playerId,...c});}}
 if(h.applicationErrors.length){counts.historicalApplicationErrors+=h.applicationErrors.length;details.push({type:'historical-application',playerId,turn:view.turn,errors:h.applicationErrors});}}
 if(historical&&compareV1){const vt=performance.now();v1=observeV1({dex,view:{...view,battleEvents:view.battleEvents.filter(e=>!newLedgerTags.has(e.tag))},sets,baseline:s});v1Times.push(performance.now()-vt);v1Latest.set(playerId,v1);let seen=v1Seen.get(playerId);if(!seen){seen=new Set();v1Seen.set(playerId,seen);}for(const e of v1.evidence)if(!seen.has(e.id)){seen.add(e.id);counts.v1Evidence++;if(e.removed)counts.v1NarrowingEvidence++;}}
 let models=null,priorTeam=null;if(priors){priorTeam=priorByPlayer.get(playerId);if(!priorTeam){const pt=performance.now(),hits=priorModel.metrics.hits;priorTeam=priorModel.getTeam(view);priorTimes[priorModel.metrics.hits>hits?'warm':'cold'].push(performance.now()-pt);priorByPlayer.set(playerId,priorTeam);}const t0=performance.now();models={uniform:s,history:h.board,...Object.fromEntries(PRIOR_LAYERS.filter(l=>l!=='uniform').map(l=>[l,reweightSpeedBoard(s,priorTeam,l)])),combined:reweightSpeedBoard(h.board,priorTeam,'build')};priorTimes.weighting.push(performance.now()-t0);if(baselinePriorModel){let oldTeam=baselinePriorByPlayer.get(playerId);if(!oldTeam){oldTeam=baselinePriorModel.getTeam(view);baselinePriorByPlayer.set(playerId,oldTeam);}for(const l of ['species','nature','build'])models['baseline'+l[0].toUpperCase()+l.slice(1)]=reweightSpeedBoard(s,oldTeam,l);models.baselineCombined=reweightSpeedBoard(h.board,oldTeam,'build');let part=partialPriorByPlayer.get(playerId);if(!part){part=partialPriorModel.getTeam(view);partialPriorByPlayer.set(playerId,part);}for(const l of ['species','nature','build'])models['partial'+l[0].toUpperCase()+l.slice(1)]=reweightSpeedBoard(s,part,l);models.partialCombined=reweightSpeedBoard(h.board,part,'build');}if(ref22&&!isDeepStrictEqual(models.combined,reweightSpeedBoard(ref22.board,priorTeam,'build'))){counts.v22CombinedMismatches++;details.push({type:'v22-combined-parity',turn:view.turn,playerId});}if(JSON.stringify(view)!==before)counts.mutationErrors++;}
 let cognition=null;if(battleKnowledge){const ct=performance.now();cognition=observeBattleKnowledgeSpeed({dex,view,sets,priorTeam,baseline:s});cognitionTimes.push(performance.now()-ct);
 if(!isDeepStrictEqual(cognition.results[20].board,models.combined)){counts.cognitionErrors++;details.push({type:'knowledge20-combined-parity',turn:view.turn,playerId});}
 if(JSON.stringify(view)!==before)counts.mutationErrors++;
 }
 pending.set(playerId,{s,old,h,v1,models,priorTeam,cognition,turn:view.turn});
 },onBenchmarkSpeedReference:truth=>{
 const x=pending.get(truth.playerId);if(!x||x.turn!==truth.turn){counts.missingReference++;return;}
 pending.delete(truth.playerId);checkReference(x.s,{...truth,game},counts,details,x.old,conditional);if(x.h)checkHistorical(x.h,x.s,{...truth,game},counts,details,{p1:teams[reverse?b.b:b.a].sets,p2:teams[reverse?b.a:b.b].sets},x.v1);if(x.models)comparePriors(x.models,truth,counts,details,game,priorExamples,x.priorTeam,priorTurnStats,ladderTurnStats);if(x.cognition)compareCognition(x.cognition,x.s,truth,counts,details,game,cognitionGroups);
 }});
 for(const engine of historyEngines.values())for(const [k,v] of Object.entries(engine.metrics))engineMetrics[k]=k.startsWith('peak')?Math.max(engineMetrics[k]||0,v):(engineMetrics[k]||0)+v;
 if(historical)for(const h of historyLatest.values()){for(const [reason,n] of Object.entries(h.skipped))increment(skipKinds,reason,n);for(const [ability,n] of Object.entries(h.announcements))increment(announcements,ability,n);for(const [effect,n] of Object.entries(h.residualCandidates))increment(residualCandidates,effect,n);}
 counts.missingReference+=pending.size;counts.rejections=result.aiStats.errors;
 for(const k of [b.a,b.b]){const actual=result.aiStats.byPlayer['R'+k].selection?.slots,expected=fixedPreview['R'+k];if(!actual||canonicalAction(actual)!=='team '+expected)details.push({type:'selection-mismatch',player:k,actual,expected});}
 let replay=null;
 if(verify){const baseline=await doublesBattle({...args,onBenchmarkDecision:({playerId,view,decision})=>baselineChoices.push([playerId,view.turn,view.phase,decision.actionId])});const same=JSON.stringify(choices)===JSON.stringify(baselineChoices)&&result.winner===baseline.winner&&result.turns===baseline.turns&&JSON.stringify(result.log)===JSON.stringify(baseline.log);replay={same,winner:baseline.winner,turns:baseline.turns,rejections:baseline.aiStats.errors};if(!same||baseline.aiStats.errors)counts.actionReplayMismatches++;}
 const record={game,pair:[teams[b.a].title,teams[b.b].title],seed:b.seed,reverse,fixedPreview,winner:result.winner,turns:result.turns,counts,latencyMs:stats(latency),errors,details,conditional,replay,...(historical?{historicalLatencyMs:stats(historicalLatency),v1Final:[...v1Latest].map(([playerId,h])=>({playerId,evidence:h.evidence.length,narrowing:h.narrowing,contradictions:h.contradictions})),historical:[...historyLatest].map(([playerId,h])=>({playerId,domains:h.domains,evidence:h.evidence.map(({earlierSpeeds,laterSpeeds,...r})=>r),skipped:h.skipped,rejected:h.rejected,announcements:h.announcements,residualCandidates:h.residualCandidates,contradictions:h.contradictions}))}:{})};
 if(priors){priorRecords.push(priorTurnStats);ladderRecords.push(ladderTurnStats);record.prior=mergePriorStats([priorTurnStats]);if(compareLadder)record.ladder=mergePriorStats([ladderTurnStats]);}
 if(battleKnowledge){cognitionRecords.push(cognitionGroups);record.cognition=summarizeCognition([cognitionGroups]);}
 records.push(record);for(const k in allCounts)allCounts[k]+=counts[k];
 if(details.length||errors.length||['normalizationErrors','privacyErrors','mutationErrors','missingReference','rejections','actionReplayMismatches','underlyingMisses','effectiveMisses','falseDeterministic','identityErrors','historicalCandidateMisses','historicalReferenceErrors','historicalContradictions','historicalApplicationErrors','historicalFalseDeterministic','historicalNormalizationErrors','historicalRelationMisses','priorErrors','cognitionErrors','v22Mismatches','v22CombinedMismatches','repeatedMismatches'].some(k=>counts[k]))failures.push({game,counts,details,errors});
 console.error(records.length+'/'+planned,record.pair.join(' vs '),'coverage',counts.effectiveChecks-counts.effectiveMisses+'/'+counts.effectiveChecks);
 }catch(e){failures.push({game,error:String(e.stack||e),errors});}
 }}
const c=allCounts,ratio=(a,b)=>b?a/b:null,report={version:battleKnowledge?'alpha.6.5.3.4.1':priors?'alpha.6.5.3.3.5.2.1':historical?'alpha.6.5.3.2.1':'alpha.6.5.3.1.2',revision:SPEED_REVISION,format:DEVELOPMENT_FORMAT,mode,seed,seeds,sampling,planned,completed:records.length,verifyActions:verify,elapsedMs:performance.now()-started,profile,counts:c,summary:{underlyingCoverage:ratio(c.underlyingChecks-c.underlyingMisses,c.underlyingChecks),effectiveCoverage:ratio(c.effectiveChecks-c.effectiveMisses,c.effectiveChecks),deterministicRate:ratio(c.deterministic,c.supportedComparisons),conditionalRate:ratio(c.conditionalComparisons,c.comparisons),meanCandidates:ratio(c.candidateSum,c.candidateEntries),multiclassBrier:ratio(c.brierSum,c.supportedComparisons),firstProbabilitySquaredError:ratio(c.firstErrorSum,c.supportedComparisons),legacyFirstProbabilitySquaredError:ratio(c.oldBrierSum,c.oldChecks),matchedNewFirstProbabilitySquaredError:ratio(c.matchedNewBrierSum,c.oldChecks),diagnosticMs:stats(times)},unresolvedEffects:reasons,mechanicCoverage:mechanics,failures,examples,records,notes:['Uniform SP prior; no usage calibration. Reference is actual simulator storedStats/getStat/getActionSpeed, captured after chooser, never part of input.','Comparisons concern current equal-priority Speed only, not actual turn order of different priorities or mid-turn effects. Unknown effects are excluded from certified effective coverage.','Brier against the exact three-way Speed relation; first-probability squared error uses .5 for a true tie. Repeated decisions and side swaps are not independent samples.','Legacy comparison uses diagnostic central/lower/upper weights, not a reconstruction of the full joint-action scenario generator.','Replay when enabled compares commands, winners, turns and spectator log with no Speed observer or oracle. Diagnostic runtime excludes reference and serialization.']};
if(historical)report.historical={revision:SPEED_EVIDENCE_REVISION,bracketSource:BRACKET_SOURCE,evidenceKinds,bracketKinds,skipKinds,announcements,residualCandidates,examples:historicalExamples,summary:{candidateCoverage:ratio(c.historicalCandidateChecks-c.historicalCandidateMisses,c.historicalCandidateChecks),baselineFirstProbabilitySquaredError:ratio(c.historicalBaselineSquaredError,c.historicalChecks),firstProbabilitySquaredError:ratio(c.historicalSquaredError,c.historicalChecks),multiclassBrier:ratio(c.historicalMulticlassBrier,c.historicalChecks),deterministicRate:ratio(c.historicalDeterministic,c.historicalChecks),newDeterministic:c.historicalNewDeterministic,relationCoverage:ratio(c.historicalRelationChecks-c.historicalRelationMisses,c.historicalRelationChecks),nonconsecutiveEvidence:c.historicalNonconsecutive,changedAfterDispatchEvidence:c.historicalChangedAfterDispatch,diagnosticMs:stats(historicalTimes),v1MatchedChecks:c.v1MatchedChecks,v1FirstProbabilitySquaredError:ratio(c.v1SquaredError,c.v1MatchedChecks),expandedMatchedFirstProbabilitySquaredError:ratio(c.expandedMatchedSquaredError,c.v1MatchedChecks),v1DeterministicRate:ratio(c.v1Deterministic,c.v1MatchedChecks),v1DiagnosticMs:compareV1?stats(v1Times):null},notes:['Hard feasibility only, uniform mass on surviving candidates; opponent joint posterior is not enumerated.','All compatible ordinary move pairs, including nonconsecutive, use the earlier dispatch snapshot with pair-specific validation. Explicit ability announcements are considered, not blindly treated as SwitchIn events. Same order/priority handler brackets can compare across different subOrders (tie-break only). Residuals require a complete anchored phase.','Evidence counts deduplicated per battle perspective; only observations available before the decision are used. Final decision ledger may omit the last resolved turn.']};
if(historical){
 const opt=stats(historicalTimes),ref=stats(referenceTimes);
 report.performance={referenceRevision:compareV22?'speed-evidence-2.2':null,paired:compareV22,checks:c.v22Checks,mismatches:c.v22Mismatches,combinedMismatches:c.v22CombinedMismatches,repeatedChecks:c.repeatedChecks,repeatedMismatches:c.repeatedMismatches,optimizedMs:opt,referenceMs:ref,repeatedRequestMs:stats(repeatTimes),meanReduction:ref&&opt?1-opt.mean/ref.mean:null,p95Reduction:ref&&opt?1-opt.p95/ref.p95:null,stagesMs:Object.fromEntries(Object.entries(phaseTimes).map(([k,v])=>[k,stats(v)])),byTurn:Object.fromEntries(Object.entries(turnLatency).map(([k,v])=>[k,{n:v.optimized.length,optimizedMs:stats(v.optimized),referenceMs:stats(v.reference)}])),cache:engineMetrics,notes:['All comparison checks exclude only the revision field; combined distributions compared independently.','Timing alternates reference/optimized order; repeated requests measured separately. Cache peak counts are per perspective; counters include repeated-request probes.','Evidence extraction still rescans appended histories; board contexts and accepted solver prefixes are reused. Cache resets on changed inputs or ledger prefixes.']};
}
if(priors)report.priors={revision:PRIOR_REVISION,training:priorTraining,cache:priorModel.metrics,latencyMs:Object.fromEntries(Object.entries(priorTimes).map(([k,v])=>[k,v.length?stats(v):null])),summary:mergePriorStats(priorRecords),...(compareLadder?{ladderComparison:mergePriorStats(ladderRecords),baselineCache:baselinePriorModel.metrics,partialCache:partialPriorModel.metrics}:{}),examples:priorExamples,notes:['Turn 1 includes opening ability evidence for history/combined; uniform/rule/species/nature/build use no historical evidence.','Existing historical domains are feasibility masks only, not a correlated joint posterior.','All layers use identical supported comparisons; only combined/history may narrow support.']};
if(battleKnowledge)report.battleKnowledge={revision:BATTLE_KNOWLEDGE_SPEED_REVISION,configs:KNOWLEDGE_RATINGS.map(knowledgeSpeedConfig),summary:summarizeCognition(cognitionRecords),diagnosticMs:stats(cognitionTimes),examples:cognitionExamples,notes:['All ratings evaluated on identical public observations; no chooser changes. 1–2 no Speed evaluation, 3–4 raw base Speed heuristic, 5+ legal model. Multiclass Brier unavailable for heuristic tiers. Evidence counts are per supported comparison, not unique events. Full historical deduction begins at 16, full Build prior at 20.']};
 report.passed=(!battleKnowledge||c.cognitionChecks>0&&c.cognitionErrors===0)&&(!compareV22||c.v22Checks===c.observations&&c.v22Checks>0&&c.v22Mismatches===0&&c.v22CombinedMismatches===0&&c.repeatedMismatches===0)&&(!priors||c.priorChecks>0&&c.priorErrors===0)&&(!historical||c.historicalEvidence>0&&c.historicalCandidateChecks>0&&c.historicalChecks>0&&c.historicalRelationChecks>0)&&records.length===planned&&!failures.length&&c.underlyingChecks>0&&c.effectiveChecks>0&&c.supportedComparisons>0&&c.oracleObservations===c.observations;
writeFileSync(out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(out+'.tmp',out);console.log(JSON.stringify({...report,records:undefined,examples:undefined,...(report.battleKnowledge?{battleKnowledge:{...report.battleKnowledge,examples:undefined}}:{}),...(report.priors?{priors:{...report.priors,examples:undefined}}:{}),...(report.historical?{historical:{...report.historical,examples:undefined}}:{})},null,2));if(!report.passed)process.exitCode=1;
