// Exact evidence likelihood audit, separate from action evaluation.
import {writeFileSync,renameSync} from 'node:fs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {createSpeedPriorModel,excludeEvaluationTeams} from '../src/ai/doubles-speed-priors.mjs';
import {audit,databaseFor,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {hash,rng} from '../src/util.mjs';



import {extractHistoricalDamage} from '../src/ai/doubles-damage-evidence.mjs';
import {prepareDamageLikelihood,evaluateDamageLikelihood,publicHPDisplay,DAMAGE_LIKELIHOOD_REVISION} from '../src/ai/doubles-damage-likelihood.mjs';
import {resolveDamageDependencies,DAMAGE_DEPENDENCY_REVISION} from '../src/ai/doubles-damage-dependencies.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {likelihoodFixtures,runDamageFixture} from './damage-audit-fixtures.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
const opts={teams:3,seeds:2,seed:2027,sampleSeed:2029,fixtureSamples:4,perObserver:4,out:'alpha65432-likelihood.json'};
const names={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed','fixture-samples':'fixtureSamples','per-observer':'perObserver',out:'out'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
for(const k of ['teams','seeds','seed','sampleSeed','fixtureSamples','perObserver'])if(!Number.isInteger(opts[k])||opts[k]<1)throw Error('Invalid '+k);
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20,damageCalculation:20}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
const eligible=[],excluded=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('battle-only form');eligible.push(prepareSpeedBenchmarkTeam(t));}catch(e){excluded.push({title:t.title,reason:String(e.message||e)});}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),started=performance.now();
const db=databaseFor(split.teams);



