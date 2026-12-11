import {writeFileSync,renameSync} from 'node:fs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {audit,legalSpecies,ladderArchive,ladder,databaseFor} from './speed-prior-data.mjs';
import {groupedFolds,excludeEvaluationTeams,publicBuildKey,createSpeedPriorModel} from '../src/ai/doubles-speed-priors.mjs';
import {publicSheet,knowledgeID as id} from '../src/ai/doubles-knowledge.mjs';
import {buildJointPriorDatabase,disclosedInvestment} from '../src/ai/doubles-build-priors.mjs';
import {createBuildConditioningModel} from '../src/ai/doubles-build-conditioning.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {BUILD_DAMAGE_REVISION,damageDependencies,createDamageReference,compareDistributions,koAt} from '../src/ai/doubles-build-damage.mjs';
const o={out:'reports/alpha65423-damage.json',folds:5,'max-folds':5,'teams-per-fold':4,'eye-limit':24,'both-hidden-per-fold':1,'masked-per-fold':2,'special-outgoing-per-fold':1};
for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i].slice(2),v=process.argv[i+1];if(!process.argv[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+process.argv[i]);o[k]=typeof o[k]==='number'?Number(v):v;}
if(!Number.isInteger(o.folds)||o.folds<2||o.folds>10||!Object.keys(o).filter(k=>typeof o[k]==='number').every(k=>Number.isInteger(o[k])&&o[k]>=0)||!o['max-folds']||!o['teams-per-fold'])throw Error('Invalid options');
const layers=['legacy','joint-v1','smoothed','build','context','speed-reconciled'],sum=a=>a.reduce((n,x)=>n+x,0),mean=a=>a.length?sum(a)/a.length:null,started=performance.now(),rows=[],errors=[],skipped=[],eyes=[],foldReports=[];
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
  const ref=createDamageReference({estimator,view,sets:ownSets}),ctx=contextFor(move),ctx2=secondMove&&contextFor(secondMove);
  const invoke=(x,y,ap,bp)=>second?ref.combined({a:x,second,b:y,move,secondMove,defenderPrior:bp,context:ctx,secondContext:ctx2}):ref.evaluate({a:x,b:y,move,attackerPrior:ap,defenderPrior:bp,foe,ally,context:ctx});
  const start=performance.now(),oracle=invoke(truthA,truthB,null,null),thresholds=thresholdSet(oracle),models={},distributions={};
  for(const l of layers){const before={...ref.metrics},t=performance.now(),d=invoke(a,b,l==='legacy'?null:attackerModels?.[l],l==='legacy'?null:defenderModels?.[l]);models[l]={...compareDistributions(d,oracle,thresholds),projection:d.projection,ms:performance.now()-t,uniqueCalls:ref.metrics.unique-before.unique,cacheHits:ref.metrics.hits-before.hits};distributions[l]=d;}
  const point=invoke(a,b,attackerModels?disclosedInvestment(truthA.sheet.sp):null,defenderModels?disclosedInvestment(truthB.sheet.sp):null),pointError=compareDistributions(point,oracle,thresholds).wasserstein;
  if(pointError>1e-9||ref.metrics.fallbacks)throw Error('Full-sheet projected point mismatch: '+pointError);
  const row={...where,pointError,oracle:{mean:models.legacy.oracleMean,ko:thresholds.map(hp=>({hp,probability:koAt(oracle,hp)}))},models,calculator:ref.calculator(),metrics:ref.metrics,ms:performance.now()-start};rows.push(row);
  if(eyes.length<o['eye-limit']&&!eyes.some(e=>e.category===category&&e.defender===b.species))eyes.push({...row,publicAttacker:a.sheet,publicDefender:b.sheet,actualAttacker:truthA.sheet.sp,actualDefender:truthB.sheet.sp,oracleDistribution:oracle,distributions});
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
function summarize(rs){
 return {n:rs.length,models:Object.fromEntries(layers.map(l=>{const xs=rs.map(r=>r.models[l]),ks=xs.flatMap(x=>x.thresholds),uncertain=ks.filter(k=>k.uncertain);return [l,{meanDamageMAE:mean(xs.map(x=>x.meanError)),meanWasserstein:mean(xs.map(x=>x.wasserstein)),meanExcessCRPS:mean(xs.map(x=>x.excessCRPS)),meanExpectedCRPS:mean(xs.map(x=>x.expectedCRPS)),koN:ks.length,koMAE:mean(ks.map(k=>k.error)),koBrier:mean(ks.map(k=>k.brier)),koExcessBrier:mean(ks.map(k=>k.excessBrier)),uncertainN:uncertain.length,uncertainKOMAE:mean(uncertain.map(k=>k.error)),falseCertain:ks.filter(k=>k.falseCertain).length,falseSafe:ks.filter(k=>k.falseSafe).length,meanPairs:mean(xs.map(x=>x.projection.pairs)),meanUniqueCalls:mean(xs.map(x=>x.uniqueCalls)),meanCacheHits:mean(xs.map(x=>x.cacheHits)),meanMs:mean(xs.map(x=>x.ms))}];}))};
}
const groups={};for(const r of rows)(groups[r.category]??=[]).push(r);
const report={version:'alpha.6.5.4.2.3',revision:BUILD_DAMAGE_REVISION,config:o,passed:errors.length===0&&rows.length>0,complete:foldReports.length===folds.filter(f=>f.length).length,folds:foldReports,summary:summarize(rows.filter(r=>!r.masked)),outgoing:summarize(rows.filter(r=>r.category.startsWith('outgoing-'))),incoming:summarize(rows.filter(r=>r.category.startsWith('incoming-'))),combined:summarize(rows.filter(r=>r.category.startsWith('combined-'))),fullSheetPointRegression:{n:rows.length,maxWasserstein:rows.length?Math.max(...rows.map(r=>r.pointError)):null},byCategory:Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,summarize(v)])),sparse:summarize(rows.filter(r=>r.source==='sparse')),masked:summarize(rows.filter(r=>r.masked)),calculator:{calls:sum(rows.map(r=>r.calculator.calls)),fallbacks:sum(rows.map(r=>r.calculator.fallbacks)),sharedCacheHits:sum(rows.map(r=>r.metrics.hits))},rows,eyeTest:eyes,skipped,errors,elapsedMs:performance.now()-started,notes:['Frozen full-health board, nominal accuracy included as zero damage. Hypothetical KO thresholds score raw damage, not sequential survival or HP-dependent modifier changes.','Damage fractions are units of target maximum HP (multiply by 100 for percentage points). Full-sheet oracle uses same corrected calculator, not independent engine outcomes. Prior engine damage-audit remains mechanical regression. Expected Brier/CRPS integrate oracle outcomes.','Exact SP-subset projection includes implicit legal background mass for supported axes. Both-hidden assumes independent registered builds; combined keeps defender fixed.','Legacy uses production estimator with own team mirror hypotheses. Masked speed-reconciled aliases context because no speed target is available.','Sampled held-out rosters, public supported move selection, external ladder overlap unknown. Unsupported moves/abilities excluded. Timings are offline shared-cache increments, not production latency.']};
writeFileSync(o.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(o.out+'.tmp',o.out);console.log(JSON.stringify({...report,rows:undefined,eyeTest:undefined,skipped:report.skipped.length},null,2));if(!report.passed)process.exitCode=1;
