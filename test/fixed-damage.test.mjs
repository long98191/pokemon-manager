// Alpha.6.5.10: Super Fang, Nature's Madness and Ruination take half the
// target's current HP. The pinned calculator returns 0 for them, so the AI used
// to score them as doing nothing, and every target of a Super Fang tied: the
// tie fell on the user's own ally (all 4 Super Fangs in a simulated circuit
// season hit an ally; real players: 261 at a foe, 1 at an ally).
import test from 'node:test';
import assert from 'node:assert/strict';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {teamText} from '../src/teams/team-pool.mjs';
import {PRIMARY_DOUBLES_POLICY} from '../src/ai/doubles-policies.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {hpFractionDamage,fixedDamageEstimator} from '../src/ai/doubles-fixed-damage.mjs';
import {fractionHP,fullHP,summarizeHP} from '../src/ai/doubles-hp-distribution.mjs';

const near=(a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}`);
const superFang=dex.moves.get('Super Fang');

test('Super Fang takes half the current HP, misses Ghosts unless Scrappy, and passes other moves through',()=>{
 const maushold={species:'Maushold',hp:100},garchomp={species:'Garchomp',hp:80};
 const d=hpFractionDamage(dex,maushold,garchomp,superFang);
 assert.deepEqual(d.rolls,[.4]);near(d.damage,.4*.9);assert.equal(d.ko,0);assert.equal(d.fraction,.5);assert.equal(d.helpingHandApplied,true);
 assert.equal(hpFractionDamage(dex,maushold,{species:'Gholdengo',hp:100},superFang).damage,0);
 assert.equal(hpFractionDamage(dex,maushold,{species:'Gholdengo',hp:100},superFang).fraction,0);
 near(hpFractionDamage(dex,{species:'Kangaskhan',ability:'Scrappy',hp:100},{species:'Gholdengo',hp:100},superFang).rolls[0],.5);
 assert.equal(hpFractionDamage(dex,maushold,garchomp,dex.moves.get('Seismic Toss')),null);
 // Wrapped estimators answer Super Fang themselves and hand every other move on.
 const calls=[],est=fixedDamageEstimator({damage:(p,q,m)=>{calls.push(m.id);return {damage:.25,ko:0};},metrics:()=>({calls:calls.length})},dex);
 near(est.damage(maushold,garchomp,superFang).damage,.36);
 assert.equal(est.damage(maushold,garchomp,dex.moves.get('Population Bomb')).damage,.25);
 assert.deepEqual(calls,['populationbomb']);assert.equal(est.metrics().calls,1);
});

test('in the HP histogram each branch keeps half its own HP, so Super Fang never KOs',()=>{
 const two=[{v:1,m:.5,e:0},{v:.2,m:.5,e:0}],r=fractionHP(two,.5,{hit:1});
 assert.deepEqual(r.points.map(p=>p.v).sort((a,b)=>a-b),[.1,.5]);near(r.amount,.3);assert.equal(r.ko,0);
 const miss=fractionHP(fullHP(.8),.5,{hit:.9}),s=summarizeHP(miss.points);
 near(s.alive,1);near(s.hp,.8-.9*.4);near(miss.amount,.36);
});

// A real battle up to the AI's first move decision, then every legal plan scored.
const ev=(x={})=>({hp:0,atk:0,def:0,spa:0,spd:0,spe:0,...x});
// No setup moves: since 6.5.14 they are priced, which would change these games.
const SETS={
 maushold:{species:'Maushold',ability:'Friend Guard',item:'Focus Sash',moves:['Follow Me','Super Fang','Protect','Encore'],nature:'Jolly',evs:ev({hp:32,def:2,spe:32})},
 kingambit:{species:'Kingambit',ability:'Defiant',item:'Black Glasses',moves:['Kowtow Cleave','Sucker Punch','Iron Head','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,spd:2})},
 incineroar:{species:'Incineroar',ability:'Intimidate',item:'Sitrus Berry',moves:['Fake Out','Flare Blitz','Darkest Lariat','Protect'],nature:'Careful',evs:ev({hp:32,def:16,spd:18})},
 garchomp:{species:'Garchomp',ability:'Rough Skin',item:'Shell Bell',moves:['Protect','Dragon Claw','Earthquake','Rock Slide'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
 scizor:{species:'Scizor',ability:'Technician',item:'Lum Berry',moves:['Bullet Punch','Close Combat','X-Scissor','Protect'],nature:'Adamant',evs:ev({hp:32,atk:32,def:2})},
 sinistcha:{species:'Sinistcha',ability:'Hospitality',item:'Leftovers',moves:['Trick Room','Rage Powder','Matcha Gotcha','Life Dew'],nature:'Bold',evs:ev({hp:32,def:16,spd:18})},
 milotic:{species:'Milotic',ability:'Competitive',item:'Mystic Water',moves:['Icy Wind','Scald','Protect','Recover'],nature:'Bold',evs:ev({hp:32,def:21,spd:1,spe:12})},
 aerodactyl:{species:'Aerodactyl',ability:'Unnerve',item:'White Herb',moves:['Tailwind','Rock Slide','Dual Wingbeat','Protect'],nature:'Jolly',evs:ev({hp:2,atk:32,spe:32})},
};
const team=(...names)=>teamText([...names,'milotic','aerodactyl'].map(n=>structuredClone(SETS[n])));
const profile=r=>({battling:{damageCalculation:r,battleKnowledge:r,prediction:r,teamSelection:r,tacticalCoordination:r},personality:{aggression:10,riskTolerance:10,predictionTendency:10,switchingTendency:10,setupPreference:10}});
async function capture(opponent){
 let state=null;
 await doublesBattle({a:{id:'A',name:'AI',team:team('maushold','kingambit','incineroar','garchomp'),battlerProfile:profile(12)},b:{id:'B',name:'Script',team:opponent,battlerProfile:profile(12)},seed:41,sheetMode:'open',manualId:'B',agents:{A:PRIMARY_DOUBLES_POLICY},tuningByPlayer:{A:'standard'},fixedPreview:{A:'1234'},timeoutMs:120000,benchmarkDecisionDiagnostics:false,
  onChoice:view=>view.phase==='preview'?'team 1234':state||view.turn>1?'__forfeit__':view.actions[0].id,
  onBenchmarkDecision:ctx=>{if(!state&&ctx.playerId==='A'&&ctx.view.phase==='move'&&!ctx.view.forced)state=structuredClone({view:(({debug,actions,...v})=>v)(ctx.view),actions:ctx.actions,sets:ctx.sets,history:ctx.history});}});
 assert.ok(state,'captured the first move decision');
 return state;
}
function score(state,policy,r){
 const d=chooseDoubles({...state,r:()=>.5,policy,profile:profile(r),diagnostics:true,benchmarkExhaustive:true});
 const parts=new Map(state.actions.map(a=>[a.id,a.parts||[]]));
 const rows=d.candidates.map(c=>({...c,parts:parts.get(c.actionId)}));
 const fang=t=>rows.filter(x=>x.parts.some(p=>p.move==='superfang'&&(t>0?p.targetLoc===t:p.targetLoc<0)));
 return {chosen:rows.find(x=>x.actionId===d.actionId),rows,fang};
}

test('Maushold aims Super Fang at a foe, and the previous AI saw every target as equal',{timeout:300000},async()=>{
 const state=await capture(team('garchomp','scizor','incineroar','sinistcha'));
 for(const r of [12,20]){
  const s=score(state,PRIMARY_DOUBLES_POLICY,r),best=t=>Math.max(...s.fang(t).map(x=>x.score));
  assert.ok(!s.chosen.parts.some(p=>p.move==='superfang'&&p.targetLoc<0),`rating ${r}: chose ${s.chosen.label}`);
  for(const t of [1,2])assert.ok(best(t)>best(-1)+.1,`rating ${r}: Super Fang at foe ${t} beats it at the ally`);
  // Super Fang at a full-HP foe is worth about half its HP (90% accuracy).
  const top=s.fang(2).sort((a,b)=>b.score-a.score)[0];
  assert.ok(top.features.damage>.4,`rating ${r}: damage ${top.features.damage}`);
 }
 // The 6.5.9.3 primary: Super Fang is 0 damage, so a foe and the ally tie.
 const old=score(state,'attributes-torment',12),same=x=>x.label.replace(/Super Fang → (foe|ally) \d/,'Super Fang');
 const pairs=old.fang(1).map(x=>[x,old.fang(-1).find(y=>same(y)===same(x))]).filter(([,y])=>y);
 assert.ok(pairs.length>0);
 for(const [x,y] of pairs){near(x.score,y.score);near(x.features.friendlyFire,y.features.friendlyFire);}
});

test('without a move that halves HP in the game, the primary plays exactly like the 6.5.9.3 primary',{timeout:300000},async()=>{
 const play=policy=>doublesBattle({a:{id:'A',name:'A',team:team('kingambit','incineroar','garchomp','scizor'),battlerProfile:profile(12)},b:{id:'B',name:'B',team:team('garchomp','scizor','incineroar','sinistcha'),battlerProfile:profile(12)},seed:43,sheetMode:'open',agents:{A:policy,B:policy},tuningByPlayer:{A:'standard',B:'standard'},timeoutMs:120000});
 const [now,before]=[await play(PRIMARY_DOUBLES_POLICY),await play('attributes-torment')];
 assert.equal(now.aiStats.errors,0);assert.ok(now.turns>2);
 assert.deepEqual(now.log,before.log);
});
