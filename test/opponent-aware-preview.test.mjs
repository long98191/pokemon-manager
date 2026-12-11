import test from 'node:test';
import assert from 'node:assert/strict';
import {rankOwnTeam,chooseOwnPreview,describeTeam} from '../src/ai/own-team-preview.mjs';
import {publicSheet} from '../src/ai/doubles-knowledge.mjs';
import {publicPreviewRoster,inferOpponentSets,inferPreviewSpread} from '../src/ai/opponent-team-profile.mjs';
import {fastPair,buildFastMatchupMatrix,opponentMarginals,prepareLeadMatchups,fastConfigurationMatchup} from '../src/ai/preview-matchup-fast.mjs';
import {rankOpponentAwarePreview,chooseOpponentAwarePreview,opponentInfluence,ownPreviewOptions,blendPreviewRows,clearOpponentPreviewCaches,resolveMatchupWeights} from '../src/ai/opponent-aware-preview.mjs';
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const types=['Fire','Water','Grass','Electric','Ground','Flying','Normal','Ghost'];
const table={Fire:{Water:1,Fire:2,Grass:2,Ground:1},Water:{Electric:1,Grass:1,Fire:2,Water:2},Grass:{Fire:1,Flying:1,Water:2,Ground:2,Grass:2},Electric:{Ground:1,Electric:2},Ground:{Water:1,Grass:1,Electric:3},Flying:{Ground:3,Electric:1},Ghost:{Normal:3,Ghost:1},Normal:{Ghost:3}};
const moves={flame:{type:'Fire',basePower:90,category:'Special'},water:{type:'Water',basePower:90,category:'Special'},leaf:{type:'Grass',basePower:90,category:'Special'},bolt:{type:'Electric',basePower:90,category:'Special'},quake:{type:'Ground',basePower:100,category:'Physical',target:'allAdjacent'},wing:{type:'Flying',basePower:90,category:'Physical'},tackle:{type:'Normal',basePower:90,category:'Physical'},weakwater:{type:'Water',basePower:20,category:'Special'},fakeout:{type:'Normal',basePower:40,category:'Physical',priority:3},protect:{category:'Status'},trickroom:{category:'Status'},tailwind:{category:'Status'}};
const species=x=>{const k=id(x),i=Number(k.slice(-1)),j=Number.isFinite(i)?i:0,t=types[j%types.length];return {id:k,name:k,types:[t],baseStats:{hp:90,atk:100,def:90,spa:100,spd:90,spe:70+j*12},abilities:{0:'Pressure'},exists:true};};
const dex={species:{get:species,getMovePool:()=>new Set(['tackle','protect','fakeout','tailwind','water','leaf'])},items:{get:()=>({})},moves:{get:x=>({id:id(x),type:'Normal',basePower:0,category:'Status',accuracy:100,exists:!!moves[id(x)],...moves[id(x)]})},types:{get:x=>({damageTaken:table[x]||{}})},natures:{get:()=>({})}};
const make=(prefix,ms=['flame','water','leaf','bolt','quake','wing'])=>ms.map((m,i)=>({species:prefix+i,ability:'Pressure',item:'',moves:[m,'protect'],evs:{hp:2,spa:32,spe:32},nature:'Serious'}));
const own=make('own'),enemy=make('enemy'),view=(sets,mode='open')=>({sheetMode:mode,opponent:{pokemon:sets.map((s,i)=>({species:s.species,sheet:publicSheet(sets,mode)[i]}))}});
const profile=t=>({battling:{teamSelection:20},personality:{predictionTendency:t}});
const rank=(t,extra={})=>rankOpponentAwarePreview({sets:own,view:view(enemy),dex,profile:profile(t),...extra});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12);
const byId=q=>Object.fromEntries(q.rows.map(r=>[r.actionId,r.probability]));
test('Prediction Tendency calibrated anchors',()=>{close(opponentInfluence(1),.05);close(opponentInfluence(10),2/9);close(opponentInfluence(20),.4);for(let i=2;i<=20;i++)assert.ok(opponentInfluence(i)>opponentInfluence(i-1));});
test('public whitelist excludes hidden fields and preserves full-sheet stats only',()=>{const open=view(enemy),changed={...open,opponent:{pokemon:open.opponent.pokemon.map(p=>({...p,stats:{spe:999},item:'secret',ability:'secret',selected:true,sheet:{...p.sheet,sp:{spe:32}}}))}};assert.deepEqual(publicPreviewRoster(open),publicPreviewRoster(changed));const full=inferOpponentSets(publicPreviewRoster(view(enemy,'full')),dex);assert.equal(full.sources[0].spread,'full');assert.equal(full.sets[0].evs.spe,32);const inf=inferOpponentSets(publicPreviewRoster(open),dex);assert.ok(inf.sources.every(s=>s.spread==='moveset hypothesis'));});
test('closed-sheet inference uses only legal pool, no invented item and at most four moves',()=>{const p=inferOpponentSets(publicPreviewRoster(view(enemy,'closed')),dex);assert.ok(p&&p.sets.every(s=>!s.item&&s.moves.length<=4&&s.moves.every(m=>dex.species.getMovePool().has(m))));});
test('unavailable closed move pool falls back instead of fabricating moves',()=>{const d={...dex,species:{get:species}},q=rank(10,{dex:d,view:view(enemy,'closed')});assert.equal(q.mode,'own-only');assert.equal(q.fallback,'unavailable opponent inference');});
test('disabled and incomplete public roster exactly reproduce own-team distribution',()=>{const base=rankOwnTeam(own,dex,ownPreviewOptions(profile(10)));for(const q of [rank(10,{opponentWeight:0}),rank(10,{view:{opponent:{pokemon:[]}}})])assert.deepEqual(byId(q),byId(base));});
test('opponent prediction independent of our sets and attributes and roster order',()=>{const a=rank(1),b=rank(20,{sets:make('other'),view:{...view(enemy),opponent:{pokemon:[...view(enemy).opponent.pokemon].reverse()}}});assert.deepEqual(a.opponent,b.opponent);const c=rank(1,{view:{...view(enemy),opponent:{pokemon:[...view(enemy).opponent.pokemon].reverse()}}});assert.deepEqual(byId(a),byId(c));});
test('known public moves change matchup and all configurations remain finite and normalized',()=>{const a=rank(10),b=rank(10,{view:view(make('enemy',['bolt','bolt','bolt','bolt','bolt','bolt']))});assert.equal(a.rows.length,90);assert.equal(new Set(a.rows.map(r=>r.actionId)).size,90);close(a.rows.reduce((n,r)=>n+r.probability,0),1);assert.ok(a.rows.every(r=>Number.isFinite(r.finalScore)&&Object.values(r.matchupComponents).every(v=>v>=0&&v<=1)));assert.notDeepEqual(byId(a),byId(b));});
test('Prediction Tendency increases expected matchup without changing own score or selected opening',()=>{const a=rank(1),b=rank(20),base=rankOwnTeam(own,dex,ownPreviewOptions(profile(10))),map=new Map(base.rows.map(r=>[r.actionId,r]));for(const r of b.rows){const x=map.get(r.actionId);close(r.ownScore,x.finalScore);assert.deepEqual(r.openingPlan.actions,x.openingPlan.actions);close(r.finalScore,.6*r.ownScore+.4*r.matchupScore);}const expected=q=>q.rows.reduce((n,r)=>n+r.probability*r.matchupScore,0);assert.ok(expected(b)>expected(a));});
test('type, STAB, move strength and immunity meaningful without damage rolls',()=>{const [fire,water,ground,levitate,weak]=describeTeam([{...own[0],moves:['flame']},{...own[1],moves:['water']},{...own[4],moves:['quake']},{...own[1],ability:'Levitate'},{...own[1],moves:['weakwater']}],dex);assert.ok(fastPair(water,fire).attack>fastPair(weak,fire).attack);assert.equal(fastPair(ground,levitate).attack,0);assert.equal(fastPair(ground,levitate).safety,1);assert.equal(fastPair({...fire,moves:[]},water).attack,0);assert.equal(buildFastMatchupMatrix([fire],[water]).damageCalls,0);});
test('opponent marginal mass and weighted matchup components',()=>{const q=rank(10),m=q.opponent.marginals;close(m.bring.reduce((a,b)=>a+b,0),4);close(m.lead.reduce((a,b)=>a+b,0),2);close(m.reserve.reduce((a,b)=>a+b,0),2);close(m.leadPairs.reduce((a,b)=>a+b.probability,0),1);assert.equal(m.leadPairs.length,15);assert.equal(q.work.pairings,72);for(const r of q.rows)close(r.matchupScore,Object.entries(q.matchupWeights).reduce((n,[k,w])=>n+w*r.matchupComponents[k],0));});
test('cached and uncached selection consume one RNG call; legal action filtering',()=>{const q=rank(10),actions=q.rows.map(x=>({id:x.actionId,slots:x.slots})),input={sets:own,view:view(enemy),dex,profile:profile(10),actions,diagnostics:true};let calls=0;const r=()=>{calls++;return .5;};const a=chooseOpponentAwarePreview({...input,r}),b=chooseOpponentAwarePreview({...input,r});assert.equal(a.actionId,b.actionId);assert.equal(b.cacheHit,true);assert.equal(calls,2);const one=q.rows[0],swapped=[one.slots[1],one.slots[0],one.slots[2],one.slots[3]],alternate={id:'team '+swapped.map(i=>i+1).join(''),slots:swapped};assert.equal(chooseOpponentAwarePreview({...input,r,actions:[alternate]}).actionId,alternate.id);});
test('fallback chooser uses exact own-only sampler',()=>{const q=rank(10),actions=q.rows.map(x=>({id:x.actionId})),args={sets:own,dex,profile:profile(10),actions,r:()=>.4,diagnostics:true};const a=chooseOwnPreview(args),b=chooseOpponentAwarePreview({...args,view:{opponent:{pokemon:[]}}});assert.equal(a.actionId,b.actionId);assert.equal(b.mode,'own-only');});
test('room preference improves slow lead speed utility without opening search',()=>{const mons=describeTeam(own,dex),foes=describeTeam(enemy,dex),m=buildFastMatchupMatrix(mons,foes),marg=opponentMarginals([{slots:[4,5,0,1],probability:1}]),lead=prepareLeadMatchups(mons,foes,m,marg),row={slots:[0,1,2,3],speedStates:[{probability:1,room:false,tailwind:false}]},normal=fastConfigurationMatchup(row,mons,foes,m,marg,lead),room=fastConfigurationMatchup({...row,speedStates:[{probability:1,room:true,tailwind:false}]},mons,foes,m,marg,lead);assert.ok(room.components.speed>normal.components.speed);});

