// Alpha 6.5.4.4: fit each Damage Calculation tier's perception width against
// the exact calculator.
//
// Plays mirror games with the Damage Calculation benchmark baseline (DC 20) to
// collect real battle states, then for every damaging move between the active
// Pokemon (both directions) compares what a trainer at each DC estimates with
// the exact damage: the corrected calculator with every modifier and the
// opponent's true build (oracleView). Rolls are compared conditional on a hit.
//
// For DC 3-4 the primitive formula's scale is fitted first (median log ratio).
// Each DC's width w then minimises the mean squared gap between the perceived
// and the exact probability that damage reaches h, over HP thresholds
// h = 2%..100% (an integrated KO-Brier). Widths are made non-increasing in DC
// (pool adjacent violators), so a higher DC is never less sure. DC 16 is
// reported for reference; the ladder keeps it exact.
//
// Teams and seeds default to values that differ from the evaluator
// diagnostics, and the build prior excludes the sampled teams.
import {writeFileSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {createSpeedPriorModel,excludeEvaluationTeams} from '../src/ai/doubles-speed-priors.mjs';
import {buildJointPriorDatabase} from '../src/ai/doubles-build-priors.mjs';
import {createBuildConditioningModel} from '../src/ai/doubles-build-conditioning.mjs';
import {createBuildPosteriorTracker,createPosteriorEstimator} from '../src/ai/doubles-build-posterior.mjs';
import {DAMAGE_BENCHMARK_BASELINE} from '../src/ai/doubles-policies.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {oracleView} from '../src/ai/doubles-knowledge.mjs';
import {dcLadder,DC_LADDER_REVISION} from '../src/ai/doubles-dc-ladder.mjs';
import {primitiveDamage} from '../src/ai/doubles-dc-estimators.mjs';
import {perceivedRoll} from '../src/ai/doubles-alpha62-sequence.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {audit,databaseFor,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {rng,hash} from '../src/util.mjs';

const opts={teams:4,seeds:2,seed:3037,sampleSeed:3031,maxStates:400,maxPairs:4000,out:'data/dc-ladder/spreads.json',report:'reports/alpha6544-dc-ladder-fit.json'};
const names={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed','max-states':'maxStates','max-pairs':'maxPairs',out:'out',report:'report'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
const FIT_DCS=[3,4,5,6,7,8,9,10,11,12,13,14,15],REFERENCE_DCS=[16],THRESHOLDS=Array.from({length:50},(_,i)=>(i+1)/50);
const started=performance.now(),id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');

// Teams, held-out priors and games.
const eligible=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw 0;eligible.push(prepareSpeedBenchmarkTeam(t));}catch{}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed),teams=[...groupA,...groupB],titles=new Set(teams.map(t=>t.title));
const split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),db=databaseFor(split.teams);
const conditioning=createBuildConditioningModel({dex,database:buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),config:{cacheLimit:256}});
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20,damageCalculation:20}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};
const states=[];
for(const block of crossSpeedBlocks(opts.teams,opts.seeds,opts.seed))for(const swap of [false,true]){
 const player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile}),ids=['R'+block.a,'R'+block.b];
 await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',priorModel:createSpeedPriorModel({dex,database:db}),
  agents:Object.fromEntries(ids.map(x=>[x,DAMAGE_BENCHMARK_BASELINE])),tuningByPlayer:Object.fromEntries(ids.map(x=>[x,tuning])),
  // The baseline does not read observed damage itself; record it so the posterior tiers see their evidence.
  benchmarkOptionsByPlayer:Object.fromEntries(ids.map(x=>[x,{captureDamageEvidence:true}])),timeoutMs:300000,
  onBenchmarkDecision:ctx=>{if(ctx.view.phase!=='move'||ctx.view.forced)return;const {debug,actions,...view}=ctx.view,opp=Number(ids.find(x=>x!==ctx.playerId).slice(1));
   states.push(structuredClone({block:block.id,swap,player:ctx.playerId,turn:view.turn,view,sets:ctx.sets,oppSets:teams[opp].sets}));}});
}
const pick=rng(hash('dc-ladder-fit',opts.seed)),chosen=states.map(s=>[pick(),s]).sort((a,b)=>a[0]-b[0]).slice(0,opts.maxStates).map(x=>x[1]);

