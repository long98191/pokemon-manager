// Held-out live public observations, no posterior update.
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
import {damageBenchmarkBaseline} from './damage-benchmark-oracle.mjs';


import {extractHistoricalDamage,DAMAGE_EVIDENCE_REVISION} from '../src/ai/doubles-damage-evidence.mjs';
import {fixtures,runDamageFixture} from './damage-audit-fixtures.mjs';
const opts={teams:3,seeds:2,seed:2027,sampleSeed:2029,fixtureSamples:8,baseline:'',out:'reports/alpha65431-evidence.json'};
const names={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed','fixture-samples':'fixtureSamples',baseline:'baseline',out:'out'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
opts.baseline=damageBenchmarkBaseline(opts.baseline||undefined);
for(const k of ['teams','seeds','seed','sampleSeed','fixtureSamples'])if(!Number.isInteger(opts[k])||opts[k]<(['seed','sampleSeed','fixtureSamples'].includes(k)?0:1))throw Error('Invalid '+k);
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20,damageCalculation:20}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
const eligible=[],excluded=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw Error('battle-only form');eligible.push(prepareSpeedBenchmarkTeam(t));}catch(e){excluded.push({title:t.title,reason:String(e.message||e)});}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title)),split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),started=performance.now();
const db=databaseFor(split.teams);


const blocks=crossSpeedBlocks(opts.teams,opts.seeds,opts.seed),games=[],errors=[],fixtureRows=[],times=[];
const stats=xs=>{const a=xs.slice().sort((a,b)=>a-b);return a.length?{n:a.length,mean:a.reduce((n,x)=>n+x,0)/a.length,p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)}:null;};
const compact=r=>({...r,rows:r.rows.map(({context,...x})=>x)});
function summarize(reports){const counts={},direction={},rows=reports.flatMap(r=>r.rows);for(const r of rows){const k=r.reason||r.status;counts[k]=(counts[k]||0)+1;if(r.status==='candidate')direction[r.direction]=(direction[r.direction]||0)+1;}return {damageLines:rows.length,candidates:rows.filter(x=>x.status==='candidate').length,koCensored:rows.filter(x=>x.rawDamage?.censored).length,spreadCandidates:rows.filter(x=>x.status==='candidate'&&x.spreadTargets>1).length,counts,direction,tailDamage:reports.reduce((n,r)=>n+r.tailDamage,0)};}
function save(){const reports=games.flatMap(g=>g.observers.map(o=>o.report)),summary=summarize(reports),checked=fixtureRows.filter(r=>r.truthChecked),complete=games.length===blocks.length*2&&fixtureRows.length===fixtures.length*opts.fixtureSamples,passed=complete&&!errors.length&&summary.candidates>0&&summary.direction.incoming>0&&summary.direction.outgoing>0&&checked.every(r=>r.truthContained)&&(!opts.fixtureSamples||checked.length>0);const report={version:'alpha.6.5.4.3.1',revision:DAMAGE_EVIDENCE_REVISION,opts,teams:teams.map(t=>({title:t.title,source:t.source})),training:{teams:split.teams.length,excludedTeams:split.excludedTeams,excludedSets:split.excludedSets},planned:blocks.length*2,completed:games.length,complete,passed,summary,fixtureValidation:{checked:checked.length,contained:checked.filter(r=>r.truthContained).length,rows:fixtureRows},extractionMs:stats(times),errors,games,elapsedMs:performance.now()-started,notes:['Each observer is separate; last request per side, terminal events may be absent. Incomplete tails not finalized.','Public HP uses conservative one-unit bounds; own exact HP observer-local. KO raw damage right-censored. Structural candidates not validated likelihoods.','Fixture oracle checks HP loss, not investment or raw overkill. Manual partial-HP setups excluded from truth check. No production changes.']};writeFileSync(opts.out+'.tmp',JSON.stringify(report,null,2)+'\n');renameSync(opts.out+'.tmp',opts.out);return report;}
for(const f of fixtures)for(let i=0;i<opts.fixtureSamples;i++)try{const r=await runDamageFixture(f,(opts.seed+i)>>>0,{captureEvidence:true}),e=r.evidence,rows=e.rows.filter(x=>x.move===r.move&&x.target?.side==='p2'&&x.target.slot===0),row=rows.find(x=>x.status==='candidate'),truthChecked=!!row&&!f.targetHP&&!r.crit&&!r.miss&&!r.immune&&r.targetDamageLines.length===1&&!r.log.some(l=>l.startsWith('|-heal|p2a:')),actual=(r.beforeHP-r.afterHP)/r.maxHP,truthContained=truthChecked?actual>=row.loss.lo-1e-12&&actual<=row.loss.hi+1e-12:null;fixtureRows.push({fixture:f.id,seed:r.seed,actual,truthChecked,truthContained,counts:e.counts,rows:compact(e).rows,log:r.log});}catch(e){errors.push({fixture:f.id,error:String(e.stack||e)});}
for(const block of blocks)for(const swap of [false,true]){
 const player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile}),last=new Map(),options=Object.fromEntries([block.a,block.b].map(k=>['R'+k,{captureDamageEvidence:true,optimizeObservation:true}]));
 try{const r=await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',agents:{['R'+block.a]:opts.baseline,['R'+block.b]:opts.baseline},tuningByPlayer:{['R'+block.a]:tuning,['R'+block.b]:tuning},priorModel:createSpeedPriorModel({dex,database:db}),benchmarkOptionsByPlayer:options,benchmarkDecisionDiagnostics:false,timeoutMs:120000,onBenchmarkDecision:ctx=>{const t=performance.now(),report=extractHistoricalDamage({view:ctx.view,dex,ownSets:ctx.sets});times.push(performance.now()-t);last.set(ctx.playerId,{player:ctx.playerId,turn:ctx.view.turn,report:compact(report)});}});if(r.aiStats.errors)throw Error('Battle choice errors');games.push({block:block.id,swap,turns:r.turns,winner:r.winner,observers:[...last.values()]});}catch(e){errors.push({block:block.id,swap,error:String(e.stack||e)});}save();
}
const report=save();console.log(JSON.stringify({completed:report.completed,planned:report.planned,passed:report.passed,summary:report.summary,fixtureValidation:{checked:report.fixtureValidation.checked,contained:report.fixtureValidation.contained},extractionMs:report.extractionMs,errors},null,2));if(!report.passed)process.exitCode=1;
