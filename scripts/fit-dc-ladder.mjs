// Alpha 6.5.4.4: fit each Damage Calculation tier's perception width against
// the exact calculator, per Battle Knowledge band (6.5.4.4.1).
//
// Plays mirror games with the Damage Calculation benchmark baseline (DC 20) to
// collect real battle states, then for every damaging move between the active
// Pokemon (both directions) compares what a trainer at each DC and Battle
// Knowledge band estimates with the exact damage: the corrected calculator
// with every modifier and the opponent's true build (oracleView). Rolls are
// compared conditional on a hit.
//
// For DC 3-4 the primitive formula's scale is fitted first (median log ratio);
// it uses no battle mechanics, so one width serves every band. Each cell's
// width w then minimises the mean squared gap between the perceived and the
// exact probability that damage reaches h, over HP thresholds h = 2%..100%
// (an integrated KO-Brier). Widths are made non-increasing in DC within each
// band (pool adjacent violators) and non-increasing in Battle Knowledge, so a
// higher rating is never less sure. DC 16 is fitted for the bands that miss
// mechanics; with every mechanic known the ladder keeps DC 16-20 exact.
//
// --dcs 3,4,5 fits a subset and --partial writes its cells; --merge a,b,c
// combines partial files into the final table (for parallel runs).
// Teams and seeds default to values that differ from the evaluator
// diagnostics, and the build prior excludes the sampled teams.
import {writeFileSync,mkdirSync,readFileSync} from 'node:fs';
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
import {dcLadder,DC_LADDER_REVISION,BK_WIDTH_BANDS} from '../src/ai/doubles-dc-ladder.mjs';
import {primitiveDamage} from '../src/ai/doubles-dc-estimators.mjs';
import {perceivedRoll} from '../src/ai/doubles-alpha62-sequence.mjs';
import {resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {audit,databaseFor,legalSpecies,ladderArchive,ladder} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
import {sampleSpeedTeams,crossSpeedBlocks} from './speed-benchmark-schedule.mjs';
import {attributeProfile} from './attribute-benchmark-core.mjs';
import {rng,hash} from '../src/util.mjs';

const opts={teams:4,seeds:2,seed:3037,sampleSeed:3031,maxStates:400,maxPairs:4000,out:'data/dc-ladder/spreads.json',report:'reports/alpha6544-dc-ladder-fit.json',dcs:'',partial:'',merge:''};
const names={'teams-per-side':'teams',seeds:'seeds',seed:'seed','sample-seed':'sampleSeed','max-states':'maxStates','max-pairs':'maxPairs',out:'out',report:'report',dcs:'dcs',partial:'partial',merge:'merge'};
for(let i=2;i<process.argv.length;i+=2){const k=names[process.argv[i].slice(2)],v=process.argv[i+1];if(!k||v==null)throw Error('Invalid option '+process.argv[i]);opts[k]=typeof opts[k]==='number'?Number(v):v;}
const ALL_DCS=[3,4,5,6,7,8,9,10,11,12,13,14,15,16],THRESHOLDS=Array.from({length:50},(_,i)=>(i+1)/50),TOP=BK_WIDTH_BANDS.at(-1);
const FIT_DCS=opts.dcs?String(opts.dcs).split(',').map(Number):ALL_DCS;
if(FIT_DCS.some(dc=>!ALL_DCS.includes(dc)))throw Error('--dcs must be within 3..16');
// Cells: primitive DCs use no mechanics (one band); DC 16 with every mechanic known stays exact.
const bandsFor=dc=>dc<=4?[0]:dc===16?BK_WIDTH_BANDS.filter(b=>b<TOP):BK_WIDTH_BANDS;
const cellKey=(dc,band)=>dc+':'+band;
// A placeholder table lets dcLadder describe every cell before any width exists.
const PLACEHOLDER={widths:Object.fromEntries(ALL_DCS.map(dc=>[String(dc),Object.fromEntries(BK_WIDTH_BANDS.map(b=>[String(b),0]))])),primitiveScale:{3:1,4:1}};
const ladderFor=(dc,band)=>dcLadder(dc,{bk:band||1,fit:PLACEHOLDER});
const started=performance.now(),id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');

// Samples: rows are {x, w} with weights summing to 1, conditional on a hit.
const rowsOf=d=>{if(!Array.isArray(d?.rolls)||!d.rolls.length)return null;const w=d.weights||d.rolls.map(()=>1),t=w.reduce((n,x)=>n+x,0);return t>0?d.rolls.map((x,i)=>({x,w:w[i]/t})):null;};
const meanOf=rows=>rows.reduce((n,r)=>n+r.x*r.w,0);
const alive=p=>!!p&&!p.fainted&&(p.hp??100)>0;
const ownMoves=(sets,p)=>(sets.find(s=>id(s.name||s.species)===id(p.name)||id(s.species)===id(p.species))?.moves||[]).map(x=>dex.moves.get(x)).filter(m=>m?.exists&&m.category!=='Status');
const sheetMoves=p=>(p.sheet?.moves||[]).map(x=>dex.moves.get(x)).filter(m=>m?.exists&&m.category!=='Status');
let samples,evidence,teams=[],states=[],chosen=[];const errors=[];
if(!opts.merge){
// Teams, held-out priors and games.
const eligible=[];for(const t of audit.accepted){try{if(t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly||/-mega(?:-|$)/i.test(f.name||'');}))throw 0;eligible.push(prepareSpeedBenchmarkTeam(t));}catch{}}
const {groupA,groupB}=sampleSpeedTeams(eligible,opts.teams,opts.sampleSeed);teams=[...groupA,...groupB];const titles=new Set(teams.map(t=>t.title));
const split=excludeEvaluationTeams(audit.accepted,audit.accepted.filter(t=>titles.has(t.title)),dex),db=databaseFor(split.teams);
const conditioning=createBuildConditioningModel({dex,database:buildJointPriorDatabase({dex,teams:split.teams,legalSpecies,archive:ladderArchive,ladder}),config:{cacheLimit:256}});
const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20,damageCalculation:20}},tuning={...resolveAlpha6Tuning(),noviceNoise:0,eliteNoise:0};

