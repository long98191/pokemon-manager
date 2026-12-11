// Grouped out-of-sample build validation. No simulator decisions are changed.
import {writeFileSync,renameSync,readFileSync} from 'node:fs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {PRIOR_REVISION,PRIOR_LAYERS,publicBuildKey,excludeEvaluationTeams,groupedFolds,createSpeedPriorModel} from '../src/ai/doubles-speed-priors.mjs';
import {audit,databaseFor,replicaTeams,ladder,partialLadder} from './speed-prior-data.mjs';
let out='reports/alpha6533521-priors.json';for(let i=2;i<process.argv.length;i++){if(process.argv[i]==='--out'&&process.argv[i+1])out=process.argv[++i];else throw Error('Invalid option '+process.argv[i]);}
const started=performance.now(),folds=groupedFolds(audit.accepted,5,dex),rows=[],foldReports=[],errors=[],timing={cold:[],warm:[]};
const stats=a=>({n:a.length,mean:a.length?a.reduce((s,x)=>s+x,0)/a.length:null,p95:a.length?[...a].sort((x,y)=>x-y)[Math.ceil(.95*a.length)-1]:null,max:a.length?Math.max(...a):null});
const view=t=>({sheetMode:'open',opponent:{pokemon:publicSheet(t.sets).map(sheet=>({species:sheet.species,sheet}))}});
const describe=p=>({probabilities:p,meanSP:p.reduce((s,x,i)=>s+i*x,0),modeSP:p.indexOf(Math.max(...p)),maxSpeedProbability:p[32],minSpeedProbability:p[0]});
for(const [fold,indices] of folds.entries()){
 if(!indices.length)continue;
 const held=indices.map(i=>audit.accepted[i]),train=audit.accepted.filter((_,i)=>!indices.includes(i)),split=excludeEvaluationTeams(train,held,dex),db=databaseFor(split.teams),model=createSpeedPriorModel({dex,database:db}),baseline=createSpeedPriorModel({dex,database:databaseFor(split.teams,{ladderWeight:0})}),partial=createSpeedPriorModel({dex,database:databaseFor(split.teams,{},partialLadder)}),trainKeys=new Set(split.teams.flatMap(t=>t.sets.map(s=>publicBuildKey(s,dex))));
 if(!db.setCount)errors.push({fold,type:'empty-training'});
 for(const t of held){
  const v=view(t),before=JSON.stringify(v),start=performance.now(),team=model.getTeam(v);timing.cold.push(performance.now()-start);
  const warm=performance.now(),cached=model.getTeam(v);timing.warm.push(performance.now()-warm);const previous=baseline.getTeam(v),partialTeam=partial.getTeam(v);
  if(team!==cached||before!==JSON.stringify(v))errors.push({fold,team:t.title,type:'cache-or-mutation'});
  for(const s of t.sets){
   if(trainKeys.has(publicBuildKey(s,dex)))errors.push({fold,team:t.title,type:'overlap'});
   const p=team[dex.species.get(s.species).id];if(!p){errors.push({fold,team:t.title,species:s.species,type:'missing-prior'});continue;}
   const actual=s.evs.spe,models={},baselineModels={},partialModels={};const old=previous[dex.species.get(s.species).id],part=partialTeam[dex.species.get(s.species).id];for(const layer of PRIOR_LAYERS){const d=p.distributions[layer],mass=d.reduce((n,x)=>n+x,0);if(d.length!==33||Math.abs(mass-1)>1e-9||d.some(x=>!(x>0)||!Number.isFinite(x)))errors.push({fold,team:t.title,species:s.species,layer,type:'invalid-probabilities'});models[layer]={...describe(d),trueProbability:d[actual],nll:-Math.log(d[actual]),brier:d.reduce((n,x,i)=>n+(x-Number(i===actual))**2,0),absoluteError:Math.abs(describe(d).meanSP-actual)};}
   for(const layer of PRIOR_LAYERS){const d=old.distributions[layer];baselineModels[layer]={...describe(d),trueProbability:d[actual],nll:-Math.log(d[actual]),brier:d.reduce((n,x,i)=>n+(x-Number(i===actual))**2,0),absoluteError:Math.abs(describe(d).meanSP-actual)};if((!p.ladder||layer==='rule'||layer==='uniform')&&JSON.stringify(d)!==JSON.stringify(p.distributions[layer]))errors.push({fold,team:t.title,species:s.species,layer,type:'unexpected-baseline-change'});}
   for(const layer of PRIOR_LAYERS){const d=part.distributions[layer];partialModels[layer]={...describe(d),trueProbability:d[actual],nll:-Math.log(d[actual]),brier:d.reduce((n,x,i)=>n+(x-Number(i===actual))**2,0),absoluteError:Math.abs(describe(d).meanSP-actual)};if((layer==='uniform'||layer==='rule'||part.ladder&&p.ladder&&part.ladder.rank===p.ladder.rank)&&JSON.stringify(d)!==JSON.stringify(p.distributions[layer]))errors.push({fold,team:t.title,species:s.species,layer,type:'unexpected-partial-change'});}
   rows.push({fold,team:t.title,build:p.public,actualSP:actual,count:p.count,effectiveCount:p.effectiveCount,natureCount:p.natureCount,similarityMass:p.similarityMass,features:p.features,ladder:p.ladder??null,partialLadder:part.ladder??null,models,baselineModels,partialModels});
  }
 }
 foldReports.push({fold,heldTeams:held.map(t=>t.title),trainingTeams:split.teams.length,trainingSets:db.setCount,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets,cache:model.metrics});
}
function score(xs,field='models'){const mean=(layer,k)=>xs.length?xs.reduce((n,r)=>n+r[field][layer][k],0)/xs.length:null;return {n:xs.length,models:Object.fromEntries(PRIOR_LAYERS.map(l=>[l,{nll:mean(l,'nll'),brier:mean(l,'brier'),meanAbsoluteSPError:mean(l,'absoluteError'),meanTrueProbability:mean(l,'trueProbability')}]))};}
const bySpecies={};for(const r of rows)(bySpecies[r.build.species]??=[]).push(r);
const reliability=Object.fromEntries(PRIOR_LAYERS.map(l=>{const bins=Array.from({length:10},(_,i)=>({lower:i/10,upper:(i+1)/10,n:0,predicted:0,observed:0}));for(const r of rows){const p=r.models[l].maxSpeedProbability,x=bins[Math.min(9,Math.floor(p*10))];x.n++;x.predicted+=p;x.observed+=Number(r.actualSP===32);}return [l,bins.filter(b=>b.n).map(b=>({...b,predicted:b.predicted/b.n,observed:b.observed/b.n}))];}));
const report={version:'alpha.6.5.3.3.5.2.1',revision:PRIOR_REVISION,rawTeams:replicaTeams.length,acceptedTeams:audit.accepted.length,rejectedTeams:audit.rejected,folds:foldReports,summary:score(rows),maxSpeedReliability:reliability,bySpecies:Object.fromEntries(Object.entries(bySpecies).map(([k,v])=>[k,score(v)])),sparse:score(rows.filter(r=>r.effectiveCount<3)),unseen:score(rows.filter(r=>r.count===0)),latencyMs:{cold:stats(timing.cold),warm:stats(timing.warm)},errors,eyeTest:rows,elapsedMs:performance.now()-started};
report.ladder={...ladder.metadata,weight:.5,comparison:{all:{baseline:score(rows,'baselineModels'),updated:score(rows)},covered:{baseline:score(rows.filter(r=>r.ladder),'baselineModels'),updated:score(rows.filter(r=>r.ladder))},uncovered:{baseline:score(rows.filter(r=>!r.ladder),'baselineModels'),updated:score(rows.filter(r=>!r.ladder))}},notes:['Same fold assignments and leakage exclusions; fixed weight not fitted to held-out results. Ladder is external aggregate data; overlap between ladder players and archived teams cannot be ruled out.']};
report.ladder.partialSource=partialLadder.metadata;report.ladder.pairedCompleteComparison=Object.fromEntries([['all',rows],['newlyCovered',rows.filter(r=>r.ladder&&!r.partialLadder)],['previouslyCovered',rows.filter(r=>r.partialLadder)],['uncovered',rows.filter(r=>!r.ladder)]].map(([k,v])=>[k,{replicaOnly:score(v,'baselineModels'),partial:score(v,'partialModels'),complete:score(v)}]));
report.ladder.completeImproved=report.summary.models.build.nll<report.ladder.pairedCompleteComparison.all.partial.models.build.nll;
report.passed=!errors.length&&rows.length===audit.sets&&foldReports.length>=2;report.accuracyImproved=report.summary.models.build.nll<report.summary.models.uniform.nll;report.ladderImproved=report.summary.models.build.nll<report.ladder.comparison.all.baseline.models.build.nll;
writeFileSync(out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(out+'.tmp',out);console.log(JSON.stringify({...report,eyeTest:undefined,bySpecies:undefined},null,2));if(!report.passed)process.exitCode=1;
