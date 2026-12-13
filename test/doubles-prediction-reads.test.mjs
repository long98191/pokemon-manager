import test from 'node:test';
import assert from 'node:assert/strict';
import {PRIMARY_DOUBLES_POLICY,doublesPolicy} from '../src/ai/doubles-policies.mjs';
import {predictionLadder,PREDICTION_READS} from '../src/ai/doubles-prediction-ladder.mjs';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsPreset} from '../src/teams/champions-presets.mjs';

test('the read chance rises at every Prediction point, from none at P1',()=>{
  const chances=Array.from({length:20},(_,i)=>predictionLadder(i+1).readChance);
  assert.equal(chances[0],0);
  assert.equal(chances[19],PREDICTION_READS.max);
  for(let i=1;i<20;i++)assert.ok(chances[i]>chances[i-1],'P'+(i+1));
  assert.equal(predictionLadder(undefined).readChance,predictionLadder(10).readChance);
});

test('a read tells the trainer the opponent\'s first instinct, and two readers never wait on each other',async()=>{
  assert.ok(doublesPolicy(PRIMARY_DOUBLES_POLICY).options.predictionReads);
  const team=championsPreset('Balance'),player=id=>({id,name:id.toUpperCase(),team,battlerProfile:{battling:{prediction:20}}});
  let reads=0;
  for(const seed of [21,22]){
    const turns={a:new Map(),b:new Map()};
    const result=await doublesBattle({a:player('a'),b:player('b'),seed,agents:{a:PRIMARY_DOUBLES_POLICY,b:PRIMARY_DOUBLES_POLICY},timeoutMs:120000,benchmarkOptionsByPlayer:{a:{outcomeForecast:true},b:{outcomeForecast:true}},onBenchmarkDecision:ctx=>{
      if(ctx.view.phase!=='move'||ctx.view.forced||turns[ctx.playerId].has(ctx.view.turn))return;
      const instinct=ctx.decision.read?ctx.actions.find(a=>a.id===ctx.decision.read.instinct).parts:ctx.selected.parts;
      turns[ctx.playerId].set(ctx.view.turn,{instinct,read:ctx.decision.read,predictions:ctx.decision.forecast?.predictions});
    }});
    assert.equal(result.aiStats.errors,0);
    for(const [me,them] of [['a','b'],['b','a']]){
      const stats=result.aiStats.byPlayer[me];
      assert.equal(stats.readMisses,0);
      reads+=stats.reads;
      for(const [turn,x] of turns[me]){
        if(!x.read)continue;
        const theirs=turns[them].get(turn);assert.ok(theirs,'opponent decided on turn '+turn);
        assert.deepEqual(x.read.opponent.parts.map(p=>[p.slot,p.kind,p.move]),theirs.instinct.map(p=>[p.slot,p.kind,p.move]),'read is the opponent\'s first instinct on turn '+turn);
        for(const rows of x.predictions||[]){assert.equal(rows.length,1);assert.equal(rows[0].weight,1);}
      }
    }
  }
  assert.ok(reads>0,'P20 trainers read at least once in two games');
});

test('a trainer at Prediction 1 never reads',async()=>{
  const team=championsPreset('Balance'),player=(id,p)=>({id,name:id.toUpperCase(),team,battlerProfile:{battling:{prediction:p}}});
  const result=await doublesBattle({a:player('a',1),b:player('b',20),seed:23,agents:{a:PRIMARY_DOUBLES_POLICY,b:PRIMARY_DOUBLES_POLICY},timeoutMs:120000});
  assert.equal(result.aiStats.errors,0);
  assert.equal(result.aiStats.byPlayer.a.reads,0);
});