const blocks=crossSpeedBlocks(opts.teams,opts.seeds,opts.seed),games=[],fixtures=[],errors=[],times=[];
const catalog={counts:{},rows:[]};for(const m of dex.moves.all()){if(!m.exists||!['Physical','Special'].includes(m.category))continue;const x=resolveDamageDependencies(m);catalog.counts[x.kind]=(catalog.counts[x.kind]||0)+1;catalog.rows.push({move:m.id,category:m.category,basePower:m.basePower,...x});}
const fullSP=sp=>Object.fromEntries(['hp','atk','def','spa','spd','spe'].map(k=>[k,sp?.[k]||0]));
const inc=(o,k)=>o[k]=(o[k]||0)+1;
const stats=xs=>{const a=xs.slice().sort((a,b)=>a-b);return a.length?{n:a.length,mean:a.reduce((n,x)=>n+x,0)/a.length,p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)}:null;};
function auditLikelihood(row,input,truth){const t=performance.now(),p=prepareDamageLikelihood({...input,row,dex,estimator});if(p.status!=='ready')return {move:row.move,direction:row.direction,status:p.status,reason:p.reason};
 const target=row.direction==='outgoing'?row.target:row.attacker,matching=truth?.filter(s=>s.species===target.species)||[],truthSP=matching.length===1?fullSP(matching[0].sp):null;
 const trueLikelihood=truthSP?p.evaluate(fullSP(Object.fromEntries(p.axes.map(k=>[k,truthSP[k]])))):null;
 // Exact projection tables, with no weights or truth entering the calculation.
 const rows=p.projection.rows.map(x=>({key:x.key,likelihood:p.evaluate(x.sp)})),nonzero=rows.filter(x=>x.likelihood>0).length,ms=performance.now()-t;times.push(ms);
 return {move:row.move,direction:row.direction,sequence:row.sequence,status:nonzero?'evaluated':'contradiction',axes:p.axes,possible:rows.length,nonzero,trueLikelihood,ms,calculator:p.metrics(),likelihoods:rows.map(x=>x.likelihood)};
}
function save(){const rows=games.flatMap(g=>g.observers.flatMap(o=>o.rows)),all=[...fixtures.flatMap(f=>f.rows),...rows],evaluated=all.filter(r=>['evaluated','contradiction'].includes(r.status)),checked=evaluated.filter(r=>r.trueLikelihood!=null),counts={},structural={},reasons={};for(const r of all){inc(counts,r.status);if(r.reason)inc(reasons,r.reason);}for(const g of games)for(const o of g.observers)for(const [k,n] of Object.entries(o.extraction.counts))structural[k]=(structural[k]||0)+n;
 const complete=games.length===blocks.length*2&&fixtures.length===selectedFixtures.length*opts.fixtureSamples,passed=complete&&!errors.length&&checked.length>0&&checked.every(r=>r.trueLikelihood>0)&&evaluated.every(r=>r.status==='evaluated'&&r.calculator.fallbacks===0)&&rows.some(r=>r.status==='evaluated'&&r.direction==='incoming')&&rows.some(r=>r.status==='evaluated'&&r.direction==='outgoing');
 const report={version:'alpha.6.5.4.3.2',revision:DAMAGE_LIKELIHOOD_REVISION,dependencyRevision:DAMAGE_DEPENDENCY_REVISION,opts,planned:blocks.length*2,completed:games.length,complete,passed,catalog,summary:{structural,counts,reasons,checked:checked.length,truthNonzero:checked.filter(r=>r.trueLikelihood>0).length,contradictions:evaluated.filter(r=>r.status==='contradiction').length,latency:stats(times)},fixtures,games,errors,notes:['Ordinary move dependencies derive from metadata, unusual overrides/hooks deferred; catalog is structural not calculator certification.','Exact integer HP likelihood conditional on landed noncritical hit. Uniform latent compatible pre-hit HP; exact projected SP axes not compressed. 48-pixel display deferred.','Truth SP is a separate offline oracle query only. Live likelihood tables do not consume opponent SP. Deferred contexts not contradictions. All results shadow-only.','Per-observer cap limits exact table evaluations; extraction counts include all last-request observations. Side swaps/perspectives are correlated.']};writeFileSync(opts.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(opts.out+'.tmp',opts.out);return report;}
const selectedFixtures=likelihoodFixtures.filter(f=>dex.moves.get((f.moves||f.a.moves)[0]).exists);
for(const f of selectedFixtures)for(let i=0;i<opts.fixtureSamples;i++){try{const r=await runDamageFixture(f,opts.seed+i,{captureLikelihood:true}),rows=[];for(const x of r.likelihoodInput){for(const row of x.evidence.rows.filter(y=>y.status==='candidate'&&y.move===r.move&&y.target.side==='p2'&&y.target.slot===0)){if(x.perspective==='p1'&&row.health.before.kind==='public-rounded'&&row.health.before.display!==publicHPDisplay(r.beforeHP,r.maxHP))throw Error('Public HP before mismatch '+f.id);if(x.perspective==='p1'&&row.health.after.kind==='public-rounded'&&!r.log.some(l=>l.startsWith('|-heal|p2a:'))&&row.health.after.display!==publicHPDisplay(r.afterHP,r.maxHP))throw Error('Public HP after mismatch '+f.id);const {truth,evidence,...input}=x;rows.push(auditLikelihood(row,input,truth));}}fixtures.push({fixture:f.id,seed:r.seed,rows,log:r.log});}catch(e){errors.push({fixture:f.id,error:String(e.stack||e)});}}
for(const block of blocks)for(const swap of [false,true]){
 const player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile}),last=new Map(),options=Object.fromEntries([block.a,block.b].map(k=>['R'+k,{captureDamageEvidence:true,optimizeObservation:true}]));
 try{const r=await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',agents:{['R'+block.a]:'attributes',['R'+block.b]:'attributes'},tuningByPlayer:{['R'+block.a]:tuning,['R'+block.b]:tuning},priorModel:createSpeedPriorModel({dex,database:db}),benchmarkOptionsByPlayer:options,benchmarkDecisionDiagnostics:false,timeoutMs:120000,onBenchmarkDecision:ctx=>{last.set(ctx.playerId,{view:ctx.view,ownSets:ctx.sets});}});if(r.aiStats.errors)throw Error('Battle choice errors');
 const observers=[];for(const [player,x] of last){const other=player==='R'+block.a?block.b:block.a,perspective=x.view.perspective,opponentSheet=x.view.opponent.pokemon.filter(p=>p.sheet).map(p=>p.sheet),truth=teams[other].sets.map(s=>({species:s.species,sp:s.evs})),extraction=extractHistoricalDamage({view:x.view,dex,ownSets:x.ownSets}),rows=[],quota={incoming:0,outgoing:0};for(const row of extraction.rows){if(row.status!=='candidate')continue;const direction=row.direction;if(quota[direction]>=Math.ceil(opts.perObserver/2))continue;const result=auditLikelihood(row,{perspective,ownSets:x.ownSets,opponentSheet},truth);rows.push(result);if(result.status!=='deferred')quota[direction]++;}observers.push({player,perspective,extraction:{...extraction,rows:undefined},rows});}
 games.push({block:block.id,swap,turns:r.turns,observers});}catch(e){errors.push({block:block.id,swap,error:String(e.stack||e)});}save();
}
const report=save();console.log(JSON.stringify({completed:report.completed,planned:report.planned,passed:report.passed,summary:report.summary,catalog:report.catalog.counts,errors},null,2));if(!report.passed)process.exitCode=1;
