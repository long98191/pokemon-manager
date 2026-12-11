import {writeFileSync,renameSync} from 'node:fs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {audit,legalSpecies,ladderArchive,ladder,databaseFor} from './speed-prior-data.mjs';
import {groupedFolds,excludeEvaluationTeams,publicBuildKey,publicBuild,createSpeedPriorModel} from '../src/ai/doubles-speed-priors.mjs';
import {inferredSpread,championsStats,publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {STAT_KEYS,buildJointPriorDatabase,getJointPrior,legalInvestment} from '../src/ai/doubles-build-priors.mjs';
import {CONDITIONING_REVISION,CONDITIONING_LAYERS,createBuildConditioningModel,conditionedProbability,conditionedMarginals,investmentKey} from '../src/ai/doubles-build-conditioning.mjs';
const o={out:'reports/alpha65422-priors.json',folds:5,'max-folds':5,'eye-limit':24,width:4,'smooth-mass':.35,'fallback-per-species':3};
for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i].slice(2),v=process.argv[i+1];if(!process.argv[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+process.argv[i]);o[k]=typeof o[k]==='number'?Number(v):v;}
if(!Number.isInteger(o.folds)||o.folds<2||o.folds>10||!Number.isInteger(o['max-folds'])||o['max-folds']<1||!Number.isInteger(o['eye-limit'])||o['eye-limit']<0||!Number.isInteger(o.width)||o.width<1||o.width>8||!Number.isFinite(o['smooth-mass'])||o['smooth-mass']<0||o['smooth-mass']>=1||!Number.isInteger(o['fallback-per-species'])||o['fallback-per-species']<0)throw Error('Invalid options');
const sum=a=>a.reduce((n,x)=>n+x,0),mean=a=>a.length?sum(a)/a.length:null,started=performance.now();
const folds=groupedFolds(audit.accepted,o.folds,dex),rows=[],fallback=[],errors=[],eyes=[],foldReports=[],times=[],warmTimes=[];
const quant=(a,q)=>{let p=0;for(let i=0;i<a.length;i++){p+=a[i];if(p>=q-1e-12)return i;}return a.length-1;};
const timing=a=>({n:a.length,mean:mean(a),p95:a.length?[...a].sort((x,y)=>x-y)[Math.ceil(.95*a.length)-1]:null,max:a.length?Math.max(...a):null});
function evaluate(d,s,truth,observed,where){
 const a=conditionedMarginals(d),p=conditionedProbability(d,s.evs),stats={};
 if(!(p>0)||!Number.isFinite(p)||Math.abs(d.background+sum(d.explicit.map(r=>r.probability))-1)>1e-8||d.explicit.some(r=>!legalInvestment(r.sp)||!(r.probability>0)||!Number.isFinite(r.probability))||STAT_KEYS.some(k=>Math.abs(sum(a[k])-1)>1e-8||a[k].some(x=>!(x>0)||!Number.isFinite(x))))errors.push({where,type:'invalid-distribution'});
 for(const k of STAT_KEYS){const v=s.evs[k],m=sum(a[k].map((p,i)=>p*i)),median=quant(a[k],.5),lo=quant(a[k],.05),hi=quant(a[k],.95);
  const statMean=sum(a[k].map((p,i)=>p*championsStats(dex,s.species,{[k]:i},s.nature)[k]));
  stats[k]={absoluteSPError:Math.abs(m-v),medianSPError:Math.abs(median-v),absoluteStatError:Math.abs(statMean-truth[k]),nll:-Math.log(a[k][v]),brier:sum(a[k].map((p,i)=>(p-Number(i===v))**2)),coverage90:Number(v>=lo&&v<=hi),intervalWidth:hi-lo};
 }
 return {jointNLL:-Math.log(p),jointProbability:p,explicitSupport:d.explicit.some(r=>investmentKey(r.sp)===investmentKey(s.evs)),observedSupport:observed.has(investmentKey(s.evs)),background:d.background,explicitCount:d.explicit.length,stats};
}
function legacy(s,truth){const p=inferredSpread(dex,{species:s.species,sheet:publicSheet([s],'open')[0]},[]),st=championsStats(dex,s.species,p.sp,p.nature);return Object.fromEntries(STAT_KEYS.map(k=>[k,{absoluteSPError:Math.abs((p.sp[k]||0)-s.evs[k]),absoluteStatError:Math.abs(st[k]-truth[k])}]));}
function summarize(rs,layers){
 return {n:rs.length,legacy:Object.fromEntries(STAT_KEYS.map(k=>[k,{absoluteSPError:mean(rs.map(r=>r.legacy[k].absoluteSPError)),absoluteStatError:mean(rs.map(r=>r.legacy[k].absoluteStatError))}])),models:Object.fromEntries(layers.map(l=>[l,{jointNLL:mean(rs.map(r=>r.models[l].jointNLL)),exactExplicitSupport:mean(rs.map(r=>Number(r.models[l].explicitSupport))),observedSupport:mean(rs.map(r=>Number(r.models[l].observedSupport))),generatedOrRuleOnlySupport:mean(rs.map(r=>Number(r.models[l].explicitSupport&&!r.models[l].observedSupport))),meanBackgroundMass:mean(rs.map(r=>r.models[l].background)),meanExplicitCount:mean(rs.map(r=>r.models[l].explicitCount)),meanSPMAE:mean(rs.map(r=>mean(STAT_KEYS.map(k=>r.models[l].stats[k].absoluteSPError)))),stats:Object.fromEntries(STAT_KEYS.map(k=>[k,Object.fromEntries(['absoluteSPError','medianSPError','absoluteStatError','nll','brier','coverage90','intervalWidth'].map(m=>[m,mean(rs.map(r=>r.models[l].stats[k][m]))]))]))}]))};
}
const fallbackLayers=['joint-v1','smoothed','nature','build','context'];
for(const [fold,indices] of folds.entries()){
 if(fold>=o['max-folds']||!indices.length)continue;
 const held=indices.map(i=>audit.accepted[i]),split=excludeEvaluationTeams(audit.accepted.filter((_,i)=>!indices.includes(i)),held,dex);
 const db=buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),model=createBuildConditioningModel({dex,database:db,config:{width:o.width,smoothMass:o['smooth-mass'],cacheLimit:8}}),speed=createSpeedPriorModel({dex,database:databaseFor(split.teams)});
 const keys=new Set(split.teams.flatMap(t=>t.sets.map(s=>publicBuildKey(s,dex)))),fallbackCounts=new Map();let evaluated=0,masked=0;
 for(const t of held){
  const roster=publicSheet(t.sets,'open'),v={sheetMode:'open',opponent:{pokemon:roster.map(sheet=>({species:sheet.species,sheet}))}},speedTeam=speed.getTeam(v);
  for(const [i,s] of t.sets.entries()){
   const input=roster[i],b=publicBuild(input,dex),p=getJointPrior(db,b.species),where={fold,species:b.species,team:t.title};
   if(!p){errors.push({...where,type:'missing-profile'});continue;}
   if(keys.has(publicBuildKey(s,dex)))errors.push({...where,type:'training-overlap'});
   const target=speedTeam[dex.species.get(s.species).id]?.distributions.build;
   if(!target){errors.push({...where,type:'missing-speed-target'});continue;}
   const st=performance.now(),r=model.infer(input,{roster,speed:target});times.push(performance.now()-st);
   const wt=performance.now(),cached=model.infer(input,{roster,speed:target});warmTimes.push(performance.now()-wt);if(r!==cached)errors.push({...where,type:'cache'});
   const truth=championsStats(dex,s.species,s.evs,s.nature),models=Object.fromEntries(CONDITIONING_LAYERS.map(l=>[l,evaluate(r.models[l],s,truth,r.rawObserved,{...where,layer:l})]));
   const delta=.5*sum(conditionedMarginals(r.models['speed-reconciled']).spe.map((x,j)=>Math.abs(x-target[j])));if(delta>1e-9)errors.push({...where,type:'speed-marginal',delta});
   const row={fold,species:b.species,actual:{...s.evs},publicBuild:b,source:p.source,effectiveCount:p.effectiveCount,legacy:legacy(s,truth),models,speedTV:delta,transferSpecies:r.transferSpecies};rows.push(row);evaluated++;
   if(eyes.length<o['eye-limit']&&!eyes.some(e=>e.species===b.species))eyes.push({...row,topBuilds:Object.fromEntries(CONDITIONING_LAYERS.map(l=>[l,[...r.models[l].explicit].sort((a,b)=>b.probability-a.probability).slice(0,5)])),marginals:Object.fromEntries(CONDITIONING_LAYERS.map(l=>[l,conditionedMarginals(r.models[l])]))});
   const n=fallbackCounts.get(b.species)||0;if(n<o['fallback-per-species']){
    fallbackCounts.set(b.species,n+1);const m=model.infer(input,{roster,maskSpecies:true});
    if(m.rawObserved.size||m.transferSpecies.some(x=>x===b.species||db.profiles[x]?.ladder?.rank===p.ladder?.rank&&p.ladder?.rank!=null))errors.push({...where,type:'masked-species-leak'});
    fallback.push({...row,models:Object.fromEntries(fallbackLayers.map(l=>[l,evaluate(m.models[l],s,truth,m.rawObserved,{...where,layer:'masked-'+l})])),transferSpecies:m.transferSpecies});masked++;
   }
  }
 }
 foldReports.push({fold,heldTeams:held.length,heldSets:held.reduce((n,t)=>n+t.sets.length,0),evaluated,masked,trainingSets:db.source.replicaRows,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets,cache:model.metrics});
}
const groups={};for(const r of rows)(groups[r.species]??=[]).push(r);
const expected=sum(foldReports.map(f=>f.heldSets)),passed=!errors.length&&expected>0&&rows.length===expected,summary=summarize(rows,CONDITIONING_LAYERS);
const report={version:'alpha.6.5.4.2.2',revision:CONDITIONING_REVISION,config:o,passed,complete:foldReports.length===folds.filter(f=>f.length).length,expected,evaluated:rows.length,folds:foldReports,summary,bySpecies:Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,summarize(v,CONDITIONING_LAYERS)])),sparse:summarize(rows.filter(r=>r.effectiveCount<3),CONDITIONING_LAYERS),leaveSpeciesOut:summarize(fallback,fallbackLayers),speedReconciliation:{n:rows.length,maxTV:rows.length?Math.max(...rows.map(r=>r.speedTV)):null,meanTV:mean(rows.map(r=>r.speedTV))},latencyMs:{cold:timing(times),warm:timing(warmTimes)},eyeTest:eyes,errors,elapsedMs:performance.now()-started,notes:['Frozen joint-v1; same folds and exclusions as 6.5.4.2.1. External ladder overlap unknown.','Single-transfer kernel is a bounded subset of the neighbourhood; observed support excludes synthetic/rule vectors. Global legal floor is raised to at least 2% before speed reconciliation.','Leave-species-out masks target ladder and replica priors and excludes same species family/shared ladder rank from transfers. It is an inference-time masked test, not a newly trained global dataset. Up to configured observations per species per fold.','Speed reconciliation uses existing public-build-conditioned Speed prior. It changes only shadow joint probabilities. No live damage/Speed/action changes.','Width and mixture weights fixed before this report; use separate validation for any later tuning.']};
writeFileSync(o.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(o.out+'.tmp',o.out);console.log(JSON.stringify({...report,bySpecies:undefined,eyeTest:undefined},null,2));if(!passed)process.exitCode=1;
