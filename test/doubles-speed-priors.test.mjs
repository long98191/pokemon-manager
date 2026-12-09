import test from 'node:test';
import assert from 'node:assert/strict';
import {auditReplicaTeams,buildPriorDatabase,createSpeedPriorModel,excludeEvaluationTeams,groupedFolds,publicBuild,publicBuildKey,reweightSpeedBoard,PRIOR_LAYERS} from '../src/ai/doubles-speed-priors.mjs';
import {aggregateSpeed,compareSpeedDistributions,rebaseSpeedDistribution} from '../src/ai/doubles-speed.mjs';
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const mk=(name,spe,extra={})=>({id:id(name),name,exists:true,baseStats:{hp:80,atk:100,def:80,spa:80,spd:80,spe},...extra});
const species=[mk('Sneasler',120),mk('Charizard',100),mk('Charizard-Mega-Y',100,{isMega:true,battleOnly:'Charizard'}),mk('Incineroar',60),mk('Garchomp',102),mk('Farigiraf',60),mk('Rotom-Wash',86),mk('Aegislash',60),mk('Aegislash-Blade',60,{battleOnly:'Aegislash'}),mk('Ninetales-Alola',109),mk('Torkoal',20)];
const dex={species:{get:s=>species.find(x=>x.id===id(s))||{exists:false},all:()=>species},natures:{get:s=>({exists:true,...(['jolly','timid'].includes(id(s))?{plus:'spe'}:['brave','quiet','relaxed'].includes(id(s))?{minus:'spe'}:{})})},items:{get:s=>({exists:true,...(id(s)==='charizarditey'?{megaStone:{Charizard:'Charizard-Mega-Y'}}:{})})},abilities:{get:()=>({exists:true})},moves:{get:s=>({exists:true,category:id(s)==='protect'||id(s)==='trickroom'?'Status':'Physical',basePower:80,priority:0})}};
const set=(species,spe=32,nature='Adamant',item='Focus Sash',ability='Unburden',moves=['Dire Claw','Close Combat','Fake Out','Protect'])=>({species,nature,item,ability,moves,evs:{hp:0,atk:32,def:0,spa:0,spd:0,spe}});
const view=(sets,mode='open')=>({sheetMode:mode,opponent:{pokemon:sets.map(s=>({species:s.species,registeredSpecies:s.species,sheet:{...s}}))}});
const sn=set('Sneasler'),inc=set('Incineroar',4,'Careful','Sitrus Berry','Intimidate'),ch=set('Charizard',25,'Modest','Charizardite Y','Blaze'),ga=set('Garchomp',32,'Jolly'),fa=set('Farigiraf',0,'Quiet','Sitrus Berry','Armor Tail',['Trick Room','Protect','Hyper Voice','Helping Hand']),ro=set('Rotom-Wash',8,'Modest','Leftovers','Levitate');
const sample=[{title:'A',sets:[sn,inc,ch,ga,fa,ro]},{title:'B',sets:[{...sn,evs:{...sn.evs,spe:31}},inc,ch,ga,fa,ro]},{title:'C',sets:[set('Sneasler',32,'Jolly','White Herb'),set('Incineroar',3),set('Garchomp',20,'Adamant'),set('Farigiraf',0,'Quiet'),set('Rotom-Wash',24,'Timid'),set('Aegislash',0,'Brave')]}];
const model=(teams=sample,config={})=>createSpeedPriorModel({dex,database:buildPriorDatabase({dex,teams,config})});
const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-9);
test('all generated priors normalize, retain all 33 investments and alias dynamic forms',()=>{const db=model().database;assert.equal(db.profiles.sneasler.count,3);assert.equal(db.profiles.torkoal.source,'rule-fallback');assert.deepEqual(db.aliases.aegislashblade,['aegislash']);assert.deepEqual(db.aliases.charizardmegay,['charizard']);for(const p of Object.values(db.profiles))for(const d of [p.prior,...Object.values(p.nature).map(n=>n.prior)]){assert.equal(d.length,33);approx(d.reduce((n,x)=>n+x,0),1);assert.ok(d.every(x=>x>=.1/33-1e-12));}});
test('identical individual builds count as one effective sample across teams',()=>{const p=model().database.profiles.incineroar;assert.equal(p.count,3);approx(p.effectiveCount,2);});
test('static species layer does not depend on Nature or item; build layer does',()=>{const m=model(),a=m.getTeam(view([ga])).garchomp,b=m.getTeam(view([set('Garchomp',20,'Adamant','Choice Scarf')])).garchomp;assert.deepEqual(a.distributions.species,b.distributions.species);assert.ok(JSON.stringify(a.distributions.build)!==JSON.stringify(b.distributions.build));});
test('unobserved slow Trick Room build still has a positive prior with slow preference',()=>{const p=model().getTeam(view([set('Torkoal',0,'Quiet','Charcoal','Drought',['Protect','Eruption','Heat Wave','Trick Room'])])).torkoal;assert.equal(p.count,0);assert.ok(p.distributions.build[0]>p.distributions.build[32]);assert.ok(p.distributions.build.every(x=>x>0));});
test('same public team different hidden spreads, order, items lost and stats give same cache object',()=>{const m=model(),v=view([sn,inc]),a=m.getTeam(v);v.opponent.pokemon.reverse();v.opponent.pokemon[1].sheet.evs={spe:0};v.opponent.pokemon[1].sheet.sp={spe:0};v.opponent.pokemon[1].stats={spe:999};v.opponent.pokemon[1].revealedItem='';v.opponent.pokemon[1].itemRemoved=true;assert.equal(m.getTeam(v),a);assert.equal(m.metrics.hits,1);assert.ok(Object.isFrozen(a.sneasler.distributions.build));});
test('closed mode ignores hidden sheet entirely; full mode bypasses priors',()=>{const m=model(),a=m.getTeam(view([sn],'closed')),b=m.getTeam(view([set('Sneasler',0,'Brave','Iron Ball','Pressure')],'closed'));assert.equal(a,b);assert.deepEqual(m.getTeam(view([sn],'full')),{});assert.equal(a.sneasler.public.nature,'');});
test('team strategy changes cache identity and rule features',()=>{const m=model(),a=m.getTeam(view([sn,fa])),b=m.getTeam(view([sn,ro]));assert.ok(a!==b);assert.equal(a.sneasler.features.trick,1);assert.equal(b.sneasler.features.trick,0);});
test('bounded cache evicts and model instances do not share predictions',()=>{const m=model(sample,{cacheLimit:1}),a=m.getTeam(view([sn]));m.getTeam(view([inc]));assert.equal(m.metrics.evictions,1);assert.ok(m.getTeam(view([sn]))!==a);assert.ok(model([]).getTeam(view([sn])).sneasler.count===0);});
test('grouped folds keep near-clone rosters together and strict split excludes overlapping public keys',()=>{const folds=groupedFolds(sample,2);assert.ok(folds.some(f=>f.includes(0)&&f.includes(1)));const s=excludeEvaluationTeams(sample.slice(1),[sample[0]]);assert.equal(s.excludedTeams,1);assert.ok(s.teams.flatMap(t=>t.sets).every(x=>!sample[0].sets.some(y=>publicBuildKey(x)===publicBuildKey(y))));});
test('audit quarantines malformed teams without altering original SP',()=>{const bad={title:'bad',sets:sample[0].sets.map((s,i)=>i? s:{...s,evs:{...s.evs,spe:33}})},a=auditReplicaTeams({dex,teams:[sample[0],bad]});assert.equal(a.accepted.length,1);assert.equal(a.rejected.length,1);assert.equal(bad.sets[0].evs.spe,33);});
const dist=sp=>({unresolved:[],candidates:sp.map(s=>({sp:s,nature:100,speed:140+s,probability:1/sp.length}))});
const board=sp=>{const b=dist(sp),e={...b,values:aggregateSpeed(b.candidates)},a={slot:0,base:{unresolved:[],candidates:[{speed:167,probability:1}]},effective:{unresolved:[],candidates:[{speed:167,probability:1}]}},p={slot:0,species:'Sneasler',registeredSpecies:'Sneasler',base:b,effective:e};return {own:[a],opponent:[p],trickRoom:false,comparisons:[{ownSlot:0,opponentSlot:0,...compareSpeedDistributions(a.effective,e)}]};};
test('history mask retains prior ratios, never creates a candidate or mutates baseline',()=>{const m=model(),team=m.getTeam(view([sn])),before=board([27,28,29,30,31,32]),str=JSON.stringify(before),after=reweightSpeedBoard(before,team);assert.equal(JSON.stringify(before),str);assert.deepEqual(after.opponent[0].base.candidates.map(c=>c.sp),[27,28,29,30,31,32]);const d=after.opponent[0].base.candidates,p=team.sneasler.distributions.build;approx(d[0].probability/d[5].probability,p[27]/p[32]);approx(d.reduce((n,c)=>n+c.probability,0),1);assert.equal(after.comparisons[0].deterministic,false);});
test('form rebase preserves weights and exact same support',()=>{const b=board([0,32]),team=model().getTeam(view([sn])),a=reweightSpeedBoard(b,team).opponent[0].base,d=rebaseSpeedDistribution(dex,a,'Charizard-Mega-Y');assert.deepEqual(d.candidates.map(c=>c.probability),a.candidates.map(c=>c.probability));assert.deepEqual(d.candidates.map(c=>c.speed),[120,152]);});
test('ambiguous identity remains untouched',()=>{const b=board([0,32]);b.opponent[0].base.unresolved=['illusion'];assert.equal(reweightSpeedBoard(b,model().getTeam(view([sn]))).opponent[0],b.opponent[0]);});

