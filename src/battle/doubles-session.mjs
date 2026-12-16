import {createSpeedEvidenceCache} from '../ai/doubles-speed-evidence.mjs';
import {publicSheet,attachSheet,apparentSheets,oracleView,resolveSheetMode} from '../ai/doubles-knowledge.mjs';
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
import {manualDetails} from './doubles-scene.mjs';
import {doublesActions,trappedSlotsFromError,knownShadowTagTrap} from './doubles-requests.mjs';
import {battlerProfileFor} from '../ai/battler-profile.mjs';
import {chooseDoubles} from '../ai/doubles-agent.mjs';
import {predictionLadder} from '../ai/doubles-prediction-ladder.mjs';
import {PRIMARY_DOUBLES_POLICY,doublesPolicy,isDoublesPolicy,tracksHistory,usesPreviewRng} from '../ai/doubles-policies.mjs';
import {createBuildPosteriorTracker} from '../ai/doubles-build-posterior.mjs';
export async function doublesBattle({a,b,seed,manualId,onChoice,onUpdate,timeoutMs=30000,agents={},diagnostics=false,tuningByPlayer={},previewByPlayer={},fixedPreview={},onBenchmarkDecision,onBenchmarkPreview,onChoiceRejection,onBenchmarkSpeedReference,benchmarkObservation=false,onBenchmarkObservation,benchmarkOptionsByPlayer={},benchmarkDecisionDiagnostics=true,priorModel,sheetMode=process.env.POKEMON_TEAM_SHEET||'open'}){
 const started=performance.now(),players=[a,b],sides=['p1','p2'],packed=players.map(p=>showdownValidate(p.team,DEVELOPMENT_FORMAT)),sets=packed.map(p=>ChampionsTeams.unpack(p));
 sheetMode=resolveSheetMode(sheetMode);
 const sheets=sets.map(s=>publicSheet(s,sheetMode));
 const battleStream=new ChampionsStreams.BattleStream({},championsDex),streams=ChampionsStreams.getPlayerStreams(battleStream),log=[],traces=[],jobs=[];
 const metricKeys=['oracleMisses','reads','readMisses','readChanged','decisions','damageCalls','approximateCalls','cacheHits','expanded','retained','responses','decisionMs','errors','evaluated','scenarios','noiseChanged','stalled','instinctTurns','previewBlunders','voluntarySwitches','forcedSwitches','protects','recovery','mega','attacks'];
 const byPlayer=Object.fromEntries(players.map(p=>[p.id,{...Object.fromEntries(metricKeys.map(k=>[k,0])),decisionTimes:[],selection:null,rejections:[],knownTrapBlocks:0}]));
 const stats={byPlayer,evaluated:0,scenarios:0,noiseChanged:0,stalled:0,decisions:0,damageCalls:0,approximateCalls:0,cacheHits:0,expanded:0,retained:0,responses:0,decisionMs:0,decisionTimes:[],errors:0};
 let turn=0,done=false,timer,waiting=0,forfeit=false,resolve,reject,cancel;
 const result=new Promise((r,j)=>{resolve=r;reject=j;});result.catch(()=>{});
 const cancelled=new Promise(r=>{cancel=r;});
 function finish(error,winner){if(done)return;done=true;clearTimeout(timer);cancel();if(error)reject(error);else resolve({winner,turns:turn,log:[...log],formatId:DEVELOPMENT_FORMAT,aiVersion:'beta.2-alpha.6.5.4.3.3',sheetMode,forfeit,aiStats:{...stats},simulationMs:performance.now()-started});}
 function touch(){clearTimeout(timer);if(!done&&!waiting)timer=setTimeout(()=>finish(Error('Doubles simulation timed out')),timeoutMs);}
 const watch=fn=>jobs.push(fn().catch(e=>finish(e)));
 // Prediction oracle (benchmarks only): each side's first submitted move-phase
 // choice per turn, so an oracle opponent can be told it before choosing.
 const policyOf=p=>agents[p.id]||process.env.POKEMON_DOUBLES_AI||PRIMARY_DOUBLES_POLICY,oracleOf=p=>p.id!==manualId&&isDoublesPolicy(policyOf(p))&&!!doublesPolicy(policyOf(p)).options.predictionOracle;
 if(players.every(oracleOf))throw Error('Two prediction oracles would wait on each other');
 // Reads (Alpha.6.5.5.4): every AI side publishes its first instinct, the
 // move-phase choice it makes before any read, so a reading opponent can be
 // told it. Both instincts come before either read, so two readers never wait
 // on each other; a reader's final choice may differ from the instinct read.
 // No reads of a person's choice or of a prediction oracle, which waits on
 // this side's final choice.
 const channel=()=>{const values=[new Map(),new Map()],waiters=[new Map(),new Map()];return {
  put(i,turn,action){if(values[i].has(turn))return;values[i].set(turn,action);for(const w of waiters[i].get(turn)||[])w(action);waiters[i].delete(turn);},
  get(i,turn){return values[i].has(turn)?Promise.resolve(values[i].get(turn)):Promise.race([new Promise(r=>{const list=waiters[i].get(turn)||[];list.push(r);waiters[i].set(turn,list);}),cancelled.then(()=>null),new Promise(r=>setTimeout(()=>r(null),Math.max(1000,timeoutMs/2)).unref?.())]);}};};
 const submissions=channel(),instincts=channel(),submit=submissions.put,opponentAction=submissions.get;
 const actionParts=(actions,choice)=>{const parts=actions.find(a=>a.id===choice)?.parts;return parts?{parts:parts.map(p=>({slot:p.slot,kind:p.kind,move:p.move,targetLoc:p.targetLoc,mega:!!p.mega,species:p.species}))}:null;};
 watch(async()=>{for await(const _ of streams.omniscient){}});
 watch(async()=>{for await(const chunk of streams.spectator){for(const line of chunk.split('\n')){if(!line.startsWith('|')||/^\|(request|split|debug|showteam|t:)\|/.test(line))continue;log.push(line);if(line.startsWith('|turn|'))turn=+line.split('|')[2];if(line.startsWith('|win|')||/^\|tie\|?$/.test(line)){const winner=line.startsWith('|win|')?players[sides.indexOf(line.slice(5))]?.id:null;if(winner===undefined)throw Error('Unknown winner');finish(null,winner);return;}}touch();}if(!done)finish(Error('Battle ended without result'));});
 for(const [i,side] of sides.entries())watch(async()=>{
 const player=players[i],stream=streams[side],r=rng(hash(seed,player.id)),previewR=rng(hash(seed,player.id+'-preview')),readR=rng(hash(seed,player.id+'-reads')),instinctR=rng(hash(seed,player.id+'-instinct')),blunderR=rng(hash(seed,player.id+'-preview-blunders')),posteriorPolicy=!!(isDoublesPolicy(agents[player.id]||process.env.POKEMON_DOUBLES_AI||PRIMARY_DOUBLES_POLICY)&&doublesPolicy(agents[player.id]||process.env.POKEMON_DOUBLES_AI||PRIMARY_DOUBLES_POLICY).options.buildPosterior),tracker=new DoublesObservation(side,championsDex,{optimizeObservation:!!benchmarkOptionsByPlayer[player.id]?.optimizeObservation,captureDamageEvidence:posteriorPolicy||!!benchmarkOptionsByPlayer[player.id]?.captureDamageEvidence}),shadow=benchmarkObservation?new DoublesObservation(side,championsDex,{optimizeObservation:true,captureDamageEvidence:tracker.captureDamageEvidence}):null;
 let ingestion={referenceMs:0,optimizedMs:0,lines:0},snapshotCount=0,ingestCount=0;
 function ingest(line){if(!shadow){tracker.ingest(line);return;}const n=tracker.log.length;const run=(x,k)=>{const t=performance.now();x.ingest(line);ingestion[k]+=performance.now()-t;};if(ingestCount++%2){run(shadow,'optimizedMs');run(tracker,'referenceMs');}else{run(tracker,'referenceMs');run(shadow,'optimizedMs');}ingestion.lines+=tracker.log.length-n;}
 function snapshotPair(req){
  if(!shadow)return {rawView:tracker.snapshot(req),comparison:null};
  let rawView,optimized,referenceMs,optimizedMs;const ref=()=>{const t=performance.now();rawView=tracker.snapshot(req);referenceMs=performance.now()-t;},opt=()=>{const t=performance.now();optimized=shadow.snapshot(req);optimizedMs=performance.now()-t;};if(snapshotCount++%2){opt();ref();}else{ref();opt();}
  const {logSummary,...current}=optimized;
  if(!isDeepStrictEqual(current,rawView)||!isDeepStrictEqual(observedLastMoves(optimized),observedLastMoves(rawView))||!isDeepStrictEqual(observedCharges(optimized),observedCharges(rawView)))throw Error('Observation replay mismatch at '+side+' turn '+tracker.turn);
  const comparison={referenceMs,optimizedMs,ingestion:{...ingestion},events:rawView.battleEvents.length,logLines:rawView.log.length,referenceEventsCloned:rawView.battleEvents.length,optimizedEventsCloned:0,logSummary};ingestion={referenceMs:0,optimizedMs:0,lines:0};return {rawView,comparison};
 }
 const profile=battlerProfileFor(player,0),requestedPolicy=agents[player.id]||process.env.POKEMON_DOUBLES_AI||PRIMARY_DOUBLES_POLICY,requestedSpec=isDoublesPolicy(requestedPolicy)?doublesPolicy(requestedPolicy):null,previewSpec=isDoublesPolicy(previewByPlayer[player.id])?doublesPolicy(previewByPlayer[player.id]):null,tuning=requestedSpec?.tuning||previewSpec?.tuning?(requestedSpec?.tuning==='alpha5'?resolveDoublesTuning:resolveAlpha6Tuning)(tuningByPlayer[player.id]??(process.env.POKEMON_AI_TUNING_FILE?JSON.parse(readFileSync(process.env.POKEMON_AI_TUNING_FILE,'utf8')):process.env.POKEMON_AI_TUNING||'standard')):undefined;
 let history={};const evidenceCache=createSpeedEvidenceCache({dex:championsDex}),buildPosterior=posteriorPolicy?createBuildPosteriorTracker(benchmarkOptionsByPlayer[player.id]?.buildConditioning?{conditioning:benchmarkOptionsByPlayer[player.id].buildConditioning}:{}):undefined;
 let req,rev=0,scheduled=false,rejected=new Set(),confirmedTrapped=new Set(),last=null,error=null,retries=0;
 function schedule(){if(scheduled||done)return;scheduled=true;setImmediate(()=>{scheduled=false;void decide().catch(e=>finish(e));});}
 async function decide(){
 if(done||!req||req.wait)return;
 const observationStarted=performance.now(),revision=rev,{rawView,comparison:observationComparison}=snapshotPair(req),sheetStarted=performance.now(),policyForView=rawView.phase==='preview'?(previewByPlayer[player.id]||requestedPolicy):requestedPolicy,viewSheet=isDoublesPolicy(policyForView)?doublesPolicy(policyForView).teamSheet:true,view=!viewSheet?rawView:viewSheet==='full'?oracleView(rawView,sets[1-i],championsDex):attachSheet(rawView,sheets[1-i],championsDex),sheetMs=performance.now()-sheetStarted,observationMs=observationComparison?observationComparison.referenceMs+sheetMs:performance.now()-observationStarted,actionsStarted=performance.now(),{actions,slots}=doublesActions(req,view,rejected,confirmedTrapped),legalActionMs=performance.now()-actionsStarted;
 if(observationComparison){Object.assign(observationComparison,{sheetMs,legalActionMs});onBenchmarkObservation?.({playerId:player.id,turn:rawView.turn,phase:rawView.phase,...observationComparison});}
 const trapSlots=rawView.phase==='move'?(req.active||[]).flatMap((a,j)=>a?.maybeTrapped&&!a.trapped&&knownShadowTagTrap(a,view.activeOwn[j],view.activeOpp,view.activeOwn)?[j]:[]):[];
 byPlayer[player.id].knownTrapBlocks+=trapSlots.length;
 if(!actions.length)throw Error('No legal doubles actions');
 Object.assign(view,{actions,slots,choiceError:error,formatId:DEVELOPMENT_FORMAT,sheetMode:viewSheet==='full'?'full':sheetMode,names:{p1:a.name,p2:b.name},canForfeit:true,debug:diagnostics?traces.filter(t=>t.turn<view.turn).slice(-30):null});
 let choice;
 if(player.id===manualId){if(viewSheet===true)Object.assign(view,apparentSheets(view,sheets[1-i],championsDex));Object.assign(view,manualDetails(req,view,championsDex));waiting++;touch();try{choice=await Promise.race([Promise.resolve().then(()=>onChoice(view)),cancelled]);}finally{waiting--;touch();}}
 else{
 const policy=view.phase==='preview'?(previewByPlayer[player.id]||requestedPolicy):requestedPolicy,spec=doublesPolicy(policy);
 // The oracle waits for the opponent's choice outside its own decision time.
 let benchmarkOpponentAction=null;
 if(spec.options.predictionOracle&&view.phase==='move'&&!view.forced){waiting++;touch();try{benchmarkOpponentAction=await opponentAction(1-i,view.turn);}finally{waiting--;touch();}if(!benchmarkOpponentAction)byPlayer[player.id].oracleMisses++;if(done||revision!==rev)return;}
 const start=performance.now();
 if(tracksHistory(spec))history=observeProgress(history,view);
 let d;
 // First-instinct roll (Alpha.6.5.6.2): drawn every move turn from its own stream; a read decides again with the same roll.
 const instinctRoll=rawView.phase==='move'&&!view.forced?instinctR():null;
 const benchmark=benchmarkOptionsByPlayer[player.id],benchmarkEstimatorFactory=view.phase==='preview'?undefined:benchmark?.prepareEstimator?.(view),benchmarkSequenceOptimization=!!benchmark?.optimizeSequence,benchmarkOutcomeForecast=!!benchmark?.outcomeForecast;
 if(view.phase==='preview'&&fixedPreview[player.id]){const fixed=actions.find(x=>x.id==='team '+fixedPreview[player.id]);if(!fixed)throw Error('Invalid fixed preview for '+player.id);d={actionId:fixed.id,metrics:{calls:0,fallbacks:0,hits:0,expanded:0,retained:1},...(diagnostics?{candidates:[{actionId:fixed.id,score:0,finalScore:0}],profile}:{})};}
 else d=chooseDoubles({view,actions,sets:sets[i],r:view.phase==='preview'&&usesPreviewRng(spec)?previewR:r,policy,profile,diagnostics:diagnostics||!!onBenchmarkDecision&&benchmarkDecisionDiagnostics,tuning,history,priorModel:benchmark?.priorModel||priorModel,evidenceCache,buildPosterior,benchmarkEstimatorFactory,benchmarkSequenceOptimization,benchmarkOutcomeForecast,benchmarkOpponentAction,instinctRoll,previewBlunderR:view.phase==='preview'?blunderR:null});
 let ms=performance.now()-start;
 // Reads: publish the first instinct; with the Prediction ladder's chance,
 // decide again knowing the opponent's. The roll is drawn every move turn from
 // its own stream, and the wait is outside decision time.
 if(rawView.phase==='move'&&!view.forced){
  const instinct=actionParts(actions,d.actionId);if(instinct)instincts.put(i,rawView.turn,instinct);
  const roll=readR();
  if(spec.options.predictionReads&&players[1-i].id!==manualId&&!oracleOf(players[1-i])&&roll<predictionLadder(profile?.battling?.prediction).readChance){
   let seen=null;waiting++;touch();try{seen=await instincts.get(1-i,rawView.turn);}finally{waiting--;touch();}
   if(done||revision!==rev)return;
   if(!seen)byPlayer[player.id].readMisses++;
   else{const again=performance.now(),first=d.actionId;d=chooseDoubles({view,actions,sets:sets[i],r,policy,profile,diagnostics:diagnostics||!!onBenchmarkDecision&&benchmarkDecisionDiagnostics,tuning,history,priorModel:benchmark?.priorModel||priorModel,evidenceCache,buildPosterior,benchmarkEstimatorFactory,benchmarkSequenceOptimization,benchmarkOutcomeForecast,readAction:seen,instinctRoll});ms+=performance.now()-again;byPlayer[player.id].reads++;if(d.actionId!==first)byPlayer[player.id].readChanged++;d.read={instinct:first,opponent:seen};}
  }
 }choice=d.actionId;const pstat=byPlayer[player.id],selected=actions.find(a=>a.id===choice);
 for(const [k,v] of Object.entries({decisions:1,decisionMs:ms,damageCalls:d.metrics.calls,approximateCalls:d.metrics.fallbacks,cacheHits:d.metrics.hits,expanded:d.metrics.expanded,retained:d.metrics.retained,responses:d.metrics.responses||0,evaluated:d.metrics.evaluated||0,scenarios:d.metrics.scenarios||0,noiseChanged:d.metrics.noiseChanged||0,stalled:d.metrics.stalled||0})){stats[k]+=v;pstat[k]+=v;}
 pstat.instinctTurns+=d.metrics?.instinct||0;pstat.previewBlunders+=d.metrics?.blunder||0;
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
 if(!actions.some(a=>a.id===choice))throw Error('Unavailable joint choice');last=choice;
 if(rawView.phase==='move'&&!view.forced){const parts=actions.find(a=>a.id===choice)?.parts;if(parts)submit(i,rawView.turn,{parts:parts.map(p=>({slot:p.slot,kind:p.kind,move:p.move,targetLoc:p.targetLoc,mega:!!p.mega,species:p.species}))});}await stream.write(choice);touch();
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
