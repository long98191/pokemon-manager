// Paired held-out real-battle comparison with frozen public-state eye tests.
import {writeFileSync,renameSync} from 'node:fs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview} from '../src/ai/opponent-aware-preview.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {createSpeedPriorModel,excludeEvaluationTeams} from '../src/ai/doubles-speed-priors.mjs';
import {audit,databaseFor} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {hash,rng} from '../src/util.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
const opts={teams:3,seeds:1,seed:2027,sampleSeed:2029,test:12,control:12,controlPolicy:'attributes-speed-legacy',eyes:6,midEyes:6,lateEyes:6,out:'alpha65343-actions.json'};
const names={'teams-per-side':'teams','seeds':'seeds','seed':'seed','sample-seed':'sampleSeed','test-bk':'test','control-bk':'control','control-policy':'controlPolicy','eyes':'eyes','mid-eyes':'midEyes','late-eyes':'lateEyes','out':'out'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
for(const k of ['teams','seeds','seed','sampleSeed','test','control','eyes','midEyes','lateEyes'])if(!Number.isInteger(opts[k])||opts[k]<(['seed','sampleSeed','eyes','midEyes','lateEyes'].includes(k)?0:1))throw Error('Invalid '+k);
if(opts.test>20||opts.control>20||!['attributes','attributes-speed-legacy','attributes-speed-v42'].includes(opts.controlPolicy))throw Error('Invalid policy or BK rating');
const neutral=attributeProfile(),profile=k=>({...neutral,battling:{...neutral.battling,battleKnowledge:k}}),tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
const eligible=[],excluded=[];
for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('battle-only form');eligible.push(prepareSpeedBenchmarkTeam(t));}catch(e){excluded.push({title:t.title,reason:String(e.message||e)});}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),db=databaseFor(split.teams),priorModel=createSpeedPriorModel({dex,database:db});
const blocks=crossSpeedBlocks(opts.teams,opts.seeds,opts.seed),records=[],eyes=[],failures=[],start=performance.now();
const picks=new Map();
function selection(k,opp,seed){const key=k+':'+opp;let x=picks.get(key);if(!x){const input={sets:teams[k].sets,view:{sheetMode:'open',opponent:{pokemon:publicSheet(teams[opp].sets).map(sheet=>({species:sheet.species,sheet}))}},dex,profile:neutral,opponentSelection:10},rank=rankOpponentAwarePreview(input);x={input,actions:rank.rows.map(r=>({id:r.actionId,slots:r.slots}))};picks.set(key,x);}
 return chooseOpponentAwarePreview({...x.input,actions:x.actions,r:rng(hash(seed,'R'+k+'-preview'))}).actionId.slice(5);}