// Samples: rows are {x, w} with weights summing to 1, conditional on a hit.
const rowsOf=d=>{if(!Array.isArray(d?.rolls)||!d.rolls.length)return null;const w=d.weights||d.rolls.map(()=>1),t=w.reduce((n,x)=>n+x,0);return t>0?d.rolls.map((x,i)=>({x,w:w[i]/t})):null;};
const meanOf=rows=>rows.reduce((n,r)=>n+r.x*r.w,0);
const alive=p=>!!p&&!p.fainted&&(p.hp??100)>0;
const ownMoves=(sets,p)=>(sets.find(s=>id(s.name||s.species)===id(p.name)||id(s.species)===id(p.species))?.moves||[]).map(x=>dex.moves.get(x)).filter(m=>m?.exists&&m.category!=='Status');
const sheetMoves=p=>(p.sheet?.moves||[]).map(x=>dex.moves.get(x)).filter(m=>m?.exists&&m.category!=='Status');
const samples=Object.fromEntries([...FIT_DCS,...REFERENCE_DCS].map(dc=>[dc,[]])),evidence=Object.fromEntries([...FIT_DCS,...REFERENCE_DCS].map(dc=>[dc,{opponents:0,hits:0}])),errors=[];
for(const s of chosen){
 try{
  const ov=oracleView(s.view,s.oppSets,dex),exact=estimator(ov,s.sets,3,false,false),pairs=[];
  for(let i=0;i<2;i++)for(let j=0;j<2;j++){
   const own=s.view.activeOwn[i],opp=s.view.activeOpp[j];if(!alive(own)||!alive(opp))continue;
   for(const m of ownMoves(s.sets,own))pairs.push({p:own,q:opp,xp:own,xq:ov.activeOpp[j],m,foe:false});
   for(const m of sheetMoves(opp))pairs.push({p:opp,q:own,xp:ov.activeOpp[j],xq:own,m,foe:true});
  }
  const truth=pairs.map(x=>rowsOf(exact.damage(x.xp,x.xq,x.m,x.foe,false)));
  const tracker=createBuildPosteriorTracker({conditioning,config:{stepsPerDecision:64}}),priorModel=createSpeedPriorModel({dex,database:db});
  for(const dc of [...FIT_DCS,...REFERENCE_DCS]){
   const lad=dcLadder(dc);let est=null;
   if(lad.estimate==='role')est=estimator(s.view,s.sets,3,false,false,{perception:lad.modifiers});
   else if(lad.estimate==='posterior'){est=createPosteriorEstimator({estimator,dex,view:s.view,sets:s.sets,priorModel,tracker,ladder:lad});for(const x of Object.values(est.metrics().posterior?.summary||{})){evidence[dc].opponents++;evidence[dc].hits+=x.observations;}}
   pairs.forEach((x,k)=>{
    const t=truth[k];if(!t)return;
    const tier=lad.estimate==='primitive'?[{x:primitiveDamage(dex,x.p,x.q,x.m,lad.modifiers,1),w:1}]:rowsOf(est.damage(x.p,x.q,x.m,x.foe,false));
    if(!tier||(meanOf(t)===0&&meanOf(tier)===0))return;
    samples[dc].push({tier,truth:t,move:x.m.id,foe:x.foe});
   });
  }
 }catch(e){errors.push({block:s.block,turn:s.turn,error:String(e?.stack||e)});}
}

