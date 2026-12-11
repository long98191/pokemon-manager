import test from 'node:test';
import assert from 'node:assert/strict';
import {PRIMARY_DOUBLES_POLICY,DOUBLES_POLICIES,DOUBLES_BASELINE_POLICIES,doublesPolicy,isDoublesPolicy,tracksHistory,usesPreviewRng} from '../src/ai/doubles-policies.mjs';
import {parseDoublesArgs} from '../src/ai/benchmark-options.mjs';
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';

// Pinned behaviour of every policy. Changing a row changes what a policy does
// in battles and benchmarks, so it should be a deliberate, reviewed edit.
const PINNED={
  'attributes':               ['primary','alpha62','opponent-aware','alpha6',true,{buildPosterior:true}],
  'attributes-build-point':   ['baseline','alpha62','opponent-aware','alpha6',true,{}],
  'attributes-damage-legacy': ['baseline','alpha62','opponent-aware','alpha6',true,{legacyDamage:true}],
  'attributes-speed-legacy':  ['baseline','alpha62','opponent-aware','alpha6',true,{legacyDamage:true,legacySpeed:true}],
  'attributes-speed-v42':     ['baseline','alpha62','opponent-aware','alpha6',true,{legacyDamage:true,speedV42:true}],
  'attributes-speed-v43':     ['baseline','alpha62','opponent-aware','alpha6',true,{legacyDamage:true,speedV43:true}],
  'attributes-v44-execution': ['baseline','alpha62','opponent-aware','alpha6',true,{legacyDamage:true,calibration:'execution'}],
  'attributes-v44-beam':      ['baseline','alpha62','opponent-aware','alpha6',true,{legacyDamage:true,calibration:'beam'}],
  'attributes-own-only':      ['baseline','alpha62','own-team','alpha6',true,{legacyDamage:true}],
  'attributes-preview-legacy':['baseline','alpha62','agent','alpha6',true,{legacyDamage:true}],
  'attributes-v61':           ['baseline','alpha6','agent','alpha6',true,{}],
  'attributes-v5':            ['baseline','alpha5','agent','alpha5',false,{}],
  'attributes-v4':            ['baseline','alpha4','agent',null,true,{}],
  'champteams-static':        ['reference','champteams','heuristic',null,true,{}],
  'tactical':                 ['reference','tactical','heuristic',null,true,{}],
  'greedy':                   ['reference','greedy','heuristic',null,true,{}],
  'random':                   ['reference','random','random',null,true,{}],
};

test('registry lists every policy once with pinned behaviour',()=>{
  assert.deepEqual([...DOUBLES_POLICIES].sort(),Object.keys(PINNED).sort());
  for(const name of DOUBLES_POLICIES){
    const p=doublesPolicy(name);
    assert.deepEqual([p.role,p.agent,p.preview,p.tuning,p.teamSheet,{...p.options}],PINNED[name],name);
    assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.options),name+' is immutable');
    assert.ok(p.summary.length>10,name+' has a summary');
  }
});

test('exactly one primary policy, and it is the default',()=>{
  const primaries=DOUBLES_POLICIES.filter(n=>doublesPolicy(n).role==='primary');
  assert.deepEqual(primaries,[PRIMARY_DOUBLES_POLICY]);
  assert.ok(!DOUBLES_BASELINE_POLICIES.includes(PRIMARY_DOUBLES_POLICY));
  assert.equal(DOUBLES_BASELINE_POLICIES.length,12);
});

test('derived session behaviour matches the former inline lists',()=>{
  const tuned=['attributes','attributes-build-point','attributes-damage-legacy','attributes-speed-legacy','attributes-speed-v42','attributes-speed-v43','attributes-v44-execution','attributes-v44-beam','attributes-v61','attributes-v5','attributes-preview-legacy','attributes-own-only'];
  const previewRng=['attributes','attributes-build-point','attributes-damage-legacy','attributes-speed-legacy','attributes-speed-v42','attributes-speed-v43','attributes-v44-execution','attributes-v44-beam','attributes-own-only'];
  assert.deepEqual(DOUBLES_POLICIES.filter(n=>tracksHistory(doublesPolicy(n))).sort(),tuned.sort());
  assert.deepEqual(DOUBLES_POLICIES.filter(n=>usesPreviewRng(doublesPolicy(n))).sort(),previewRng.sort());
  assert.deepEqual(DOUBLES_POLICIES.filter(n=>!doublesPolicy(n).teamSheet),['attributes-v5']);
  assert.deepEqual(DOUBLES_POLICIES.filter(n=>doublesPolicy(n).options.buildPosterior),['attributes']);
});

test('unknown policies are rejected everywhere',async()=>{
  assert.equal(isDoublesPolicy('attributes-v9'),false);
  assert.throws(()=>doublesPolicy('attributes-v9'),/Unknown doubles AI policy: attributes-v9/);
  assert.throws(()=>parseDoublesArgs(['--a','attributes-v9']),/Unknown policy/);
  assert.throws(()=>chooseDoubles({view:{phase:'move'},actions:[{id:'x'}],sets:[],r:Math.random,policy:'attributes-v9'}),/Unknown doubles AI policy/);
  const team=championsPreset('Balance');
  await assert.rejects(doublesBattle({a:{id:'a',name:'A',team,skill:2},b:{id:'b',name:'B',team,skill:2},seed:1,agents:{a:'attributes-v9',b:'random'}}),/Unknown doubles AI policy/);
});

test('benchmark CLI accepts every registered policy, including attributes-damage-legacy',()=>{
  for(const name of DOUBLES_POLICIES)assert.equal(parseDoublesArgs(['--a',name]).policyA,name);
});
