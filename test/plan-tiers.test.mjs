import test from 'node:test';
import assert from 'node:assert/strict';
import {selectRefinedBeam} from '../src/ai/doubles-alpha62-agent.mjs';
import {PLAN_TIERS,PLAN_ROLES,ALL_PLANS,PLAN_INSTINCT,planTier,instinctChance,isRedirectCombo} from '../src/ai/doubles-plan-tiers.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';

// Alpha.6.5.6.2: Tactical Coordination decides which pairings a trainer thinks of.
test('plan tiers cover every rating once and only add pairings',()=>{
  for(let tc=1;tc<=20;tc++)assert.equal(PLAN_TIERS.filter(t=>tc>=t.from&&tc<=t.to).length,1,'TC '+tc);
  assert.deepEqual([1,4,5,8,9,12,13,20].map(x=>planTier(x).tier),['basics','basics','focus','focus','support','support','speed','speed']);
  for(let i=1;i<PLAN_TIERS.length;i++)for(const role of PLAN_TIERS[i-1].roles)assert.ok(PLAN_TIERS[i].roles.includes(role));
  assert.deepEqual([...ALL_PLANS.roles].sort(),[...PLAN_ROLES].sort());
  assert.ok(ALL_PLANS.focusFire&&ALL_PLANS.support);
  assert.equal(planTier(undefined).tier,'support','a missing rating counts as 10');
});

const attack=(move,targetLoc,extra={})=>({kind:'attack',move,part:{targetLoc},...extra});
const row=(id,cheap,events)=>({a:{id},cheap,events});
// Twenty split attacks score best; each role pairing scores worse than all of them.
const ROWS=[
  ...Array.from({length:20},(_,i)=>row('split'+i,10-i/10,[attack('a'+i,1),attack('b'+i,2)])),
  row('tailwind',0,[{kind:'tailwind',move:'tailwind',part:{}},attack('x',1)]),
  row('protect',-.1,[{kind:'protect',move:'protect',part:{}},attack('y',1)]),
  row('fakeout',-.2,[attack('fakeout',1,{flinch:true}),attack('z',2)]),
  row('double',-.3,[attack('d1',1),attack('d2',1)]),
];
const reserved=roles=>selectRefinedBeam(ROWS,8,roles).map(x=>x.a.id).filter(id=>!id.startsWith('split')).sort();

test('the beam reserves slots only for the pairings the trainer thinks of',()=>{
  assert.deepEqual(selectRefinedBeam(ROWS,8),selectRefinedBeam(ROWS,8,ALL_PLANS.roles));
  assert.deepEqual(reserved(planTier(1).roles),['protect']);
  assert.deepEqual(reserved(planTier(5).roles),['double','protect']);
  assert.deepEqual(reserved(planTier(9).roles),['double','fakeout','protect']);
  assert.deepEqual(reserved(planTier(13).roles),['double','fakeout','protect','tailwind']);
  for(const tc of [1,5,9,13])assert.equal(selectRefinedBeam(ROWS,8,planTier(tc).roles).length,8);
});

// Alpha.6.5.15: setup, Tailwind or Trick Room behind Follow Me or Rage Powder.
const redirect={kind:'redirect',move:'ragepowder',part:{}},setup={kind:'support',move:'swordsdance',setup:{boosts:{atk:2}},effect:1,part:{}};
test('from TC 13 one of the plans is the best redirection combo',()=>{
  assert.ok(isRedirectCombo([redirect,setup])&&isRedirectCombo([setup,redirect]));
  assert.ok(isRedirectCombo([redirect,{kind:'tailwind'}])&&isRedirectCombo([{kind:'trickroom'},redirect]));
  assert.ok(!isRedirectCombo([redirect,attack('x',1)])&&!isRedirectCombo([setup,attack('x',1)])&&!isRedirectCombo([redirect,{...setup,effect:0}]));
  assert.deepEqual(PLAN_TIERS.map(t=>t.combos),[false,false,false,true]);
  const rows=[...ROWS,row('combo',-5,[redirect,setup]),row('worse',-6,[redirect,{kind:'tailwind',move:'tailwind',part:{}}])];
  const ids=(combos,rs=rows)=>selectRefinedBeam(rs,8,undefined,combos).map(x=>x.a.id);
  assert.equal(ids(true).length,8);
  assert.ok(ids(true).includes('combo')&&!ids(true).includes('worse'));
  assert.ok(!ids(false).includes('combo'));
  assert.deepEqual(ids(true,ROWS),ids(false,ROWS),'without a combo the plans are the same');
});

test('first-instinct turns fall by the same step from TC 1 to none at TC 20',()=>{
  assert.equal(instinctChance(1),PLAN_INSTINCT.max);assert.equal(instinctChance(20),0);
  const step=instinctChance(1)-instinctChance(2);
  for(let tc=2;tc<=20;tc++)assert.ok(Math.abs(instinctChance(tc-1)-instinctChance(tc)-step)<2e-4,'TC '+tc);
  assert.equal(instinctChance(undefined),instinctChance(10));
});

const play=(profile,policy,opponent,seed=3)=>doublesBattle({a:{id:'a',name:'A',team:championsPreset('Balance'),battlerProfile:profile},b:{id:'b',name:'B',team:championsPreset('Rain'),battlerProfile:profile},seed,agents:{a:policy,b:opponent},timeoutMs:300000});
const rated=tc=>({battling:{damageCalculation:12,battleKnowledge:12,prediction:12,teamSelection:12,tacticalCoordination:tc},personality:{}});

test('a first-instinct turn simulates only the best quick-score plan',async()=>{
  const g=await play(rated(12),'attributes-instinct-100','attributes-counterplay');
  const a=g.aiStats.byPlayer.a;
  assert.equal(g.aiStats.errors,0);assert.ok(a.instinctTurns>0&&a.instinctTurns<a.decisions);
  assert.equal(g.aiStats.byPlayer.b.instinctTurns,0);
});

// Checked on the 6.5.7.1 primary: Encore and Taunt (6.5.8) change play at every rating.
test('at TC 20 the plan tiers play exactly like the 6.5.6.1 primary',async()=>{
  const [now,before]=[await play(rated(20),'attributes-lineup-blunders','attributes-counterplay'),await play(rated(20),'attributes-counterplay','attributes-counterplay')];
  assert.equal(now.aiStats.byPlayer.a.instinctTurns,0);
  assert.equal(now.aiStats.errors,0);
  assert.deepEqual(now.log,before.log);
});