// Directly named Mega forms in archived Pokepastes share the base species prior.
test('Mega-form records join their registered species without inventing a base ability',()=>{
 const base={...mk('Charizard',100),abilities:{0:'Blaze',H:'Solar Power'}};
 const mega=mk('Charizard-Mega-Y',100,{isMega:true,battleOnly:'Charizard',abilities:{0:'Drought'}});
 const realDex={...dex,species:{...dex.species,get:s=>id(s)===base.id?base:id(s)===mega.id?mega:dex.species.get(s),all:()=>[...species.filter(s=>![base.id,mega.id].includes(s.id)),base,mega]}};
 const pasted={...ch,species:'Charizard-Mega-Y',ability:'Drought'};
 assert.equal(publicBuild(pasted,realDex).species,'charizard');assert.equal(publicBuild(pasted,realDex).ability,'');
 assert.equal(publicBuild({...pasted,ability:'Blaze'},realDex).ability,'blaze');
 const db=buildPriorDatabase({dex:realDex,teams:[{title:'Mega',sets:[pasted]}]});
 assert.equal(db.profiles.charizard.count,1);assert.equal(db.index.charizard[0].sp,pasted.evs.spe);
 const m=createSpeedPriorModel({dex:realDex,database:db});assert.equal(m.getTeam(view([ch])).charizard.count,1);
 assert.equal(m.getTeam(view([pasted])).charizardmegay.count,1);
 assert.equal(excludeEvaluationTeams([{title:'Mega',sets:[pasted]}],[{title:'Base',sets:[ch]}],realDex).excludedSets,1);
});

