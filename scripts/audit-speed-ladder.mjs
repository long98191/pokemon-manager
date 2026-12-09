import assert from 'node:assert/strict';
import {ladder,ladderArchive,partialLadder,databaseFor,audit} from './speed-prior-data.mjs';
const db=databaseFor(audit.accepted);
const used=Object.entries(db.profiles).filter(([,p])=>p.ladder);
console.log(JSON.stringify({archive:ladder.metadata,partial:partialLadder.metadata,appliedProfiles:used.length,unapplied:Object.keys(ladder.profiles).filter(k=>!db.profiles[k]?.ladder),replicaSets:db.setCount},null,2));
assert.equal(ladderArchive.status,'complete');assert.equal(ladderArchive.pokemon.length,213);assert.equal(ladderArchive.pokemon.reduce((n,p)=>n+p.spreads.length,0),2130);
assert.equal(ladder.metadata.mappedEntries,213,'Unmapped source entries; inspect exclusions');
assert.equal(ladder.metadata.excluded.length,0);assert.equal(used.length,Object.keys(ladder.profiles).length);
assert.equal(ladder.profiles.floetteeternal?.rank,16);
for(const k of Object.keys(ladder.profiles)){assert.equal(db.profiles[k].prior.length,33);assert.ok(db.profiles[k].prior.every(v=>v>0));}
