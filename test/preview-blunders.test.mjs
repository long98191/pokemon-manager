import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PREVIEW_BLUNDERS,blunderChance,pickBlunder,expertProfile} from '../src/ai/preview-blunders.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview} from '../src/ai/opponent-aware-preview.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {normalizeBattlerProfile} from '../src/ai/battler-profile.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';
import {rng} from '../src/util.mjs';

// Alpha.6.5.7.1: below Team Selection 12 a trainer may bring one of its worst lineups.
test('the blunder chance falls by the same step from TS 1 to none at TS 12',()=>{
  assert.equal(blunderChance(1),PREVIEW_BLUNDERS.max);
  for(let ts=PREVIEW_BLUNDERS.below;ts<=20;ts++)assert.equal(blunderChance(ts),0,'TS '+ts);
  const step=blunderChance(1)-blunderChance(2);
  for(let ts=2;ts<PREVIEW_BLUNDERS.below;ts++)assert.ok(Math.abs(blunderChance(ts-1)-blunderChance(ts)-step)<2e-4,'TS '+ts);
  assert.equal(blunderChance(undefined),blunderChance(10));
  assert.equal(expertProfile({battling:{teamSelection:3,prediction:7}}).battling.teamSelection,20);
});

test('a blunder is drawn from the last rows only',()=>{
  const rows=Array.from({length:90},(_,i)=>({actionId:'r'+i,legalId:'r'+i}));
  for(const u of [0,.5,.9999])assert.ok(+pickBlunder(rows,()=>u).actionId.slice(1)>=90-PREVIEW_BLUNDERS.worst);
});

const fixtures=JSON.parse(readFileSync(new URL('./fixtures/own-preview-teams.json',import.meta.url),'utf8'));
const profile=ts=>normalizeBattlerProfile({battling:{damageCalculation:12,battleKnowledge:12,prediction:12,teamSelection:ts,tacticalCoordination:12},personality:{}});
const view=sets=>({sheetMode:'open',opponent:{pokemon:publicSheet(sets,'open').map(sheet=>({species:sheet.species,sheet}))}});
const actionsFrom=rows=>rows.map(x=>({id:x.actionId,slots:x.slots}));

test('a blunder brings one of the TS 20 ranking\'s worst lineups; no blunder draws as before',()=>{
  const [own,opp]=[fixtures[0].sets,fixtures[1].sets],input={sets:own,view:view(opp),dex};
  const worst=new Set(rankOpponentAwarePreview({...input,profile:profile(20)}).rows.slice(-PREVIEW_BLUNDERS.worst).map(x=>x.actionId));
  const actions=actionsFrom(rankOpponentAwarePreview({...input,profile:profile(1)}).rows);
  for(let seed=1;seed<=20;seed++){
    const d=chooseOpponentAwarePreview({...input,actions,profile:profile(1),r:rng(seed),blunder:{chance:1,r:rng(1000+seed)}});
    assert.ok(worst.has(d.actionId),'seed '+seed);assert.equal(d.metrics.blunder,1);
    const plain=chooseOpponentAwarePreview({...input,actions,profile:profile(1),r:rng(seed)}),missed=chooseOpponentAwarePreview({...input,actions,profile:profile(1),r:rng(seed),blunder:{chance:.5,r:()=>.9}});
    assert.equal(missed.actionId,plain.actionId);assert.equal(missed.metrics.blunder,undefined);
  }
});

const play=(ts,policy,seed=3)=>doublesBattle({a:{id:'a',name:'A',team:championsPreset('Balance'),battlerProfile:profile(ts)},b:{id:'b',name:'B',team:championsPreset('Rain'),battlerProfile:profile(12)},seed,agents:{a:policy,b:'attributes-plan-tiers'},timeoutMs:300000});

// Checked on the 6.5.7.1 primary: Encore and Taunt (6.5.8) change play at every rating.
test('from TS 12 up the lineup blunders play exactly like the 6.5.6.2 primary',async()=>{
  for(const ts of [12,20]){
    const [now,before]=[await play(ts,'attributes-lineup-blunders'),await play(ts,'attributes-plan-tiers')];
    assert.equal(now.aiStats.byPlayer.a.previewBlunders,0);assert.equal(now.aiStats.errors,0);
    assert.deepEqual(now.log,before.log,'TS '+ts);
  }
});

test('at TS 1 the primary always blunders at team preview; the baseline never does',async()=>{
  const [now,before]=[await play(1,'attributes'),await play(1,'attributes-plan-tiers')];
  assert.equal(now.aiStats.byPlayer.a.previewBlunders,1);assert.equal(now.aiStats.byPlayer.b.previewBlunders,0);
  assert.equal(before.aiStats.byPlayer.a.previewBlunders,0);assert.equal(now.aiStats.errors,0);
});
