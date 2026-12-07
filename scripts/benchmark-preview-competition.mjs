import {readFileSync,writeFileSync,appendFileSync,existsSync,renameSync,truncateSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {championsDex as dex,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {BATTLING_ATTRIBUTES,PERSONALITY_ATTRIBUTES,normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview,OPPONENT_PREVIEW_REVISION} from '../src/ai/opponent-aware-preview.mjs';
import {hash,rng} from '../src/util.mjs';
import {previewBenchmarkTeams,PREVIEW_EXCLUDED_ROSTERS} from './preview-benchmark-rosters.mjs';
import {BENCHMARK_REVISION,WEIGHT_PROFILES,parseCompetitionArgs,makeBlocks,canonicalAction,compactDistribution,scoreChoice,summarizeCompetition} from './preview-competition-core.mjs';
const VERSION='0.2.0-beta.2-alpha.6.4.2.1.1',clone=x=>JSON.parse(JSON.stringify(x)),id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function profile(o,selection){
 return normalizeBattlerProfile({battling:Object.fromEntries(BATTLING_ATTRIBUTES.map(k=>[k,k==='teamSelection'?selection:o['battle-attributes']])),personality:Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k=>[k,k==='predictionTendency'?o['prediction-tendency']:o.personality]))});
}
const textFor=sets=>ChampionsTeams.export(clone(sets)).replace(/^Stat Points:/gm,'EVs:');
function validated(sets){
 const text=textFor(sets),packed=showdownValidate(text,DEVELOPMENT_FORMAT),actual=ChampionsTeams.unpack(packed);
 if(!actual||actual.length!==6)throw Error('Invalid packed roster');
 // Do not let the format importer silently drop or replace a move, item,
 // ability, species, nature or stat-point allocation.
 const sig=s=>JSON.stringify([id(s.species),id(s.item),id(s.ability),id(s.nature),s.level||50,(s.moves||[]).map(id),['hp','atk','def','spa','spd','spe'].map(k=>s.evs?.[k]||0)]);
 if(sets.some((s,i)=>sig(s)!==sig(actual[i])))throw Error('Team import changed registered set data');
 return {text,sets:actual,packed};
}
function prepareTeam(t,repair){
 const original=clone(t.sets),attempts=[];
 function attempt(sets,changes){try{return {...validated(sets),title:t.title,url:t.url,changes,originalSets:original};}catch(e){attempts.push({changes,error:String(e.message||e)});return null;}}
 let result=attempt(original,[]);if(result||!repair)return {result,attempts};
 // Two known fixture issues. Repairs are explicit opt-in and never change
 // the source JSON or silently replace arbitrary illegal moves.
 let sets=clone(original),changes=[];
 if(t.title==='UB_Slow Perish'&&id(sets[0].species)==='incineroar'&&id(sets[0].item)==='chopleberry'&&id(sets[3].item)==='chopleberry'){
  changes.push({slot:1,species:sets[0].species,field:'item',from:sets[0].item,to:'Shuca Berry',reason:'Duplicate held item; retain Kingambit Chople Berry'});
  sets[0].item='Shuca Berry';result=attempt(sets,changes);if(result)return {result,attempts};
 }
 if(t.title==='Logane Floette'){
  const i=sets.findIndex(s=>id(s.species)==='floettemega');
  if(i>=0){
   const mega=dex.species.get(sets[i].species),candidates=[mega.changesFrom,typeof mega.battleOnly==='string'?mega.battleOnly:null,'Floette-Eternal',mega.baseSpecies,'Floette'].filter(Boolean);
   for(const name of new Set(candidates)){
    const sp=dex.species.get(name);if(!sp?.exists||sp.isMega||id(sp.name)===id(sets[i].species))continue;
    const candidate=clone(sets),old=candidate[i],ability=sp.abilities?.[0];if(!ability)continue;
    candidate[i]={...old,species:sp.name,name:sp.name,ability};
    const edits=[...changes,{slot:i+1,field:'species',from:old.species,to:sp.name,reason:'Register legal pre-Mega form'}, {slot:i+1,field:'ability',from:old.ability,to:ability,reason:'Legal pre-Mega ability'}];
    // Verify that the unchanged stone actually resolves to the intended Mega.
    const item=dex.items.get(old.item),stone=item.megaStone,form=typeof stone==='string'?stone:stone?.[sp.name]||stone?.[sp.id];
    if(id(form)!==id(mega.name)&&!sp.otherFormes?.some(x=>id(x)===id(mega.name))&&id(mega.changesFrom)!==id(sp.name)&&id(mega.battleOnly)!==id(sp.name))continue;
    result=attempt(candidate,edits);if(result)return {result,attempts};
   }
  }
 }
 return {result:null,attempts};
}
function loadTeams(o){
 const raw=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8'));
 if(raw.length!==6||new Set(raw.map(t=>t.title)).size!==6)throw Error('Expected the six unique preview fixture rosters');
 const checked=previewBenchmarkTeams(raw).map(t=>({title:t.title,...prepareTeam(t,!!o['repair-fixtures'])}));
 for(const t of checked){if(t.result)console.error('Validated '+t.title+(t.result.changes.length?' (explicit repairs: '+JSON.stringify(t.result.changes)+')':''));else console.error('Invalid '+t.title+': '+JSON.stringify(t.attempts));}
 if(checked.some(t=>!t.result))throw Error('Fixture preflight failed. No battles started. Review validator errors; --repair-fixtures permits only the documented known repairs.');
 return checked.map(t=>t.result);
}
function runner(teams,o){
 const ratings={test:o['selection-test'],control:o['selection-control']},profiles={test:profile(o,ratings.test),control:profile(o,ratings.control),expert:profile(o,20)},turnProfile=profile(o,o['battle-attributes']),cache=new Map();
 const views=teams.map(t=>({sheetMode:'open',opponent:{pokemon:publicSheet(t.sets,'open').map(sheet=>({species:sheet.species,sheet}))}}));
 function rank(team,opp,group){
  const p=profiles[group],weightName=group==='expert'?'current':o['weights-'+group],key=[team,opp,p.battling.teamSelection,weightName].join(':');if(cache.has(key))return cache.get(key);
  const input={sets:teams[team].sets,view:views[opp],dex,profile:p,opponentSelection:o['opponent-selection'],matchupWeights:WEIGHT_PROFILES[weightName]};
  const distribution=compactDistribution(rankOpponentAwarePreview(input)),actions=distribution.rows.map(r=>({id:r.actionId,slots:r.slots}));
  const result={input,distribution,actions};cache.set(key,result);return result;
 }
 function pick(team,opp,group,seed){
  const start=performance.now(),r=rank(team,opp,group),playerId='R'+team;
  const chosen=chooseOpponentAwarePreview({...r.input,actions:r.actions,r:rng(hash(seed,playerId+'-preview'))});
  const previewMs=performance.now()-start,ref=rank(team,opp,'expert'),scores=scoreChoice(r.distribution,ref.distribution,chosen.actionId);
  return {team,opponent:opp,group,skill:ratings[group],weightProfile:o['weights-'+group],playerId,actionId:chosen.actionId,slots:scores.native.slots,scores,previewMs};
 }
 async function runBlock(block){
  const records=[];
  for(const game of block.games){
   const test=pick(game.test,game.control,'test',block.seed),control=pick(game.control,game.test,'control',block.seed);
   const byTeam=new Map([[test.team,test],[control.team,control]]);
   for(const [side,k] of [['p1',game.p1],['p2',game.p2]])byTeam.get(k).side=side;
   const player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].text,battlerProfile:turnProfile});
   const fixedPreview=Object.fromEntries([test,control].map(x=>[x.playerId,x.actionId.slice(5)]));
   const t=performance.now(),r=await doublesBattle({a:player(game.p1),b:player(game.p2),seed:block.seed,sheetMode:'open',agents:{[test.playerId]:'attributes',[control.playerId]:'attributes'},previewByPlayer:{[test.playerId]:'attributes',[control.playerId]:'attributes'},fixedPreview,tuningByPlayer:{[test.playerId]:'standard',[control.playerId]:'standard'},timeoutMs:60000});
   const wallMs=performance.now()-t;
   if(r.winner!==null&&![test.playerId,control.playerId].includes(r.winner))throw Error('Unexpected winner '+r.winner);
   for(const x of [test,control]){
    const p=r.aiStats.byPlayer[x.playerId],sel=p?.selection;
    if(!sel||canonicalAction(sel.slots)!==x.actionId)throw Error('Simulator selection mismatch '+game.id+' '+x.playerId);
    x.species=x.slots.map(i=>teams[x.team].sets[i].species);x.actualSelection=sel;
    const {decisionTimes,selection,...metrics}=p;x.metrics=metrics;
   }
   const {decisionTimes,byPlayer,...metrics}=r.aiStats;
   records.push({id:game.id,blockId:block.id,seed:block.seed,winner:r.winner===null?null:r.winner===test.playerId?'test':'control',winnerId:r.winner,turns:r.turns,wallMs,simulationMs:r.simulationMs,metrics,test,control});
  }
  return {...block,records};
 }
 return {runBlock};
}
function validateBlock(block,expected){
 if(block.id!==expected.id||block.a!==expected.a||block.b!==expected.b||block.seed!==expected.seed||block.records?.length!==4)throw Error('Invalid checkpoint block '+block.id);
 for(let i=0;i<4;i++){const g=block.records[i],e=expected.games[i];if(g.id!==e.id||g.blockId!==block.id||g.seed!==block.seed||g.test?.team!==e.test||g.control?.team!==e.control||g.test.side!==(e.p1===e.test?'p1':'p2')||g.control.side!==(e.p1===e.control?'p1':'p2')||![null,'test','control'].includes(g.winner)||!g.test.scores||!g.control.scores)throw Error('Invalid checkpoint game '+e.id);}
}
function checkpoint(path,header,blocks,resume){
 const complete=new Map(),expected=new Map(blocks.map(b=>[b.id,b]));
 if(!existsSync(path)){if(resume)throw Error('No checkpoint to resume: '+path);writeFileSync(path,JSON.stringify(header)+'\n',{flag:'wx'});return complete;}
 if(!resume)throw Error('Checkpoint already exists; use --resume or a new --out filename');
 let raw=readFileSync(path);
 // A crash can interrupt the last append; only newline-terminated blocks commit.
 if(raw.length&&raw[raw.length-1]!==10){const n=raw.lastIndexOf(10)+1;if(!n)throw Error('Incomplete checkpoint header');truncateSync(path,n);raw=raw.subarray(0,n);}
 const lines=raw.toString('utf8').trimEnd().split('\n'),h=JSON.parse(lines.shift());
 if(h.fingerprint!==header.fingerprint||h.revision!==header.revision)throw Error('Checkpoint settings/rosters/revision differ');
 for(const line of lines){const b=JSON.parse(line),e=expected.get(b.id);if(!e||complete.has(b.id))throw Error('Unexpected or duplicate block '+b.id);validateBlock(b,e);complete.set(b.id,b);}
 return complete;
}
async function main(){
 const o=parseCompetitionArgs(process.argv.slice(2)),teams=loadTeams(o);
 if(o['validate-only']){console.log(JSON.stringify({validated:teams.length,teams:teams.map(t=>({title:t.title,changes:t.changes,sets:t.sets}))},null,2));return;}
 const config={gamesPerMatchup:o['games-per-matchup'],test:o['selection-test'],control:o['selection-control'],battleAttributes:o['battle-attributes'],personality:o.personality,predictionTendency:o['prediction-tendency'],opponentSelection:o['opponent-selection'],seed:o.seed,weightProfiles:{test:o['weights-test'],control:o['weights-control'],expertReference:'current'},matchupWeights:{test:WEIGHT_PROFILES[o['weights-test']],control:WEIGHT_PROFILES[o['weights-control']],expertReference:WEIGHT_PROFILES.current},excludedRosters:PREVIEW_EXCLUDED_ROSTERS,repairFixtures:!!o['repair-fixtures'],sheetMode:'open',policy:'attributes',tuning:'standard',previewRevision:OPPONENT_PREVIEW_REVISION,version:VERSION};
 const blocks=makeBlocks(teams.length,config.gamesPerMatchup,config.seed,hash),path=o.out+'.checkpoint.jsonl',header={revision:BENCHMARK_REVISION,fingerprint:sha([BENCHMARK_REVISION,config,teams.map(t=>[t.title,t.packed,t.changes])]),config};
 if(existsSync(o.out)&&!o.resume)throw Error('Report already exists; choose another --out or use --resume');
 const complete=checkpoint(path,header,blocks,!!o.resume),pending=blocks.filter(b=>!complete.has(b.id)),resumedBlocks=complete.size,start=performance.now(),errors=[];
 let next=0,stopped=false;
 function save(result,expected){validateBlock(result,expected);appendFileSync(path,JSON.stringify(result)+'\n');complete.set(result.id,result);console.error('Completed '+complete.size+'/'+blocks.length+' seed blocks ('+complete.size*4+'/'+blocks.length*4+' battles)');}
 async function loop(run){
  while(!stopped&&next<pending.length){const b=pending[next++];try{save(await run(b),b);}catch(e){errors.push({block:b.id,seed:b.seed,error:String(e.stack||e)});stopped=true;}}
 }
 if(o.workers===1){const local=runner(teams,o);await loop(b=>local.runBlock(b));}
 else {
  const workers=Array.from({length:Math.min(o.workers,pending.length)},()=>new Worker(new URL(import.meta.url),{workerData:{teams,o}}));
  await Promise.all(workers.map(async w=>{
   let fatal=null;const onError=e=>{fatal=e;};w.on('error',onError);
   const run=b=>new Promise((resolve,reject)=>{
    if(fatal){reject(fatal);return;}
    const cleanup=()=>{w.off('message',message);w.off('error',error);w.off('exit',exit);};
    const message=m=>{cleanup();m.error?reject(Error(m.error)):resolve(m.result);};
    const error=e=>{cleanup();reject(e);},exit=code=>{cleanup();reject(Error('Worker exited '+code));};
    w.once('message',message);w.once('error',error);w.once('exit',exit);w.postMessage(b);
   });
   try{await loop(run);}finally{await w.terminate();}
  }));
 }
 const elapsedMs=performance.now()-start,ordered=blocks.filter(b=>complete.has(b.id)).map(b=>complete.get(b.id)),summary=summarizeCompetition(ordered,teams,rng(hash(o.seed,'inference')));
 const report={revision:BENCHMARK_REVISION,version:VERSION,format:DEVELOPMENT_FORMAT,config,profiles:{testPreview:profile(o,config.test),controlPreview:profile(o,config.control),expertReference:profile(o,20),sharedBattle:profile(o,config.battleAttributes)},node:process.version,cpu:cpus()[0]?.model,workers:o.workers,elapsedMs,resumedBlocks,completedBlocks:ordered.length,plannedBlocks:blocks.length,completed:ordered.length*4,plannedBattles:blocks.length*4,failures:errors.length,errors,complete:ordered.length===blocks.length&&!errors.length,checkpoint:path,fingerprint:header.fingerprint,notes:['Preview skill isolated by invoking the current selector with public sheets and normal roster-ID preview RNG, then passing its chosen legal action to the unchanged battle session as fixedPreview. Both battle profiles are identical.','Native scores use the assigned profile. Common expert scores always use Team Selection 20 and current production weights for comparability; reference scores never affect sampling.','Timing includes benchmark preview/ranking work separately; battle latency includes fixed-preview session overhead, not normal runtime preview evaluation.','Point rates treat draws as half; raw win rates exclude draw points but include draws in denominator. Incomplete reports are descriptive only.','Conditional selection outcomes and within-stratum calibration correlations are descriptive, not causal.'],teams:teams.map(({packed,text,...t})=>t),...summary,records:ordered.flatMap(b=>b.records)};
 if(!report.complete)report.paired=null;
 writeFileSync(o.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(o.out+'.tmp',o.out);
 console.log(JSON.stringify({out:o.out,complete:report.complete,completed:report.completed,planned:report.plannedBattles,overall:report.overall,paired:report.paired,failures:errors,elapsedMs},null,2));if(!report.complete)process.exitCode=1;
}
if(isMainThread)await main();
else {const local=runner(workerData.teams,workerData.o);parentPort.on('message',async b=>{try{parentPort.postMessage({result:await local.runBlock(b)});}catch(e){parentPort.postMessage({error:String(e.stack||e)});}});}