const stats=x=>{const s=[...x].sort((a,b)=>a-b);return s.length?{n:s.length,mean:s.reduce((a,b)=>a+b,0)/s.length,p95:s[Math.ceil(s.length*.95)-1],max:s.at(-1)}:null;};
function eye(ctx,block){
 const input={view:ctx.view,actions:ctx.actions,sets:ctx.sets,history:ctx.history,priorModel,diagnostics:true,tuning},seed=hash(block.seed,ctx.playerId,ctx.view.turn,'eye');
 const evaluate=(rating,policy,exhaustive=false)=>{const t=performance.now(),d=chooseDoubles({...input,r:rng(seed),profile:profile(rating),policy,benchmarkExhaustive:exhaustive});return {rating,policy,ms:performance.now()-t,actionId:d.actionId,deterministicBest:d.deterministicBest,metrics:d.metrics,actionSpeed:d.actionSpeed,beamActionIds:d.beamActionIds,top:d.candidates?.slice(0,5)};};
 return {block:block.id,turn:ctx.view.turn,player:ctx.playerId,view:{own:ctx.view.activeOwn,opponent:ctx.view.activeOpp,field:ctx.view.field,ownSideConditions:ctx.view.ownSideConditions,opponentSideConditions:ctx.view.opponent.sideConditions},legacy:evaluate(opts.test,'attributes-speed-legacy'),v42:evaluate(20,'attributes-speed-v42'),v42Exhaustive:evaluate(20,'attributes-speed-v42',true),ratings:[1,3,5,8,10,11,13,15,16,20].map(k=>evaluate(k,'attributes')),exhaustive:evaluate(20,'attributes',true)};
}
function save(){
 const points=records.map(r=>r.winner===null?.5:r.winner===r.testId?1:0),testMs=records.flatMap(r=>r.testMs),controlMs=records.flatMap(r=>r.controlMs),blockMeans=blocks.map(b=>{const rs=records.filter(r=>r.block===b.id);return rs.length===4?rs.reduce((n,r)=>n+(r.winner===null?.5:r.winner===r.testId?1:0),0)/4:null;}).filter(x=>x!==null);
 const comparisons=records.flatMap(r=>r.compression.flatMap(x=>x.comparisons)).filter(c=>!c.unresolved?.length&&Number.isFinite(c.cognition)&&Number.isFinite(c.compressed)),errors=comparisons.map(c=>Math.abs(c.cognition-c.compressed)),uncertain=comparisons.filter(c=>c.cognition>1e-9&&c.cognition<1-1e-9).map(c=>Math.abs(c.cognition-c.compressed)),regrets=eyes.map(e=>({block:e.block,turn:e.turn,phase:e.phase,regret:e.exhaustive.top[0].score-e.ratings.at(-1).top[0].score,v42Regret:e.v42Exhaustive.top[0].score-e.v42.top[0].score}));
 const supported=records.flatMap(r=>r.truth),matched=supported.filter(c=>Number.isFinite(c.compressed)),cognitionMAE=stats(matched.map(c=>Math.abs(c.cognition-c.actual))),compressedMAE=stats(matched.map(c=>Math.abs(c.compressed-c.actual)));
 const report={calibration:{truth:{supported:supported.length,matched:matched.length,cognitionMAE,compressedMAE},compression:stats(errors),uncertainCompression:stats(uncertain),deterministicDistortions:comparisons.filter(c=>(c.cognition<1e-9||c.cognition>1-1e-9)&&Math.abs(c.cognition-c.compressed)>1e-9).length,beamRegret:stats(regrets.map(r=>r.regret)),v42BeamRegret:stats(regrets.map(r=>r.v42Regret)),regrets},version:'alpha.6.5.3.4.3',opts,planned:blocks.length*4,completed:records.length,elapsedMs:performance.now()-start,teams:teams.map(t=>({title:t.title,source:t.source})),excluded,training:{teams:db.teamCount,sets:db.setCount,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets},summary:{wins:points.filter(x=>x===1).length,draws:points.filter(x=>x===.5).length,losses:points.filter(x=>x===0).length,pointRate:points.length?points.reduce((a,b)=>a+b,0)/points.length:null,testMs:stats(testMs),controlMs:stats(controlMs),completeBlocks:blockMeans.length,blockMeans},failures,records,eyes,notes:['Four games per seed block swap policy assignment and physical side; fixed preview and neutral other ratings.','Training excludes all sampled public builds and near-clone teams. Ladder population data is shared.','Frozen eyes disable noise and compare bounded and exhaustive action beams; exhaustive is not a perfect game-theoretic oracle.']};
 writeFileSync(opts.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(opts.out+'.tmp',opts.out);return report;
}
for(const block of blocks){
 const fixedPreview={['R'+block.a]:selection(block.a,block.b,block.seed),['R'+block.b]:selection(block.b,block.a,block.seed)};
 const captured=new Set();
 for(const testTeam of [block.a,block.b])for(const swap of [false,true]){
  const controlTeam=testTeam===block.a?block.b:block.a,testId='R'+testTeam,controlId='R'+controlTeam,player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile(k===testTeam?opts.test:opts.control)});
  try{
   const testMs=[],controlMs=[],fallbacks={},construction=[],hypothesisTimes=[],rejections=[],compression=[],truth=[];let pending=null;
   const result=await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',fixedPreview,priorModel,agents:{[testId]:'attributes',[controlId]:opts.controlPolicy},timeoutMs:60000,onChoiceRejection:e=>rejections.push(e),onBenchmarkDecision:ctx=>{
    if(ctx.view.phase!=='move')return;(ctx.playerId===testId?testMs:controlMs).push(ctx.ms);
    const d=ctx.decision.actionSpeed;if(d){construction.push(d.constructionMs);if(Number.isFinite(d.hypothesisMs))hypothesisTimes.push(d.hypothesisMs);for(const k of d.fallbacks)fallbacks[k]=(fallbacks[k]||0)+1;if(d.contradictions.length||d.applicationErrors.length)throw Error('Historical Speed inconsistency');if(ctx.view.activeOpp.some(p=>p&&(p.stats!==undefined||p.sheet?.sp!==undefined)))throw Error('Private opponent stats exposed');}
    if(ctx.playerId===testId){pending={turn:ctx.view.turn,comparisons:d?.comparisons||[],compressed:d?.compression?.comparisons||[],own:ctx.view.activeOwn,opponent:ctx.view.activeOpp};if(d?.compression)compression.push({turn:ctx.view.turn,...d.compression});const phase=ctx.view.turn===1?'early':ctx.view.turn>=6?'late':ctx.view.turn>=3?'mid':null,limit=phase==='early'?opts.eyes:phase==='mid'?opts.midEyes:opts.lateEyes;if(phase&&!captured.has(phase)&&eyes.filter(e=>e.phase===phase).length<limit){captured.add(phase);eyes.push({...eye(ctx,block),phase});}}
   },onBenchmarkSpeedReference:ref=>{if(ref.playerId!==testId||pending?.turn!==ref.turn)return;for(const c of pending.comparisons){const a=ref.own[c.ownSlot],b=ref.opponent[c.opponentSlot];const oa=pending.own[c.ownSlot],ob=pending.opponent[c.opponentSlot];if(!a||!b||!oa||!ob||a.illusion||b.illusion||a.species!==oa.species||b.species!==ob.species||a.name!==oa.name||b.name!==ob.name||c.unresolved?.length||!Number.isFinite(c.firstProbability)||!Number.isFinite(a.actionSpeed)||!Number.isFinite(b.actionSpeed))continue;const actual=a.actionSpeed===b.actionSpeed?.5:Number(a.actionSpeed>b.actionSpeed),q=pending.compressed.find(x=>x.ownSlot===c.ownSlot&&x.opponentSlot===c.opponentSlot);truth.push({turn:ref.turn,ownSlot:c.ownSlot,opponentSlot:c.opponentSlot,actual,cognition:c.firstProbability,compressed:q?.compressed});}pending=null;}});
   records.push({block:block.id,seed:block.seed,testId,controlId,swap,winner:result.winner,turns:result.turns,testMs,controlMs,constructionMs:stats(construction),hypothesisMs:stats(hypothesisTimes),fallbacks,rejections,compression,truth});if(rejections.length||result.aiStats.errors)failures.push({block:block.id,testId,swap,rejections,errors:result.aiStats.errors});
  }catch(e){failures.push({block:block.id,testId,swap,error:String(e.stack||e)});}
 }
 save();console.error('Completed block '+block.id+' ('+records.length+'/'+(blocks.length*4)+')');
}
const report=save();console.log(JSON.stringify({completed:report.completed,planned:report.planned,summary:report.summary,calibration:report.calibration,failures:report.failures},null,2));if(failures.length||records.length!==report.planned)process.exitCode=1;