import {sampleSpeedTeams,crossSpeedBlocks} from '../scripts/speed-benchmark-schedule.mjs';
test('speed benchmark samples disjoint seeded groups and plays only cross-group matchups',()=>{
 const pool=Array.from({length:30},(_,i)=>({title:'Replica '+String(i).padStart(3,'0')}));
 const a=sampleSpeedTeams(pool,10,2027),b=sampleSpeedTeams([...pool].reverse(),10,2027);
 assert.deepEqual(a,b);assert.notDeepEqual(a,sampleSpeedTeams(pool,10,2028));
 assert.equal(a.groupA.length,10);assert.equal(a.groupB.length,10);assert.equal(new Set([...a.groupA,...a.groupB].map(t=>t.title)).size,20);
 assert.throws(()=>sampleSpeedTeams(pool,16,2027));
 const blocks=crossSpeedBlocks(10,2,2027);assert.equal(blocks.length,200);assert.equal(blocks.length*2,400);
 assert.equal(new Set(blocks.map(x=>x.seed)).size,200);assert.deepEqual(blocks,crossSpeedBlocks(10,2,2027));
 const pairs=new Map();for(const x of blocks){assert.ok(x.a>=0&&x.a<10&&x.b>=10&&x.b<20);const key=x.a+':'+x.b;pairs.set(key,(pairs.get(key)||0)+1);}
 assert.equal(pairs.size,100);assert.ok([...pairs.values()].every(n=>n===2));
});