test('uncached and cached own fallback remain invariant to hidden open-sheet data',()=>{const v=view(enemy),a=rank(10,{view:v}),b=rank(10,{view:{...v,opponent:{pokemon:v.opponent.pokemon.map(x=>({...x,stats:{hp:999,spe:999},selected:true,sheet:{...x.sheet,sp:{hp:32}}}))}}});assert.deepEqual(byId(a),byId(b));assert.deepEqual(a.opponent,b.opponent);});

test('constant matchup preserves baseline probabilities exactly at every tendency and skill',()=>{
 for(const selection of [1,10,20]){
  const baseline=rankOwnTeam(own,dex,{selection});
  for(let tendency=1;tendency<=20;tendency++){
   const lambda=opponentInfluence(tendency),q=blendPreviewRows(baseline.rows.map(r=>({...r,ownScore:r.finalScore,ownProbability:r.probability,matchupScore:.37})),lambda,baseline.temperature);
   assert.deepEqual(byId(q),byId(baseline));close(q.temperature,(1-lambda)*baseline.temperature);
  }
 }
});
test('corrected distribution is exact exponential tilt, not own-score flattening',()=>{
 const q=rank(20),base=rankOwnTeam(own,dex,{selection:20}),map=new Map(base.rows.map(r=>[r.actionId,r.probability]));
 close(q.baseTemperature,base.temperature);close(q.temperature,.6*base.temperature);
 const weights=q.rows.map(r=>map.get(r.actionId)*Math.exp((.4/.6)*r.matchupScore/base.temperature)),z=weights.reduce((a,b)=>a+b,0);
 q.rows.forEach((r,i)=>close(r.probability,weights[i]/z));
 let last=-Infinity;for(let t=1;t<=20;t++){const q=rank(t),m=q.rows.reduce((a,r)=>a+r.probability*r.matchupScore,0);assert.ok(m>=last-1e-12);last=m;}
});
test('moveset category overrides incompatible species base stats and Fake Out',()=>{
 const d={...dex,species:{...dex.species,get:x=>({...species(x),baseStats:{hp:90,atk:50,spa:150,def:90,spd:90,spe:100}})}};
 const physical=inferPreviewSpread(d,{species:'own0',moves:['quake','wing','protect']});
 assert.equal(physical.sp.atk,32);assert.equal(physical.nature,'Jolly');
 const special=inferPreviewSpread(d,{species:'own0',moves:['flame','water','fakeout','protect']});
 assert.equal(special.sp.spa,32);assert.equal(special.nature,'Timid');
});
test('effective Mega form drives speed and fallback category, public moves drive investment',()=>{
 const d={...dex,items:{get:()=>({megaStone:'mega0'})},species:{...dex.species,get:x=>({...species(x),name:x,baseSpecies:x==='mega0'?'own0':undefined,baseStats:{hp:90,atk:160,spa:60,def:90,spd:90,spe:x==='mega0'?110:60}})}};
 const q=inferPreviewSpread(d,{species:'own0',item:'stone',moves:['water','flame','protect']});
 assert.equal(q.effectiveSpecies,'mega0');assert.equal(q.sp.spa,32);assert.equal(q.sp.spe,32);assert.equal(q.nature,'Timid');
});
test('support and mixed inference do not invent offense investment or lower a used attacking stat',()=>{
 const support=inferPreviewSpread(dex,{species:'own0',moves:['fakeout','tailwind','trickroom','protect']});
 assert.equal(support.role,'bulky support');assert.equal(support.sp.hp,32);assert.ok(['Relaxed','Sassy'].includes(support.nature));
 const mixed=inferPreviewSpread(dex,{species:'own2',moves:['flame','wing','protect']});
 assert.equal(mixed.offense,'mixed');assert.equal(mixed.sp.atk,16);assert.equal(mixed.sp.spa,16);
 const full=inferPreviewSpread(dex,{species:'own2',moves:['flame'],sp:{atk:32,hp:32},nature:'Adamant'});
 assert.deepEqual(full.sp,{atk:32,hp:32});assert.equal(full.nature,'Adamant');
});
test('prediction skill override separates prediction and final cache keys; explicit reset preserves result',()=>{
 const a=rank(10,{opponentSelection:10}),b=rank(10,{opponentSelection:20});assert.equal(a.opponent.selection,10);assert.equal(b.opponent.selection,20);assert.notDeepEqual(a.opponent.rows,b.opponent.rows);
 const actions=a.rows.map(r=>({id:r.actionId,slots:r.slots})),input={sets:own,view:view(enemy),dex,profile:profile(10),actions,r:()=>.5,diagnostics:true};
 clearOpponentPreviewCaches(dex);const x=chooseOpponentAwarePreview({...input,opponentSelection:10}),y=chooseOpponentAwarePreview({...input,opponentSelection:20}),z=chooseOpponentAwarePreview({...input,opponentSelection:20});
 assert.equal(x.cacheHit,false);assert.equal(y.cacheHit,false);assert.equal(z.cacheHit,true);assert.equal(y.actionId,z.actionId);assert.equal(y.opponent.selection,20);
 clearOpponentPreviewCaches(dex);assert.deepEqual(byId(rank(10,{opponentSelection:10})),byId(a));
});

