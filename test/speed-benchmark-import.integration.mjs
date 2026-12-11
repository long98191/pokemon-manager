import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareSpeedBenchmarkTeam} from '../scripts/speed-benchmark-import.mjs';
const teams=JSON.parse(readFileSync(new URL('../data/competitive/reg-ma/replica-teams.json',import.meta.url),'utf8'));
test('three archived teams with Mega-only abilities retain their original data and report exact simulator changes',()=>{
 const cases=[['52914a9bd3142c97','Froslass','snowwarning'],['f59ce04a2db987be','Venusaur','thickfat'],['509b9d1d61166064','Gengar','shadowtag']];
 for(const [suffix,species,ability] of cases){
  const team=teams.find(t=>t.title==='Pokepaste '+suffix),before=JSON.stringify(team);
  assert.ok(team);
  assert.throws(()=>prepareSpeedBenchmarkTeam(team),e=>{
   console.log(JSON.stringify({title:team.title,changes:e.changes}));
   return e.changes?.some(c=>c.species===species&&c.field==='ability'&&c.before===ability&&c.after!==ability);
  });
  assert.equal(JSON.stringify(team),before);
 }
});
