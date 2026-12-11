import test from 'node:test';
import assert from 'node:assert/strict';
import {materializeBuild,updateBuild,restrictSpeed,createBuildPosteriorTracker,DEFAULT_POSTERIOR_CONFIG} from '../src/ai/doubles-build-posterior.mjs';
import {legalInvestment,STAT_KEYS} from '../src/ai/doubles-build-priors.mjs';
import {projectInvestment} from '../src/ai/doubles-build-damage.mjs';
const sum=a=>a.reduce((n,x)=>n+x,0);
const sp=(o={})=>Object.freeze({hp:0,atk:0,def:0,spa:0,spd:0,spe:0,...o});
const prior=Object.freeze({explicit:[{sp:sp({hp:32,def:32}),probability:.5},{sp:sp({atk:32,spe:32}),probability:.4}],background:.1});
const mass=(d,f)=>sum(d.explicit.filter(r=>f(r.sp)).map(r=>r.probability));

test('materialized background keeps explicit rows exactly, preserves mass and is deterministic',()=>{
 const d=materializeBuild(prior,{particles:256,seed:'x'});
 assert.equal(d.background,0);
 assert.ok(Math.abs(sum(d.explicit.map(r=>r.probability))-1)<1e-12);
 assert.ok(d.explicit.every(r=>legalInvestment(r.sp)));
 const bulky=d.explicit.find(r=>r.sp.hp===32&&r.sp.def===32&&STAT_KEYS.every(k=>['hp','def'].includes(k)||r.sp[k]===0));
 assert.ok(bulky.probability>=.5-1e-12&&bulky.probability<.5+.1/256*4);
 assert.deepEqual(materializeBuild(prior,{particles:256,seed:'x'}),d);
 assert.notDeepEqual(materializeBuild(prior,{particles:256,seed:'y'}),d);
 // Projection machinery accepts the finite form unchanged.
 assert.ok(Math.abs(projectInvestment(d,['hp','def']).mass-1)<1e-9);
});

test('robust update multiplies by the likelihood, keeps an outlier share and memoizes projections',()=>{
 const d=materializeBuild(prior,{particles:64,seed:'u'});let calls=0;
 const r=updateBuild(d,['def'],s=>{calls++;return s.def===32?1:0;},{outlier:.02});
 assert.equal(r.status,'updated');assert.equal(calls,new Set(d.explicit.map(x=>x.sp.def)).size);assert.equal(r.evaluations,calls);
 const truth=mass(r.distribution,s=>s.def===32),before=mass(d,s=>s.def===32);
 assert.ok(Math.abs(truth-(.98+.02*before))<1e-9);
 // Rows ruled out by the hit keep exactly the outlier share of their prior mass.
 const other=r.distribution.explicit.find(x=>x.sp.atk===32&&x.sp.spe===32&&x.sp.def===0&&x.sp.hp===0);
 assert.ok(Math.abs(other.probability-.02*d.explicit.find(x=>x.sp===other.sp).probability)<1e-12);
});

test('contradictions leave the distribution unchanged; invalid inputs are rejected',()=>{
 const d=materializeBuild(prior,{particles:16});
 const r=updateBuild(d,['spd'],()=>0);assert.equal(r.status,'contradiction');assert.equal(r.distribution,d);
 assert.throws(()=>updateBuild(prior,['def'],()=>1),/Materialize/);
 assert.throws(()=>updateBuild(d,['def'],()=>-1),/Invalid likelihood/);
 assert.throws(()=>updateBuild(d,['bad'],()=>1),/axes/);
});

test('Speed restriction concentrates the joint vector, so damage axes move with it',()=>{
 const d=materializeBuild(prior,{particles:512,seed:'s'}),r=restrictSpeed(d,new Set([32]),{outlier:.02});
 assert.ok(mass(r.distribution,s=>s.spe===32)>=.98-1e-9);
 // The fast explicit build carries no bulk, so HP investment falls with it.
 assert.ok(mass(r.distribution,s=>s.hp===32)<mass(d,s=>s.hp===32));
});

test('tracker builds priors per opponent sheet and applies evidence-narrowed Speed before damage',()=>{
 const sheet={species:'Garchomp',nature:'Jolly',item:'choicescarf',ability:'roughskin',moves:['earthquake']};
 const conditioning={infer:()=>({models:{context:prior,'speed-reconciled':prior}})},priorModel={getTeam:()=>({})};
 const tracker=createBuildPosteriorTracker({conditioning});
 const view={perspective:'p1',battleEvents:[],opponent:{pokemon:[{observationId:'opp-0',species:'Garchomp',sheet},{observationId:'opp-1',species:'Kingambit',sheet:{species:'Kingambit',nature:'Adamant',sp:sp({atk:32})}}]}};
 const {priors,summary}=tracker.observe({view,dex:{species:{get:s=>({baseSpecies:s})}},sets:[],estimator:()=>{throw Error('unused');},priorModel});
 assert.equal(priors.get('garchomp'),prior);assert.equal(priors.has('kingambit'),false);assert.deepEqual(summary.garchomp,{observations:0,contradictions:0});
 tracker.applySpeed(priors,[{identity:'opp-0',candidates:[{sp:31,nature:110},{sp:32,nature:110}]}],view);
 const narrowed=priors.get('garchomp');assert.notEqual(narrowed,prior);assert.ok(mass(narrowed,s=>s.spe>=31)>=.98-1e-9);
 // Same restriction reuses the cached distribution (stable projection caches).
 const again=new Map([['garchomp',prior]]);tracker.applySpeed(again,[{identity:'opp-0',candidates:[{sp:32},{sp:31}]}],view);assert.equal(again.get('garchomp'),narrowed);
 // An unnarrowed domain is a no-op.
 const wide=new Map([['garchomp',prior]]);tracker.applySpeed(wide,[{identity:'opp-0',candidates:Array.from({length:33},(_,sp)=>({sp}))}],view);assert.equal(wide.get('garchomp'),prior);
 assert.equal(tracker.metrics().speedRestrictions,1);
});

test('production defaults stay within the benchmarked mixture budget',()=>{
 assert.equal(DEFAULT_POSTERIOR_CONFIG.mode,'conditional4');assert.ok(DEFAULT_POSTERIOR_CONFIG.outlier>0&&DEFAULT_POSTERIOR_CONFIG.outlier<.1);
});
