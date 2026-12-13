import {readFileSync,writeFileSync,appendFileSync,existsSync,renameSync,truncateSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {championsDex as dex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {hitOutcome} from '../src/ai/doubles-alpha62-sequence.mjs';
import {alpha5Config,resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {dcLadder} from '../src/ai/doubles-dc-ladder.mjs';
import {battleKnowledgeRating} from '../src/ai/battler-profile.mjs';
import {doublesPolicy} from '../src/ai/doubles-policies.mjs';
import {publicSheet,attachSheet,speedEstimate} from '../src/ai/doubles-knowledge.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview,OPPONENT_PREVIEW_REVISION} from '../src/ai/opponent-aware-preview.mjs';
import {hash,rng} from '../src/util.mjs';
import {canonicalAction,mean} from './preview-competition-core.mjs';
import {ATTRIBUTE_BENCHMARK_REVISION,parseAttributeArgs,attributeProfile,experiments,baseSchedule,experimentSchedule,perishSelection,id,compactDecision,observeChoice,observedActions,decisionSummary,summarizeAttributes,seedRounds,roundOrder,stoppingCheck} from './attribute-benchmark-core.mjs';
const VERSION='0.2.0-beta.2-alpha.6.5.3.4.2',clone=x=>structuredClone(x),sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),neutral=attributeProfile(),tuning=resolveAlpha6Tuning();
function loadTeams(){
 const raw=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8'));
 if(raw.length!==6||new Set(raw.map(t=>t.title)).size!==6||!raw.some(t=>t.title==='UB_Slow Perish'))throw Error('Expected all six unique fixtures, including Perish');
 const sig=s=>JSON.stringify([id(s.species),id(s.item),id(s.ability),id(s.nature),s.level||50,(s.moves||[]).map(id),['hp','atk','def','spa','spd','spe'].map(k=>s.evs?.[k]||0)]);
 return raw.map(t=>{const text=ChampionsTeams.export(clone(t.sets)).replace(/^Stat Points:/gm,'EVs:'),packed=showdownValidate(text,DEVELOPMENT_FORMAT),sets=ChampionsTeams.unpack(packed);
 if(!sets||sets.length!==6||t.sets.some((s,i)=>sig(s)!==sig(sets[i])))throw Error('Fixture import changed registered data: '+t.title);console.error('Validated '+t.title);return {...t,text,packed,sets};});
}
function makeBank(teams,o){
 // Neutral open-sheet selector is fixed even when evaluating closed/full battle sheets.
 const views=teams.map(t=>({sheetMode:'open',opponent:{pokemon:publicSheet(t.sets,'open').map(sheet=>({species:sheet.species,sheet}))}})),cache=new Map();
 function pick(k,opp,b){const forced=perishSelection(teams[k],b);if(forced)return forced;const key=k+':'+opp;let r=cache.get(key);if(!r){const input={sets:teams[k].sets,view:views[opp],dex,profile:neutral,opponentSelection:10},rank=rankOpponentAwarePreview(input);if(rank.mode!=='fast'||rank.rows.length!==90)throw Error('Invalid bank ranking');r={input,actions:rank.rows.map(x=>({id:x.actionId,slots:x.slots}))};cache.set(key,r);}
 return {source:'neutral',actionId:chooseOpponentAwarePreview({...r.input,actions:r.actions,r:rng(hash(b.seed,'R'+k+'-preview'))}).actionId};}
 return baseSchedule(o).map(b=>({...b,picks:{[b.a]:pick(b.a,b.b,b),[b.b]:pick(b.b,b.a,b)}}));
}
function frozenEye(ctx,o,block,game,enemySets){
 const {view,actions,sets,history}=ctx,seed=hash(block.seed,game.id,ctx.playerId,view.turn,'frozen'),input={view:clone(view),actions:clone(actions),sets:clone(sets),history:clone(history),policy:'attributes',diagnostics:true};
 const ref=chooseDoubles({...input,r:rng(seed),profile:neutral,tuning:{...tuning,noviceNoise:0,eliteNoise:0},benchmarkExhaustive:true,benchmarkCaptureDamage:true}),reference=new Map((ref.candidates||[]).map(c=>[c.actionId,c.score])),best=Math.max(...reference.values());
 const ratings=[...new Set([...o.ratings,o.control])].sort((a,b)=>a-b),damageSamples=ref.damageSamples||[];
 // Offline reference only: disclosed registered SP/nature, never passed into a chooser.
 // Compare equal-priority static speed order; this is not a turn execution prediction.
 const full=attachSheet(view,publicSheet(enemySets,'full'),dex),room=!!(view.field.conditions['Trick Room']||view.field.conditions.TrickRoom),order=(a,b)=>a===b?.5:(a>b)!==room?1:0;
 function speedDiagnostic(d,profile){const pairs=[],config=alpha5Config(profile,tuning),center=.4+.2*config.speed,weights=o.sheet==='full'?[0,1,0]:[(1-center)/2,center,(1-center)/2];
 for(let i=0;i<2;i++)for(let j=0;j<2;j++){const a=view.activeOwn[i],q=full.activeOpp[j],est=d.speedEstimates?.[1]?.[j];if(!a||a.fainted||!q||q.fainted||!q.sheet?.sp||!est)continue;
 const own=speedEstimate(dex,a,0,sets,0,view.field,view.ownSideConditions),actual=speedEstimate(dex,q,1,sets,0,view.field,view.opponent.sideConditions),comparison=d.actionSpeed?.comparisons?.find(c=>c.ownSlot===i&&c.opponentSlot===j),rating=d.actionSpeed?.config.rating;let p;if(d.actionSpeed){if(rating<3)p=.5;else if(rating<5){const x=dex.species.get(a.species).baseStats.spe,y=dex.species.get(view.activeOpp[j].species).baseStats.spe;p=x===y?.5:x>y?.75:.25;}else if(comparison&&!comparison.unresolved.length&&Number.isFinite(comparison.firstProbability))p=comparison.firstProbability;else continue;}else p=est.reduce((n,v,k)=>n+weights[k]*order(own,v),0);const truth=order(own,actual);pairs.push({own:a.species,opponent:q.species,ownSpeed:own,hypotheses:est,exactSpreadSpeed:actual,p,truth});}
 return pairs.length?{pairs,brier:mean(pairs.map(x=>(x.p-x.truth)**2))}:null;}
 const cases=o.attributes.map(attribute=>({attribute,ratings:ratings.map(rating=>{const profile=attributeProfile(o.group,attribute,rating),d=chooseDoubles({...input,r:rng(seed),profile,tuning}),c=compactDecision(d),width=doublesPolicy('attributes').options.damageLadder?dcLadder(profile.battling?.damageCalculation,{bk:battleKnowledgeRating(profile.battling)}).width:alpha5Config(profile,tuning).damageWidth;
 // The primary policy perceives damage with its DC ladder width (Alpha.6.5.4.4; interim widths in 6.5.4.6.3).
 const errors=damageSamples.map(s=>{const a=hitOutcome(s.damage,s.remaining,1,width),b=hitOutcome(s.damage,s.remaining,1);return {damage:Math.abs(a.damage-b.damage),ko:Math.abs(a.ko-b.ko)};});
 return {rating,...c,staticSpeed:speedDiagnostic(d,profile),referenceRegret:reference.has(c.actionId)?best-reference.get(c.actionId):null,deterministicRegret:reference.has(c.deterministicBest)?best-reference.get(c.deterministicBest):null,damageError:errors.length?{samples:errors.length,meanAbsoluteDamage:mean(errors.map(e=>e.damage)),meanAbsoluteKO:mean(errors.map(e=>e.ko))}:null};})}));
 const summarize=p=>p?{species:p.species,hp:p.hp,status:p.status,boosts:p.boosts,item:p.item||p.revealedItem,ability:p.ability||p.revealedAbility}:null;
 return {gameId:game.id,player:ctx.playerId,side:ctx.side,turn:view.turn,phase:view.phase,seed,observation:{activeOwn:view.activeOwn.map(summarize),activeOpp:view.activeOpp.map(summarize),own:view.own,opponent:view.opponent,field:view.field,ownSideConditions:view.ownSideConditions},legalActions:actions.map(a=>({id:a.id,label:a.label})),reference:{actionId:ref.actionId,bestScore:Number.isFinite(best)?best:null,evaluated:reference.size,top:ref.candidates?.slice(0,6)},damageSamples,cases};
}
function runner(teams,o){return async block=>{
 const records=[],eyes=[];
 for(const [gi,g] of block.games.entries()){
  const profile=attributeProfile(o.group,block.experiment.attribute,block.experiment.rating),player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].text,battlerProfile:k===g.test?profile:neutral}),fixedPreview=Object.fromEntries(Object.entries(block.picks).map(([k,v])=>['R'+k,v.actionId.slice(5)])),observations={['R'+g.test]:[],['R'+g.control]:[]};let frozen=false;
  const onBenchmarkDecision=ctx=>{const selected=ctx.selected?{...ctx.selected,parts:ctx.selected.parts?.map(p=>p.kind==='move'?{...p,category:dex.moves.get(p.move).category,spread:['allAdjacent','all'].includes(dex.moves.get(p.move).target)}:p)}:null;
   observations[ctx.playerId].push(observeChoice({...ctx,selected}));
   // Predetermined neutral-state sampling, independent of outcomes or rating effects.
   if(!frozen&&block.experiment.id==='neutral'&&gi===0&&block.index<o['frozen-per-pair']&&ctx.playerId==='R'+(block.index%2?block.b:block.a)&&ctx.view.phase==='move'&&ctx.view.turn>=1+block.index%3&&ctx.actions.some(a=>a.parts)){eyes.push(frozenEye(ctx,o,block,g,teams[ctx.playerId==='R'+g.test?g.control:g.test].sets));frozen=true;}
  };
  const start=performance.now(),r=await doublesBattle({a:player(g.p1),b:player(g.p2),seed:block.seed,sheetMode:o.sheet,agents:{['R'+g.test]:'attributes',['R'+g.control]:'attributes'},tuningByPlayer:{['R'+g.test]:'standard',['R'+g.control]:'standard'},fixedPreview,onBenchmarkDecision,timeoutMs:60000}),wallMs=performance.now()-start,truth=observedActions(r.log);
  if(r.winner!==null&&![g.test,g.control].map(k=>'R'+k).includes(r.winner))throw Error('Unexpected winner');
  const side=k=>{const playerId='R'+k,side=g.p1===k?'p1':'p2',metrics=r.aiStats.byPlayer[playerId],pick=block.picks[k];if(!metrics.selection||canonicalAction(metrics.selection.slots)!==pick.actionId)throw Error('Fixed selection mismatch '+g.id);
   return {team:k,playerId,side,selection:metrics.selection,selectionSource:pick.source,metrics,behavior:decisionSummary(observations[playerId],truth,side==='p1'?'p2':'p1',side)};};
  records.push({id:g.id,blockId:block.id,baseId:block.baseId,seed:block.seed,winner:r.winner===null?null:r.winner==='R'+g.test?'test':'control',winnerId:r.winner,turns:r.turns,wallMs,simulationMs:r.simulationMs,test:side(g.test),control:side(g.control)});
 }
 return {...block,records,eyes};
};}
function validateBlock(b,e){
 if(b.id!==e.id||b.baseId!==e.baseId||b.seed!==e.seed||JSON.stringify(b.experiment)!==JSON.stringify(e.experiment)||b.records?.length!==4||!Array.isArray(b.eyes))throw Error('Invalid block '+e.id);
 for(let i=0;i<4;i++){const g=b.records[i],x=e.games[i];if(g.id!==x.id||g.seed!==e.seed||g.test.team!==x.test||g.control.team!==x.control||g.test.side!==(x.p1===x.test?'p1':'p2')||g.control.side!==(x.p1===x.control?'p1':'p2')||![null,'test','control'].includes(g.winner)||g.winnerId!==(g.winner===null?null:'R'+(g.winner==='test'?x.test:x.control))||canonicalAction(g.test.selection.slots)!==e.picks[x.test].actionId||canonicalAction(g.control.selection.slots)!==e.picks[x.control].actionId)throw Error('Invalid game '+x.id);}
}
function checkpoint(path,header,blocks,resume){
 const done=new Map(),expected=new Map(blocks.map(b=>[b.id,b]));
 if(!existsSync(path)){if(resume)throw Error('No checkpoint to resume');writeFileSync(path,JSON.stringify(header)+'\n',{flag:'wx'});return done;}
 if(!resume)throw Error('Checkpoint exists; use --resume or another --out');
 let raw=readFileSync(path);if(raw.length&&raw.at(-1)!==10){const n=raw.lastIndexOf(10)+1;if(!n)throw Error('Incomplete checkpoint header');truncateSync(path,n);raw=raw.subarray(0,n);}
 const lines=raw.toString('utf8').trimEnd().split('\n'),h=JSON.parse(lines.shift());if(h.fingerprint!==header.fingerprint||h.revision!==header.revision)throw Error('Checkpoint settings, selection bank or revision differ');
 for(const l of lines){const b=JSON.parse(l),e=expected.get(b.id);if(!e||done.has(b.id))throw Error('Duplicate or unexpected block');validateBlock(b,e);done.set(b.id,b);}return done;
}
async function main(){
 const o=parseAttributeArgs(process.argv.slice(2)),teams=loadTeams(),bank=makeBank(teams,o),blocks=experimentSchedule(o,bank),{workers,out,resume,'validate-only':validateOnly,'stop-ci':stopCI,...config}=o;
 if(validateOnly){console.log(JSON.stringify({teams:teams.map(t=>t.title),experiments:experiments(o),blocks:blocks.length,battles:blocks.length*4,bank:bank.map(({id,picks})=>({id,picks}))},null,2));return;}
 const header={revision:ATTRIBUTE_BENCHMARK_REVISION,fingerprint:sha([VERSION,ATTRIBUTE_BENCHMARK_REVISION,OPPONENT_PREVIEW_REVISION,config,teams.map(t=>t.packed),bank]),config},path=out+'.checkpoint.jsonl';
 if(existsSync(out)&&!resume)throw Error('Report exists; use --resume or another --out');
 const done=checkpoint(path,header,blocks,!!resume),resumedBlocks=done.size,start=performance.now(),errors=[];let next=0,stopped=false;
 // --stop-ci plays a seed round at a time and may stop after any whole round (attribute-benchmark-core.mjs).
 const rounds=seedRounds(blocks),pending=(stopCI?roundOrder(blocks):blocks).filter(b=>!done.has(b.id));let checkedRounds=0,stopAfter=null,lastCheck=null;
 function checkStop(){
  if(!stopCI||stopAfter!==null)return;
  while(checkedRounds<rounds.length){
   const round=rounds[checkedRounds];if(!blocks.every(b=>b.index!==round||done.has(b.id)))return;checkedRounds++;
   if(checkedRounds<2)continue;
   lastCheck={seeds:checkedRounds,...stoppingCheck(blocks.filter(b=>b.index<=round).map(b=>done.get(b.id)),o,stopCI)};
   console.error('Seed round '+checkedRounds+'/'+rounds.length+': widest 95% half-width '+Math.max(...Object.values(lastCheck.halfWidths).map(w=>w??Infinity)).toFixed(3)+' (target '+stopCI+')');
   if(lastCheck.stop&&checkedRounds<rounds.length){stopAfter=checkedRounds;stopped=true;return;}
  }
 }
 checkStop();
 async function loop(run){while(!stopped&&next<pending.length){const b=pending[next++];try{const result=await run(b);validateBlock(result,b);appendFileSync(path,JSON.stringify(result)+'\n');done.set(b.id,result);if(done.size%10===0||done.size===blocks.length)console.error('Completed '+done.size+'/'+blocks.length+' blocks ('+done.size*4+' battles)');checkStop();}catch(e){errors.push({block:b.id,error:String(e.stack||e)});stopped=true;}}}
 if(workers===1)await loop(runner(teams,o));else await Promise.all(Array.from({length:Math.min(workers,pending.length)},async()=>{const w=new Worker(new URL(import.meta.url),{workerData:{teams,o}});let fatal=null;w.on('error',e=>{fatal=e;});try{await loop(b=>new Promise((resolve,reject)=>{if(fatal){reject(fatal);return;}const cleanup=()=>{w.off('message',msg);w.off('error',err);w.off('exit',exit);},msg=m=>{cleanup();m.error?reject(Error(m.error)):resolve(m.result);},err=e=>{cleanup();reject(e);},exit=code=>{cleanup();reject(Error('Worker exited '+code));};w.once('message',msg);w.once('error',err);w.once('exit',exit);w.postMessage(b);}));}finally{await w.terminate();}}));
 // A run stopped early reports the whole seed rounds it played, as if it had been planned with that many seeds per pair.
 const used=stopAfter===null?blocks:blocks.filter(b=>b.index<=rounds[stopAfter-1]),effective=stopAfter===null?o:{...o,'seeds-per-pair':stopAfter};
 const ordered=used.filter(b=>done.has(b.id)).map(b=>done.get(b.id)),summary=summarizeAttributes(ordered,effective,teams),complete=ordered.length===used.length&&!errors.length;
 const stopping=stopCI?{rule:'95% half-width of every rated cell at most the target, checked after each whole seed round',target:stopCI,seedsPlanned:rounds.length,seedsPlayed:stopAfter??checkedRounds,stoppedEarly:stopAfter!==null,gamesPlanned:blocks.length*4,lastCheck}:null;
 const report={revision:ATTRIBUTE_BENCHMARK_REVISION,version:VERSION,format:DEVELOPMENT_FORMAT,config,neutralProfile:neutral,profiles:experiments(o).map(e=>({...e,profile:attributeProfile(o.group,e.attribute,e.rating)})),node:process.version,cpu:cpus()[0]?.model,workers,elapsedMs:performance.now()-start,resumedBlocks,planned:used.length*4,completed:ordered.length*4,complete,...(stopping?{stopping}:{}),errors,checkpoint:path,fingerprint:header.fingerprint,teams:teams.map(({packed,text,...t})=>t),selectionBank:bank,notes:['All ratings share fixed selections and seed blocks; the neutral integrity cell is reused at the reference rating. Perish index mod 4: 0 trap, 1 offense, otherwise neutral.','Prediction recall and probability mass are move-identity/voluntary-switch proxies; non-executing slots are censored, target accuracy and unseen intended actions are not recoverable. Last observed request per turn/phase is used; retries and multiple forced replacements can affect counts.','Frozen cases are sampled from neutral play at predetermined turns, with unchanged public observations, stable diagnostic RNG and a neutral exhaustive zero-noise evaluator reference. Regret is heuristic, not ground truth. Damage error is relative to the full calculator distribution, not realized damage.','Static speed Brier compares inferred equal-priority order probabilities to the disclosed-spread model offline; it is not actual turn-order accuracy. Observed pre-move switch-in HP losses include residual damage until next turn/switch and use spectator HP precision. Scored features are evaluator expectations; executed moves are separate log counts. Frozen diagnostic work is included in battle wall time but excluded from original decision latency.','Seed-block intervals and sign flips are exploratory, unadjusted for multiple comparisons. Incomplete cells are descriptive.'],...summary,frozenStates:ordered.flatMap(b=>b.eyes),records:ordered.flatMap(b=>b.records)};
 if(!complete){for(const c of report.cells)c.paired=null;for(const c of report.curves){c.endpointDifference=null;for(const r of c.curve)r.confidence95=null;}}
 writeFileSync(out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(out+'.tmp',out);console.log(JSON.stringify({out,completed:report.completed,planned:report.planned,complete,...(stopping?{stopping}:{}),integrity:report.integrity,curves:report.curves,frozenStates:report.frozenStates.length,errors},null,2));
 if(!complete||report.integrity.imbalanced.length||report.integrity.mirrorMismatches.length)process.exitCode=1;
}
if(isMainThread)await main();else{const run=runner(workerData.teams,workerData.o);parentPort.on('message',async b=>{try{parentPort.postMessage({result:await run(b)});}catch(e){parentPort.postMessage({error:String(e.stack||e)});}});}
