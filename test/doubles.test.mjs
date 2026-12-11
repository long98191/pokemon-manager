import test from 'node:test';
import assert from 'node:assert/strict';
import {doublesActions,previewChoices,targetLocations} from '../src/battle/doubles-requests.mjs';
import {DoublesObservation} from '../src/battle/doubles-observation.mjs';
import {allocateStat,calculateChampionStats} from '../src/teams/stats.mjs';
const team=Array.from({length:6},(_,i)=>({details:'Mon'+i,condition:'100/100',active:i<2}));
const view={activeOwn:[{hp:100},{hp:100}],activeOpp:[{hp:100},{hp:100}]};
test('ordered bring-six-pick-four has 360 legal selections',()=>{const a=previewChoices(team);assert.equal(a.length,360);assert.equal(new Set(a.map(x=>x.id)).size,360);assert.ok(a.every(x=>new Set(x.slots).size===4));});
test('targets include foe positions and partner but not self',()=>{assert.deepEqual(targetLocations('normal',0,view.activeOpp,view.activeOwn),[1,2,-2]);assert.deepEqual(targetLocations('adjacentAlly',1,view.activeOpp,view.activeOwn),[-1]);assert.deepEqual(targetLocations('allAdjacent',0,view.activeOpp,view.activeOwn),[null]);});
test('joint choices reject duplicate switches and double Mega',()=>{const active={canMegaEvo:'Mon-Mega',moves:[{id:'tackle',move:'Tackle',target:'normal',pp:20}]};const {actions}=doublesActions({side:{pokemon:team},active:[active,active]},view);assert.ok(actions.length>0);assert.ok(actions.every(a=>!(a.parts[0].mega&&a.parts[1].mega)));assert.ok(actions.every(a=>!(a.parts.every(p=>p.kind==='switch')&&a.parts[0].teamSlot===a.parts[1].teamSlot)));});
test('forced replacement respects available reserve count',()=>{const {actions}=doublesActions({side:{pokemon:team.slice(0,3)},forceSwitch:[true,true]},view);assert.equal(actions.length,2);assert.ok(actions.every(a=>a.parts.filter(p=>p.kind==='switch').length===1));});
test('fixed allocation budgets and Champions level 50 stats',()=>{const p={evs:{hp:32,atk:32},nature:'Adamant'};assert.equal(allocateStat(p,'spe',32,32,66),2);assert.equal(allocateStat(p,'def',5,32,66),0);assert.equal(allocateStat(p,'hp',25,32,66),25);assert.equal(allocateStat(p,'def',32,32,66),7);assert.deepEqual(calculateChampionStats({hp:100,atk:100,def:100,spa:100,spd:100,spe:100},{nature:'Adamant',evs:{atk:32,hp:32}}),{hp:207,atk:167,def:120,spa:108,spd:120,spe:120});});
test('two opponent slots remain distinct and hidden sets are not invented',()=>{const dex={species:{get:()=>({types:['Normal']})},items:{get:()=>({name:'Item'})}};const o=new DoublesObservation('p1',dex);for(const l of ['|poke|p2|A','|poke|p2|B','|switch|p2a: A|A|100/100','|switch|p2b: B|B|100/100','|move|p2b: B|Protect|p2b: B','|-damage|p2a: A|70/100'])o.ingest(l);const s=o.snapshot({side:{pokemon:[]}});assert.equal(s.activeOpp[0].hp,70);assert.equal(s.activeOpp[1].hp,100);assert.deepEqual(s.activeOpp[1].revealedMoves,['Protect']);assert.equal(s.activeOpp[0].item,undefined);});

const moveRequest=(active,conditionA,conditionB)=>({side:{pokemon:[{...team[0],condition:conditionA},{...team[1],condition:conditionB},{...team[2],condition:'0 fnt'},{...team[3],condition:'0 fnt'}]},active});
const iron={moves:[{id:'ironhead',move:'Iron Head',target:'normal',pp:10}]},protect={moves:[{id:'protect',move:'Protect',target:'self',pp:10}]};
test('fainted slot A with a full move request must pass before slot B Iron Head',()=>{
 const r=moveRequest([protect,iron],'0 fnt','100/100');
 const {actions,slots}=doublesActions(r,view);
 assert.deepEqual(slots[0].map(a=>a.id),['pass']);
 assert.deepEqual(actions.map(a=>a.id),['pass, move 1 1','pass, move 1 2']);
});
test('fainted slot B with a full move request must pass after slot A Iron Head',()=>{
 const r=moveRequest([iron,protect],'100/100','0 fnt');
 assert.deepEqual(doublesActions(r,view).actions.map(a=>a.id),['move 1 1, pass','move 1 2, pass']);
});
test('commanding Pokémon passes even if the active move entry is populated',()=>{
 const r=moveRequest([protect,iron],'100/100','100/100');r.side.pokemon[0].commanding=true;
 assert.ok(doublesActions(r,view).actions.every(a=>a.parts[0].kind==='pass'));
});
test('single remaining opposing slot retains its actual target location',()=>{
 const r=moveRequest([protect,iron],'0 fnt','100/100');
 assert.deepEqual(doublesActions(r,{...view,activeOpp:[{hp:0,fainted:true},{hp:70}]}).actions.map(a=>a.id),['pass, move 1 2']);
});
test('missing opponent observation never produces an untargeted Iron Head',()=>{
 const r=moveRequest([iron,protect],'100/100','0 fnt');
 assert.deepEqual(doublesActions(r,{...view,activeOpp:[null,null]}).actions.map(a=>a.id),['move 1 1, pass','move 1 2, pass']);
});
test('private request preserves dead slot A and surviving slot B without log dependence',()=>{
 const dex={species:{get:()=>({types:['Normal']})},items:{get:()=>({name:'Item'})}};
 const tracker=new DoublesObservation('p1',dex),r=moveRequest([protect,iron],'0 fnt','100/100');
 r.side.pokemon[0].ident='p1: First';r.side.pokemon[1].ident='p1: Second';
 const snapshot=tracker.snapshot(r);
 assert.equal(snapshot.activeOwn[0].fainted,true);assert.equal(snapshot.activeOwn[1].name,'Second');
});