// Fit.
const median=a=>{const b=a.slice().sort((x,y)=>x-y),n=b.length;return n?(n%2?b[(n-1)/2]:(b[n/2-1]+b[n/2])/2):NaN;};
const above=(rows,h,w)=>rows.reduce((n,r)=>n+r.w*perceivedRoll(r.x,h,w)[1],0);
function prepare(list){
 const r=rng(hash('dc-ladder-pairs',opts.seed)),use=list.length>opts.maxPairs?list.map(x=>[r(),x]).sort((a,b)=>a[0]-b[0]).slice(0,opts.maxPairs).map(x=>x[1]):list;
 return use.map(x=>({...x,target:THRESHOLDS.map(h=>above(x.truth,h,0))}));
}
const distance=(list,w)=>list.reduce((n,x)=>n+THRESHOLDS.reduce((m,h,i)=>m+(above(x.tier,h,w)-x.target[i])**2,0)/THRESHOLDS.length,0)/list.length;
function fitWidth(list){
 const grid=Array.from({length:9},(_,i)=>i/10),scores=grid.map(w=>distance(list,w));let best=scores.indexOf(Math.min(...scores));
 let lo=grid[Math.max(0,best-1)],hi=grid[Math.min(grid.length-1,best+1)];const g=(Math.sqrt(5)-1)/2;
 let a=hi-g*(hi-lo),b=lo+g*(hi-lo),fa=distance(list,a),fb=distance(list,b);
 for(let k=0;k<18;k++){if(fa<fb){hi=b;b=a;fb=fa;a=hi-g*(hi-lo);fa=distance(list,a);}else{lo=a;a=b;fa=fb;b=lo+g*(hi-lo);fb=distance(list,b);}}
 const w=(lo+hi)/2,candidates=[[w,distance(list,w)],...grid.map((x,i)=>[x,scores[i]])].sort((x,y)=>x[1]-y[1]);
 return {width:candidates[0][0],distance:candidates[0][1],exactDistance:scores[0]};
}
// Non-increasing in DC: pool adjacent violators on the fitted widths.
function nonIncreasing(values){
 const blocks=values.map((v,i)=>({sum:v,n:1,from:i}));
 for(let i=0;i<blocks.length-1;){if(blocks[i].sum/blocks[i].n<blocks[i+1].sum/blocks[i+1].n-1e-12){blocks[i]={sum:blocks[i].sum+blocks[i+1].sum,n:blocks[i].n+blocks[i+1].n,from:blocks[i].from};blocks.splice(i+1,1);if(i>0)i--;}else i++;}
 return blocks.flatMap(b=>Array(b.n).fill(b.sum/b.n));
}
const primitiveScale={},perDC={};
for(const dc of [...FIT_DCS,...REFERENCE_DCS]){
 let list=samples[dc];
 if(dcLadder(dc).estimate==='primitive'){
  const ratios=list.filter(x=>x.tier[0].x>0&&meanOf(x.truth)>0).map(x=>Math.log(meanOf(x.truth)/x.tier[0].x));
  primitiveScale[dc]=Math.exp(median(ratios));list=list.map(x=>({...x,tier:x.tier.map(r=>({x:r.x*primitiveScale[dc],w:r.w}))}));
 }
 const prepared=prepare(list),fit=prepared.length?fitWidth(prepared):{width:NaN,distance:NaN,exactDistance:NaN};
 const logs=list.filter(x=>meanOf(x.tier)>0&&meanOf(x.truth)>0).map(x=>Math.log(meanOf(x.tier)/meanOf(x.truth)));
 perDC[dc]={samples:list.length,fitted:prepared.length,hitsPerOpponent:evidence[dc].opponents?evidence[dc].hits/evidence[dc].opponents:0,rawWidth:fit.width,distance:fit.distance,exactDistance:fit.exactDistance,medianLogRatio:median(logs),meanAbsLogRatio:logs.reduce((n,x)=>n+Math.abs(x),0)/Math.max(1,logs.length)};
 console.error('DC',dc,JSON.stringify(perDC[dc]));
}
const monotone=nonIncreasing(FIT_DCS.map(dc=>perDC[dc].rawWidth)),round=x=>Math.round(x*1000)/1000;
const widths=Object.fromEntries(FIT_DCS.map((dc,i)=>[String(dc),round(monotone[i])]));
const fit={revision:'dc-ladder-fit-1',ladder:DC_LADDER_REVISION,generatedBy:'scripts/fit-dc-ladder.mjs',
 method:'Width minimises the mean squared gap between perceived and exact P(damage >= h), h = 2%..100%, over damaging moves between active Pokemon in both directions; exact = corrected calculator with true builds and every modifier; non-increasing in DC.',
 config:{teams:opts.teams,seeds:opts.seeds,seed:opts.seed,sampleSeed:opts.sampleSeed,states:chosen.length,maxPairs:opts.maxPairs},
 widths,primitiveScale:Object.fromEntries(Object.entries(primitiveScale).map(([k,v])=>[k,Number(v.toPrecision(6))])),
 perDC:Object.fromEntries(Object.entries(perDC).map(([k,v])=>[k,Object.fromEntries(Object.entries(v).map(([a,b])=>[a,typeof b==='number'?Number(b.toPrecision(6)):b]))]))};
mkdirSync(dirname(opts.out),{recursive:true});writeFileSync(opts.out,JSON.stringify(fit,null,1)+'\n');
mkdirSync(dirname(opts.report),{recursive:true});writeFileSync(opts.report,JSON.stringify({...fit,teams:teams.map(t=>t.title),statesCaptured:states.length,errors,elapsedMs:performance.now()-started},null,1)+'\n');
console.log(JSON.stringify({widths,primitiveScale:fit.primitiveScale,errors:errors.length,states:chosen.length,elapsedMs:Math.round(performance.now()-started)}));
if(errors.length)process.exitCode=1;
