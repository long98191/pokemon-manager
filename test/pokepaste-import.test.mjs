import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInvestments,parsePaste,teamKey} from '../scripts/import-pokepaste-teams.mjs';
import {readFileSync} from 'node:fs';
import {ChampionsTeams} from '../src/teams/champions-engine.mjs';
test('Champions SP labels and explicit omitted zeros',()=>{
 const expected={hp:2,atk:32,def:0,spa:0,spd:0,spe:32};
 for(const label of ['EVs','Stat Points','SP'])assert.deepEqual(parseInvestments(label+': 2 HP / 32 Atk / 32 Spe'),expected);
 for(const raw of ['EVs: 252 Atk / 252 Spe','EVs: 32 HP / 32 Atk / 32 Spe','EVs: 1 Spe / 2 Spe','EVs: 0 Spe','Adamant Nature','EVs: -1 Spe'])assert.throws(()=>parseInvestments(raw));
});
test('roundtrip legal replica team into clean Pokepaste schema',()=>{
 const original=JSON.parse(readFileSync(new URL('../data/competitive/reg-ma/replica-teams.json',import.meta.url),'utf8'))[0];
 const raw=ChampionsTeams.export(original.sets.map(s=>({...s,name:s.species,level:50}))).replace(/^Stat Points:/gm,'EVs:');
 const parsed=parsePaste(raw,'https://pokepast.es/0000000000000000');
 assert.equal(teamKey(original),teamKey(parsed));
 assert.equal(parsed.sets.length,6);
 assert.equal(teamKey({...parsed,sets:[...parsed.sets].reverse().map(s=>({...s,moves:[...s.moves].reverse()}))}),teamKey(parsed));
 const changed=structuredClone(parsed);changed.sets[0].evs.spe--;assert.notEqual(teamKey(changed),teamKey(parsed));
 assert.throws(()=>parsePaste(raw.replace(/^EVs:.*$/m,''),'https://pokepast.es/0000000000000000'));
});
