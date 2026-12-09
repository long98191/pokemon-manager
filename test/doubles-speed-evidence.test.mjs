import test from 'node:test';
import assert from 'node:assert/strict';
import {DoublesObservation} from '../src/battle/doubles-observation.mjs';
import {publicSheet,attachSheet} from '../src/ai/doubles-knowledge.mjs';
import {observeHistoricalSpeed,extractSpeedEvidence,solveSpeedConstraints} from '../src/ai/doubles-speed-evidence.mjs';
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const specs={incineroar:{name:'Incineroar',baseStats:{spe:60},types:['Fire'],abilities:{0:'Intimidate'}},sneasler:{name:'Sneasler',baseStats:{spe:120},types:['Fighting'],abilities:{0:'Poison Touch'}},charizard:{name:'Charizard',baseStats:{spe:100},types:['Fire'],abilities:{0:'Blaze'}},charizardmegax:{name:'Charizard-Mega-X',baseSpecies:'Charizard',isMega:true,baseStats:{spe:100},types:['Fire','Dragon'],abilities:{0:'Tough Claws'}},floetteeternal:{name:'Floette-Eternal',baseSpecies:'Floette',baseStats:{spe:92},types:['Fairy'],abilities:{0:'Flower Veil'}},floettemega:{name:'Floette-Mega',baseSpecies:'Floette',isMega:true,baseStats:{spe:102},types:['Fairy'],abilities:{0:'Fairy Aura'}}};
const entryIds=new Set(['intimidate','frisk','pressure','drought','sandstream','snowwarning','grassysurge','supremeoverlord']);
const dex={species:{get:s=>specs[id(s)]||{}},moves:{get:s=>({id:id(s),exists:true,priority:id(s)==='fakeout'?3:0})},natures:{get:n=>n==='Timid'?{plus:'spe'}:{}},items:{get:s=>({name:s,...(['leftovers','blacksludge'].includes(id(s))?{onResidual(){},onResidualOrder:5,onResidualSubOrder:4}: {})})},abilities:{get:s=>entryIds.has(id(s))?{onStart(){}}:id(s)==='neutralizinggas'?{onSwitchIn(){},onSwitchInPriority:2}:{},all:()=>[]},conditions:{get:s=>id(s)==='grassyterrain'?{onResidual(){},onResidualOrder:5,onResidualSubOrder:2}:['psn','tox','brn'].includes(id(s))?{onResidual(){},onResidualOrder:id(s)==='brn'?10:9}:id(s)==='sandstorm'?{onWeather(){}}:{}}};
const set=(species,sp=0,nature='Adamant',item='',ability)=>({species,nature,item,ability:ability||specs[id(species)].abilities[0],moves:['Tackle'],evs:{spe:sp}});
function fixture({own=set('Charizard',32,'Timid'),foe=set('Sneasler',32),others=false}={}){
 const t=new DoublesObservation('p1',dex),sets=[own],enemy=[foe];
 if(others){sets.push(set('Incineroar',20));enemy.push(set('Incineroar',25));}
 for(const s of enemy)t.ingest('|poke|p2|'+s.species);
 for(const [side,ss] of [['p1',sets],['p2',enemy]])for(const [i,s] of ss.entries())t.ingest('|switch|'+side+(i?'b':'a')+': '+s.species+'|'+s.species+'|100/100');
 const req=()=>({side:{pokemon:sets.map(s=>({ident:'p1: '+s.species,details:s.species,active:true,condition:'100/100',stats:{spe:Math.floor((specs[id(s.species)].baseStats.spe+20+s.evs.spe)*(s.nature==='Timid'?1.1:1)+1e-9)},item:s.item,ability:s.ability}))}});
 const add=(...ls)=>ls.forEach(l=>t.ingest(l));
 const view=()=>({...attachSheet(t.snapshot(req()),publicSheet(enemy),dex),sheetMode:'open'});
 const run=()=>observeHistoricalSpeed({dex,view:view(),sets});
 return {t,sets,enemy,add,view,run};
}
test('same-priority evidence narrows investments but preserves ties',()=>{const x=fixture();x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler','|turn|2');const r=x.run(),d=r.board.opponent[0].base.candidates;assert.equal(r.evidence.length,1);assert.equal(d.length,6);assert.equal(d[0].speed,167);assert.equal(d.at(-1).speed,172);assert.equal(r.board.comparisons[0].deterministic,false);assert.ok(Math.abs(d.reduce((a,b)=>a+b.probability,0)-1)<1e-9);assert.deepEqual(x.run(),r);});
test('different priority and called moves cannot establish ordinary Speed',()=>{const x=fixture();x.add('|turn|1','|move|p2a: Sneasler|Fake Out|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler','|turn|2','|move|p2a: Sneasler|Tackle|p1a: Charizard|[from] move: Instruct','|move|p1a: Charizard|Tackle|p2a: Sneasler');assert.equal(x.run().evidence.length,0);});
test('post-dispatch Speed change preserves the earlier ordering snapshot',()=>{const x=fixture();x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|-boost|p1a: Charizard|spe|1','|move|p1a: Charizard|Tackle|p2a: Sneasler');const r=x.run();assert.equal(r.evidence.length,1);assert.equal(r.board.opponent[0].base.candidates[0].speed,167);assert.equal(r.evidence[0].changedAfterDispatch.length,1);});
test('Trick Room reverses the constraint without eliminating ties',()=>{const x=fixture();x.add('|-fieldstart|move: Trick Room','|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler');const r=x.run();assert.equal(r.evidence[0].relation,'<=');assert.equal(r.board.opponent[0].base.candidates.at(-1).speed,167);});
test('historical modifier uses pre-event state, survives new Tailwind',()=>{const x=fixture();x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler','|-sidestart|p2: P2|move: Tailwind','|turn|2');const r=x.run();assert.equal(r.board.opponent[0].base.candidates[0].speed,167);assert.equal(r.board.opponent[0].effective.candidates[0].speed,334);assert.equal(r.board.comparisons[0].order,'slower');});
test('form change rebases constrained investment, not old numerical Speed',()=>{const x=fixture({own:set('Incineroar',32),foe:set('Floette-Eternal',22)});x.add('|turn|1','|move|p1a: Incineroar|Tackle|p2a: Floette-Eternal','|move|p2a: Floette-Eternal|Tackle|p1a: Incineroar','|detailschange|p2a: Floette-Eternal|Floette-Mega','|turn|2');const r=x.run();assert.equal(r.board.opponent[0].base.candidates.length,1);assert.equal(r.board.opponent[0].base.candidates[0].sp,0);assert.equal(r.board.opponent[0].base.candidates[0].speed,122);});
test('opening Intimidate after simultaneous entry constrains both actors',()=>{const x=fixture({others:true});x.add('|-ability|p2b: Incineroar|Intimidate','|-unboost|p1a: Charizard|atk|1','|-ability|p1b: Incineroar|Intimidate','|turn|1');const r=x.run();assert.ok(r.evidence.some(e=>e.kind==='opening-intimidate'));assert.equal(r.board.opponent[1].base.candidates[0].speed,100);});
test('order-changing item excludes ambiguous move evidence',()=>{const x=fixture({foe:set('Sneasler',32,'Adamant','Quick Claw')});x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler');assert.equal(x.run().evidence.length,0);});
test('residual candidates without a completed anchored phase are never applied',()=>{const x=fixture();x.add('|turn|1','|-heal|p2a: Sneasler|100/100|[from] Grassy Terrain','|-heal|p1a: Charizard|100/100|[from] Grassy Terrain');assert.equal(x.run().evidence.length,0);});
const c=sp=>({sp,nature:100,speed:sp,probability:1/3}),ds=()=>({candidates:[c(1),c(2),c(3)]}),exact=n=>({candidates:[{...c(n),probability:1}]}),speeds={'100:1':1,'100:2':2,'100:3':3};
const rel=(a,b,ad,bd,room=false,i=0)=>({id:String(i),kind:'test',turn:1,earlier:a,later:b,earlierSpeeds:speeds,laterSpeeds:speeds,trickRoom:room,domains:[ad,bd]});
test('relational propagation narrows opponent chains, contradictions roll back',()=>{const r=solveSpeedConstraints([rel('A','B',ds(),ds(),false,1),rel('B','C',ds(),exact(3),false,2),rel('A','D',ds(),exact(1),true,3)]);assert.deepEqual(r.domains.get('A').map(c=>c.sp),[3]);assert.deepEqual(r.domains.get('B').map(c=>c.sp),[3]);assert.equal(r.accepted.length,2);assert.equal(r.contradictions.length,1);assert.equal(r.domains.has('D'),false);});

test('constraints persist when the observed individual switches away and returns',()=>{const x=fixture();x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler','|switch|p2a: Incineroar|Incineroar|100/100','|turn|2');const b=x.run();assert.ok(b.domains.some(d=>d.registeredSpecies==='Sneasler'&&d.candidates.length===6));x.add('|switch|p2a: Sneasler|Sneasler|100/100','|turn|3');assert.equal(x.run().board.opponent[0].base.candidates.length,6);});
test('ambiguous identity invalidates evidence even if the current sheet is resolved',()=>{const x=fixture();x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler');const v=x.view();for(const e of v.battleEvents)for(const c of [e.before,e.after])if(c.board.p2[0])c.board.p2[0].identityUncertain=true;assert.equal(observeHistoricalSpeed({dex,view:v,sets:x.sets}).evidence.length,0);});
test('historical item state is not overwritten by later loss',()=>{const x=fixture({foe:set('Sneasler',32,'Adamant','Choice Scarf')});x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler','|-enditem|p2a: Sneasler|Choice Scarf','|turn|2');const r=x.run();assert.equal(r.evidence.length,1);assert.equal(r.board.opponent[0].base.candidates.length,33);assert.equal(r.board.opponent[0].effective.candidates[0].speed,140);});
test('conflicting registered identities never share a persistent domain',()=>{const a={...rel('A','B',ds(),ds(),false,1),earlierRegistered:'Incineroar',laterRegistered:'Charizard'},b={...rel('A','C',ds(),ds(),false,2),earlierRegistered:'Zoroark',laterRegistered:'Sneasler'};const r=solveSpeedConstraints([a,b]);assert.equal(r.accepted.length,1);assert.equal(r.contradictions[0].reason,'identity-changed');});

test('unrelated fainting does not invalidate a pair-specific move comparison',()=>{const x=fixture({others:true});x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1b: Incineroar','|faint|p1b: Incineroar','|move|p1a: Charizard|Tackle|p2a: Sneasler');const r=x.run();assert.equal(r.evidence.length,1);assert.equal(r.board.opponent[0].base.candidates[0].speed,167);});
test('all direct nonconsecutive pairs evaluated even when an intermediate pair is own-only',()=>{const x=fixture({others:true});x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler','|move|p1b: Incineroar|Tackle|p2b: Incineroar');const r=x.run();assert.ok(r.evidence.some(e=>e.nonconsecutive&&e.earlierSpecies==='Sneasler'&&e.laterSpecies==='Incineroar'));assert.ok(r.rejected.some(e=>e.reason==='unresolved-or-own-only'));});
test('pre-dispatch ambiguous Speed changes remain unresolved',()=>{const x=fixture();x.add('|turn|1','|-boost|p1a: Charizard|spe|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler');const r=x.run();assert.equal(r.evidence.length,0);assert.ok(r.rejected.some(e=>e.reason==='turn-context-change'&&e.changes.some(c=>c.raw.includes('|spe|1'))));});
test('queue-altering After You cannot create ordinary Speed evidence',()=>{const x=fixture({others:true});x.add('|turn|1','|move|p2b: Incineroar|After You|p2a: Sneasler','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler');assert.equal(x.run().evidence.length,0);});
test('different entry ability names share the actual SwitchIn bracket; Frisk attributed to revealer',()=>{const x=fixture({own:set('Charizard',32,'Timid','','Frisk'),foe:set('Sneasler',32,'Adamant','Leftovers','Pressure'),others:true});x.add('|-ability|p2a: Sneasler|Pressure','|-item|p2a: Sneasler|Leftovers|[from] ability: Frisk|[of] p1a: Charizard','|-ability|p1b: Incineroar|Intimidate','|turn|1');const r=x.run(),e=r.evidence.find(e=>e.abilities?.includes('frisk')&&e.abilities.includes('pressure'));assert.ok(e);assert.equal(e.laterSpecies,'Charizard');assert.equal(e.speedBasis,'cached-entry-effective');assert.equal(r.board.opponent[0].base.candidates[0].speed,167);});
test('weather and terrain announcements are attributed to setters, not field recipients',()=>{const x=fixture({own:set('Charizard',32,'Timid','','Drought'),foe:set('Sneasler',32,'Adamant','','Grassy Surge'),others:true});x.add('|-fieldstart|move: Grassy Terrain|[from] ability: Grassy Surge|[of] p2a: Sneasler','|-weather|SunnyDay|[from] ability: Drought|[of] p1a: Charizard','|turn|1');const r=x.run();assert.ok(r.evidence.some(e=>e.abilities?.includes('grassysurge')&&e.abilities.includes('drought')));assert.equal(r.board.opponent[0].base.candidates[0].speed,167);});
test('Supreme Overlord announcements considered, different handler priority rejected',()=>{const x=fixture({own:set('Charizard',32,'Timid','','Supreme Overlord'),foe:set('Sneasler',32,'Adamant','','Neutralizing Gas'),others:true});x.add('|-ability|p2a: Sneasler|Neutralizing Gas','|-activate|p1a: Charizard|ability: Supreme Overlord','|turn|1');const r=x.run();assert.equal(r.announcements.supremeoverlord,1);assert.ok(r.rejected.some(e=>e.reason==='entry-handler-unresolved'||e.reason==='different-entry-bracket'));assert.equal(r.evidence.length,0);});
test('ordinary non-entry ability announcements are not treated as entry evidence',()=>{const x=fixture();x.add('|turn|1','|-activate|p2a: Sneasler|ability: Poison Touch','|turn|2');const r=x.run();assert.equal(r.announcements.poisontouch,1);assert.ok(r.rejected.some(e=>e.reason==='ability-not-in-verified-bracket'));assert.equal(r.evidence.length,0);});
test('Grassy Terrain residual sort applies at confirmed phase start, even with intervening non-order messages',()=>{const x=fixture();x.add('|-fieldstart|move: Grassy Terrain','|turn|1','|','|-heal|p2a: Sneasler|100/100|[from] Grassy Terrain','|-heal|p1a: Charizard|100/100|[from] Grassy Terrain','|upkeep','|turn|2');const r=x.run();assert.equal(r.evidence[0].kind,'residual-order');assert.equal(r.evidence[0].bracket.order,5);assert.equal(r.board.opponent[0].base.candidates[0].speed,167);});
test('different residual effects with equal order and priority compare even across tie-break suborders',()=>{const x=fixture({own:set('Charizard',32,'Timid','Leftovers'),foe:set('Sneasler',32,'Adamant','Black Sludge')});x.add('|-fieldstart|move: Grassy Terrain','|turn|1','|','|-heal|p2a: Sneasler|100/100|[from] Grassy Terrain','|-damage|p2a: Sneasler|80/100|[from] item: Black Sludge','|-heal|p1a: Charizard|100/100|[from] Grassy Terrain','|-heal|p1a: Charizard|100/100|[from] item: Leftovers','|upkeep','|turn|2');const r=x.run();assert.equal(r.evidence.length,4);assert.ok(r.evidence.some(e=>e.effects.includes('item:blacksludge')&&e.effects.includes('item:leftovers')));assert.ok(r.evidence.some(e=>e.bracket.subOrder!==e.otherBracket.subOrder));});
test('residual Trick Room uses start-of-residual order and keeps ties',()=>{const x=fixture({own:set('Charizard',32,'Timid','Leftovers'),foe:set('Sneasler',32,'Adamant','Leftovers')});x.add('|-fieldstart|move: Trick Room','|turn|1','|','|-heal|p2a: Sneasler|100/100|[from] item: Leftovers','|-heal|p1a: Charizard|100/100|[from] item: Leftovers','|-fieldend|move: Trick Room','|upkeep','|turn|2');const r=x.run();assert.equal(r.evidence[0].relation,'<=');assert.equal(r.board.opponent[0].base.candidates.at(-1).speed,167);});
test('same poison bracket compares normal and toxic poison, but not burn',()=>{const x=fixture({others:true});x.add('|-status|p2a: Sneasler|tox','|-status|p1a: Charizard|psn','|-status|p1b: Incineroar|brn','|turn|1','|','|-damage|p2a: Sneasler|80/100|[from] psn','|-damage|p1a: Charizard|80/100|[from] psn','|-damage|p1b: Incineroar|80/100|[from] brn','|upkeep','|turn|2');const r=x.run();assert.equal(r.evidence.length,1);assert.deepEqual(r.evidence[0].effects,['condition:tox','condition:psn']);assert.ok(r.rejected.some(e=>e.reason==='different-residual-bracket'));});
test('weather tick is separate from item and status brackets',()=>{const x=fixture({own:set('Charizard',32,'Timid','Leftovers'),foe:set('Sneasler',32,'Adamant','Leftovers')});x.add('|-weather|Sandstorm','|turn|1','|','|-weather|Sandstorm|[upkeep]','|-damage|p2a: Sneasler|80/100|[from] Sandstorm','|-damage|p1a: Charizard|80/100|[from] Sandstorm','|-heal|p1a: Charizard|100/100|[from] item: Leftovers','|upkeep','|turn|2');const r=x.run();assert.ok(r.evidence.some(e=>e.bracket.category==='weather-tick:sandstorm'));assert.ok(r.rejected.some(e=>e.reason==='different-residual-bracket'));});

test('Intimidate stat-drop recipient is not mistaken for an earlier Intimidate activation',()=>{const x=fixture({others:true});x.add('|-ability|p2b: Incineroar|Intimidate','|-unboost|p1b: Incineroar|atk|1|[from] ability: Intimidate','|-ability|p1b: Incineroar|Intimidate','|turn|1');const r=x.run();assert.equal(r.evidence.length,1);assert.ok(r.evidence[0].raw[1].startsWith('|-ability|'));});

test('Supreme Overlord can compare with Pressure in a confirmed first-entry replacement batch',()=>{const x=fixture({others:true});x.sets.push(set('Floette-Eternal',22,'Adamant','','Supreme Overlord'));x.enemy.push(set('Charizard',12,'Adamant','','Pressure'));x.add('|poke|p2|Charizard','|turn|1','|faint|p1a: Charizard','|faint|p2a: Sneasler','|upkeep','|switch|p1a: Floette-Eternal|Floette-Eternal|100/100','|switch|p2a: Charizard|Charizard|100/100','|-activate|p1a: Floette-Eternal|ability: Supreme Overlord','|-ability|p2a: Charizard|Pressure','|turn|2');const r=extractSpeedEvidence({dex,view:x.view(),sets:x.sets});assert.ok(r.relations.some(e=>e.kind==='replacement-ability'&&e.abilities.includes('supremeoverlord')&&e.abilities.includes('pressure')));});
test('silent or copied ability announcements are inventoried but not treated as entry handlers',()=>{const x=fixture({others:true,own:set('Charizard',32,'Timid','','Pressure'),foe:set('Sneasler',32,'Adamant','','Pressure')});x.add('|-ability|p2a: Sneasler|Pressure|[silent]','|-ability|p1a: Charizard|Pressure|[from] ability: Trace','|turn|1');const r=x.run();assert.equal(r.announcements.pressure,2);assert.equal(r.evidence.length,0);});

// Regression from actual pinned simulator: Scarf Charizard (152 -> 228)
// announces Frisk before Sneasler (160), despite the opposite raw ordering.
test('entry ordering uses Choice Scarf effective Speed, not raw Speed',()=>{const x=fixture({own:set('Charizard',32,'Adamant','Choice Scarf','Frisk'),foe:set('Sneasler',20,'Adamant','Leftovers','Pressure'),others:true});x.add('|-item|p2a: Sneasler|Leftovers|[from] ability: Frisk|[of] p1a: Charizard','|-ability|p2a: Sneasler|Pressure','|turn|1');const r=x.run(),e=r.evidence.find(e=>e.abilities?.join(',')==='frisk,pressure');assert.ok(e);assert.equal(e.earlierSpeeds['100:32'],228);assert.equal(e.laterSpeeds['100:20'],160);assert.equal(r.contradictions.length,0);assert.equal(r.board.opponent[0].base.candidates.length,33);});
test('entry ordering uses Trick Room and Tailwind at each insertion',()=>{const x=fixture({others:true});x.sets.push(set('Floette-Eternal',22,'Adamant','','Supreme Overlord'));x.enemy.push(set('Charizard',12,'Adamant','','Pressure'));x.add('|poke|p2|Charizard','|turn|1','|faint|p1a: Charizard','|faint|p2a: Sneasler','|-fieldstart|move: Trick Room','|-sidestart|p1: P1|move: Tailwind','|upkeep','|switch|p1a: Floette-Eternal|Floette-Eternal|100/100','|switch|p2a: Charizard|Charizard|100/100','|-ability|p2a: Charizard|Pressure','|-activate|p1a: Floette-Eternal|ability: Supreme Overlord','|turn|2');const r=extractSpeedEvidence({dex,view:x.view(),sets:x.sets}),e=r.relations.find(e=>e.kind==='replacement-ability');assert.ok(e);assert.equal(e.relation,'<=');assert.equal(e.earlierSpeeds['100:12'],132);assert.equal(e.laterSpeeds['100:22'],268);});
test('weather or terrain announcements after entry insertion do not retroactively change cached ordering',()=>{const x=fixture({own:set('Charizard',32,'Adamant','','Drought'),foe:set('Sneasler',20,'Adamant','','Pressure'),others:true});x.add('|-ability|p2a: Sneasler|Pressure','|-weather|SunnyDay|[from] ability: Drought|[of] p1a: Charizard','|turn|1');const r=x.run(),e=r.evidence.find(e=>e.abilities?.join(',')==='pressure,drought');assert.ok(e);assert.equal(e.earlierSpeeds['100:20'],160);assert.equal(e.laterSpeeds['100:32'],152);assert.ok(e.entrySnapshots.every(x=>x.context.multiplier===4096));});

import {speedReferenceIdentity} from '../scripts/speed-benchmark-identity.mjs';
test('own public Illusion decoy cannot impose a false historical Speed bound',()=>{
 specs.zoroarkhisui={name:'Zoroark-Hisui',baseSpecies:'Zoroark',baseStats:{spe:110},types:['Normal','Ghost'],abilities:{0:'Illusion'}};
 specs.basculegion={name:'Basculegion',baseStats:{spe:78},types:['Water','Ghost'],abilities:{0:'Adaptability'}};
 const x=fixture({own:set('Basculegion',32,'Timid'),foe:set('Sneasler',16)});
 x.sets.push(set('Zoroark-Hisui',32,'Timid'));
 x.add('|turn|1','|move|p1a: Basculegion|Tackle|p2a: Sneasler','|move|p2a: Sneasler|Tackle|p1a: Basculegion','|turn|2');
 // Control: removing knowledge of the own Illusion user reproduces the invalid
 // decoy-derived 143 >= opponent Speed bound (true 156, 16 SP).
 const unsafe=observeHistoricalSpeed({dex,view:x.view(),sets:x.sets.slice(0,1)});
 assert.equal(unsafe.board.opponent[0].base.candidates.at(-1).sp,3);
 assert.ok(!unsafe.board.opponent[0].base.candidates.some(c=>c.sp===16));
 const v=x.view(),before=JSON.stringify(v),r=observeHistoricalSpeed({dex,view:v,sets:x.sets});
 assert.equal(r.evidence.length,0);assert.equal(r.domains.length,0);
 assert.equal(JSON.stringify(v),before);
 assert.ok(r.board.opponent[0].base.candidates.some(c=>c.sp===16));
 // A genuine public reveal opens a new identity epoch; no retroactive evidence.
 x.add('|replace|p1a: Zoroark-Hisui|Zoroark-Hisui|100/100','|turn|3','|move|p1a: Zoroark-Hisui|Tackle|p2a: Sneasler','|move|p2a: Sneasler|Tackle|p1a: Zoroark-Hisui');
 const revealed=extractSpeedEvidence({dex,view:x.view(),sets:x.sets});
 assert.ok(revealed.relations.some(e=>e.earlierRegistered==='Zoroark-Hisui'&&e.turn===3));
 assert.ok(revealed.relations.every(e=>e.turn>=3));
});
test('benchmark recognizes only oracle-confirmed unresolved opponent Illusion',()=>{
 const observed={species:'Incineroar',name:'Decoy',base:{unresolved:['illusion']},effective:{unresolved:['illusion']}};
 const ref={species:'Zoroark-Hisui',name:'Zoroark-Hisui',illusion:{species:'Incineroar',name:'Decoy'}};
 assert.equal(speedReferenceIdentity(observed,ref,'opponent'),'conditional-illusion');
 assert.equal(speedReferenceIdentity(observed,ref,'own'),'mismatch');
 assert.equal(speedReferenceIdentity({...observed,base:{unresolved:[]}},ref,'opponent'),'mismatch');
 assert.equal(speedReferenceIdentity({...observed,species:'Charizard'},ref,'opponent'),'mismatch');
 assert.equal(speedReferenceIdentity(observed,{...ref,illusion:null},'opponent'),'mismatch');
 assert.equal(speedReferenceIdentity({...observed,species:ref.species,name:ref.name},ref,'opponent'),'exact');
});

import {createHistoricalSpeedEngine} from '../src/ai/doubles-speed-evidence.mjs';
import {observeHistoricalSpeed as observeV22,solveSpeedConstraints as solveV22} from '../src/ai/doubles-speed-evidence-v2.2.mjs';
const eq22=(actual,expected)=>assert.deepEqual({...actual,revision:expected.revision},expected);
test('linear worklist solver matches 2.2 for randomized weak inequalities, missing maps and contradictions',()=>{
 let seed=2027;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let trial=0;trial<200;trial++){
  const ids=['A','B','C','D','E'],domains=ids.map(()=>({candidates:Array.from({length:1+Math.floor(random()*12)},(_,i)=>({sp:i,nature:100,speed:i,probability:1/12}))}));
  const rs=Array.from({length:16},(_,i)=>{
   const a=Math.floor(random()*ids.length),b=(a+1+Math.floor(random()*(ids.length-1)))%ids.length;
   const speeds=d=>Object.fromEntries(d.candidates.filter(()=>random()>.15).map(c=>['100:'+c.sp,Math.floor(random()*10)]));
   return {id:String(i),kind:'test',turn:1,earlier:ids[a],later:ids[b],earlierRegistered:random()<.05?'changed':ids[a],laterRegistered:ids[b],earlierSpeeds:speeds(domains[a]),laterSpeeds:speeds(domains[b]),trickRoom:random()<.5,domains:[domains[a],domains[b]]};
  });
  assert.deepEqual(solveSpeedConstraints(rs),solveV22(rs));
 }
});
test('persistent engine matches 2.2 on every growing prefix and repeats, switches and sheet changes',()=>{
 const x=fixture({others:true}),engine=createHistoricalSpeedEngine({dex});
 function check(view=x.view(),sets=x.sets){const before=structuredClone(view),expected=observeV22({dex,view,sets}),actual=engine.observe({view,sets});eq22(actual,expected);eq22(engine.observe({view,sets}),expected);assert.deepEqual(view,before);}
 check();
 const lines=['|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler','|-boost|p2a: Sneasler|spe|1','|move|p2b: Incineroar|Tackle|p1b: Incineroar','|','|-heal|p2a: Sneasler|100/100|[from] item: Leftovers','|upkeep','|turn|2','|switch|p2a: Sneasler|Sneasler|100/100','|move|p1a: Charizard|Tackle|p2a: Sneasler','|move|p2a: Sneasler|Tackle|p1a: Charizard','|turn|3'];
 for(const l of lines){x.add(l);check();}
 assert.ok(engine.metrics.contextHits>0);assert.ok(engine.metrics.unchangedExtractions>0);
 const resets=engine.metrics.resets,changed=x.view();changed.opponent.pokemon.find(p=>p.sheet?.species==='Sneasler').sheet.nature='Timid';check(changed);assert.ok(engine.metrics.resets>resets);
 const rewritten=x.view();rewritten.battleEvents[0].raw+=' ';check(rewritten);
 const shortened=x.view();shortened.battleEvents.pop();check(shortened);
 check(x.view(),x.sets.map(s=>({...s,evs:{spe:0}})));
 engine.clear();check();
});
test('persistent engine preserves Illusion safeguards, separates perspectives and bounds the cache',()=>{
 specs.zoroarkhisui={name:'Zoroark-Hisui',baseSpecies:'Zoroark',baseStats:{spe:110},types:['Normal','Ghost'],abilities:{0:'Illusion'}};
 const x=fixture(),engine=createHistoricalSpeedEngine({dex}),tiny=createHistoricalSpeedEngine({dex,maxEvents:1});
 x.sets.push(set('Zoroark-Hisui',32,'Timid'));
 for(const l of ['|turn|1','|move|p1a: Charizard|Tackle|p2a: Sneasler','|move|p2a: Sneasler|Tackle|p1a: Charizard','|replace|p1a: Zoroark-Hisui|Zoroark-Hisui|100/100','|turn|2','|move|p1a: Zoroark-Hisui|Tackle|p2a: Sneasler','|move|p2a: Sneasler|Tackle|p1a: Zoroark-Hisui']){
  x.add(l);const view=x.view(),expected=observeV22({dex,view,sets:x.sets});eq22(engine.observe({view,sets:x.sets}),expected);eq22(tiny.observe({view,sets:x.sets}),expected);
 }
 assert.ok(tiny.metrics.oversizeFallbacks>0);assert.equal(tiny.metrics.peakBoards,0);
 const y=fixture();const before=engine.metrics.resets;eq22(engine.observe({view:y.view(),sets:y.sets}),observeV22({dex,view:y.view(),sets:y.sets}));assert.ok(engine.metrics.resets>before);
});

import {observeBattleKnowledgeSpeed,knowledgeSpeedConfig,evidenceRecognitionRating} from '../src/ai/doubles-speed-cognition.mjs';
test('knowledge progression: ignore, base stats, simple evidence, full history at 16',()=>{
 const x=fixture();x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler','|turn|2');
 const view=x.view(),before=JSON.stringify(view),r=observeBattleKnowledgeSpeed({dex,view,sets:x.sets,ratings:[1,2,3,4,5,8,11,13,15,16,20]}).results;
 assert.equal(JSON.stringify(view),before);
 for(const k of [1,2]){assert.equal(r[k].board,null);assert.equal(r[k].comparisons[0].firstProbability,.5);}
 for(const k of [3,4]){assert.equal(r[k].board,null);assert.equal(r[k].comparisons[0].firstProbability,.25);assert.equal(r[k].comparisons[0].deterministic,false);}
 assert.equal(r[4].recognized.length,0);assert.equal(r[5].recognized.length,1);assert.equal(r[5].board.opponent[0].base.candidates.length,6);
 assert.deepEqual(r[16].board.opponent,x.run().board.opponent);assert.deepEqual(r[20].board.opponent,x.run().board.opponent);
 for(let k=5;k<=20;k++){const w=Object.values(knowledgeSpeedConfig(k).weights);assert.ok(w.every(x=>x>=0));assert.ok(Math.abs(w.reduce((a,b)=>a+b,0)-1)<1e-12);}
 assert.equal(knowledgeSpeedConfig(16).evidenceTier,16);assert.equal(knowledgeSpeedConfig(20).weights.build,1);
});
test('complex post-dispatch deduction is unavailable until 16; stable Trick Room begins at 8',()=>{
 const x=fixture();x.add('|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|-boost|p1a: Charizard|spe|1','|move|p1a: Charizard|Tackle|p2a: Sneasler');
 const r=observeBattleKnowledgeSpeed({dex,view:x.view(),sets:x.sets,ratings:[5,8,15,16,20]}).results;
 assert.equal(r[15].recognized.length,0);assert.equal(r[15].board.opponent[0].base.candidates.length,33);assert.equal(r[16].recognized.length,1);assert.equal(r[16].board.opponent[0].base.candidates.length,6);
 const y=fixture();y.add('|-fieldstart|move: Trick Room','|turn|1','|move|p2a: Sneasler|Tackle|p1a: Charizard','|move|p1a: Charizard|Tackle|p2a: Sneasler');
 const z=observeBattleKnowledgeSpeed({dex,view:y.view(),sets:y.sets,ratings:[5,8,16]}).results;
 assert.equal(z[5].recognized.length,0);assert.equal(z[8].recognized.length,1);assert.equal(z[8].board.opponent[0].base.candidates.at(-1).speed,167);
 assert.equal(evidenceRecognitionRating({kind:'opening-intimidate'}),11);assert.equal(evidenceRecognitionRating({kind:'residual-order'}),13);assert.equal(evidenceRecognitionRating({kind:'future-validated'}),16);
});
test('unrecognized edges cannot propagate through recognized historical constraints',()=>{
 const first={...rel('A','B',ds(),ds(),false,1),kind:'move-order',earlierSpecies:'A',earlierRegistered:'A',laterSpecies:'B',laterRegistered:'B'};
 const second={...rel('B','C',ds(),exact(3),false,2),kind:'residual-order'};
 const low=solveSpeedConstraints([first,second].filter(r=>evidenceRecognitionRating(r)<=5));
 const high=solveSpeedConstraints([first,second].filter(r=>evidenceRecognitionRating(r)<=16));
 assert.equal(low.domains.get('A').length,3);assert.deepEqual(high.domains.get('A').map(c=>c.sp),[3]);assert.equal(low.domains.has('C'),false);
});