for(const block of crossSpeedBlocks(opts.teams,opts.seeds,opts.seed))for(const swap of [false,true]){
 const player=k=>({id:'R'+k,name:teams[k].title,team:teams[k].team,battlerProfile:profile}),ids=['R'+block.a,'R'+block.b];
 await doublesBattle({a:player(swap?block.b:block.a),b:player(swap?block.a:block.b),seed:block.seed,sheetMode:'open',priorModel:createSpeedPriorModel({dex,database:db}),
  agents:Object.fromEntries(ids.map(x=>[x,DAMAGE_BENCHMARK_BASELINE])),tuningByPlayer:Object.fromEntries(ids.map(x=>[x,tuning])),
  // The baseline does not read observed damage itself; record it so the posterior tiers see their evidence.
  benchmarkOptionsByPlayer:Object.fromEntries(ids.map(x=>[x,{captureDamageEvidence:true}])),timeoutMs:300000,
  onBenchmarkDecision:ctx=>{if(ctx.view.phase!=='move'||ctx.view.forced)return;const {debug,actions,...view}=ctx.view,opp=Number(ids.find(x=>x!==ctx.playerId).slice(1));
   states.push(structuredClone({block:block.id,swap,player:ctx.playerId,turn:view.turn,view,sets:ctx.sets,oppSets:teams[opp].sets}));}});
}
const pick=rng(hash('dc-ladder-fit',opts.seed));chosen=states.map(s=>[pick(),s]).sort((a,b)=>a[0]-b[0]).slice(0,opts.maxStates).map(x=>x[1]);

