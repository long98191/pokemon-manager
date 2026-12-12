// Alpha.6.5.4.4.2: HP distributions in the corrected turn simulator, and the
// critical-hit branch from Damage Calculation 16.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hitHP,fullHP,damageHP,berryHP,MAX_POINTS} from '../src/ai/doubles-hp-distribution.mjs';
import {hitOutcome,simulateSequence,hitRows} from '../src/ai/doubles-alpha62-sequence.mjs';
import {critStage,critChance,critEstimator,critKO,CRIT_CHANCE} from '../src/ai/doubles-crit.mjs';
import {perceiveEstimator} from '../src/ai/doubles-dc-estimators.mjs';
import {dcLadder,CRIT_DC} from '../src/ai/doubles-dc-ladder.mjs';
import {alpha5Config,resolveAlpha6Tuning} from '../src/ai/doubles-tuning.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';

const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,a+' != '+b);
const lin=(a,b,n=16)=>Array.from({length:n},(_,i)=>a+(b-a)*i/(n-1));
const rows=x=>({x,w:x.map(()=>1/x.length)});
const profile={battling:{damageCalculation:20,battleKnowledge:20,tacticalCoordination:20,prediction:20},personality:{}};
const config={...alpha5Config(profile,resolveAlpha6Tuning()),damageWidth:0};
const mon=(name,hp,spe,extra={})=>({name,species:'Garchomp',hp,types:['Normal'],stats:{hp:150,spe},boosts:{},...extra});
const attack=(side,slot,target,extra={})=>({side,slot,kind:'attack',move:'tackle',priority:0,targets:[target],...extra});
const run=(board,events,damage,extra={})=>simulateSequence({board,events,config,damage,speed:p=>p?.stats?.spe||0,damageCorrections:true,...extra});

test('one hit on an unhit Pokemon matches the single-hit outcome',()=>{
 const x=lin(.3,.62);
 for(const [start,width] of [[1,0],[.55,0],[.55,.2],[.4,.35]]){
  const h=hitHP(fullHP(start),rows(x),{hit:.85,width}),ref=hitOutcome({rolls:x,accuracy:.85},start,1,width);
  near(h.amount,ref.damage);near(h.ko,ref.ko);
 }
});

test('two hits that each leave the target up can KO it together',()=>{
 // The audit case: 80% to deal 42.5-50%, then a sure 49-58%.
 const first=rows(lin(.425,.5)),second=rows(lin(.49,.58));
 let exact=0;for(const a of first.x)for(const b of second.x)if(a+b>=1-1e-8)exact+=.8/256;
 const h1=hitHP(fullHP(1),first,{hit:.8}),h2=hitHP(h1.points,second,{hit:1});
 near(h1.ko,0);near(h1.ko+h2.ko,exact);assert.ok(exact>.38&&exact<.39);
 assert.ok(h1.points.length<=MAX_POINTS);
});

test('focus fire in the turn simulator: histogram on the corrected path, legacy unchanged',()=>{
 const board=[[mon('a',100,200),mon('b',100,150)],[mon('x',100,100),mon('y',100,50)]];
 const events=[attack(0,0,{side:1,slot:0}),attack(0,1,{side:1,slot:0})];
 const damage=(p)=>p.name==='a'?{rolls:lin(.425,.5),accuracy:.8}:{rolls:lin(.49,.58),accuracy:1};
 const corrected=run(board,events,damage);
 near(corrected.features.ko,.38125);near(1-corrected.remaining[2].alive,.38125);
 const legacy=run(board,events,damage,{damageCorrections:false});
 near(legacy.features.ko,0);
});

