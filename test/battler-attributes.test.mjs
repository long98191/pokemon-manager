import test from 'node:test';
import assert from 'node:assert/strict';
import {rng} from '../src/util.mjs';
import {makeProfile,initProfiles} from '../src/ai/profiles.mjs';
import {BATTLER_PROFILE_VERSION,BATTLING_ATTRIBUTES,PERSONALITY_ATTRIBUTES,battleKnowledgeRating,makeBattlerProfile,normalizeBattlerProfile,initBattlerProfiles,decisionConfig} from '../src/ai/battler-profile.mjs';
import {scoreAttributeFeatures,rankAttributeRows,weightedResponses,actsBefore} from '../src/ai/baselines/doubles-attribute-evaluation.mjs';
import {chooseAttributeDoubles} from '../src/ai/baselines/doubles-attributes-agent.mjs';
const profile=n=>normalizeBattlerProfile({battling:Object.fromEntries(BATTLING_ATTRIBUTES.map(k=>[k,n])),personality:Object.fromEntries(PERSONALITY_ATTRIBUTES.map(k=>[k,10]))});
test('shared profile is deterministic and preserves legacy skill aliases',()=>{const a=makeBattlerProfile('a',42,3,{attributes:{calculation:17,lead:8}});assert.deepEqual(a,makeBattlerProfile('a',42,3,{attributes:{calculation:17,lead:8}}));assert.equal(a.battling.damageCalculation,17);assert.equal(a.battling.teamSelection,8);assert.ok([...Object.values(a.battling),...Object.values(a.personality)].every(v=>v>=1&&v<=20));});
test('profile migration is idempotent and does not modify legacy singles profile',()=>{const legacy={attributes:{prediction:14}},s={seed:42,trainers:[{id:'a',skill:3,aiProfile:legacy}]};initBattlerProfiles(s);const first=JSON.stringify(s.trainers[0].battlerProfile);initBattlerProfiles(s);assert.equal(JSON.stringify(s.trainers[0].battlerProfile),first);assert.equal(s.trainers[0].aiProfile,legacy);});
test('prediction and selection control independent candidate budgets',()=>{const p=profile(10),a=decisionConfig(p);p.battling.prediction=20;const b=decisionConfig(p);assert.ok(b.responseCap>a.responseCap);assert.equal(a.previewCap,b.previewCap);p.battling.teamSelection=20;assert.ok(decisionConfig(p).previewCap>a.previewCap);});
test('personality changes utility without changing skill budgets',()=>{const p=profile(12),q=profile(12);q.personality.aggression=20;const a=decisionConfig(p),b=decisionConfig(q);assert.equal(a.responseCap,b.responseCap);const f={damage:.5,ko:0,incoming:0,friendlyFire:0,coordination:0,support:0,setup:0,switching:0,resources:0};assert.ok(scoreAttributeFeatures(f,b).score>scoreAttributeFeatures(f,a).score);});
test('prediction probabilities normalize and priority overrides speed',()=>{const r=weightedResponses([{weight:2},{weight:1},{weight:.1}],2);assert.equal(r.length,2);assert.equal(r.reduce((n,x)=>n+x.weight,0),1);assert.equal(actsBefore(1,200,1,0,true,1),1);assert.ok(actsBefore(200,1,0,0,true,1)<.5);});
test('decision noise is deterministic and scored contributions sum to utility',()=>{const rows=[{actionId:'a',score:1},{actionId:'b',score:.9}],c=decisionConfig(profile(12));assert.deepEqual(rankAttributeRows(rows,c,rng(42)),rankAttributeRows(rows,c,rng(42)));});
const move={id:'tackle',name:'Tackle',exists:true,category:'Physical',target:'normal',priority:0},dex={species:{get:()=>({types:['Normal'],baseStats:{atk:80,spa:70,spe:80}})},moves:{get:()=>move},items:{get:()=>({})},getImmunity:()=>true,getEffectiveness:()=>0};
const mon=(name)=>({species:name,name,hp:100,types:['Normal'],revealedMoves:['Tackle'],stats:{spe:100}});
test('attribute policy evaluates legal joint choices and exposes actual weighted scores',()=>{const own=[mon('A'),mon('B')],opp=[mon('C'),mon('D')],view={phase:'move',own,activeOwn:own,activeOpp:opp,opponent:{pokemon:opp,sideConditions:{}},ownSideConditions:{},field:{conditions:{}}},parts=[{id:'move 1 1',kind:'move',slot:0,move:'tackle',label:'Tackle',targetLoc:1},{id:'move 1 2',kind:'move',slot:1,move:'tackle',label:'Tackle',targetLoc:2}],actions=[{id:'move 1 1, move 1 2',parts}],est={damage:()=>({damage:.2,ko:0}),metrics:()=>({calls:1,fallbacks:0,hits:0})},individual=(p)=>({targets:[{i:p.targetLoc-1,damage:.2,ko:0}],allyDamage:0,utility:0});const args={view,actions,sets:[],profile:profile(15),dex,est,individual,diagnostics:true};const a=chooseAttributeDoubles({...args,r:rng(4)});assert.equal(a.actionId,actions[0].id);assert.ok(Number.isFinite(a.candidates[0].score));assert.equal(a.candidates[0].score,Object.values(a.candidates[0].components).reduce((n,x)=>n+x,0));assert.deepEqual(a,chooseAttributeDoubles({...args,r:rng(4)}));});