const cells=FIT_DCS.flatMap(dc=>bandsFor(dc).map(band=>({dc,band,key:cellKey(dc,band)})));
samples=Object.fromEntries(cells.map(c=>[c.key,[]]));evidence=Object.fromEntries(cells.map(c=>[c.key,{opponents:0,hits:0}]));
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
  for(const {dc,band,key} of cells){
   const lad=ladderFor(dc,band);let est=null;
   if(lad.estimate==='role')est=estimator(s.view,s.sets,3,false,false,{perception:lad.modifiers});
   else if(lad.estimate==='posterior'){est=createPosteriorEstimator({estimator,dex,view:s.view,sets:s.sets,priorModel,tracker,ladder:lad});for(const x of Object.values(est.metrics().posterior?.summary||{})){evidence[key].opponents++;evidence[key].hits+=x.observations;}}
   pairs.forEach((x,k)=>{
    const t=truth[k];if(!t)return;
    const tier=lad.estimate==='primitive'?[{x:primitiveDamage(dex,x.p,x.q,x.m,lad.modifiers,1),w:1}]:rowsOf(est.damage(x.p,x.q,x.m,x.foe,false));
    if(!tier||(meanOf(t)===0&&meanOf(tier)===0))return;
    samples[key].push({tier,truth:t,move:x.m.id,foe:x.foe});
   });
  }
 }catch(e){errors.push({block:s.block,turn:s.turn,error:String(e?.stack||e)});}
}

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
// Non-increasing: pool adjacent violators on the fitted widths.
function nonIncreasing(values){
 const blocks=values.map((v,i)=>({sum:v,n:1,from:i}));
 for(let i=0;i<blocks.length-1;){if(blocks[i].sum/blocks[i].n<blocks[i+1].sum/blocks[i+1].n-1e-12){blocks[i]={sum:blocks[i].sum+blocks[i+1].sum,n:blocks[i].n+blocks[i+1].n,from:blocks[i].from};blocks.splice(i+1,1);if(i>0)i--;}else i++;}
 return blocks.flatMap(b=>Array(b.n).fill(b.sum/b.n));
}
const sig=v=>typeof v==='number'?Number(v.toPrecision(6)):v;
let primitiveScale={},perCell={},config={teams:opts.teams,seeds:opts.seeds,seed:opts.seed,sampleSeed:opts.sampleSeed,states:chosen.length,maxPairs:opts.maxPairs},partials=[];
if(opts.merge){
 partials=String(opts.merge).split(',').map(f=>JSON.parse(readFileSync(f,'utf8')));
 for(const x of partials){Object.assign(primitiveScale,x.primitiveScale);Object.assign(perCell,x.perCell);errors.push(...x.errors);}
 config={...partials[0].config,parts:partials.length};teams=partials[0].teams;
}else{
 for(const dc of FIT_DCS)for(const band of bandsFor(dc)){
  const key=cellKey(dc,band);let list=samples[key];
  if(dc<=4){
   const ratios=list.filter(x=>x.tier[0].x>0&&meanOf(x.truth)>0).map(x=>Math.log(meanOf(x.truth)/x.tier[0].x));
   primitiveScale[dc]=Math.exp(median(ratios));list=list.map(x=>({...x,tier:x.tier.map(r=>({x:r.x*primitiveScale[dc],w:r.w}))}));
  }
  const prepared=prepare(list),fit=prepared.length?fitWidth(prepared):{width:NaN,distance:NaN,exactDistance:NaN};
  const logs=list.filter(x=>meanOf(x.tier)>0&&meanOf(x.truth)>0).map(x=>Math.log(meanOf(x.tier)/meanOf(x.truth)));
  perCell[key]=Object.fromEntries(Object.entries({dc,band,samples:list.length,fitted:prepared.length,hitsPerOpponent:evidence[key].opponents?evidence[key].hits/evidence[key].opponents:0,rawWidth:fit.width,distance:fit.distance,exactDistance:fit.exactDistance,medianLogRatio:median(logs),meanAbsLogRatio:logs.reduce((n,x)=>n+Math.abs(x),0)/Math.max(1,logs.length)}).map(([k,v])=>[k,sig(v)]));
  console.error('DC',dc,'BK band',band,JSON.stringify(perCell[key]));
 }
 if(opts.partial){
  mkdirSync(dirname(opts.partial),{recursive:true});
  writeFileSync(opts.partial,JSON.stringify({dcs:FIT_DCS,config,teams:teams.map(t=>t.title),statesCaptured:states.length,primitiveScale,perCell,errors,elapsedMs:performance.now()-started})+'\n');
  console.log(JSON.stringify({partial:opts.partial,dcs:FIT_DCS,errors:errors.length,elapsedMs:Math.round(performance.now()-started)}));
  process.exit(errors.length?1:0);
 }
}
const missing=ALL_DCS.flatMap(dc=>bandsFor(dc).map(b=>cellKey(dc,b))).filter(k=>!perCell[k]||!Number.isFinite(perCell[k].rawWidth));
if(missing.length)throw Error('Missing fitted cells: '+missing.join(', '));
// Primitive DCs share one width across bands. Then non-increasing in DC within
// each band (DC 16 only where it is fitted), then in Battle Knowledge.
const raw=(dc,band)=>perCell[cellKey(dc,dc<=4?0:band)].rawWidth,round=x=>Math.round(x*1000)/1000,table={};
for(const band of BK_WIDTH_BANDS){
 const dcs=ALL_DCS.filter(dc=>dc<16||band<TOP),mono=nonIncreasing(dcs.map(dc=>raw(dc,band)));
 dcs.forEach((dc,i)=>{(table[dc]??={})[band]=mono[i];});
}
for(const dc of ALL_DCS){let floor=0;for(const band of [...BK_WIDTH_BANDS].reverse()){if(table[dc][band]==null)continue;floor=Math.max(floor,table[dc][band]);table[dc][band]=floor;}}
const widths=Object.fromEntries(ALL_DCS.map(dc=>[String(dc),Object.fromEntries(Object.entries(table[dc]).map(([b,w])=>[b,round(w)]))]));
const fit={revision:'dc-ladder-fit-2',ladder:DC_LADDER_REVISION,generatedBy:'scripts/fit-dc-ladder.mjs',
 method:'Per DC and Battle Knowledge band, the width minimises the mean squared gap between perceived and exact P(damage >= h), h = 2%..100%, over damaging moves between active Pokemon in both directions; exact = corrected calculator with true builds and every modifier; non-increasing in DC and in Battle Knowledge.',
 bands:BK_WIDTH_BANDS,config,widths,primitiveScale:Object.fromEntries(Object.entries(primitiveScale).map(([k,v])=>[k,Number(Number(v).toPrecision(6))])),perCell};
mkdirSync(dirname(opts.out),{recursive:true});writeFileSync(opts.out,JSON.stringify(fit,null,1)+'\n');
mkdirSync(dirname(opts.report),{recursive:true});writeFileSync(opts.report,JSON.stringify({...fit,teams:Array.isArray(teams)?teams.map(t=>t.title||t):teams,statesCaptured:opts.merge?partials.map(x=>x.statesCaptured):states.length,errors,elapsedMs:performance.now()-started},null,1)+'\n');
console.log(JSON.stringify({widths,primitiveScale:fit.primitiveScale,errors:errors.length,elapsedMs:Math.round(performance.now()-started)}));
if(errors.length)process.exitCode=1;
