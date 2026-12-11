import test from 'node:test';
import assert from 'node:assert/strict';
import {doublesBattle} from '../src/battle/doubles-session.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';
import {audit} from '../scripts/speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from '../scripts/speed-benchmark-import.mjs';
import {attributeProfile} from '../scripts/attribute-benchmark-core.mjs';

const neutral=attributeProfile(),profile={...neutral,battling:{...neutral.battling,battleKnowledge:20,damageCalculation:20}};
const teams=audit.accepted.filter(t=>!t.sets.some(s=>{const f=dex.species.get(s.species);return f.isMega||f.battleOnly;})).map(t=>{try{return prepareSpeedBenchmarkTeam(t);}catch{return null;}}).filter(Boolean);

test('live battle: posterior builds update from observed damage without hidden information or calculator failures',async()=>{
 const A=teams[3],B=teams[10],posterior=[];
 const r=await doublesBattle({a:{id:'R0',name:A.title,team:A.team,battlerProfile:profile},b:{id:'R1',name:B.title,team:B.team,battlerProfile:profile},seed:1003,sheetMode:'open',agents:{R0:'attributes',R1:'attributes-build-point'},timeoutMs:300000,benchmarkDecisionDiagnostics:false,onBenchmarkDecision:ctx=>{
  if(ctx.view.phase!=='move')return;
  for(const p of [...ctx.view.opponent.pokemon,...ctx.view.activeOpp])if(p&&(p.stats!==undefined||p.sheet?.sp!==undefined))throw Error('Private opponent stats exposed');
  if(ctx.playerId!=='R0')return assert.equal(ctx.decision.metrics.posterior,undefined);
  const m=ctx.decision.metrics;assert.ok(m.posterior&&!m.posterior.error,'posterior estimator active');
  assert.equal(m.competitive.mixtureErrors,0);assert.equal(m.competitive.covered,m.competitive.eligible);
  posterior.push(m.posterior);
 }});
 assert.equal(r.aiStats.errors,0);assert.ok(posterior.length>0);
 const last=posterior.at(-1);
 assert.equal(last.errors,0);assert.ok(last.ready>0,'some observed hits become likelihood updates');assert.ok(last.updates>0);
 assert.ok(Object.values(last.summary).some(x=>x.observations>0));
});
