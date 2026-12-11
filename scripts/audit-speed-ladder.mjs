import assert from 'node:assert/strict';
import {ladder,ladderArchive,partialLadder,databaseFor,audit} from './speed-prior-data.mjs';
const db=databaseFor(audit.accepted);
const used=Object.entries(db.profiles).filter(([,p])=>p.ladder);
console.log(JSON.stringify({archive:ladder.metadata,partial:partialLadder.metadata,appliedProfiles:used.length,unapplied:Object.keys(ladder.profiles).filter(k=>!db.profiles[k]?.ladder),replicaSets:db.setCount},null,2));
assert.equal(ladderArchive.status,'complete');assert.equal(ladderArchive.pokemon.length,213);assert.equal(ladderArchive.pokemon.reduce((n,p)=>n+p.spreads.length,0),2130);
assert.equal(ladder.metadata.mappedEntries,213,'Unmapped source entries; inspect exclusions');
assert.equal(ladder.metadata.excluded.length,0);assert.equal(used.length,Object.keys(ladder.profiles).length);
assert.equal(ladder.profiles.floetteeternal?.rank,16);
assert.equal(ladder.profiles.sinistcha?.rank,6);
assert.equal(ladder.profiles.sinistchamasterpiece?.rank,6);
assert.deepEqual(ladder.profiles.sinistchamasterpiece,ladder.profiles.sinistcha);
assert.ok(db.profiles.sinistchamasterpiece?.ladder,'Masterpiece must consume the shared ladder marginal');
const sinistchaMapping=ladder.metadata.mappings.find(m=>m.rank===6);
assert.equal(sinistchaMapping.kind,'shared-equivalent-form-prior');
assert.ok(sinistchaMapping.targets.includes('sinistcha')&&sinistchaMapping.targets.includes('sinistchamasterpiece'));
console.log(JSON.stringify({sinistchaMapping,sinistchaListedMass:ladder.profiles.sinistcha.listedMass,masterpieceReplicaCount:db.profiles.sinistchamasterpiece.count},null,2));
for(const k of Object.keys(ladder.profiles)){assert.equal(db.profiles[k].prior.length,33);assert.ok(db.profiles[k].prior.every(v=>v>0));}