test('Focus Sash saves only the full-HP branches and stays while it most likely has not triggered',()=>{
 const board=[[mon('a',100,200),mon('b',100,150)],[mon('x',100,100,{item:'focussash'}),null]];
 const events=[attack(0,0,{side:1,slot:0}),attack(0,1,{side:1,slot:0})];
 const damage=p=>p.name==='a'?{rolls:[1.2],accuracy:.4}:{rolls:[1.2],accuracy:1};
 const r=run(board,events,damage);
 // 40%: the sash triggers, then the second hit KOs; 60%: the sash saves the second hit.
 near(r.features.ko,.4);near(r.remaining[2].hp,.6/150);
 // Every surviving branch has used it by then; after the first hit alone it most likely has not.
 assert.equal(r.remaining[2].p.item,'');
 assert.equal(run(board,events.slice(0,1),damage).remaining[2].p.item,'focussash');
});

test('a berry heals each branch once, when that branch drops to its threshold',()=>{
 const h=hitHP(fullHP(1),rows([.4,.6]),{hit:1});
 const b=berryHP(h.points,.5,.25);
 near(b.eaten,.5);near(b.uneaten,.5);near(b.gain,.125);
 const again=berryHP(hitHP(b.points,rows([.3]),{hit:1}).points,.5,.25);
 // The .6 branch drops to .3 and eats; the branch that already ate does not.
 near(again.eaten,.5);near(again.uneaten,0);
 const board=[[mon('a',100,200),mon('b',100,150)],[mon('x',100,100,{item:'sitrusberry'}),null]];
 const r=run(board,[attack(0,0,{side:1,slot:0}),attack(0,1,{side:1,slot:0})],p=>p.name==='a'?{rolls:[.4,.6],accuracy:1}:{rolls:[.3],accuracy:1});
 // Branch 60%: -.3 leaves 30%, eats, 55%. Branch 40%: eats, 65%, then -.3 leaves 35%.
 near(r.remaining[2].hp,(.55+.35)/2);assert.equal(r.remaining[2].p.item,'');
});

test('recoil and residual damage KO only the branches they reach',()=>{
 const low=hitHP(fullHP(1),rows([.85,.95]),{hit:1});
 const after=damageHP(low.points,.1);
 near(after.ko,.5);near(after.points.length,1);near(after.points[0].v,.05);
 // A faster foe leaves our attacker at 15% or 5%; Life Orb then KOs only the 5% branch.
 const board=[[mon('a',100,100,{item:'lifeorb'}),null],[mon('x',100,200),null]];
 const events=[attack(1,0,{side:0,slot:0}),attack(0,0,{side:1,slot:0})];
 const r=run(board,events,p=>p.name==='x'?{rolls:[.85,.95],accuracy:1}:{rolls:[.1],accuracy:1});
 near(r.features.lost,.5);
});

test('crit stage, chance and blockers',()=>{
 const m=id=>dex.moves.get(id),p=(extra={})=>({species:'Garchomp',hp:100,...extra}),q=(extra={})=>({species:'Incineroar',hp:100,...extra});
 assert.deepEqual(CRIT_CHANCE,[0,1/24,1/8,1/2,1]);
 assert.equal(critChance(critStage(p(),q(),m('earthquake'))),1/24);
 assert.equal(critChance(critStage(p(),q(),m('stoneedge'))),1/8);
 assert.equal(critChance(critStage(p({item:'scopelens'}),q(),m('stoneedge'))),1/2);
 assert.equal(critChance(critStage(p({item:'scopelens',ability:'superluck'}),q(),m('stoneedge'))),1);
 assert.equal(critChance(critStage(p({volatiles:{'Focus Energy':true}}),q(),m('earthquake'))),1/2);
 assert.equal(critStage(p(),q({ability:'shellarmor'}),m('earthquake')),0);
 assert.equal(critStage(p(),q(),m('earthquake'),{defenderSide:{'Lucky Chant':1}}),0);
 assert.equal(critStage(p(),q(),m('wickedblow')),0,'always-crit moves are already crits');
 assert.equal(critStage(p(),q(),m('protect')),0);
 // Unrecognised items and abilities (Battle Knowledge) do not count.
 assert.equal(critChance(critStage(p({item:'scopelens'}),q(),m('stoneedge'),{items:false})),1/8);
 assert.equal(critStage(p(),q({ability:'battlearmor'}),m('earthquake'),{abilities:false}),1);
});