import {auditLadderSpreads,ladderAnchor,ladderRatio,shiftLadderContext} from '../src/ai/doubles-speed-ladder.mjs';
const ladderFixture={schema:'ladder-spreads-v1',regulation:'M-A',expectedPokemon:213,extractedPokemon:1,status:'partial',pokemon:[{rank:1,name:'Sneasler',listedMassPct:82.2,speedListedMassPct:Array.from({length:33},(_,i)=>i===32?80:i===15?2.2:0),spreads:[{usagePct:80,sp:{hp:2,atk:32,def:0,spa:0,spd:0,spe:32}},{usagePct:2.2,sp:{hp:20,atk:0,def:31,spa:0,spd:0,spe:15}}]}]};
test('ladder preserves missing mass; never treats top spreads as a complete histogram',()=>{
 const l=auditLadderSpreads({dex,archive:ladderFixture}).profiles.sneasler,u=Array(33).fill(1/33),a=ladderAnchor(u,l,.5);
 approx(l.listedMass,.822);approx(l.unlistedMass,.178);approx(a[32],.4+.589/33);approx(a[0],.589/33);approx(a.reduce((s,x)=>s+x,0),1);
 assert.equal(ladderAnchor(u,l,0),u);assert.equal(ladderAnchor(u,null,.5),u);
 const ratio=ladderRatio(u,a);assert.ok(ratio.every(x=>x>=1/3&&x<=3));approx(shiftLadderContext(u,ratio).reduce((s,x)=>s+x,0),1);
});
test('ladder correction retains conditional differences, positive support, and unchanged uncovered and rule predictions',()=>{
 const ladder=auditLadderSpreads({dex,archive:ladderFixture}),withLadder=createSpeedPriorModel({dex,database:buildPriorDatabase({dex,teams:sample,ladder})}),old=model(sample);
 const v=view([sn,inc]),a=withLadder.getTeam(v),b=old.getTeam(v);
 assert.deepEqual(a.incineroar,b.incineroar);assert.deepEqual(a.sneasler.distributions.rule,b.sneasler.distributions.rule);
 assert.ok(a.sneasler.distributions.species[32]>b.sneasler.distributions.species[32]);
 for(const d of Object.values(a.sneasler.distributions)){approx(d.reduce((n,x)=>n+x,0),1);assert.ok(d.every(x=>x>=.1/33-1e-12));}
 const alternative=withLadder.getTeam(view([set('Sneasler',0,'Brave','Iron Ball')])).sneasler;
 assert.deepEqual(a.sneasler.distributions.species,alternative.distributions.species);assert.notDeepEqual(a.sneasler.distributions.build,alternative.distributions.build);
 const disabled=createSpeedPriorModel({dex,database:buildPriorDatabase({dex,teams:sample,ladder,config:{ladderWeight:0}})});
 assert.deepEqual(disabled.getTeam(v),b);
 assert.deepEqual(reweightSpeedBoard(board([15,32]),a).opponent[0].base.candidates.map(c=>c.sp),[15,32]);
});
test('ambiguous form is excluded, malformed ladder mass fails loudly',()=>{
 const x=structuredClone(ladderFixture);x.pokemon[0].name='Floette';const a=auditLadderSpreads({dex,archive:x});assert.equal(a.metadata.usablePokemon,0);assert.equal(a.metadata.excluded[0].reason,'ambiguous-form');
 x.pokemon[0].listedMassPct=100;assert.throws(()=>auditLadderSpreads({dex,archive:x}),/Invalid ladder mass/);
});

