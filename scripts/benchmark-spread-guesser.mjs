// Accuracy of the spread guesser (src/teams/spread-guesser.mjs) on held-out
// Regulation M-A replica teams, whose real natures and Stat Points are known.
//
//   npm run benchmark:spread-guesser -- [--folds 5] [--out reports/spread-guesser.json]
//
// Grouped folds as in benchmark:build-conditioning: the build model and the
// replica lookup see only the other folds, minus any team sharing four or
// more sets with a test team, so near-copies of a test team cannot leak its
// spread. Two cases: the sheet shows the nature (Regulation M-B on), and it
// does not (most Regulation M-A sheets). Win rate is not measured here; see
// the guesser's header for the battle test.
import {writeFileSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {audit,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {groupedFolds,excludeEvaluationTeams} from '../src/ai/doubles-speed-priors.mjs';
import {buildJointPriorDatabase} from '../src/ai/doubles-build-priors.mjs';
import {createBuildConditioningModel} from '../src/ai/doubles-build-conditioning.mjs';
import {championsStats} from '../src/ai/doubles-knowledge.mjs';
import {createSpreadGuesser,GUESS_MODES,SPREAD_GUESSER_REVISION} from '../src/teams/spread-guesser.mjs';
import {STAT_KEYS} from '../src/teams/stats.mjs';

const o={folds:5,seed:2027,out:'reports/spread-guesser.json'};
for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i].slice(2),v=process.argv[i+1];if(!process.argv[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+process.argv[i]);o[k]=typeof o[k]==='number'?Number(v):v;}
if(!Number.isInteger(o.folds)||o.folds<2||o.folds>10)throw Error('Invalid --folds');
const mean=a=>a.length?a.reduce((n,x)=>n+x,0)/a.length:null,share=(a,f)=>mean(a.map(x=>Number(f(x))));
const started=performance.now(),rows=[];
for(const [fold,indices] of groupedFolds(audit.accepted,o.folds,dex).entries()){
 const held=indices.map(i=>audit.accepted[i]),split=excludeEvaluationTeams(audit.accepted.filter((_,i)=>!indices.includes(i)),held,dex);
 const model=createBuildConditioningModel({dex,database:buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder})});
 for(const mode of GUESS_MODES){
  const guesser=createSpreadGuesser({dex,model,replicaTeams:split.teams,mode});
  for(const nature of ['shown','hidden'])for(const t of held){
   const input=t.sets.map(s=>({...s,evs:undefined,nature:nature==='shown'?s.nature:''})),g=guesser.guessTeam(input,{seed:o.seed});
   for(const [i,s] of t.sets.entries()){
    const x=g.sets[i],truth=championsStats(dex,s.species,s.evs,s.nature),est=championsStats(dex,s.species,x.evs,x.nature);
    rows.push({fold,mode,nature,natureSource:g.provenance[i].nature,spreadSource:g.provenance[i].spread,natureRight:x.nature===s.nature,exact:STAT_KEYS.every(k=>x.evs[k]===s.evs[k]),spMAE:mean(STAT_KEYS.map(k=>Math.abs(x.evs[k]-s.evs[k]))),statMAE:mean(STAT_KEYS.map(k=>Math.abs(est[k]-truth[k]))),speedWithin1:Math.abs(est.spe-truth.spe)<=1});
   }
  }
 }
 console.error(`fold ${fold}: ${held.length} test teams, ${split.teams.length} training teams`);
}
const cells=GUESS_MODES.flatMap(mode=>['shown','hidden'].map(nature=>{const a=rows.filter(r=>r.mode===mode&&r.nature===nature);
 return {mode,nature,sets:a.length,natureRight:share(a,r=>r.natureRight),exactSpread:share(a,r=>r.exact),spMAE:mean(a.map(r=>r.spMAE)),statMAE:mean(a.map(r=>r.statMAE)),speedWithin1:share(a,r=>r.speedWithin1),
  natureSources:Object.fromEntries(['sheet','build','species-moves','species-item','species','role'].map(k=>[k,share(a,r=>r.natureSource===k)])),spreadSources:Object.fromEntries(['replica','model'].map(k=>[k,share(a,r=>r.spreadSource===k)]))};}));
const report={revision:SPREAD_GUESSER_REVISION,config:o,teams:audit.accepted.length,elapsedMs:performance.now()-started,
 notes:['Held-out grouped folds; the replica lookup and build model see only other folds, minus near-copies of the test teams, so the replica share is lower than on real sheets.','natureRight with nature shown is 1 by construction.','statMAE and speedWithin1 compare actual stats, so a wrong nature counts against them.'],cells};
mkdirSync(dirname(o.out),{recursive:true});writeFileSync(o.out,JSON.stringify(report,null,1)+'\n');
console.log(JSON.stringify(cells,null,1));
