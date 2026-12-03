import test from 'node:test';
import assert from 'node:assert/strict';
import {BattleObservation} from '../src/battle/observation.mjs';
import {legalActions,condition} from '../src/battle/requests.mjs';
import {getFormat} from '../src/teams/formats.mjs';
import {newCareer,startEvent,summary} from '../src/career.mjs';
import {Controller} from '../src/controller.mjs';
const request={side:{pokemon:[{ident:'p1: Tusk',details:'Great Tusk',condition:'300/434',active:true,moves:['earthquake']},{ident:'p1: Gholdengo',details:'Gholdengo',condition:'100/100',active:false},{details:'Rillaboom',condition:'0 fnt',active:false}]},active:[{canTerastallize:'Water',moves:[{id:'earthquake',move:'Earthquake',pp:10,maxpp:16},{id:'knockoff',move:'Knock Off',pp:0},{id:'rapidspin',move:'Rapid Spin',pp:10,disabled:true}]}]};
test('request actions respect disabled moves, trapped, fainted, forced and wait',()=>{
 assert.deepEqual(legalActions(request).map(x=>x.id),['move 1','move 1 terastallize','switch 2']);
 assert.deepEqual(legalActions({...request,forceSwitch:[true]}).map(x=>x.id),['switch 2']);
 assert.deepEqual(legalActions({...request,active:[{...request.active[0],trapped:true}]}).map(x=>x.id),['move 1','move 1 terastallize']);
 assert.deepEqual(legalActions({...request,wait:true}),[]);
 assert.equal(legalActions({...request,teamPreview:true}).length,3);
 assert.equal(legalActions({...request,active:[{trapped:true,moves:[]} ]})[0].id,'default');
 assert.ok(!legalActions(request,new Set(['switch 2'])).some(x=>x.id==='switch 2'));
 assert.equal(condition('1/999').hp,1);
});
test('preview and revealed information survive opposing switches; exact HP is private',()=>{
 const obs=new BattleObservation('p1');
 for(const line of ['|clearpoke','|poke|p2|Pelipper|item','|poke|p2|Barraskewda|item','|teampreview'])obs.ingest(line);
 obs.request({...request,teamPreview:true});let view=obs.snapshot();
 assert.equal(view.opponent.pokemon.length,2);assert.equal(view.opponent.pokemon[0].hp,null);assert.equal(view.own[0].currentHP,300);
 for(const line of ['|switch|p2a: Bird|Pelipper|100/100','|-weather|RainDance','|-ability|p2a: Bird|Drizzle','|move|p2a: Bird|Hurricane|p1a: Tusk','|-damage|p2a: Bird|62/100','|-status|p2a: Bird|brn','|switch|p2a: Fish|Barraskewda|84/100','|move|p2a: Fish|Liquidation|p1a: Tusk','|-sidestart|p2: p2|move: Stealth Rock','|turn|5'])obs.ingest(line);
 obs.request(request);view=obs.snapshot();
 const bird=view.opponent.pokemon[0];assert.equal(bird.hp,62);assert.equal(bird.status,'brn');assert.equal(bird.revealedAbility,'Drizzle');assert.deepEqual(bird.revealedMoves,['Hurricane']);assert.ok(bird.hpLastSeen);assert.ok(!('maxHP' in bird));assert.equal(view.opponent.name,'Barraskewda');assert.equal(view.field.weather,'RainDance');assert.equal(view.opponent.sideConditions['Stealth Rock'],1);
 obs.ingest('|switch|p2a: Bird|Pelipper|80/100 brn');assert.equal(obs.snapshot().opponent.pokemon.length,2);assert.equal(obs.snapshot().opponent.pokemon[0].hp,80);
 obs.ingest('|faint|p2a: Bird');assert.equal(obs.snapshot().opponent.pokemon[0].fainted,true);
});
test('perspective is isolated and snapshots cannot mutate tracker',()=>{
 const p=new BattleObservation('p2');p.ingest('|poke|p1|Gholdengo|item');p.ingest('|request|{"side":{"pokemon":[{"item":"secret"}]}}');const v=p.snapshot();v.opponent.pokemon[0].species='mutated';assert.equal(p.snapshot().opponent.pokemon[0].species,'Gholdengo');assert.equal(p.snapshot().log.length,1);
});
test('public career state hides AI sets, private registration and match seeds',()=>{
 const s=newCareer('Test',42);startEvent(s);const v=summary(s);
 assert.ok(v.trainers.find(t=>t.id==='p').team);assert.ok(v.trainers.filter(t=>t.id!=='p').every(t=>!('team' in t)));
 assert.ok(!('teams' in v.active));assert.ok(!('seed' in v));assert.ok(v.active.pairs.every(p=>!('seed' in p)));assert.ok(s.active.teams);
});
test('format registry rejects unsupported formats and legacy saves retain Gen 9 OU',()=>{
 assert.equal(getFormat().id,'gen9ou');assert.throws(()=>getFormat('gen9doublesou'),/Unsupported/);
 const s=newCareer('Test',42);delete s.formatId;startEvent(s);delete s.active.formatId;
 const c=new Controller({mode:'demo',battle:()=>{},validate:()=>{},load:()=>s});
 assert.equal(c.state.formatId,'gen9ou');assert.equal(c.state.active.formatId,'gen9ou');
});
test('Illusion reveal restores the disguised preview slot',()=>{
 const obs=new BattleObservation('p1');
 for(const line of ['|poke|p2|Gholdengo|item','|poke|p2|Zoroark|item','|switch|p2a: Gold|Gholdengo|100/100','|move|p2a: Gold|Flamethrower|p1a: Tusk','|-damage|p2a: Gold|70/100','|replace|p2a: Fox|Zoroark|70/100'])obs.ingest(line);
 const [gold,fox]=obs.snapshot().opponent.pokemon;assert.equal(gold.hp,null);assert.deepEqual(gold.revealedMoves,[]);assert.equal(fox.hp,70);assert.deepEqual(fox.revealedMoves,['Flamethrower']);
});
