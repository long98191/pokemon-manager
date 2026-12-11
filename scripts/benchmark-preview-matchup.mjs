import {readFileSync,writeFileSync} from 'node:fs';
import {previewBenchmarkTeams} from './preview-benchmark-rosters.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {rankOwnTeam} from '../src/ai/own-team-preview.mjs';
import {publicPreviewRoster} from '../src/ai/opponent-team-profile.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview,OPPONENT_PREVIEW_REVISION,blendPreviewRows,clearOpponentPreviewCaches} from '../src/ai/opponent-aware-preview.mjs';
const argv=process.argv.slice(2);let full=false,out='reports/alpha64211-preview-matchup.json',coldMatches=300;const seen=new Set();
for(let i=0;i<argv.length;i++){const k=argv[i];if(seen.has(k))throw Error('Repeated option '+k);seen.add(k);
 if(k==='--full')full=true;else if(k==='--out'&&argv[i+1]&&!argv[i+1].startsWith('--'))out=argv[++i];
 else if(k==='--cold-matches'&&/^\d+$/.test(argv[i+1]||''))coldMatches=Number(argv[++i]);
 else throw Error('Usage: [--full] [--out filename.json] [--cold-matches 0..640]');
}
if(coldMatches>640)throw Error('Cold workload limited to 640 matches');
const teams=previewBenchmarkTeams(JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8')));
const makeView=sets=>({sheetMode:'open',opponent:{pokemon:publicSheet(sets).map(sheet=>({species:sheet.species,sheet}))}});
const profile=predictionTendency=>({battling:{teamSelection:20},personality:{predictionTendency,aggression:10,setupPreference:10,riskTolerance:10,switchingTendency:10}});
const sum=(rows,f)=>rows.reduce((n,x)=>n+x.probability*f(x),0);
const distribution=(rows,mode)=>{const d={};for(const r of rows){const k=(mode==='lead'?r.slots.slice(0,2):mode==='reserve'?r.slots.slice(2):mode==='bring'?[...r.slots].sort((a,b)=>a-b):r.slots).join(',');d[k]=(d[k]||0)+r.probability;}return d;};
const tv=(a,b)=>.5*[...new Set([...Object.keys(a),...Object.keys(b)])].reduce((n,k)=>n+Math.abs((a[k]||0)-(b[k]||0)),0);
const pairs=(rows,mode,sets)=>Object.entries(distribution(rows,mode)).map(([k,probability])=>({pokemon:k.split(',').map(x=>sets[+x].species),probability})).sort((a,b)=>b.probability-a.probability);
const pokemon=(rows,sets)=>sets.map((s,i)=>({species:s.species,lead:sum(rows,r=>Number(r.slots.slice(0,2).includes(i))),reserve:sum(rows,r=>Number(r.slots.slice(2).includes(i))),bring:sum(rows,r=>Number(r.slots.includes(i)))}));
const entropy=d=>-Object.values(d).reduce((n,p)=>n+(p>0?p*Math.log2(p):0),0);
const namedDist=(rows,mode,sets)=>Object.fromEntries(pairs(rows,mode,sets).map(x=>[x.pokemon.map(s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')).sort().join(','),x.probability]));
const maxKey=d=>Object.keys(d).sort((a,b)=>d[b]-d[a]||a.localeCompare(b))[0];
const predComparisons=new Map();
function comparePrediction(team,selection,q){
 const key=JSON.stringify([team.title,selection]);if(predComparisons.has(key))return predComparisons.get(key);
 const inferred=q.opponent,actual=rankOwnTeam(team.sets,dex,{selection}),expert=selection===20?actual:rankOwnTeam(team.sets,dex,{selection:20});
 const modes=['lead','reserve','bring'],comparisons={};
 for(const mode of modes){
  const d=namedDist(inferred.rows,mode,inferred.sets),a=namedDist(actual.rows,mode,team.sets),e=namedDist(expert.rows,mode,team.sets);
  comparisons[mode]={entropy:entropy(d),sameSkillReferenceEntropy:entropy(a),expertReferenceEntropy:entropy(e),sameSkillTV:tv(d,a),expertTV:tv(d,e),predictedTop:maxKey(d),sameSkillTop:maxKey(a),expertTop:maxKey(e),topProbability:d[maxKey(d)],expertTopMatch:maxKey(d)===maxKey(e),predicted:d,sameSkillReference:a,expertReference:e};
 }
 const record={team:team.title,selection,comparisons};predComparisons.set(key,record);return record;
}
function diagnostics(q,baseDist){
 const rows=q.rows,lambda=q.opponentWeight,T=q.baseTemperature,constant=blendPreviewRows(rows.map(r=>({...r,matchupScore:.5})),lambda,T).rows;
 const constantTV=tv(baseDist.configuration,distribution(constant,'configuration'));
 if(constantTV>1e-12)throw Error('Constant matchup changed baseline distribution');
 const oldWeights=rows.map(r=>Math.exp((1-lambda)*(r.ownScore-Math.max(...rows.map(x=>x.ownScore)))/T)),z=oldWeights.reduce((n,x)=>n+x,0);
 const oldControl=rows.map((r,i)=>({...r,probability:oldWeights[i]/z}));
 const fullExpected=sum(rows,r=>r.matchupScore),ownExpected=sum(rows,r=>r.ownScore),ablations={};
 for(const [k,w] of Object.entries(q.matchupWeights)){
  const alternative=blendPreviewRows(rows.map(r=>({...r,fullMatchup:r.matchupScore,matchupScore:(r.matchupScore-w*r.matchupComponents[k])/(1-w)})),lambda,T).rows;
  const values=rows.map(r=>r.matchupComponents[k]),range=Math.max(...values)-Math.min(...values);
  ablations[k]={weightedRange:w*range,selectionTV:tv(distribution(rows,'configuration'),distribution(alternative,'configuration')),leadTV:tv(distribution(rows,'lead'),distribution(alternative,'lead')),reserveTV:tv(distribution(rows,'reserve'),distribution(alternative,'reserve')),bringTV:tv(distribution(rows,'bring'),distribution(alternative,'bring')),fullMatchupUtilityLost:fullExpected-sum(alternative,r=>r.fullMatchup),ownUtilityDelta:sum(alternative,r=>r.ownScore)-ownExpected,topAction:alternative[0].actionId};
 }
 return {constantMatchupTV:constantTV,legacyConstantMatchupTV:tv(baseDist.configuration,distribution(oldControl,'configuration')),ablations};
}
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
  profiles.push({rating,opponentWeight:q.opponentWeight,baseTemperature:q.baseTemperature,effectiveTemperature:q.temperature,...diagnostics(q,baseDist),rankMs,firstChooseMs,cachedMs,adaptationTV:Object.fromEntries(Object.keys(baseDist).map(k=>[k,tv(baseDist[k],distribution(q.rows,k))])),ownExpected,ownUtilitySacrificed:sum(baseline.rows,x=>x.finalScore)-ownExpected,matchExpected,matchupUtilityGained:matchExpected-baselineMatch,components:Object.fromEntries(Object.keys(q.matchupWeights).map(k=>[k,sum(q.rows,x=>x.matchupComponents[k])])),leadPairs:pairs(q.rows,'lead',a.sets),reservePairs:pairs(q.rows,'reserve',a.sets),bringFour:pairs(q.rows,'bring',a.sets),pokemon:pokemon(q.rows,a.sets),configurations:q.rows.map(({actionId,slots,lead,reserve,ownScore,ownProbability,matchupScore,matchupComponents,finalScore,probability,openingPlan})=>({actionId,slots,lead,reserve,ownScore,ownProbability,matchupScore,matchupComponents,finalScore,probability,opening:openingPlan.actions}))});
 }
 const predictionSkillSensitivity=[10,15,20].map(selection=>{const q=rankOpponentAwarePreview({sets:a.sets,view,dex,profile:profile(10),opponentSelection:selection});comparePrediction(b,selection,q);return {selection,opponentLeadEntropy:entropy(distribution(q.opponent.rows,'lead')),top:q.opponent.rows[0],ownTop:q.rows[0].actionId,adaptationTV:tv(baseDist.configuration,distribution(q.rows,'configuration')),matchupUtilityGained:sum(q.rows,r=>r.matchupScore)-q.rows.reduce((n,r)=>n+r.ownProbability*r.matchupScore,0),selectionTVFromDefault:tv(distribution(q.rows,'configuration'),Object.fromEntries(profiles.find(p=>p.rating===10).configurations.map(r=>[r.slots.join(','),r.probability])))};});
 results.push({own:a.title,opponent:b.title,monotonicMatchup,predictionSkillSensitivity,ownBaseline:{leadPairs:pairs(baseline.rows,'lead',a.sets),pokemon:pokemon(baseline.rows,a.sets)},prediction:{sets:prediction.sets,sources:prediction.sources,marginals:prediction.marginals,top:prediction.rows.slice(0,10),...(full?{configurations:prediction.rows}:{})},matrix,profiles});
 observedHeap=Math.max(observedHeap,process.memoryUsage().heapUsed);console.log(a.title+' vs '+b.title);
}
const workloadIndex=new Map(workloads.map(w=>[JSON.stringify([w.own,w.opponent,w.rating]),w.args]));
const load=[100,500,1000].map(n=>{const begin=performance.now();for(let i=0;i<n;i++){const w=workloads[i%workloads.length];chooseOpponentAwarePreview(w.args);chooseOpponentAwarePreview(workloadIndex.get(JSON.stringify([w.opponent,w.own,w.rating])));}const ms=performance.now()-begin;observedHeap=Math.max(observedHeap,process.memoryUsage().heapUsed);return {matches:n,previewDecisions:2*n,ms,matchesPerSecond:n/(ms/1000)};});
// Distinct public roster pairs built by deleting one optional move per selected
// member. They are controlled scoring fixtures, not sampled competitive teams.
const variants=teams.map(t=>Array.from({length:64},(_,mask)=>t.sets.map((s,i)=>({...s,moves:(mask&(1<<i))&&s.moves.length>1?s.moves.slice(0,-1):[...s.moves]}))));
const unique=new Set(),coldTimes=[];let coldCacheHits=0;
if(coldMatches>0)outer:for(let v=0;v<64;v++)for(let i=0;i<teams.length;i++)for(let j=i+1;j<teams.length;j++){
 const sets=variants[i][v],enemy=variants[j][(v*17+i+j)%64],view=makeView(enemy),reverse=makeView(sets);
 const key=JSON.stringify([publicPreviewRoster(reverse),publicPreviewRoster(view)]);
 if(unique.has(key))continue;unique.add(key);
 // Clear all five preview caches before EACH directional decision, not Dex data.
 const actions=workloads[0].args.actions,begin=performance.now();
 for(const [s,vw] of [[sets,view],[enemy,reverse]]){
  clearOpponentPreviewCaches(dex);
  const q=chooseOpponentAwarePreview({sets:s,view:vw,dex,profile:profile(10),actions,r:()=>.5});
  coldCacheHits+=q.metrics.hits;if(q.metrics.evaluated!==90||q.metrics.calls!==0)throw Error('Cold workload fell back or used an unexpected evaluator');
 }
 coldTimes.push(performance.now()-begin);observedHeap=Math.max(observedHeap,process.memoryUsage().heapUsed);
 if(coldTimes.length>=coldMatches)break outer;
}
const coldTotal=coldTimes.reduce((a,b)=>a+b,0),sortedCold=[...coldTimes].sort((a,b)=>a-b);
const coldLoad={requestedMatches:coldMatches,matches:coldTimes.length,uniquePublicRosterPairs:unique.size,previewDecisions:2*coldTimes.length,cacheHits:coldCacheHits,ms:coldTotal,meanMatchMs:coldTimes.length?coldTotal/coldTimes.length:null,p95MatchMs:sortedCold.length?sortedCold[Math.ceil(.95*sortedCold.length)-1]:null,matchesPerSecond:coldTotal?coldTimes.length/(coldTotal/1000):null,notes:'Sequential preview only; five preview caches reset before each decision; warmed Dex retained. Synthetic public moveset subsets, not validated tournament teams.'};
if(coldTimes.length!==coldMatches)throw Error('Not enough unique public roster pairs for cold workload');
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const summary=[1,5,10,15,20].map(rating=>{const p=results.map(x=>x.profiles.find(y=>y.rating===rating));const opponentSpecificTV={};for(const mode of ['configuration','lead','reserve','bring']){const distances=[];for(const team of teams){const group=results.filter(x=>x.own===team.title).map(x=>distribution(x.profiles.find(y=>y.rating===rating).configurations,mode));for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++)distances.push(tv(group[i],group[j]));}opponentSpecificTV[mode]=mean(distances);}
 return {rating,opponentWeight:p[0].opponentWeight,opponentSpecificTV,meanConstantMatchupTV:mean(p.map(x=>x.constantMatchupTV)),meanLegacyConstantMatchupTV:mean(p.map(x=>x.legacyConstantMatchupTV)),ablationSummary:Object.fromEntries(Object.keys(p[0].ablations).map(k=>[k,Object.fromEntries(['weightedRange','selectionTV','leadTV','reserveTV','bringTV','fullMatchupUtilityLost','ownUtilityDelta'].map(m=>[m,mean(p.map(x=>x.ablations[k][m]))]))])),adaptationTV:Object.fromEntries(Object.keys(p[0].adaptationTV).map(k=>[k,mean(p.map(x=>x.adaptationTV[k]))])),meanMatchupGain:mean(p.map(x=>x.matchupUtilityGained)),meanOwnSacrifice:mean(p.map(x=>x.ownUtilitySacrificed)),meanRankMs:mean(p.map(x=>x.rankMs)),meanFirstChooseMs:mean(p.map(x=>x.firstChooseMs)),meanCachedMs:mean(p.map(x=>x.cachedMs))};});
writeFileSync(out,JSON.stringify({version:'0.2.0-beta.2-alpha.6.5.3.1.2',revision:OPPONENT_PREVIEW_REVISION,mode:'fast',sheetMode:'open',node:process.version,notes:'Heuristic utility, not damage or win rates. Rank timing uses shared caches and is not strictly cold. Workloads are sequential preview-only decisions, not concurrent battles. Cold workload clears preview caches per decision. Expert references use actual fixture sets only for offline evaluation, never as prediction inputs. Heap is sampled, not a process peak. Fixtures are scoring inputs, not validated tournament teams.',matchups:results.length,distributions:results.length*5,configurations:results.length*5*90,elapsedMs:performance.now()-start,initialHeap,observedHeap,summary,load,coldLoad,predictionComparisons:[...predComparisons.values()],monotonicMatchupCount:results.filter(x=>x.monotonicMatchup).length,results},null,2)+'\n');
console.log('Matchup benchmark saved to '+out);
