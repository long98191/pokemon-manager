import {createSpeedEvidenceCache} from '../ai/doubles-speed-evidence.mjs';
import {publicSheet,attachSheet,resolveSheetMode} from '../ai/doubles-knowledge.mjs';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {observedLastMoves,observedCharges} from './doubles-log-summary.mjs';
import {resolveDoublesTuning,resolveAlpha6Tuning} from '../ai/doubles-tuning.mjs';
import {observeProgress} from '../ai/doubles-sequence.mjs';
import {championsDex,ChampionsTeams,ChampionsStreams} from '../teams/champions-engine.mjs';
import {showdownValidate} from '../teams/validator.mjs';
import {DEVELOPMENT_FORMAT} from '../teams/formats.mjs';
import {rng,hash} from '../util.mjs';
import {DoublesObservation} from './doubles-observation.mjs';
import {doublesActions,trappedSlotsFromError,knownShadowTagTrap} from './doubles-requests.mjs';
import {battlerProfileFor} from '../ai/battler-profile.mjs';
import {chooseDoubles} from '../ai/doubles-agent.mjs';
import {createBuildPosteriorTracker} from '../ai/doubles-build-posterior.mjs';
export async function doublesBattle({a,b,seed,manualId,onChoice,onUpdate,timeoutMs=30000,agents={},diagnostics=false,tuningByPlayer={},previewByPlayer={},fixedPreview={},onBenchmarkDecision,onBenchmarkPreview,onChoiceRejection,onBenchmarkSpeedReference,benchmarkObservation=false,onBenchmarkObservation,benchmarkOptionsByPlayer={},benchmarkDecisionDiagnostics=true,priorModel,sheetMode=process.env.POKEMON_TEAM_SHEET||'open'}){
 const started=performance.now(),players=[a,b],sides=['p1','p2'],packed=players.map(p=>showdownValidate(p.team,DEVELOPMENT_FORMAT)),sets=packed.map(p=>ChampionsTeams.unpack(p));
 sheetMode=resolveSheetMode(sheetMode);
 const sheets=sets.map(s=>publicSheet(s,sheetMode));
 const battleStream=new ChampionsStreams.BattleStream({},championsDex),streams=ChampionsStreams.getPlayerStreams(battleStream),log=[],traces=[],jobs=[];
 const metricKeys=['decisions','damageCalls','approximateCalls','cacheHits','expanded','retained','responses','decisionMs','errors','evaluated','scenarios','noiseChanged','stalled','voluntarySwitches','forcedSwitches','protects','recovery','mega','attacks'];
 const byPlayer=Object.fromEntries(players.map(p=>[p.id,{...Object.fromEntries(metricKeys.map(k=>[k,0])),decisionTimes:[],selection:null,rejections:[],knownTrapBlocks:0}]));
 const stats={byPlayer,evaluated:0,scenarios:0,noiseChanged:0,stalled:0,decisions:0,damageCalls:0,approximateCalls:0,cacheHits:0,expanded:0,retained:0,responses:0,decisionMs:0,decisionTimes:[],errors:0};
 let turn=0,done=false,timer,waiting=0,forfeit=false,resolve,reject,cancel;
 const result=new Promise((r,j)=>{resolve=r;reject=j;});result.catch(()=>{});
 const cancelled=new Promise(r=>{cancel=r;});
 function finish(error,winner){if(done)return;done=true;clearTimeout(timer);cancel();if(error)reject(error);else resolve({winner,turns:turn,log:[...log],formatId:DEVELOPMENT_FORMAT,aiVersion:'beta.2-alpha.6.5.4.3.3',sheetMode,forfeit,aiStats:{...stats},simulationMs:performance.now()-started});}
 function touch(){clearTimeout(timer);if(!done&&!waiting)timer=setTimeout(()=>finish(Error('Doubles simulation timed out')),timeoutMs);}
 const watch=fn=>jobs.push(fn().catch(e=>finish(e)));
 watch(async()=>{for await(const _ of streams.omniscient){}});
 watch(async()=>{for await(const chunk of streams.spectator){for(const line of chunk.split('\n')){if(!line.startsWith('|')||/^\|(request|split|debug|showteam|t:)\|/.test(line))continue;log.push(line);if(line.startsWith('|turn|'))turn=+line.split('|')[2];if(line.startsWith('|win|')||/^\|tie\|?$/.test(line)){const winner=line.startsWith('|win|')?players[sides.indexOf(line.slice(5))]?.id:null;if(winner===undefined)throw Error('Unknown winner');finish(null,winner);return;}}touch();}if(!done)finish(Error('Battle ended without result'));});
 for(const [i,side] of sides.entries())watch(async()=>{
 const player=players[i],stream=streams[side],r=rng(hash(seed,player.id)),previewR=rng(hash(seed,player.id+'-preview')),posteriorPolicy=(agents[player.id]||process.env.POKEMON_DOUBLES_AI||'attributes')==='attributes',tracker=new DoublesObservation(side,championsDex,{optimizeObservation:!!benchmarkOptionsByPlayer[player.id]?.optimizeObservation,captureDamageEvidence:posteriorPolicy||!!benchmarkOptionsByPlayer[player.id]?.captureDamageEvidence}),shadow=benchmarkObservation?new DoublesObservation(side,championsDex,{optimizeObservation:true,captureDamageEvidence:tracker.captureDamageEvidence}):null;
 let ingestion={referenceMs:0,optimizedMs:0,lines:0},snapshotCount=0,ingestCount=0;
 function ingest(line){if(!shadow){tracker.ingest(line);return;}const n=tracker.log.length;const run=(x,k)=>{const t=performance.now();x.ingest(line);ingestion[k]+=performance.now()-t;};if(ingestCount++%2){run(shadow,'optimizedMs');run(tracker,'referenceMs');}else{run(tracker,'referenceMs');run(shadow,'optimizedMs');}ingestion.lines+=tracker.log.length-n;}
 function snapshotPair(req){
  if(!shadow)return {rawView:tracker.snapshot(req),comparison:null};
  let rawView,optimized,referenceMs,optimizedMs;const ref=()=>{const t=performance.now();rawView=tracker.snapshot(req);referenceMs=performance.now()-t;},opt=()=>{const t=performance.now();optimized=shadow.snapshot(req);optimizedMs=performance.now()-t;};if(snapshotCount++%2){opt();ref();}else{ref();opt();}
  const {logSummary,...current}=optimized;
  if(!isDeepStrictEqual(current,rawView)||!isDeepStrictEqual(observedLastMoves(optimized),observedLastMoves(rawView))||!isDeepStrictEqual(observedCharges(optimized),observedCharges(rawView)))throw Error('Observation replay mismatch at '+side+' turn '+tracker.turn);
  const comparison={referenceMs,optimizedMs,ingestion:{...ingestion},events:rawView.battleEvents.length,logLines:rawView.log.length,referenceEventsCloned:rawView.battleEvents.length,optimizedEventsCloned:0,logSummary};ingestion={referenceMs:0,optimizedMs:0,lines:0};return {rawView,comparison};
 }
 const profile=battlerProfileFor(player,0),requestedPolicy=agents[player.id]||process.env.POKEMON_DOUBLES_AI||'attributes',tuning=['attributes','attributes-build-point','attributes-damage-legacy','attributes-speed-legacy','attributes-speed-v42','attributes-speed-v43','attributes-v44-execution','attributes-v44-beam','attributes-v61','attributes-v5','attributes-preview-legacy','attributes-own-only'].includes(requestedPolicy)||['attributes','attributes-build-point','attributes-damage-legacy','attributes-speed-legacy','attributes-speed-v42','attributes-speed-v43','attributes-v44-execution','attributes-v44-beam','attributes-v61','attributes-v5','attributes-preview-legacy','attributes-own-only'].includes(previewByPlayer[player.id])?(requestedPolicy==='attributes-v5'?resolveDoublesTuning:resolveAlpha6Tuning)(tuningByPlayer[player.id]??(process.env.POKEMON_AI_TUNING_FILE?JSON.parse(readFileSync(process.env.POKEMON_AI_TUNING_FILE,'utf8')):process.env.POKEMON_AI_TUNING||'standard')):undefined;
 let history={};const evidenceCache=createSpeedEvidenceCache({dex:championsDex}),buildPosterior=posteriorPolicy?createBuildPosteriorTracker():undefined;
 let req,rev=0,scheduled=false,rejected=new Set(),confirmedTrapped=new Set(),last=null,error=null,retries=0;
 function schedule(){if(scheduled||done)return;scheduled=true;setImmediate(()=>{scheduled=false;void decide().catch(e=>finish(e));});}
 async function decide(){
 if(done||!req||req.wait)return;
 const observationStarted=performance.now(),revision=rev,{rawView,comparison:observationComparison}=snapshotPair(req),sheetStarted=performance.now(),policyForView=rawView.phase==='preview'?(previewByPlayer[player.id]||requestedPolicy):requestedPolicy,view=policyForView==='attributes-v5'?rawView:attachSheet(rawView,sheets[1-i],championsDex),sheetMs=performance.now()-sheetStarted,observationMs=observationComparison?observationComparison.referenceMs+sheetMs:performance.now()-observationStarted,actionsStarted=performance.now(),{actions,slots}=doublesActions(req,view,rejected,confirmedTrapped),legalActionMs=performance.now()-actionsStarted;
 if(observationComparison){Object.assign(observationComparison,{sheetMs,legalActionMs});onBenchmarkObservation?.({playerId:player.id,turn:rawView.turn,phase:rawView.phase,...observationComparison});}
 const trapSlots=rawView.phase==='move'?(req.active||[]).flatMap((a,j)=>a?.maybeTrapped&&!a.trapped&&knownShadowTagTrap(a,view.activeOwn[j],view.activeOpp,view.activeOwn)?[j]:[]):[];
 byPlayer[player.id].knownTrapBlocks+=trapSlots.length;
 if(!actions.length)throw Error('No legal doubles actions');
 Object.assign(view,{actions,slots,choiceError:error,formatId:DEVELOPMENT_FORMAT,sheetMode,names:{p1:a.name,p2:b.name},canForfeit:true,debug:diagnostics?traces.filter(t=>t.turn<view.turn).slice(-30):null});
 let choice;
 if(player.id===manualId){waiting++;touch();try{choice=await Promise.race([Promise.resolve().then(()=>onChoice(view)),cancelled]);}finally{waiting--;touch();}}
 else{
 const start=performance.now(),policy=view.phase==='preview'?(previewByPlayer[player.id]||requestedPolicy):requestedPolicy;
 if(!['random','greedy','tactical','attributes-v4','attributes-v5','attributes-v61','attributes','attributes-build-point','attributes-damage-legacy','attributes-speed-legacy','attributes-speed-v42','attributes-speed-v43','attributes-v44-execution','attributes-v44-beam','champteams-static','attributes-preview-legacy','attributes-own-only'].includes(policy))throw Error('Unknown doubles AI policy');
 if(['attributes','attributes-build-point','attributes-damage-legacy','attributes-speed-legacy','attributes-speed-v42','attributes-speed-v43','attributes-v44-execution','attributes-v44-beam','attributes-v61','attributes-v5','attributes-preview-legacy','attributes-own-only'].includes(policy))history=observeProgress(history,view);
 let d;
 const benchmark=benchmarkOptionsByPlayer[player.id],benchmarkEstimatorFactory=view.phase==='preview'?undefined:benchmark?.prepareEstimator?.(view),benchmarkSequenceOptimization=!!benchmark?.optimizeSequence;
 if(view.phase==='preview'&&fixedPreview[player.id]){const fixed=actions.find(x=>x.id==='team '+fixedPreview[player.id]);if(!fixed)throw Error('Invalid fixed preview for '+player.id);d={actionId:fixed.id,metrics:{calls:0,fallbacks:0,hits:0,expanded:0,retained:1},...(diagnostics?{candidates:[{actionId:fixed.id,score:0,finalScore:0}],profile}:{})};}
 else d=chooseDoubles({view,actions,sets:sets[i],r:view.phase==='preview'&&['attributes','attributes-build-point','attributes-damage-legacy','attributes-speed-legacy','attributes-speed-v42','attributes-speed-v43','attributes-v44-execution','attributes-v44-beam','attributes-own-only'].includes(policy)?previewR:r,policy,profile,diagnostics:diagnostics||!!onBenchmarkDecision&&benchmarkDecisionDiagnostics,tuning,history,priorModel:benchmark?.priorModel||priorModel,evidenceCache,buildPosterior,benchmarkEstimatorFactory,benchmarkSequenceOptimization});
 const ms=performance.now()-start;choice=d.actionId;const pstat=byPlayer[player.id],selected=actions.find(a=>a.id===choice);
 for(const [k,v] of Object.entries({decisions:1,decisionMs:ms,damageCalls:d.metrics.calls,approximateCalls:d.metrics.fallbacks,cacheHits:d.metrics.hits,expanded:d.metrics.expanded,retained:d.metrics.retained,responses:d.metrics.responses||0,evaluated:d.metrics.evaluated||0,scenarios:d.metrics.scenarios||0,noiseChanged:d.metrics.noiseChanged||0,stalled:d.metrics.stalled||0})){stats[k]+=v;pstat[k]+=v;}
 stats.decisionTimes.push(ms);pstat.decisionTimes.push(ms);
 if(selected?.slots)pstat.selection={id:choice,slots:selected.slots,species:selected.slots.map(j=>view.own[j]?.species)};
 for(const p of selected?.parts||[]){if(p.kind==='switch')pstat[view.forced?'forcedSwitches':'voluntarySwitches']++;if(p.mega)pstat.mega++;if(p.kind==='move'){const m=championsDex.moves.get(p.move);if(['protect','detect','spikyshield','kingsshield','banefulbunker','silktrap','burningbulwark'].includes(m.id))pstat.protects++;if(m.heal)pstat.recovery++;if(m.category!=='Status')pstat.attacks++;}}
 if(onBenchmarkPreview&&view.phase==='preview')onBenchmarkPreview({playerId:player.id,view,sheet:sheets[1-i]});
 if(onBenchmarkDecision&&view.phase!=='preview')onBenchmarkDecision({playerId:player.id,side,view,actions,sets:sets[i],history,profile,decision:d,selected,ms,observationMs,legalActionMs,...(observationComparison?{observationComparison}:{}),trapSlots,requestFlags:(req.active||[]).map(a=>({trapped:!!a?.trapped,maybeTrapped:!!a?.maybeTrapped}))});
 // Diagnostic-only truth, after the chooser returns. Never attach to view,
 // history, profile, estimator or any production decision input.
 if(onBenchmarkSpeedReference&&view.phase==='move'){
  const battle=battleStream.battle;
  if(!battle?.sides)throw Error('Pinned simulator does not expose benchmark Speed reference');
  const snapshot=s=>battle.sides[s].active.map(p=>p&&!p.fainted?{species:p.species.name,name:p.name,underlying:p.storedStats.spe,effective:p.getStat('spe'),actionSpeed:p.getActionSpeed(),illusion:p.illusion?{species:p.illusion.species.name,name:p.illusion.name}:null}:null);
  onBenchmarkSpeedReference({playerId:player.id,side,turn:view.turn,own:snapshot(i),opponent:snapshot(1-i)});
 }
 if(diagnostics){const trace={side,player:player.id,turn:view.turn,phase:view.phase,policy,sheetMode,ms,decision:d};traces.push(trace);if(traces.length>100)traces.shift();onUpdate?.({...trace,observation:{own:view.own,activeOwn:view.activeOwn,activeOpp:view.activeOpp,opponent:view.opponent,field:view.field,slots:view.slots}});}
 }
 if(done||revision!==rev)return;
 if(choice==='__forfeit__'&&player.id===manualId){forfeit=true;log.push('|message|'+player.name+' forfeited.');await streams.omniscient.write('>forcelose '+side);return;}
 if(!actions.some(a=>a.id===choice))throw Error('Unavailable joint choice');last=choice;await stream.write(choice);touch();
 }
 for await(const chunk of stream){if(done)break;for(const line of chunk.split('\n')){
 if(line.startsWith('|request|')){req=JSON.parse(line.slice(9));rev++;if(!error){rejected=new Set();confirmedTrapped=new Set();retries=0;last=null;}if(req&&!req.wait)schedule();}
 else if(line.startsWith('|error|')){error=line.slice(7);stats.errors++;byPlayer[player.id].errors++;if(last)rejected.add(last);for(const slot of trappedSlotsFromError(error,last,req))confirmedTrapped.add(slot);
 const failure={turn:tracker.turn,side,playerId:player.id,choice:last,error,confirmedTrapped:[...confirmedTrapped],requestFlags:(req?.active||[]).map(a=>({trapped:!!a?.trapped,maybeTrapped:!!a?.maybeTrapped})),publicOpponents:tracker.board[tracker.enemy].map(p=>p?{species:p.species,ability:p.revealedAbility}:null)};byPlayer[player.id].rejections.push(failure);onChoiceRejection?.(failure);if(!/^\[(Invalid|Unavailable) choice\]/i.test(error)||++retries>8)throw Error(error+' [side '+side+', turn '+tracker.turn+', submitted '+JSON.stringify(last)+']');rev++;if(/^\[Invalid choice\]/i.test(error))schedule();}
 else{ingest(line);if(/^\|(turn|switch|drag|move)\|/.test(line)){error=null;rejected=new Set();confirmedTrapped=new Set();retries=0;last=null;}}
 }touch();}
 });
 touch();
 try{const r=rng(seed);await streams.omniscient.write('>start '+JSON.stringify({formatid:DEVELOPMENT_FORMAT,seed:Array.from({length:4},()=>Math.floor(r()*65536))})+'\n>player p1 '+JSON.stringify({name:'p1',team:packed[0]})+'\n>player p2 '+JSON.stringify({name:'p2',team:packed[1]}));return await result;}catch(e){finish(e);throw e;}finally{done=true;clearTimeout(timer);cancel();try{await streams.omniscient.writeEnd?.();}catch{}await Promise.allSettled(jobs);}
}
