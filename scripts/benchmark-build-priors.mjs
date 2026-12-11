// Paired grouped held-out species-prior validation; shadow only.
import {writeFileSync,renameSync} from 'node:fs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {audit,legalSpecies,ladderArchive,ladder,databaseFor} from './speed-prior-data.mjs';
import {groupedFolds,excludeEvaluationTeams,publicBuildKey,publicBuild} from '../src/ai/doubles-speed-priors.mjs';
import {inferredSpread,championsStats,publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {BUILD_PRIOR_REVISION,STAT_KEYS,LEGAL_VECTOR_COUNT,buildJointPriorDatabase,getJointPrior,marginal,jointProbability,legalInvestment} from '../src/ai/doubles-build-priors.mjs';
const o={out:'reports/alpha65421-build-priors.json',folds:5,'max-folds':5,'eye-limit':24};
for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i].slice(2),v=process.argv[i+1];if(!process.argv[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+process.argv[i]);o[k]=typeof o[k]==='number'?Number(v):v;}
if(!Number.isInteger(o.folds)||o.folds<2||o.folds>10||!Number.isInteger(o['max-folds'])||o['max-folds']<1||!Number.isInteger(o['eye-limit'])||o['eye-limit']<0)throw Error('Invalid options');
const sum=a=>a.reduce((n,x)=>n+x,0),mean=a=>a.length?sum(a)/a.length:null;
const layers=['rule','replica','ladder'],errors=[],rows=[],foldReports=[],eyes=[],started=performance.now();
const folds=groupedFolds(audit.accepted,o.folds,dex);
const quant=(a,q)=>{let p=0;for(let i=0;i<a.length;i++){p+=a[i];if(p>=q-1e-12)return i;}return a.length-1;};
function score(d,actual,actualStats,species,nature){
 const p=jointProbability(d,actual),stats={};
 for(const k of STAT_KEYS){const a=marginal(d,k),v=actual[k],m=sum(a.map((p,i)=>p*i)),statMean=sum(a.map((p,i)=>p*championsStats(dex,species,{[k]:i},nature)[k])),lo=quant(a,.05),hi=quant(a,.95);
  stats[k]={meanSP:m,absoluteSPError:Math.abs(m-v),absoluteStatError:Math.abs(statMean-actualStats[k]),nll:-Math.log(a[v]),brier:sum(a.map((p,i)=>(p-Number(i===v))**2)),coverage90:Number(v>=lo&&v<=hi),intervalWidth:hi-lo,lo,hi};
 }
 return {jointNLL:-Math.log(p),jointProbability:p,explicitSupport:d.explicit.some(r=>STAT_KEYS.every(k=>r.sp[k]===actual[k])),background:d.background,stats};
}
function check(d,where){if(!Number.isFinite(d.background)||d.background<=0||Math.abs(d.background+sum(d.explicit.map(r=>r.probability))-1)>1e-9||d.explicit.some(r=>!legalInvestment(r.sp)||!Number.isFinite(r.probability)||r.probability<=0)||STAT_KEYS.some(k=>Math.abs(sum(marginal(d,k))-1)>1e-9))errors.push({where,type:'invalid-distribution'});}
let source=null;
for(const [fold,indices] of folds.entries()){
 if(fold>=o['max-folds']||!indices.length)continue;
 const held=indices.map(i=>audit.accepted[i]),train=audit.accepted.filter((_,i)=>!indices.includes(i)),split=excludeEvaluationTeams(train,held,dex),start=performance.now();
 const db=buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),buildMs=performance.now()-start,oldSpeed=databaseFor(split.teams);
 source=db.source;
 if(source.archivedEntries!==213||source.archivedSpreads!==2130||source.mappedEntries!==213||source.mappedSpreads!==2130)errors.push({fold,type:'archive-coverage',source});
 const keys=new Set(split.teams.flatMap(t=>t.sets.map(s=>publicBuildKey(s,dex))));
 for(const [species,p] of Object.entries(db.profiles))for(const l of layers)check(p.distributions[l],{fold,species,layer:l});
 let evaluated=0;
 for(const t of held)for(const s of t.sets){
  const b=publicBuild(s,dex),p=getJointPrior(db,b.species),nature=s.nature,actual=s.evs;
  if(keys.has(publicBuildKey(s,dex)))errors.push({fold,species:b.species,type:'training-overlap'});
  if(!p){errors.push({fold,species:b.species,type:'missing-profile'});continue;}
  const actualStats=championsStats(dex,s.species,actual,nature),legacy=inferredSpread(dex,{species:s.species,sheet:publicSheet([s],'open')[0]},[]),legacyStats=championsStats(dex,s.species,legacy.sp,legacy.nature);
  const models=Object.fromEntries(layers.map(l=>[l,score(p.distributions[l],actual,actualStats,s.species,nature)]));
  const old=oldSpeed.profiles[b.species]?.prior,newSpe=marginal(p.distributions.ladder,'spe');
  const speedProjection=old?{totalVariation:.5*sum(old.map((x,i)=>Math.abs(x-newSpe[i]))),oldNLL:-Math.log(old[actual.spe]),newNLL:-Math.log(newSpe[actual.spe])}:null;
  const row={fold,species:b.species,publicBuild:b,actual:{...actual},source:p.source,listedMass:p.ladder?.listedMass??0,count:p.count,effectiveCount:p.effectiveCount,models,legacy:Object.fromEntries(STAT_KEYS.map(k=>[k,{absoluteSPError:Math.abs((legacy.sp[k]||0)-actual[k]),absoluteStatError:Math.abs(legacyStats[k]-actualStats[k])}])),speedProjection};
  rows.push(row);evaluated++;
  if(eyes.length<o['eye-limit']&&!eyes.some(e=>e.species===b.species))eyes.push({...row,topBuilds:[...p.distributions.ladder.explicit].sort((a,b)=>b.probability-a.probability).slice(0,10),marginals:Object.fromEntries(STAT_KEYS.map(k=>[k,marginal(p.distributions.ladder,k)]))});
 }
 foldReports.push({fold,heldTeams:held.length,heldSets:held.reduce((n,t)=>n+t.sets.length,0),evaluated,trainingTeams:split.teams.length,trainingSets:db.source.replicaRows,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets,buildMs,profiles:Object.keys(db.profiles).length,source:db.source});
}
function summarize(rs){return {n:rs.length,legacy:Object.fromEntries(STAT_KEYS.map(k=>[k,{meanAbsoluteSPError:mean(rs.map(r=>r.legacy[k].absoluteSPError)),meanAbsoluteStatError:mean(rs.map(r=>r.legacy[k].absoluteStatError))}])),models:Object.fromEntries(layers.map(l=>[l,{jointNLL:mean(rs.map(r=>r.models[l].jointNLL)),exactExplicitSupport:mean(rs.map(r=>Number(r.models[l].explicitSupport))),meanBackgroundMass:mean(rs.map(r=>r.models[l].background)),stats:Object.fromEntries(STAT_KEYS.map(k=>[k,Object.fromEntries(['absoluteSPError','absoluteStatError','nll','brier','coverage90','intervalWidth'].map(m=>[m,mean(rs.map(r=>r.models[l].stats[k][m]))]))]))}])),speedProjection:{n:rs.filter(r=>r.speedProjection).length,...Object.fromEntries(['totalVariation','oldNLL','newNLL'].map(k=>[k,mean(rs.filter(r=>r.speedProjection).map(r=>r.speedProjection[k]))]))}};}
const bySpecies={};for(const r of rows)(bySpecies[r.species]??=[]).push(r);
const expected=sum(foldReports.map(f=>f.heldSets)),passed=!errors.length&&rows.length===expected&&expected>0;
const report={version:'alpha.6.5.4.2.1',revision:BUILD_PRIOR_REVISION,config:o,source,legalVectorCount:LEGAL_VECTOR_COUNT,acceptedTeams:audit.accepted.length,rejectedTeams:audit.rejected.length,folds:foldReports,passed,complete:foldReports.length===folds.filter(f=>f.length).length,expected,evaluated:rows.length,summary:summarize(rows),coverage:{ladder:summarize(rows.filter(r=>r.source==='ladder-anchored')),replicaOnly:summarize(rows.filter(r=>r.source==='replica-smoothed')),ruleOnly:summarize(rows.filter(r=>r.source==='rule-fallback')),sparse:summarize(rows.filter(r=>r.effectiveCount<3))},bySpecies:Object.fromEntries(Object.entries(bySpecies).map(([k,v])=>[k,summarize(v)])),eyeTest:eyes,errors,elapsedMs:performance.now()-started,notes:['Species-only distribution; known nature is used only for exact stat projection, not investment conditioning.','Ladder is external aggregate data; overlap with replica teams cannot be ruled out.','Legacy is a point hypothesis, so only point errors are compared. Exact joint NLL includes implicit uniform legal-vector mass; explicit support is not total support.','Speed projection differs from the current speed-specific prior by design; production is unchanged. No damage or action benchmarks in this subcycle.']};
writeFileSync(o.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(o.out+'.tmp',o.out);console.log(JSON.stringify({...report,bySpecies:undefined,eyeTest:undefined},null,2));if(!passed)process.exitCode=1;
