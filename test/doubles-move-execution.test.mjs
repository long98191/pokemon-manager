import test from 'node:test';
import assert from 'node:assert/strict';
import {moveExecution,chargeEffect,observedChargePreparations,preliminaryAttack,immediateFraction} from '../src/ai/doubles-move-execution.mjs';
import {simulateSequence} from '../src/ai/doubles-alpha62-sequence.mjs';
import {selectRefinedBeam} from '../src/ai/doubles-alpha62-agent.mjs';
const mon=(species,item='',extra={})=>({species,name:species,hp:100,types:['Normal'],item,boosts:{},volatiles:{},...extra});
const attack=(move='electroshot',slot=0)=>({kind:'attack',move,side:0,slot,charge:move==='electroshot'||move==='solarbeam',priority:0,targets:[{side:1,slot:0}]});
test('current-turn execution: rain, sun, herb, preparation and no double boost',()=>{
 const p=mon('Archaludon'),herb=mon('Archaludon','powerherb');
 assert.equal(moveExecution({move:'electroshot',pokemon:p}).immediate,false);
 assert.equal(moveExecution({move:'electroshot',pokemon:p,weather:'RainDance'}).immediate,true);
 assert.equal(moveExecution({move:'electroshot',pokemon:herb,weather:'RainDance'}).consumeHerb,false);
 assert.equal(moveExecution({move:'electroshot',pokemon:herb}).consumeHerb,true);
 assert.equal(moveExecution({move:'electroshot',pokemon:herb,prepared:true}).consumeHerb,false);
 assert.equal(moveExecution({move:'electroshot',pokemon:p,prepared:true}).boosts,null);
 assert.equal(moveExecution({move:'solarbeam',pokemon:p,weather:'SunnyDay'}).immediate,true);
 assert.equal(moveExecution({move:'solarbeam',pokemon:p,weather:'RainDance'}).immediate,false);
 assert.equal(chargeEffect(p,moveExecution({move:'electroshot',pokemon:p}),.2).pokemon.boosts.spa,1);
 assert.equal(immediateFraction({move:'electroshot',pokemon:p,possibleWeather:['RainDance']}),.5);
});
test('public preparation log resets on switch and continuation',()=>{
 const view={perspective:'p1',log:['|move|p1a: Archaludon|Electro Shot|p2a: Foe','|-prepare|p1a: Archaludon|Electro Shot|p2a: Foe']};
 assert.equal(observedChargePreparations(view).get('0:0'),'electroshot');
 view.log.push('|move|p1a: Archaludon|Electro Shot|p2a: Foe');assert.equal(observedChargePreparations(view).has('0:0'),false);
 view.log.push('|-prepare|p1a: Archaludon|Electro Shot','|switch|p1a: Other|Other|100/100');assert.equal(observedChargePreparations(view).has('0:0'),false);
});
function seq({weather,herb=false,prepared=false,partnerSpeed=200,rainPartner=false,executionRefined=true,ability='',boosts={}}={}){
 const p=mon('Archaludon',herb?'powerherb':'',{ability,boosts}),partner=mon('Pelipper'),foe=mon('Foe'),e={...attack(),chargePrepared:prepared},events=rainPartner?[e,{side:0,slot:1,kind:'weather',weather:'RainDance',priority:0}]:[e],seen=[];
 const out=simulateSequence({board:[[p,partner],[foe,null]],events,speed:q=>q?.species==='Pelipper'?partnerSpeed:100,damage:(q)=>{seen.push({boost:q.boosts.spa||0,item:q.item});return {rolls:[.5],accuracy:1,damage:.5};},config:{precision:1,t:{setupValue:.2}},field:{weather,conditions:{}},executionRefined});
 return {...out,seen};
}
test('sequential charge execution uses weather at dispatch, preserves old baseline',()=>{
 assert.equal(seq().features.damage,0);assert.equal(seq().remaining[0].p.boosts.spa,1);
 assert.equal(seq({weather:'RainDance'}).features.damage,.5);assert.equal(seq({weather:'RainDance',executionRefined:false}).features.damage,0);
 assert.equal(seq({rainPartner:true,partnerSpeed:200}).features.damage,.5);
 assert.equal(seq({rainPartner:true,partnerSpeed:50}).features.damage,0);
 assert.equal(seq({herb:true}).seen[0].item,'');assert.equal(seq({herb:true,weather:'RainDance'}).seen[0].item,'powerherb');
 assert.equal(seq({prepared:true,boosts:{spa:1}}).seen[0].boost,1);
 assert.equal(seq({weather:'RainDance'}).seen[0].boost,1);
});
test('preliminary charge ranking removes unavailable damage, KO and friendly fire',()=>{
 const x={score:.9,targets:[{i:0,damage:.7,ko:.5}],allyDamage:0,utility:0};
 const y=preliminaryAttack({individual:x,foes:[mon('Foe')],fraction:0,setup:.1});
 assert.ok(Math.abs(y.score-.1)<1e-12);assert.equal(y.targets[0].damage,0);assert.equal(y.targets[0].ko,0);assert.equal(x.targets[0].damage,.7);
});
test('Floette tactical regression: distinct partner move before Mega duplicates',()=>{
 const m=(move,targetLoc=1,megaMon)=>({kind:'attack',move,part:{targetLoc},megaMon}),p=megaMon=>({kind:'protect',move:'protect',megaMon}),rows=Array.from({length:40},(_,i)=>({a:{id:'attack'+i},events:[m('dazzlinggleam'),m('flashcannon')],cheap:100-i}));
 rows.push({a:{id:'mega-electro'},events:[p({species:'Floette-Mega'}),m('electroshot')],cheap:.9655},{a:{id:'normal-electro'},events:[p(),m('electroshot')],cheap:.9255},{a:{id:'mega-draco'},events:[p({species:'Floette-Mega'}),m('dracometeor')],cheap:.8796},{a:{id:'normal-draco'},events:[p(),m('dracometeor')],cheap:.8396});
 const out=selectRefinedBeam(rows,23);assert.equal(out.length,23);assert.ok(out.some(x=>x.a.id==='mega-draco'));assert.ok(out.some(x=>x.a.id==='mega-electro'));assert.ok(out.findIndex(x=>x.a.id==='mega-draco')<out.findIndex(x=>x.a.id==='normal-electro')||!out.some(x=>x.a.id==='normal-electro'));
});
test('beam preserves both protect orientations, immediate Earth Power and offensive top action',()=>{
 const p={kind:'protect',move:'protect'},a={kind:'attack',move:'earthpower',part:{targetLoc:1}},rows=Array.from({length:40},(_,i)=>({a:{id:'attack'+i},events:[a,a],cheap:100-i}));
 rows.push({a:{id:'floette-protect'},events:[p,a],cheap:-1},{a:{id:'partner-protect'},events:[a,p],cheap:-2});
 const b=selectRefinedBeam(rows,23);assert.ok(b.some(x=>x.a.id==='floette-protect'));assert.ok(b.some(x=>x.a.id==='partner-protect'));assert.ok(b.some(x=>x.a.id==='attack0'));assert.equal(new Set(b.map(x=>x.a.id)).size,23);
});
