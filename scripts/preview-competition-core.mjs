// Pure scheduling, scoring and reporting helpers for the cross-roster benchmark.
import {parseWorkers} from './parallel-games.mjs';
export const BENCHMARK_REVISION='preview-competition-5';
export const WEIGHT_PROFILES=Object.freeze(Object.fromEntries(Object.entries({
 current:{lead:.40,offense:.25,defense:.25,speed:.10},
 'reduced-speed':{lead:.40,offense:.30,defense:.25,speed:.05},
 'offensive-emphasis':{lead:.40,offense:.40,defense:.15,speed:.05},
 'lead-emphasis':{lead:.50,offense:.30,defense:.15,speed:.05},
 'no-speed':{lead:.45,offense:.35,defense:.20,speed:0}
}).map(([k,v])=>[k,Object.freeze(v)])));

export function parseCompetitionArgs(args){
 const defaults={'games-per-matchup':100,'selection-test':20,'selection-control':1,'battle-attributes':12,personality:10,'prediction-tendency':null,'opponent-selection':10,seed:2027,workers:'auto','weights-test':'current','weights-control':'current',out:'reports/alpha64212-preview-competition.json'};
 const flags=new Set(['resume','repair-fixtures','validate-only']),seen=new Set(),o={...defaults};
 for(let i=0;i<args.length;i++){
  const k=args[i].startsWith('--')?args[i].slice(2):'';if(!k||(!Object.hasOwn(defaults,k)&&!flags.has(k)))throw Error('Unknown option '+args[i]);
  if(seen.has(k))throw Error('Duplicate option --'+k);seen.add(k);
  if(flags.has(k)){o[k]=true;continue;}
  const v=args[++i];if(!v||v.startsWith('--'))throw Error('Missing value --'+k);
  if(k==='out'||k==='weights-test'||k==='weights-control'||k==='workers'){o[k]=v;continue;}
  if(!/^\d+$/.test(v))throw Error('Invalid integer --'+k);o[k]=Number(v);
 }
 o['prediction-tendency']??=o.personality;
 for(const k of ['selection-test','selection-control','battle-attributes','personality','prediction-tendency','opponent-selection'])if(o[k]<1||o[k]>20)throw Error('Rating out of range --'+k);
 for(const k of ['weights-test','weights-control'])if(!Object.hasOwn(WEIGHT_PROFILES,o[k]))throw Error('Unknown weight profile --'+k+': '+o[k]);
 if(o['selection-test']<o['selection-control']||(o['selection-test']===o['selection-control']&&o['weights-test']===o['weights-control']))throw Error('Testing skill must exceed control skill, or equal skills must use different weight profiles');
 if(o['games-per-matchup']<2||o['games-per-matchup']>10000||o['games-per-matchup']%2)throw Error('Games per directional matchup must be even (2..10000)');
 o.workers=parseWorkers(o.workers,32);
 if(o.seed>0xffffffff)throw Error('Seed out of range');
 return o;
}
export function makeBlocks(n,games,seed,hash){
 if(!Number.isInteger(n)||n<2||!Number.isInteger(games)||games<2||games%2)throw Error('Invalid schedule');
 const blocks=[],seeds=new Set();
 // Same seed and stable roster identity in each four-game block.
 for(let a=0;a<n;a++)for(let b=a+1;b<n;b++)for(let k=0;k<games/2;k++){
  const id=a+'-'+b+'-'+k;let s=hash(seed,'preview-competition',id);while(seeds.has(s))s=(s+1)>>>0;seeds.add(s);
  blocks.push({id,a,b,index:k,seed:s,games:[
   {id:id+'-0',test:a,control:b,p1:a,p2:b},
   {id:id+'-1',test:a,control:b,p1:b,p2:a},
   {id:id+'-2',test:b,control:a,p1:a,p2:b},
   {id:id+'-3',test:b,control:a,p1:b,p2:a}
  ]});
 }
 return blocks;
}
export const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
export const stats=a=>{if(!a.length)return null;const x=[...a].sort((a,b)=>a-b);return {mean:mean(x),median:x.length%2?x[(x.length-1)/2]:(x[x.length/2-1]+x[x.length/2])/2,p95:x[Math.ceil(.95*x.length)-1],max:x.at(-1)};};
export const entropy=p=>-p.reduce((n,x)=>n+(x>0?x*Math.log2(x):0),0);
export function canonicalAction(slots){
 if(!Array.isArray(slots)||slots.length!==4||new Set(slots).size!==4||slots.some(x=>!Number.isInteger(x)||x<0||x>5))throw Error('Invalid selection slots');
 return 'team '+[...slots.slice(0,2).sort((a,b)=>a-b),...slots.slice(2).sort((a,b)=>a-b)].map(x=>x+1).join('');
}
export function compactDistribution(q){
 if(q.mode!=='fast'||q.rows.length!==90||new Set(q.rows.map(r=>r.actionId)).size!==90||Math.abs(q.rows.reduce((s,r)=>s+r.probability,0)-1)>1e-9||q.rows.some(r=>![r.finalScore,r.ownScore,r.matchupScore,r.probability,...Object.values(r.matchupComponents)].every(Number.isFinite)||r.probability<0))throw Error('Invalid opponent-aware rank');
 const rows=q.rows.map(r=>({actionId:r.actionId,slots:r.slots,probability:r.probability,ownScore:r.ownScore,matchupScore:r.matchupScore,matchupComponents:r.matchupComponents,finalScore:r.finalScore,opening:r.openingPlan.actions}));
 return {temperature:q.temperature,baseTemperature:q.baseTemperature,opponentWeight:q.opponentWeight,opponentSelection:q.opponent.selection,entropy:entropy(rows.map(r=>r.probability)),expectedOwn:rows.reduce((s,r)=>s+r.probability*r.ownScore,0),expectedMatchup:rows.reduce((s,r)=>s+r.probability*r.matchupScore,0),expectedUtility:rows.reduce((s,r)=>s+r.probability*r.finalScore,0),rows};
}
export function scoreChoice(dist,reference,actionId){
 const r=dist.rows.find(x=>x.actionId===actionId),e=reference.rows.find(x=>x.actionId===actionId);if(!r||!e)throw Error('Missing selected configuration '+actionId);
 return {native:{...r,rank:dist.rows.indexOf(r)+1,regret:dist.rows[0].finalScore-r.finalScore,expectedOwn:dist.expectedOwn,expectedMatchup:dist.expectedMatchup,expectedUtility:dist.expectedUtility},expert:{...e,rank:reference.rows.indexOf(e)+1,regret:reference.rows[0].finalScore-e.finalScore}};
}
const outcome=g=>g.winner===null?.5:g.winner==='test'?1:0;
function totals(rows){const wins=rows.filter(g=>g.winner==='test').length,losses=rows.filter(g=>g.winner==='control').length,draws=rows.length-wins-losses;return {games:rows.length,wins,losses,draws,winRate:rows.length?wins/rows.length:null,pointRate:rows.length?(wins+.5*draws)/rows.length:null};}
function bucket(rows,key){
 const map=new Map();for(const r of rows)for(const k of key(r)){let a=map.get(k);if(!a)map.set(k,a=[]);a.push(r);}
 return [...map].map(([key,a])=>({key,count:a.length,rate:a.length/rows.length,wins:a.filter(x=>x.result===1).length,draws:a.filter(x=>x.result===.5).length,pointRate:mean(a.map(x=>x.result))})).sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key));
}
function selectionSummary(rows){
 const labels=(r,slots)=>slots.map(i=>r.roster[i]).sort().join(' / ');
 const lead=bucket(rows,r=>[labels(r,r.slots.slice(0,2))]),bench=bucket(rows,r=>[labels(r,r.slots.slice(2))]),bring=bucket(rows,r=>[labels(r,r.slots)]),configurations=bucket(rows,r=>[labels(r,r.slots.slice(0,2))+' | '+labels(r,r.slots.slice(2))]);
 const individual=bucket(rows,r=>r.slots.map(i=>r.roster[i])).map(x=>({...x,leadRate:rows.filter(r=>r.slots.slice(0,2).some(i=>r.roster[i]===x.key)).length/rows.length,benchRate:rows.filter(r=>r.slots.slice(2).some(i=>r.roster[i]===x.key)).length/rows.length}));
 return {games:rows.length,individual,lead,bench,bring,configurations,configurationEntropy:entropy(configurations.map(x=>x.rate)),uniqueConfigurations:configurations.length,meanNativeRegret:mean(rows.map(r=>r.scores.native.regret)),meanExpertRegret:mean(rows.map(r=>r.scores.expert.regret)),meanExpertRank:mean(rows.map(r=>r.scores.expert.rank)),meanExpertOwn:mean(rows.map(r=>r.scores.expert.ownScore)),meanExpertMatchup:mean(rows.map(r=>r.scores.expert.matchupScore)),meanExpertUtility:mean(rows.map(r=>r.scores.expert.finalScore))};
}
function pairedInference(blocks,rng){
 if(!blocks.length)return null;
 const values=blocks.map(b=>({pair:b.a+'-'+b.b,value:mean(b.records.map(outcome))}));
 const groups=new Map();for(const x of values){if(!groups.has(x.pair))groups.set(x.pair,[]);groups.get(x.pair).push(x.value);}
 const p=mean(values.map(x=>x.value));let variance=0,estimable=true;
 for(const a of groups.values()){if(a.length<2){estimable=false;break;}const m=mean(a),v=a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1);variance+=(a.length/values.length)**2*v/a.length;}
 const se=estimable?Math.sqrt(variance):null,delta=values.map(x=>x.value-.5),observed=Math.abs(delta.reduce((a,b)=>a+b,0));let exceed=0;
 const permutations=10000;for(let i=0;i<permutations;i++){let z=0;for(const x of delta)z+=(rng()<.5?-1:1)*x;if(Math.abs(z)>=observed-1e-12)exceed++;}
 return {seedBlocks:values.length,pointRate:p,standardError:se,confidence95:se===null?null:[Math.max(0,p-1.96*se),Math.min(1,p+1.96*se)],pValue:(exceed+1)/(permutations+1),permutations,method:'Stratified seed-block normal CI; two-sided Monte Carlo sign-flip test under exchangeability of skill labels within blocks; draws count as half.'};
}
function calibration(rows){
 // Center within roster/opponent/skill strata. These are descriptive associations,
 // not causal estimates; both players' outcomes and repeated seeds are correlated.
 const groups=new Map();for(const r of rows){const k=[r.team,r.opponent,r.group].join(':');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
 const get={own:r=>r.scores.expert.ownScore,matchup:r=>r.scores.expert.matchupScore,utility:r=>r.scores.expert.finalScore,lead:r=>r.scores.expert.matchupComponents.lead,offense:r=>r.scores.expert.matchupComponents.offense,defense:r=>r.scores.expert.matchupComponents.defense,speed:r=>r.scores.expert.matchupComponents.speed};
 return Object.fromEntries(Object.entries(get).map(([key,f])=>{
  let xx=0,yy=0,xy=0;const bins=Array.from({length:5},()=>({n:0,points:0,baseline:0}));
  for(const a of groups.values()){const mx=mean(a.map(f)),my=mean(a.map(r=>r.result));for(const r of a){const x=f(r)-mx,y=r.result-my;xx+=x*x;yy+=y*y;xy+=x*y;}
   const sorted=[...a].sort((a,b)=>f(a)-f(b)||a.gameId.localeCompare(b.gameId));
   // Give tied scores a common midrank bin, so a tie cannot fabricate score differences.
   for(let lo=0;lo<sorted.length;){let hi=lo+1;while(hi<sorted.length&&f(sorted[hi])===f(sorted[lo]))hi++;
    const bin=bins[Math.min(4,Math.floor(5*(lo+hi)/(2*sorted.length)))];for(let i=lo;i<hi;i++){bin.n++;bin.points+=sorted[i].result;bin.baseline+=my;}lo=hi;}
  }
  return [key,{withinStratumCorrelation:xx&&yy?xy/Math.sqrt(xx*yy):null,quintiles:bins.map((b,i)=>({quintile:i+1,n:b.n,pointRate:b.n?b.points/b.n:null,baselinePointRate:b.n?b.baseline/b.n:null,adjustedPointRateDelta:b.n?(b.points-b.baseline)/b.n:null}))}];
 }));
}
export function summarizeCompetition(blocks,teams,rng){
 const records=blocks.flatMap(b=>b.records),observations=records.flatMap(g=>['test','control'].map(group=>({...g[group],group,gameId:g.id,result:g.winner===null?.5:g.winner===group?1:0,roster:teams[g[group].team].sets.map(s=>s.species)})));
 const directional=[];for(let a=0;a<teams.length;a++)for(let b=0;b<teams.length;b++){if(a===b)continue;const games=records.filter(g=>g.test.team===a&&g.control.team===b),ids=new Set(games.map(g=>g.id)),o=observations.filter(x=>ids.has(x.gameId));directional.push({test:a,control:b,...totals(games),selection:{test:selectionSummary(o.filter(r=>r.group==='test')),control:selectionSummary(o.filter(r=>r.group==='control'))}});}
 const byRoster=teams.map((t,i)=>{const a=observations.filter(r=>r.team===i&&r.group==='test'),b=observations.filter(r=>r.team===i&&r.group==='control'),rate=x=>mean(x.map(r=>r.result));return {team:i,title:t.title,testGames:a.length,controlGames:b.length,testPointRate:rate(a),controlPointRate:rate(b),skillContrast:!a.length||!b.length?null:rate(a)-rate(b),testSelection:selectionSummary(a),controlSelection:selectionSummary(b)};});
 const bySide=['p1','p2'].map(side=>({side,...totals(records.filter(g=>g.test.side===side))}));
 const sum=k=>records.reduce((n,g)=>n+(g.metrics[k]||0),0);
 return {overall:totals(records),paired:pairedInference(blocks,rng),directional,byRoster,bySide,calibration:calibration(observations),performance:{battleMs:stats(records.map(g=>g.wallMs)),previewMs:stats(records.flatMap(g=>[g.test.previewMs,g.control.previewMs])),turns:stats(records.map(g=>g.turns)),damageCalls:sum('damageCalls'),scenarioEvaluations:sum('scenarios'),rejectedChoices:sum('errors'),fallbacks:sum('approximateCalls'),stagnantDecisions:sum('stalled'),longBattles:records.filter(g=>g.turns>=40).length}};
}
