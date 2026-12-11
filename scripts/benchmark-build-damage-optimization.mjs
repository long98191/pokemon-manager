import {writeFileSync,renameSync} from 'node:fs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {audit,legalSpecies,ladderArchive,ladder,databaseFor} from './speed-prior-data.mjs';
import {groupedFolds,excludeEvaluationTeams,publicBuildKey,createSpeedPriorModel} from '../src/ai/doubles-speed-priors.mjs';
import {publicSheet,knowledgeID as id} from '../src/ai/doubles-knowledge.mjs';
import {buildJointPriorDatabase,disclosedInvestment} from '../src/ai/doubles-build-priors.mjs';
import {createBuildConditioningModel} from '../src/ai/doubles-build-conditioning.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {BUILD_DAMAGE_REVISION,damageDependencies,createDamageReference,compareDistributions,koAt,resetDamageProjectionCache} from '../src/ai/doubles-build-damage.mjs';
import {createOptimizedDamageReference,OPTIMIZATION_REVISION} from '../src/ai/doubles-build-damage-optimized.mjs';
import {cpus,totalmem} from 'node:os';
const o={out:'reports/alpha654243-performance.json',folds:5,'max-folds':5,'teams-per-fold':4,'eye-limit':24,'both-hidden-per-fold':1,'masked-per-fold':2,'special-outgoing-per-fold':1,'repeats':2};
for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i].slice(2),v=process.argv[i+1];if(!process.argv[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+process.argv[i]);o[k]=typeof o[k]==='number'?Number(v):v;}
if(!Number.isInteger(o.folds)||o.folds<2||o.folds>10||!Object.keys(o).filter(k=>typeof o[k]==='number').every(k=>Number.isInteger(o[k])&&o[k]>=0)||!o['max-folds']||!o['teams-per-fold'])throw Error('Invalid options');
const layers=['context','speed-reconciled'],stages=['exact','lossless','compressed4','compressed8','compressed16','compressed32','adaptive'],sum=a=>a.reduce((n,x)=>n+x,0),mean=a=>a.length?sum(a)/a.length:null,started=performance.now(),rows=[],errors=[],skipped=[],eyes=[],foldReports=[];
const mon=(s,mode)=>({name:s.name||s.species,species:s.species,types:dex.species.get(s.species).types,hp:100,status:'',boosts:{},sheet:publicSheet([s],mode)[0]});
const moves=s=>s.moves.map(x=>dex.moves.get(x)).filter(x=>x.exists&&x.category!=='Status');
const contextFor=m=>({weather:null,conditions:{},spreadTargets:m.target==='allAdjacent'?3:2});
const view={field:{weather:null,conditions:{}},ownSideConditions:{},opponent:{sideConditions:{}}};
const folds=groupedFolds(audit.accepted,o.folds,dex);
const immune=(m,b)=>!b.types.every(t=>dex.getImmunity(m.type,t));
function pickMove(a,b,category,{spreadOnly=false,ordinaryOnly=false}={}){
 return moves(a.sheet).find(m=>m.category===category&&!immune(m,b)&&damageDependencies(m,a,b)&&(!spreadOnly||m.target==='allAdjacent')&&(!ordinaryOnly||damageDependencies(m,a,b).attacker.length===1&&damageDependencies(m,a,b).defender.length===2));
}
function selectAttack(pool,b,category,opts){for(const a of pool){const m=pickMove(a,b,category,opts);if(m)return {a,move:m};}return null;}
function thresholdSet(oracle){
 const hs=[.25,.5,.75,1],positive=oracle.rolls.filter(x=>x>0&&x<=1);
 if(positive.length>1)for(const q of [.25,.5,.75])hs.push(positive[Math.floor(q*(positive.length-1))]);
 return [...new Set(hs)].sort((a,b)=>a-b);
}
function record({fold,category,a,b,move,second,secondMove,truthA,truthB,attackerModels,defenderModels,foe=false,ally=false,masked=false,source,ownSets}){
 const where={fold,category,attacker:a.species,defender:b.species,move:move.id,secondMove:secondMove?.id,masked,source};
 try{
  const ctx=contextFor(move),ctx2=secondMove&&contextFor(secondMove);
  const invoke=(ref,x,y,ap,bp,thresholds)=>second?ref.combined({a:x,second,b:y,move,secondMove,defenderPrior:bp,context:ctx,secondContext:ctx2},thresholds):ref.evaluate({a:x,b:y,move,attackerPrior:ap,defenderPrior:bp,foe,ally,context:ctx},thresholds);
  const make=(stage)=>stage==='exact'?createDamageReference({estimator,view,sets:ownSets}):createOptimizedDamageReference({estimator,dex,view,sets:ownSets,mode:stage==='lossless'?'lossless':stage==='adaptive'?'adaptive':'compressed',budget:stage==='adaptive'?4:stage==='lossless'?8:Number(stage.slice(10)),maxBudget:32});
  const oracle=invoke(make('exact'),truthA,truthB,null,null),thresholds=thresholdSet(oracle),publicThresholds=[.25,.5,.75,1],legacy=invoke(make('exact'),a,b,null,null),models={},start=performance.now();
  for(const l of layers){
   const ap=attackerModels?.[l],bp=defenderModels?.[l],outputs={},measurements={};
   // Independent estimator and projection caches for each cold run. Warm
   // repeats reuse only that stage's own cache. Rotate stage order by case.
   const offset=rows.length%stages.length,order=[...stages.slice(offset),...stages.slice(0,offset)];
   for(const stage of order){
    resetDamageProjectionCache();const ref=make(stage),cpu=process.cpuUsage(),t=performance.now(),d=invoke(ref,a,b,ap,bp,publicThresholds),coldMs=performance.now()-t,coldCPU=process.cpuUsage(cpu),cold=ref.calculator(),coldReuse=ref.reuse?{...ref.reuse}:null;
    const warm=[];for(let i=0;i<o.repeats;i++){const before=ref.calculator(),ct=process.cpuUsage(),wt=performance.now(),r=invoke(ref,a,b,ap,bp,publicThresholds),ms=performance.now()-wt,usage=process.cpuUsage(ct),after=ref.calculator();if(compareDistributions(r,d,publicThresholds).wasserstein>1e-10)throw Error('Warm result mismatch');warm.push({ms,cpuMs:(usage.user+usage.system)/1000,calls:after.calls-before.calls,hits:after.hits-before.hits});}
    if(cold.fallbacks)throw Error('Calculator fallback in '+stage);
    outputs[stage]=d;measurements[stage]={coldMs,coldCPUms:(coldCPU.user+coldCPU.system)/1000,coldCalls:cold.calls,coldHits:cold.hits,coldReuse,warm,projection:d.projection,optimization:d.optimization??null};
   }
   for(const stage of stages){const d=outputs[stage],compression=compareDistributions(d,outputs.exact,thresholds),accuracy=compareDistributions(d,oracle,thresholds);if(stage==='lossless'&&(compression.wasserstein>1e-9||compression.thresholds.some(k=>k.error>1e-9)))throw Error('Lossless mismatch '+l+' '+compression.wasserstein);measurements[stage]={...measurements[stage],compression,accuracy};}
   models[l]=measurements;
  }
  const row={...where,legacy:compareDistributions(legacy,oracle,thresholds),models,ms:performance.now()-start};rows.push(row);
  if(eyes.length<o['eye-limit']&&!eyes.some(e=>e.category===category&&e.defender===b.species))eyes.push({...row,publicAttacker:a.sheet,publicDefender:b.sheet,actualAttacker:truthA.sheet.sp,actualDefender:truthB.sheet.sp});
 }catch(e){errors.push({...where,error:String(e.stack||e)});}
}
for(const [fold,indices] of folds.entries()){
 if(fold>=o['max-folds']||!indices.length)continue;
 const held=indices.map(i=>audit.accepted[i]),split=excludeEvaluationTeams(audit.accepted.filter((_,i)=>!indices.includes(i)),held,dex),db=buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),model=createBuildConditioningModel({dex,database:db,config:{cacheLimit:16}}),speed=createSpeedPriorModel({dex,database:databaseFor(split.teams)});
 const keys=new Set(split.teams.flatMap(t=>t.sets.map(s=>publicBuildKey(s,dex)))),before=rows.length,skipBefore=skipped.length,errorBefore=errors.length;
 const count=Math.min(held.length,o['teams-per-fold']),selected=Array.from({length:count},(_,i)=>held[Math.floor((i+.5)*held.length/count)]);
 let both=0,masked=0,specialOutgoing=0;
 for(const [ti,t] of selected.entries()){
  const roster=publicSheet(t.sets,'open'),speedTeam=speed.getTeam({sheetMode:'open',opponent:{pokemon:roster.map(sheet=>({species:sheet.species,sheet}))}}),open=t.sets.map(s=>mon(s,'open')),full=t.sets.map(s=>mon(s,'full'));
  const own=held[(held.indexOf(t)+1)%held.length].sets,pool=own.map(s=>mon(s,'full'));
  const models=open.map((p,i)=>{if(keys.has(publicBuildKey(t.sets[i],dex)))throw Error('Training overlap');const target=speedTeam[dex.species.get(p.species).id]?.distributions.build;if(!target)throw Error('Missing speed target');return model.infer(roster[i],{roster,speed:target}).models;});
  const profile=p=>db.profiles[id(p.species)]?.effectiveCount??0;
  for(const [i,b] of open.entries()){
   const category=(i+ti)%2?'Special':'Physical',pick=selectAttack(pool,b,category,{ordinaryOnly:true});
   if(pick)record({fold,category:'outgoing-'+category.toLowerCase(),...pick,b,truthA:pick.a,truthB:full[i],defenderModels:models[i],source:profile(b)<3?'sparse':'covered',ownSets:own});
   else skipped.push({fold,species:b.species,category:'outgoing-'+category.toLowerCase(),reason:'no supported public move'});
   let incoming=null;
   for(const q of pool){const m=pickMove(b,q,category,{ordinaryOnly:true})||pickMove(b,q,category==='Physical'?'Special':'Physical',{ordinaryOnly:true});if(m){incoming={b:q,move:m};break;}}
   if(incoming)record({fold,category:'incoming-'+incoming.move.category.toLowerCase(),a:b,...incoming,truthA:full[i],truthB:incoming.b,attackerModels:models[i],foe:true,source:profile(b)<3?'sparse':'covered',ownSets:own});
   else skipped.push({fold,species:b.species,category:'incoming',reason:'no supported public move'});
   if(masked<o['masked-per-fold']&&pick){const mm=model.infer(roster[i],{roster,maskSpecies:true}).models;record({fold,category:'masked-outgoing',...pick,b,truthA:pick.a,truthB:full[i],defenderModels:mm,masked:true,source:'masked',ownSets:own});masked++;}
   const specials=new Set(['bodypress','foulplay','psyshock','psystrike','gyroball','electroball','finalgambit','seismictoss','nightshade']);
   const special=moves(b.sheet).find(m=>specials.has(m.id)&&damageDependencies(m,b,pool[0])&&!immune(m,pool[0]));
   if(special)record({fold,category:'special-'+special.id,a:b,b:pool[0],move:special,truthA:full[i],truthB:pool[0],attackerModels:models[i],foe:true,source:profile(b)<3?'sparse':'covered',ownSets:own});
   if(specialOutgoing<o['special-outgoing-per-fold']){const x=pool.map(a=>({a,move:moves(a.sheet).find(m=>specials.has(m.id)&&damageDependencies(m,a,b)&&!immune(m,b))})).find(x=>x.move);if(x){record({fold,category:'special-outgoing-'+x.move.id,...x,b,truthA:x.a,truthB:full[i],defenderModels:models[i],source:profile(b)<3?'sparse':'covered',ownSets:own});specialOutgoing++;}}
   if(i===0&&pick){const second=selectAttack(pool.filter(x=>x!==pick.a),b,category,{ordinaryOnly:true});if(second)record({fold,category:'combined-'+category.toLowerCase(),...pick,second:second.a,secondMove:second.move,b,truthA:pick.a,truthB:full[i],defenderModels:models[i],source:profile(b)<3?'sparse':'covered',ownSets:own});else skipped.push({fold,species:b.species,category:'combined',reason:'no second supported attacker'});}
   if(both<o['both-hidden-per-fold'])for(const [j,q] of open.entries()){if(i===j)continue;const m=pickMove(b,q,'Physical',{spreadOnly:true,ordinaryOnly:true})||pickMove(b,q,'Special',{spreadOnly:true,ordinaryOnly:true});if(m){record({fold,category:'opponent-friendly-fire',a:b,b:q,move:m,truthA:full[i],truthB:full[j],attackerModels:models[i],defenderModels:models[j],foe:true,ally:true,source:'both-hidden',ownSets:own});both++;break;}}
  }
 }
 foldReports.push({fold,heldTeams:held.length,selectedTeams:selected.length,trainingSets:db.source.replicaRows,completed:rows.length-before,skipped:skipped.length-skipBefore,errors:errors.length-errorBefore,masked,bothHidden:both,specialOutgoing,priorCache:model.metrics});
}
const p95=a=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1]:null;
function summarize(rs){
 return {n:rs.length,legacyCRPS:mean(rs.map(r=>r.legacy.excessCRPS)),models:Object.fromEntries(layers.map(l=>[l,Object.fromEntries(stages.map(stage=>{
  const xs=rs.map(r=>r.models[l][stage]),base=rs.map(r=>r.models[l].exact),ks=xs.flatMap(x=>x.compression.thresholds),acc=xs.flatMap(x=>x.accuracy.thresholds),warm=xs.flatMap(x=>x.warm),calls=sum(xs.map(x=>x.coldCalls)),baseCalls=sum(base.map(x=>x.coldCalls)),ms=sum(xs.map(x=>x.coldMs)),baseMs=sum(base.map(x=>x.coldMs)),crps=mean(xs.map(x=>x.accuracy.excessCRPS)),exactCRPS=mean(base.map(x=>x.accuracy.excessCRPS)),legacyCRPS=mean(rs.map(r=>r.legacy.excessCRPS));
  return [stage,{coldCalls:calls,callReduction:baseCalls?1-calls/baseCalls:null,coldMeanMs:mean(xs.map(x=>x.coldMs)),coldP95Ms:p95(xs.map(x=>x.coldMs)),coldCPUms:sum(xs.map(x=>x.coldCPUms)),coldSpeedup:ms?baseMs/ms:null,warmMeanMs:mean(warm.map(x=>x.ms)),warmP95Ms:p95(warm.map(x=>x.ms)),warmCalls:sum(warm.map(x=>x.calls)),warmCPUms:sum(warm.map(x=>x.cpuMs)),meanPairs:mean(xs.map(x=>x.projection.pairs)),factoredRequests:sum(xs.map(x=>x.coldReuse?.factored??0)),absoluteRollCacheHits:sum(xs.map(x=>x.coldReuse?.rawCacheHits??0)),meanDamageDeviation:mean(xs.map(x=>x.compression.meanError)),meanWasserstein:mean(xs.map(x=>x.compression.wasserstein)),maxWasserstein:xs.length?Math.max(...xs.map(x=>x.compression.wasserstein)):null,koDeviation:mean(ks.map(k=>k.error)),p95KODeviation:p95(ks.map(k=>k.error)),additionalNearCertain:ks.filter(k=>k.falseCertain).length,additionalFalseSafe:ks.filter(k=>k.falseSafe).length,oracleDamageMAE:mean(xs.map(x=>x.accuracy.meanError)),oracleKOMAE:mean(acc.map(k=>k.error)),oracleUncertainKOMAE:mean(acc.filter(k=>k.uncertain).map(k=>k.error)),oracleExcessCRPS:crps,retainedCRPSImprovement:legacyCRPS>exactCRPS?(legacyCRPS-crps)/(legacyCRPS-exactCRPS):null,finalBudgetCounts:xs.reduce((a,x)=>{const k=x.optimization?.finalBudget??'exact';a[k]=(a[k]||0)+1;return a;},{}),refinementReasons:xs.reduce((a,x)=>{const k=x.optimization?.reason??'exact';a[k]=(a[k]||0)+1;return a;},{})}];
 }))]))};
}
const groups={};for(const r of rows)(groups[r.category]??=[]).push(r);
const report={version:'alpha.6.5.4.2.4.3',revision:OPTIMIZATION_REVISION,reference:BUILD_DAMAGE_REVISION,config:o,hardware:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,totalMemoryBytes:totalmem()},passed:errors.length===0&&rows.length>0,complete:foldReports.length===folds.filter(f=>f.length).length,folds:foldReports,summary:summarize(rows.filter(r=>!r.masked)),byCategory:Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,summarize(v)])),sparse:summarize(rows.filter(r=>r.source==='sparse')),masked:summarize(rows.filter(r=>r.masked)),rows,eyeTest:eyes,skipped,errors,elapsedMs:performance.now()-started,notes:['Same held-out case selection as 6.5.4.2.3. Each stage cold starts with independent calculator and projection caches; warm repeats use that stage only. CPU time is process CPU usage, not hardware utilization percentage.','Timing excludes prior conditioning, oracle scoring and result comparison; includes projection and refinement. Stages rotate order. No live action latency measured.','Lossless equality is checked for every completed model/case; unsafe HP-dependent mechanics fall back to exact calls. Compression preserves mass, not exact probabilities. Adaptive uses fixed public hypothetical thresholds, never oracle-derived ones.','Fractions of target max HP: multiply by 100 for pp. Full-sheet calculator oracle, not independent simulator. Frozen full-health state. Masked speed-reconciled aliases context.']};
writeFileSync(o.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(o.out+'.tmp',o.out);console.log(JSON.stringify({...report,rows:undefined,eyeTest:undefined,skipped:report.skipped.length},null,2));if(!report.passed)process.exitCode=1;
