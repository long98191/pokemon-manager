import {readFileSync,writeFileSync} from 'node:fs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview,OPPONENT_PREVIEW_REVISION} from '../src/ai/opponent-aware-preview.mjs';
const argv=process.argv.slice(2),full=argv.includes('--full'),args=argv.filter(x=>x!=='--full');
if(argv.filter(x=>x==='--full').length>1||args.length&&(args.length!==2||args[0]!=='--out'||!args[1]||args[1].startsWith('--')))throw Error('Usage: [--full] [--out filename.json]');
const out=args[1]||'alpha6421-preview-matchup.json',teams=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8'));
const makeView=sets=>({sheetMode:'open',opponent:{pokemon:publicSheet(sets).map(sheet=>({species:sheet.species,sheet}))}});
const profile=predictionTendency=>({battling:{teamSelection:20},personality:{predictionTendency,aggression:10,setupPreference:10,riskTolerance:10,switchingTendency:10}});
const sum=(rows,f)=>rows.reduce((n,x)=>n+x.probability*f(x),0);
const distribution=(rows,mode)=>{const d={};for(const r of rows){const k=(mode==='lead'?r.slots.slice(0,2):mode==='reserve'?r.slots.slice(2):mode==='bring'?[...r.slots].sort((a,b)=>a-b):r.slots).join(',');d[k]=(d[k]||0)+r.probability;}return d;};
const tv=(a,b)=>.5*Object.keys(a).reduce((n,k)=>n+Math.abs(a[k]-(b[k]||0)),0);
const pairs=(rows,mode,sets)=>Object.entries(distribution(rows,mode)).map(([k,probability])=>({pokemon:k.split(',').map(x=>sets[+x].species),probability})).sort((a,b)=>b.probability-a.probability);
const pokemon=(rows,sets)=>sets.map((s,i)=>({species:s.species,lead:sum(rows,r=>Number(r.slots.slice(0,2).includes(i))),reserve:sum(rows,r=>Number(r.slots.slice(2).includes(i))),bring:sum(rows,r=>Number(r.slots.includes(i)))}));
const results=[],workloads=[],start=performance.now(),initialHeap=process.memoryUsage().heapUsed;let observedHeap=initialHeap;
for(const a of teams)for(const b of teams){
 if(a===b)continue;
 const view=makeView(b.sets),profiles=[],baseline=rankOpponentAwarePreview({sets:a.sets,view,dex,profile:profile(10),opponentWeight:0});
 const actions=baseline.rows.map(x=>({id:x.actionId,slots:x.slots})),baseDist=Object.fromEntries(['configuration','lead','reserve','bring'].map(k=>[k,distribution(baseline.rows,k)]));
 let prediction,matrix,last=null,monotonicMatchup=true;
 for(const rating of [1,5,10,15,20]){
  const p=profile(rating),input={sets:a.sets,view,dex,profile:p},begin=performance.now(),q=rankOpponentAwarePreview(input),rankMs=performance.now()-begin;
  if(q.mode!=='fast'||q.rows.length!==90||new Set(q.rows.map(x=>x.actionId)).size!==90||q.rows.some(x=>!Number.isFinite(x.finalScore)||!Number.isFinite(x.probability)||x.probability<0||Object.values(x.matchupComponents).some(v=>!Number.isFinite(v)||v<0||v>1))||Math.abs(sum(q.rows,()=>1)-1)>1e-9)throw Error('Invalid matchup '+a.title+' / '+b.title);
  const ownExpected=sum(q.rows,x=>x.ownScore),matchExpected=sum(q.rows,x=>x.matchupScore),baselineMatch=q.rows.reduce((n,x)=>n+x.ownProbability*x.matchupScore,0);
  if(last!==null&&matchExpected<last-1e-10)monotonicMatchup=false;last=matchExpected;
  const args={...input,actions,r:()=>.5},cold=performance.now();chooseOpponentAwarePreview(args);const firstChooseMs=performance.now()-cold;
  const warm=performance.now();for(let i=0;i<100;i++)chooseOpponentAwarePreview(args);const cachedMs=(performance.now()-warm)/100;
  workloads.push({own:a.title,opponent:b.title,rating,args});prediction??=q.opponent;matrix??=q.matrix;
  profiles.push({rating,opponentWeight:q.opponentWeight,rankMs,firstChooseMs,cachedMs,adaptationTV:Object.fromEntries(Object.keys(baseDist).map(k=>[k,tv(baseDist[k],distribution(q.rows,k))])),ownExpected,ownUtilitySacrificed:sum(baseline.rows,x=>x.finalScore)-ownExpected,matchExpected,matchupUtilityGained:matchExpected-baselineMatch,components:Object.fromEntries(Object.keys(q.matchupWeights).map(k=>[k,sum(q.rows,x=>x.matchupComponents[k])])),leadPairs:pairs(q.rows,'lead',a.sets),reservePairs:pairs(q.rows,'reserve',a.sets),bringFour:pairs(q.rows,'bring',a.sets),pokemon:pokemon(q.rows,a.sets),configurations:q.rows.map(({actionId,slots,lead,reserve,ownScore,ownProbability,matchupScore,matchupComponents,finalScore,probability,openingPlan})=>({actionId,slots,lead,reserve,ownScore,ownProbability,matchupScore,matchupComponents,finalScore,probability,opening:openingPlan.actions}))});
 }
 results.push({own:a.title,opponent:b.title,monotonicMatchup,ownBaseline:{leadPairs:pairs(baseline.rows,'lead',a.sets),pokemon:pokemon(baseline.rows,a.sets)},prediction:{sets:prediction.sets,sources:prediction.sources,marginals:prediction.marginals,top:prediction.rows.slice(0,10),...(full?{configurations:prediction.rows}:{})},matrix,profiles});
 observedHeap=Math.max(observedHeap,process.memoryUsage().heapUsed);console.log(a.title+' vs '+b.title);
}
const workloadIndex=new Map(workloads.map(w=>[JSON.stringify([w.own,w.opponent,w.rating]),w.args]));
const load=[100,500,1000].map(n=>{const begin=performance.now();for(let i=0;i<n;i++){const w=workloads[i%workloads.length];chooseOpponentAwarePreview(w.args);chooseOpponentAwarePreview(workloadIndex.get(JSON.stringify([w.opponent,w.own,w.rating])));}const ms=performance.now()-begin;observedHeap=Math.max(observedHeap,process.memoryUsage().heapUsed);return {matches:n,previewDecisions:2*n,ms,matchesPerSecond:n/(ms/1000)};});
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const summary=[1,5,10,15,20].map(rating=>{const p=results.map(x=>x.profiles.find(y=>y.rating===rating));return {rating,opponentWeight:p[0].opponentWeight,adaptationTV:Object.fromEntries(Object.keys(p[0].adaptationTV).map(k=>[k,mean(p.map(x=>x.adaptationTV[k]))])),meanMatchupGain:mean(p.map(x=>x.matchupUtilityGained)),meanOwnSacrifice:mean(p.map(x=>x.ownUtilitySacrificed)),meanRankMs:mean(p.map(x=>x.rankMs)),meanFirstChooseMs:mean(p.map(x=>x.firstChooseMs)),meanCachedMs:mean(p.map(x=>x.cachedMs))};});
writeFileSync(out,JSON.stringify({version:'0.2.0-beta.2-alpha.6.4.2.1',revision:OPPONENT_PREVIEW_REVISION,mode:'fast',sheetMode:'open',node:process.version,notes:'Heuristic utility, not damage or win rates. Rank timing uses shared caches and is not strictly cold. Workloads are warm sequential preview-only decisions, not concurrent battles. Heap is sampled, not a process peak. Fixtures are scoring inputs, not validated tournament teams.',matchups:results.length,distributions:results.length*5,configurations:results.length*5*90,elapsedMs:performance.now()-start,initialHeap,observedHeap,summary,load,monotonicMatchupCount:results.filter(x=>x.monotonicMatchup).length,results},null,2)+'\n');
console.log('Matchup benchmark saved to '+out);