import {readFileSync} from 'node:fs';
test('complete archive has exactly 213 ranked entries, 11 pages, and 2130 original spread rows',()=>{const a=JSON.parse(readFileSync(new URL('../data/competitive/reg-ma/ladder-season1-spreads.json',import.meta.url)));assert.equal(a.status,'complete');assert.equal(a.pokemon.length,213);assert.ok(a.pokemon.every((p,i)=>p.rank===i+1&&p.spreads.length===10));assert.equal(a.pokemon.reduce((n,p)=>n+p.spreads.length,0),2130);assert.equal(a.indexedEntriesWithoutSpreadData.length,0);assert.equal(a.pageCoverage.length,11);const bad=structuredClone(a);bad.pokemon.pop();bad.extractedPokemon--;assert.throws(()=>auditLadderSpreads({dex,archive:bad}),/coverage gate/);});

test('Sinistcha cosmetic forms share one published marginal without pooling distinct build records',()=>{
 const archive=JSON.parse(readFileSync(new URL('../data/competitive/reg-ma/ladder-season1-spreads.json',import.meta.url)));
 const unremarkable=mk('Sinistcha',70,{types:['Grass','Ghost'],abilities:{0:'Hospitality',H:'Heatproof'}});
 const masterpiece=mk('Sinistcha-Masterpiece',70,{types:['Grass','Ghost'],abilities:{0:'Hospitality',H:'Heatproof'}});
 const forms=[unremarkable,masterpiece];
 const formDex={...dex,species:{get:n=>forms.find(s=>s.id===id(n))||{exists:false},all:()=>forms}};
 const l=auditLadderSpreads({dex:formDex,archive,legalSpecies:forms});
 assert.equal(l.metadata.mappedEntries,1);
 assert.equal(l.metadata.usablePokemon,2);
 assert.equal(l.profiles.sinistcha.rank,6);
 assert.deepEqual(l.profiles.sinistcha,l.profiles.sinistchamasterpiece);
 const baseSet=set('Sinistcha',0,'Quiet','Sitrus Berry','Hospitality',['Matcha Gotcha','Rage Powder','Trick Room','Protect']);
 const otherSet={...baseSet,species:'Sinistcha-Masterpiece',evs:{...baseSet.evs,spe:2}};
 const db=buildPriorDatabase({dex:formDex,teams:[{title:'A',sets:[baseSet]},{title:'B',sets:[otherSet]}],legalSpecies:forms,ladder:l});
 assert.equal(db.profiles.sinistcha.count,1);assert.equal(db.profiles.sinistchamasterpiece.count,1);
 assert.equal(db.setCount,2);
 const p=createSpeedPriorModel({dex:formDex,database:db}).getTeam(view([otherSet])).sinistchamasterpiece;
 assert.equal(p.ladder.rank,6);
 for(const d of Object.values(p.distributions)){assert.equal(d.length,33);approx(d.reduce((n,x)=>n+x,0),1);assert.ok(d.every(x=>x>0));}
 // Reject a hypothetical mechanically different form rather than pool it.
 const different={...masterpiece,baseStats:{...masterpiece.baseStats,spe:71}};
 const badDex={...formDex,species:{get:n=>[unremarkable,different].find(s=>s.id===id(n))||{exists:false},all:()=>[unremarkable,different]}};
 const bad=auditLadderSpreads({dex:badDex,archive,legalSpecies:[unremarkable,different]});
 assert.equal(bad.profiles.sinistchamasterpiece,undefined);
 assert.equal(bad.metadata.excluded.find(x=>x.rank===6).reason,'non-equivalent-family-forms');
});