test('v1 migration removes three retired attributes without altering remaining ratings or legacy singles',()=>{const original={version:1,battling:{...profile(14).battling,resourceManagement:2,endgamePlanning:20},personality:{...profile(14).personality,resourceConservatism:19}};original.battling.tacticalCoordination=18;const legacy={attributes:{resources:17,endgame:13}},s={seed:42,trainers:[{id:'a',battlerProfile:original,aiProfile:legacy}],active:{teams:{a:{battlerProfile:original}}}};initBattlerProfiles(s);const p=s.trainers[0].battlerProfile;assert.equal(p.version,BATTLER_PROFILE_VERSION);assert.equal(Object.keys(p.battling).length,5);assert.equal(Object.keys(p.personality).length,5);assert.equal(p.battling.tacticalCoordination,18);assert.equal(p.battling.damageCalculation,14);assert.equal(p.personality.aggression,10);assert.deepEqual(s.active.teams.a.battlerProfile,p);assert.equal(s.trainers[0].aiProfile,legacy);assert.deepEqual(normalizeBattlerProfile(p),p);});
test('retired ratings cannot affect legacy compatibility configuration',()=>{const p=profile(10),q={...p,battling:{...p.battling,resourceManagement:20,endgamePlanning:1},personality:{...p.personality,resourceConservatism:20}};assert.deepEqual(decisionConfig(p),decisionConfig(q));});

test('v2 speed and mechanics ratings merge into battleKnowledge without changing other ratings',()=>{
 const legacy={version:2,battling:{damageCalculation:16,speedAwareness:7,mechanicsKnowledge:18,prediction:3,switching:4,teamSelection:5,tacticalCoordination:6},personality:{aggression:1,riskTolerance:2,predictionTendency:3,switchingTendency:4,setupPreference:5}};
 const original=JSON.stringify(legacy),p=normalizeBattlerProfile(legacy);
 assert.equal(p.version,BATTLER_PROFILE_VERSION);assert.deepEqual(p.battling,{damageCalculation:16,battleKnowledge:13,prediction:3,teamSelection:5,tacticalCoordination:6});
 assert.deepEqual(p.personality,legacy.personality);assert.equal(JSON.stringify(legacy),original);assert.deepEqual(normalizeBattlerProfile(p),p);
 const s={seed:7,trainers:[{id:'a',battlerProfile:legacy}],active:{teams:{a:{battlerProfile:legacy}}}};initBattlerProfiles(s);assert.deepEqual(s.trainers[0].battlerProfile,p);assert.deepEqual(s.active.teams.a.battlerProfile,p);
});
test('merged rating migration handles partial or conflicting old profiles',()=>{
 assert.equal(battleKnowledgeRating({speedAwareness:7}),7);assert.equal(battleKnowledgeRating({mechanicsKnowledge:18}),18);assert.equal(battleKnowledgeRating({}),10);assert.equal(battleKnowledgeRating({battleKnowledge:8,speedAwareness:20,mechanicsKnowledge:20}),8);
 assert.equal(battleKnowledgeRating({speedAwareness:0,mechanicsKnowledge:25}),11);assert.equal(battleKnowledgeRating({speedAwareness:NaN,mechanicsKnowledge:12}),12);
});
test('both compatibility branches use the same battle knowledge without touching unrelated settings',()=>{
 const p=profile(10),q={...p,battling:{...p.battling,battleKnowledge:20}},a=decisionConfig(p),z=decisionConfig(q);
 assert.equal(z.speed,1);assert.equal(z.mechanics,1);assert.deepEqual({...z,speed:a.speed,mechanics:a.mechanics},a);
});

test('v3 profiles drop the retired Switching rating without changing other ratings',()=>{
 const v3={version:3,battling:{damageCalculation:16,battleKnowledge:13,prediction:3,switching:4,teamSelection:5,tacticalCoordination:6},personality:{aggression:1,riskTolerance:2,predictionTendency:3,switchingTendency:4,setupPreference:5}};
 const p=normalizeBattlerProfile(v3);
 assert.equal(p.version,4);assert.deepEqual(p.battling,{damageCalculation:16,battleKnowledge:13,prediction:3,teamSelection:5,tacticalCoordination:6});assert.deepEqual(p.personality,v3.personality);
 assert.ok(!BATTLING_ATTRIBUTES.includes('switching'));
 const c=decisionConfig(v3);assert.ok(!('switching' in c));assert.deepEqual(c,decisionConfig({...v3,battling:{...v3.battling,switching:20}}));
});

test('generated profiles keep their earlier seeded ratings',()=>{
 assert.deepEqual(makeBattlerProfile('t1',1,3),{version:4,battling:{damageCalculation:10,battleKnowledge:12,prediction:14,teamSelection:14,tacticalCoordination:9},personality:{aggression:7,riskTolerance:13,predictionTendency:5,switchingTendency:12,setupPreference:13}});
 const legacy=makeProfile('t1',1,3);
 assert.deepEqual(legacy.attributes,{calculation:12,prediction:13,lead:14,resources:10,endgame:10,adaptability:12,risk:12});assert.equal(legacy.aggression,0.443564111366868);
 const s={seed:1,trainers:[{id:'t1',aiProfile:{level:3,attributes:{calculation:12,prediction:13,switching:13,lead:14}}}]};initProfiles(s);
 assert.deepEqual(s.trainers[0].aiProfile.attributes,{calculation:12,prediction:13,lead:14});
});
