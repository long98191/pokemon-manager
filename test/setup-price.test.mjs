// Alpha.6.5.14: a setup move is worth what its boost earns over the turns its
// user is expected to last (src/ai/doubles-setup.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {setupMove,setupContext,setupForesight,turnsLeft} from '../src/ai/doubles-setup.mjs';
import {simulateSequence} from '../src/ai/doubles-alpha62-sequence.mjs';
import {championsEngine} from '../src/teams/champions-engine.mjs';
import {regulationFormat} from '../src/teams/formats.mjs';

const dex=championsEngine(regulationFormat('M-D')).dex,move=n=>setupMove(dex.moves.get(n),{types:['Normal']});
const profile=tc=>({battling:{tacticalCoordination:tc}});
const mon=(name,moves,x={})=>({id:name,name,species:'Snorlax',hp:100,types:['Normal'],ability:'pressure',active:true,seen:true,moves,revealedMoves:moves,boosts:{},volatiles:{},stats:{hp:200,spe:50},...x});
// Damage by hand: `base` of max HP, 1.5 times per attack stage pair, less by defence stages.
const est=(own,foe)=>({damage:(p,q,m,hostile)=>{
 const stat=m.category==='Physical'?['atk','def']:['spa','spd'],mult=n=>n>=0?(2+n)/2:2/(2-n);
 const damage=(hostile?foe:own)*mult(p.boosts?.[stat[0]]||0)/mult(q.boosts?.[stat[1]]||0);return {damage,ko:damage>=(q.hp??100)/100?1:0};}});
const view=(user,x={})=>({activeOwn:[user,null],activeOpp:[mon('F1',['bodyslam']),mon('F2',['bodyslam'])],own:[user],opponent:{pokemon:[],sideConditions:{}},ownSideConditions:{},field:{conditions:{}},...x});
const context=(user,{own=.4,foe=.3,tc=20,v=view(user),...o}={})=>setupContext(profile(tc),{view:v,dex,est:est(own,foe),threats:p=>(p.moves||[]).map(m=>dex.moves.get(m)),...o});
const worth=(user,boosts,o={})=>{const c=context(user,o);return c.value(0,0,user.boosts,{...user.boosts,...boosts},o.hp??1);};

test('which moves are setup moves, and what they raise',()=>{
 for(const m of ['swordsdance','dragondance','nastyplot','calmmind','bulkup','quiverdance','agility','shellsmash','coil','irondefense','clangoroussoul','stockpile','bellydrum','cottonguard','cosmicpower','tidyup','curse','victorydance'])assert.ok(move(m),m);
 for(const m of ['protect','willowisp','recover','tailwind','followme','bodyslam','doubleteam','charm','swagger'])assert.equal(move(m),null,m);
 assert.deepEqual(move('dragondance').boosts,{atk:1,spe:1});
 assert.equal(move('bellydrum').cost,.5);
 assert.equal(move('coaching').ally,true);
 assert.equal(setupMove(dex.moves.get('curse'),{types:['Ghost']}),null);
});

test('a boost is worth the damage it adds, the damage it saves and the order it flips',()=>{
 const p=mon('User',['bodyslam']);
 assert.ok(worth(p,{atk:2})>worth(p,{atk:1}),'+2 beats +1');
 assert.equal(worth(p,{spa:2}),0,'nothing for a stat no attack uses');
 assert.ok(worth(p,{atk:1},{own:.7})>worth(p,{atk:1},{own:.3}),'a boost that turns two hits into one is worth more');
 assert.equal(worth(p,{atk:2},{own:1}),0,'nothing when every foe already falls to one hit');
 assert.ok(worth(p,{def:1})>0,'bulk');
 const fast=v=>v.activeOpp.forEach(q=>{q.stats={spe:60};q.boosts={};});
 const v=view(p);fast(v);
 assert.ok(worth(p,{spe:6},{own:.6,v})>0,'moving first');
 assert.ok(worth(p,{spe:6},{own:.6,v:{...v,field:{conditions:{'Trick Room':true}}}})<=0,'not in Trick Room');
});

test('the value grows with the HP left and with Tactical Coordination',()=>{
 const p=mon('User',['bodyslam']);
 assert.ok(turnsLeft(1,.3)>turnsLeft(.4,.3)&&turnsLeft(.4,.3)>turnsLeft(.1,.3));
 assert.ok(worth(p,{atk:2},{hp:1})>worth(p,{atk:2},{hp:.3}));
 assert.equal(worth(p,{atk:2},{hp:0}),0);
 assert.ok(Math.abs(worth(p,{atk:2},{tc:1})/worth(p,{atk:2},{tc:20})-.5)<1e-9);
 assert.equal(setupForesight(20),1);
 assert.ok(worth(p,{atk:2},{qualitative:true})>0,'a trainer without damage numbers still values a stage');
});

// ---- The turn simulator ----
const setup={value:(side,slot,from,to,hp)=>hp*Object.keys(to).reduce((n,k)=>n+(to[k]||0)-(from[k]||0),0)};
const boost=(side,slot,s)=>({side,slot,kind:'support',move:'setup',setup:{boosts:{atk:2},cost:0,ally:false,...s},priority:0});
const hit=(slot,x={})=>({side:1,slot,kind:'attack',move:'tackle',type:'Normal',priority:0,targets:[{side:0,slot:0}],part:{targetLoc:1},...x});
function play(events,damage=.4){
 const m=(n,spe)=>({...mon(n,[]),maxHP:200,stats:{hp:200,spe}});
 return simulateSequence({board:[[m('User',50),m('Partner',60)],[m('Foe',100),m('Other',40)]],events,config:{t:{},speed:1,mechanics:1,redirection:true,setupPrices:setup},damage:()=>({damage,ko:damage>=1?1:0,accuracy:1,min:damage,max:damage}),speed:p=>p?.stats?.spe||0,damageCorrections:true});
}

test('the turn simulator pays for a boost only while its user is still in',()=>{
 assert.equal(play([boost(0,0)]).features.support,2);
 assert.equal(play([boost(0,0)]).remaining[0].p.boosts.atk,2);
 assert.ok(Math.abs(play([boost(0,0),hit(0)]).features.support-1.2)<1e-6,'damage taken shrinks it');
 assert.equal(play([boost(0,0),hit(0)],1).features.support,0,'KOd before it moves');
 assert.equal(play([boost(0,0),hit(1)],1).features.support,0,'KOd after it moves');
 assert.equal(play([{...boost(0,0),setup:{boosts:{atk:12},cost:.5,ally:false}}]).features.support,3,'half the HP paid for +6');
});

test('Follow Me beside a setup move keeps its value',()=>{
 const follow={side:0,slot:1,kind:'redirect',move:'followme',priority:2};
 assert.equal(play([boost(0,0),follow,hit(0)]).features.support,2);
 assert.equal(play([boost(0,0),follow,hit(0)],1).features.support,2);
});

test('an opposing setup move costs us, unless it is stopped; Coaching raises the partner',()=>{
 assert.equal(play([boost(1,1)]).features.support,-2);
 const ko={side:0,slot:0,kind:'attack',move:'tackle',type:'Normal',priority:0,targets:[{side:1,slot:1}],part:{targetLoc:2}};
 assert.equal(play([boost(1,1),ko],1).features.support,0);
 const coached=play([boost(0,0,{boosts:{atk:1,def:1},ally:true})]);
 assert.equal(coached.remaining[1].p.boosts.atk,1);assert.equal(coached.remaining[0].p.boosts.atk,undefined);
 assert.equal(coached.features.support,2);
});
