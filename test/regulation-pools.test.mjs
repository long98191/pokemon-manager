import test from 'node:test';
import assert from 'node:assert/strict';
import {REGULATIONS,regulationFormat} from '../src/teams/formats.mjs';
import {loadTeamPool,battleSpecies} from '../src/teams/team-pool.mjs';
import {loadCircuitTeams,ratingsFile,teamRating} from '../src/circuit/teams.mjs';
import {showdownValidate} from '../src/teams/validator.mjs';
import {parseArgs as buildArgs} from '../scripts/build-team-pool.mjs';
import {parseArgs as ratingArgs,schedule,createJobRunner} from '../scripts/benchmark-team-pool.mjs';
import {poolRows,fit} from '../scripts/fit-team-pool-ratings.mjs';

const later=REGULATIONS.slice(1).map(regulationFormat);

test('every regulation has a pool of teams legal in it',()=>{
 for(const id of later){
  const pool=loadTeamPool(id);
  assert.equal(pool.format,id);assert.ok(pool.teams.length>2500,id+' '+pool.teams.length);
  assert.equal(new Set(pool.teams.map(t=>t.id)).size,pool.teams.length);
  for(let i=0;i<pool.teams.length;i+=97)assert.ok(showdownValidate(pool.teams[i].text,id));
  assert.equal(loadCircuitTeams(id).length,pool.teams.length);
 }
 assert.equal(loadTeamPool().format,regulationFormat('M-A'));
});

test('the pools show what each regulation added',()=>{
 const share=(id,name)=>{const {teams}=loadTeamPool(id);return teams.filter(t=>t.sets.some(s=>s.species===name)).length/teams.length;};
 const [mb,mc,md]=later;
 assert.equal(share(mb,'Rillaboom'),0);assert.ok(share(mc,'Rillaboom')>.2);
 assert.equal(share(mc,'Heatran'),0);assert.ok(share(md,'Heatran')>.1);
 assert.equal(battleSpecies('Heatran',md),'heatran');
 assert.throws(()=>battleSpecies('Nosuchmon',md),/Unknown species/);
});

test('the builder and the rating tools follow the regulation',async()=>{
 const md=regulationFormat('M-D');
 assert.equal(buildArgs(['--replays','x.jsonl','--format',md]).out,'data/competitive/reg-md/team-pool.json');
 assert.equal(buildArgs(['--replays','x.jsonl']).out,'data/competitive/reg-ma/team-pool.json');
 assert.throws(()=>buildArgs(['--replays','x.jsonl','--format','gen9ou']));
 assert.match(ratingsFile().pathname,/team-pool-ratings\.json$/);assert.match(ratingsFile(md).pathname,/team-pool-ratings-reg-md\.json$/);
 const teams=loadTeamPool(md).teams.slice(0,12),o=ratingArgs(['--format',md,'--blocks','2']),blocks=schedule(o,teams.length),run=await createJobRunner({teams,formatId:o.format});
 for(const b of blocks)b.results=[await run({...b.games[0],A:b.A,B:b.B}),{winner:'A'}];
 for(const b of blocks)assert.equal(b.results[0].error,undefined);
 const {rated,...ratings}=fit({pool:poolRows({header:{format:md,teamTitles:teams.map(t=>t.title)},blocks},teams)},teams,{formatId:md});
 assert.equal(rated.length,12);
 assert.ok(Number.isFinite(teamRating(teams[0],{...ratings,format:md})));
});