test('benchmark weight override changes only matchup blend and separates chooser caches',()=>{
 const custom={lead:.45,offense:.35,defense:.20,speed:0},current={lead:.40,offense:.25,defense:.25,speed:.10},a=rank(10),b=rank(10,{matchupWeights:custom});
 assert.deepEqual(byId(a),byId(rank(10,{matchupWeights:current})));
 assert.deepEqual(a.opponent,b.opponent);assert.deepEqual(a.matrix,b.matrix);
 const rows=new Map(a.rows.map(r=>[r.actionId,r]));
 for(const r of b.rows){const old=rows.get(r.actionId);assert.equal(r.ownScore,old.ownScore);assert.deepEqual(r.openingPlan,old.openingPlan);assert.deepEqual(r.matchupComponents,old.matchupComponents);close(r.matchupScore,Object.entries(custom).reduce((n,[k,w])=>n+w*r.matchupComponents[k],0));}
 assert.notDeepEqual(byId(a),byId(b));close(b.rows.reduce((n,r)=>n+r.probability,0),1);
 const input={sets:own,view:view(enemy),dex,profile:profile(10),actions:a.rows.map(r=>({id:r.actionId,slots:r.slots})),r:()=>.5,diagnostics:true};
 clearOpponentPreviewCaches(dex);const x=chooseOpponentAwarePreview(input),y=chooseOpponentAwarePreview({...input,matchupWeights:custom}),z=chooseOpponentAwarePreview({...input,matchupWeights:custom}),w=chooseOpponentAwarePreview(input);
 assert.equal(x.cacheHit,false);assert.equal(y.cacheHit,false);assert.equal(z.cacheHit,true);assert.equal(w.cacheHit,true);assert.equal(x.actionId,w.actionId);assert.equal(y.actionId,z.actionId);assert.deepEqual(y.matchupWeights,custom);
 for(const bad of [{lead:1},{lead:.4,offense:.25,defense:.25,speed:.2},{lead:.4,offense:.25,defense:.45,speed:-.1}])assert.throws(()=>resolveMatchupWeights(bad));
});

test('public Nature changes the inferred nature without exposing hidden SP',()=>{const input=enemy.map(s=>({...s,nature:'Brave'})),roster=publicPreviewRoster(view(input));assert.ok(roster.every(p=>p.nature==='Brave'&&p.sp===undefined));assert.ok(inferOpponentSets(roster,dex).sets.every(s=>s.nature==='Brave'));assert.ok(publicPreviewRoster(view(input,'closed')).every(p=>p.nature===undefined));});