test('the crit ratio comes from the calculator: x1.5, and screens and stat stages are ignored',()=>{
 const own={name:'Garchomp',species:'Garchomp',hp:100,item:'',ability:'Rough Skin',boosts:{},types:['Dragon','Ground']};
 const foe=(extra={})=>({name:'Incineroar',species:'Incineroar',hp:100,boosts:{},types:['Fire','Dark'],sheet:{species:'Incineroar',nature:'Careful',item:'sitrusberry',ability:'intimidate',moves:['fakeout']},...extra});
 const sets=[{name:'Garchomp',species:'Garchomp',item:'',ability:'Rough Skin',nature:'Jolly',evs:{hp:0,atk:32,def:0,spa:0,spd:0,spe:32},moves:['earthquake']}];
 const view=(sides={})=>({phase:'move',field:{weather:null,conditions:{}},ownSideConditions:{},opponent:{sideConditions:sides,pokemon:[foe()]},activeOwn:[own,null],activeOpp:[foe(),null],own:[own]});
 const eq=dex.moves.get('earthquake');
 const ratio=(v,target)=>{const e=critEstimator(estimator(v,sets,3));const d=e.damage(own,target,eq,false,false,{...v.field,sideConditions:[v.ownSideConditions,v.opponent.sideConditions]});return d.crit;};
 const plain=ratio(view(),foe());near(plain.chance,1/24);near(plain.ratio,1.5);
 // With no stages or screens in play the fixed x1.5 is what the calculator gives.
 const e=estimator(view(),sets,3),avg=d=>d.rolls.reduce((n,x,i)=>n+x*d.weights[i],0)/d.weights.reduce((a,b)=>a+b,0);
 near(avg(e.damage(own,foe(),eq,false,false,{...view().field,crit:true}))/avg(e.damage(own,foe(),eq,false,false,view().field)),1.5,.03);
 near(ratio(view({Reflect:1}),foe()).ratio,1.5*4096/2732,.05);
 near(ratio(view(),foe({boosts:{def:2}})).ratio,1.5*2,.06);
 assert.equal(ratio(view(),foe({ability:'battlearmor',sheet:{...foe().sheet,ability:'battlearmor'}})),undefined);
});

test('the crit branch raises KO chances in the estimate and the simulator',()=>{
 // 50-59% against 70% HP: no KO without a crit, a sure KO with one.
 const raw={rolls:lin(.5,.59),accuracy:.9,damage:.9*.545},base={damage:()=>raw,pointDamage:(p,q,m,foe,ally,c)=>({rolls:[c?.crit?.75:.5],accuracy:1}),metrics:()=>({})};
 const est=critEstimator(base),m=dex.moves.get('earthquake'),d=est.damage({species:'Garchomp',hp:100},{species:'Incineroar',hp:70},m,false,false,{});
 near(d.crit.chance,1/24);near(d.crit.ratio,1.5);near(d.ko,.9/24);near(d.damage,.9*.545*(23/24+1.5/24));
 assert.equal(est.damage({species:'Garchomp',hp:100},{species:'Incineroar',hp:70},m,false,false,{}),d,'cached per estimate');
 // The ladder's widening keeps the crit branch.
 near(perceiveEstimator(est,.2).damage({species:'Garchomp',hp:100},{species:'Incineroar',hp:70},m,false,false,{}).ko,critKO(d,d.crit,.7,.2));
 const r=hitRows(d);near(r.w.reduce((a,b)=>a+b,0),1);assert.equal(r.x.length,32);
 const sim=run([[mon('a',100,200),null],[mon('x',70,100),null]],[attack(0,0,{side:1,slot:0})],()=>d);
 near(sim.features.ko,.9/24);
});

test('crits start at DC 16',()=>{
 assert.equal(CRIT_DC,16);
 for(let dc=1;dc<=20;dc++)assert.equal(dcLadder(dc).crit,dc>=16,'DC '+dc);
});
