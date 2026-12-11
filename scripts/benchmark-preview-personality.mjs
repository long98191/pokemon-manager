import {readFileSync,writeFileSync} from 'node:fs';
import {previewBenchmarkTeams} from './preview-benchmark-rosters.mjs';
import {championsDex} from '../src/teams/champions-engine.mjs';
import {rankOwnTeam,chooseOwnPreview} from '../src/ai/own-team-preview.mjs';
const argv=process.argv.slice(2);
const full=argv.includes('--full'),args=argv.filter(a=>a!=='--full');
if(argv.filter(a=>a==='--full').length>1||args.length&&(args.length!==2||args[0]!=='--out'||!args[1]||args[1].startsWith('--')))throw Error('Usage: [--full] [--out filename.json]');
const out=args[1]||'reports/alpha6416-personality.json';
const teams=previewBenchmarkTeams(JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8')));
const neutral={selection:20,aggression:10,setup:10,risk:10,switching:10};
const axes=['aggression','setup','risk','switching'];
const cases=[{name:'neutral',opts:neutral},...axes.flatMap(axis=>[1,5,15,20].map(value=>({name:axis+'-'+value,opts:{...neutral,[axis]:value}}))),{name:'hyper-offense',opts:{...neutral,aggression:20,setup:1,switching:5}},{name:'setup-sweeper',opts:{...neutral,aggression:18,setup:20,switching:5}},{name:'defensive-pivot',opts:{...neutral,aggression:5,setup:15,switching:20,risk:5}}];
const mean=xs=>xs.reduce((a,b)=>a+b,0)/Math.max(1,xs.length);
const sum=(rows,fn)=>rows.reduce((n,x)=>n+x.probability*fn(x),0);
const isAttack=a=>['attack','speeddrop','pivot'].includes(a.kind)&&!['partingshot','chillyreception','batonpass','thunderwave','stringshot'].includes(a.move);
const tv=(a,b)=>.5*Object.keys(a).reduce((n,k)=>n+Math.abs(a[k]-(b[k]||0)),0);
const byPair=(rows,start)=>{const result={};for(const x of rows){const key=x.slots.slice(start,start+2).join(',');result[key]=(result[key]||0)+x.probability;}return result;};
function summarize(q){
 const rows=q.rows,mons=q.mons,leadPairs=byPair(rows,0),reservePairs=byPair(rows,2);
 const rankedPairs=p=>Object.entries(p).sort((a,b)=>b[1]-a[1]).map(([key,probability])=>({pokemon:key.split(',').map(i=>mons[Number(i)].name),probability}));
 const counts={},moveRates={};for(const x of rows){const name=x.openingPlan.name;counts[name]=(counts[name]||0)+x.probability;for(const move of new Set(x.openingPlan.actions.map(a=>a.move)))moveRates[move]=(moveRates[move]||0)+x.probability;}
 const rates={setup:sum(rows,x=>Number(x.openingPlan.setup)),statSetup:sum(rows,x=>Number(x.openingPlan.actions.some(a=>a.kind==='setup'))),protectedSetup:sum(rows,x=>Number(x.openingPlan.setup&&x.openingPlan.actions.some(a=>['redirect','fakeout','sleep'].includes(a.kind)))),doubleAttack:sum(rows,x=>Number(x.openingPlan.actions.every(isAttack))),attacksPerOpening:sum(rows,x=>x.openingPlan.actions.filter(isAttack).length),openingReliability:sum(rows,x=>x.openingPlan.components.reliability),openingSafety:sum(rows,x=>x.openingPlan.components.safety),immediateOffense:sum(rows,x=>x.openingPlan.immediateOffense??x.openingPlan.components.offense),board:sum(rows,x=>x.openingPlan.components.board),reserveSupport:sum(rows,x=>x.details.reserve.support),reserveOffense:sum(rows,x=>x.details.reserve.offense),reserveDefense:sum(rows,x=>x.details.reserve.defense),reserveSustain:sum(rows,x=>x.details.reserve.sustain),supportBenchCount:sum(rows,x=>x.slots.slice(2).filter(i=>mons[i].redirect||mons[i].heal||mons[i].ability==='armortail'||mons[i].ability==='intimidate').length),pivotBenchCount:sum(rows,x=>x.slots.slice(2).filter(i=>mons[i].pivot).length),turn1Pivot:sum(rows,x=>Number(x.openingPlan.actions.some(a=>a.kind==='pivot'))),friendlyFire:sum(rows,x=>Number(x.openingPlan.states[0].events?.some(e=>e.reason==='friendly-fire'))),leadScore:sum(rows,x=>x.components.lead),totalUtility:sum(rows,x=>x.finalScore)};
 return {rates,moveRates,openingModes:counts,leadPairs:rankedPairs(leadPairs),reservePairs:rankedPairs(reservePairs),pokemon:mons.map((m,i)=>({name:m.name,lead:sum(rows,x=>Number(x.slots.slice(0,2).includes(i))),reserve:sum(rows,x=>Number(x.slots.slice(2).includes(i))),bring:sum(rows,x=>Number(x.slots.includes(i)))})),top:rows.slice(0,5).map(x=>({lead:x.lead,reserve:x.reserve,probability:x.probability,score:x.finalScore,components:x.components,opening:x.openingPlan.actions,leadComponents:x.openingPlan.components,reserveComponents:x.details.reserve})),configurations:rows.map(x=>({actionId:x.actionId,slots:x.slots,lead:x.lead,reserve:x.reserve,probability:x.probability,score:x.finalScore,components:x.components,opening:x.openingPlan.actions,leadComponents:x.openingPlan.components,reserveComponents:x.details.reserve,openingReliability:x.openingPlan.reliabilityInfo?.value,...(full?{payoff:x.openingPlan.payoff,openingDiagnostics:x.details.openingDiagnostics,alternativePlans:x.details.alternativePlans}:{payoff:x.openingPlan.payoff?Object.fromEntries(['gain','damage','speed','durability','special','value'].map(k=>[k,x.openingPlan.payoff[k]])):null,openingDiagnostics:x.details.openingDiagnostics?{scope:x.details.openingDiagnostics.scope,bestByCategory:x.details.openingDiagnostics.bestByCategory,gaps:x.details.openingDiagnostics.gaps}:null})})),distribution:Object.fromEntries(rows.map(x=>[x.actionId,x.probability])),leadDistribution:leadPairs,reserveDistribution:reservePairs};
}
const results=[];
for(const t of teams){
 const profiles=[];
 for(const c of cases){
  const begin=performance.now(),q=rankOwnTeam(t.sets,championsDex,c.opts),coldMs=performance.now()-begin;
  if(q.rows.length!==90||new Set(q.rows.map(x=>x.actionId)).size!==90||q.rows.some(x=>!Number.isFinite(x.finalScore)||!Number.isFinite(x.probability)||x.probability<0)||Math.abs(sum(q.rows,()=>1)-1)>1e-9)throw Error('Invalid distribution '+t.title+' '+c.name);
  const exact=(v,w)=>Object.entries(w).reduce((n,[k,x])=>n+x*v[k],0),close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-12;
  const nonzeroLeadScores=q.rows.filter(x=>x.components.lead>0).length;
  const weightedFormulaPassed=q.rows.every(x=>close(x.components.lead,exact(x.openingPlan.components,q.componentWeights.lead))&&close(x.components.reserve,exact(x.details.reserve,q.componentWeights.reserve))&&close(x.score,exact(x.components,q.weights)));
  if(nonzeroLeadScores!==90||!weightedFormulaPassed)throw Error('Invalid weighted preview scores '+t.title+' '+c.name);
  let cachedMs;
  {const args={actions:q.rows.map(x=>({id:x.actionId})),sets:t.sets,dex:championsDex,r:()=>.5,profile:{battling:{teamSelection:20},personality:{aggression:c.opts.aggression,setupPreference:c.opts.setup,riskTolerance:c.opts.risk,switchingTendency:c.opts.switching}}};chooseOwnPreview(args);const start=performance.now();for(let i=0;i<1000;i++)chooseOwnPreview(args);cachedMs=(performance.now()-start)/1000;}
  profiles.push({name:c.name,settings:c.opts,revision:q.revision,componentWeights:q.componentWeights,validation:{nonzeroLeadScores,weightedFormulaPassed},coldMs,cachedMs,...summarize(q)});
 }
 const compare=(lo,hi)=>({configurationTV:tv(lo.distribution,hi.distribution),leadTV:tv(lo.leadDistribution,hi.leadDistribution),reserveTV:tv(lo.reserveDistribution,hi.reserveDistribution),rateDeltas:Object.fromEntries(Object.keys(lo.rates).map(k=>[k,hi.rates[k]-lo.rates[k]]))});
 const n=profiles.find(p=>p.name==='neutral');
 for(const p of profiles)p.vsNeutral=compare(n,p);
 const comparisons=axes.map(axis=>({axis,...compare(profiles.find(p=>p.name===axis+'-1'),profiles.find(p=>p.name===axis+'-20'))}));
 const curves=axes.map(axis=>({axis,points:[1,5,10,15,20].map(rating=>{const p=profiles.find(p=>p.name===(rating===10?'neutral':axis+'-'+rating));return {rating,rates:p.rates,vsNeutral:p.vsNeutral,topLead:p.leadPairs[0],topReserve:p.reservePairs[0]};})}));
 results.push({title:t.title,url:t.url,profiles,comparisons,curves});console.log('Completed '+t.title);
}
const expected={aggression:{lead:'immediateOffense',reserve:'reserveOffense',direction:1},setup:{lead:'setup',reserve:'reserveSupport',direction:1},risk:{lead:'openingReliability',reserve:null,direction:-1},switching:{lead:null,reserve:'reserveSustain',direction:1}};
const curves=axes.map(axis=>({axis,points:[1,5,10,15,20].map(rating=>{const points=results.map(t=>t.curves.find(c=>c.axis===axis).points.find(p=>p.rating===rating));return {rating,rates:Object.fromEntries(Object.keys(points[0].rates).map(k=>[k,mean(points.map(p=>p.rates[k]))])),configurationTV:mean(points.map(p=>p.vsNeutral.configurationTV)),leadTV:mean(points.map(p=>p.vsNeutral.leadTV)),reserveTV:mean(points.map(p=>p.vsNeutral.reserveTV))};})}));
const summary=axes.map(axis=>{const rows=results.map(t=>t.comparisons.find(x=>x.axis===axis)),e=expected[axis],deltas=Object.fromEntries(Object.keys(rows[0].rateDeltas).map(k=>[k,mean(rows.map(x=>x.rateDeltas[k]))]));const check=k=>k?{metric:k,direction:e.direction,meanDelta:deltas[k],teamsInExpectedDirection:rows.filter(x=>x.rateDeltas[k]*e.direction>1e-9).length,passesAggregate:deltas[k]*e.direction>1e-9}:null;return {axis,configurationTV:mean(rows.map(x=>x.configurationTV)),leadTV:mean(rows.map(x=>x.leadTV)),reserveTV:mean(rows.map(x=>x.reserveTV)),rateDeltas:deltas,expectedLead:check(e.lead),expectedReserve:check(e.reserve)};});
writeFileSync(out,JSON.stringify({version:'0.2.0-beta.2-alpha.6.4.1.6',benchmark:'preview-personality',format:full?'full':'compact',node:process.version,teamSelection:20,notes:'Exact softmax probabilities, not observed battle outcomes. One attribute varied at a time (1,5,10,15,20); three mixed personalities; current evaluator only. Opening diagnostics use the retained shortlist. Compact output retains configuration scores, payoff totals and category gaps; --full includes detailed payoff, outcomes and alternatives. No Turn 2 evaluation. Directional checks are diagnostic, not guaranteed monotonic on every roster. Prediction Tendency inactive in own-only preview.',profiles:cases.map(c=>({name:c.name,...c.opts})),summary,curves,results},null,2)+'\n','utf8');
console.log('Personality benchmark saved to '+out);
