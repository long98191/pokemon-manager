import test from 'node:test';
import assert from 'node:assert/strict';
import {gameDecisions} from '../scripts/replay-response-data.mjs';
import {stripNames} from '../scripts/replay-download.mjs';
import {RESPONSE_FEATURES,RESPONSE_KINDS,moveKind,responseProbabilities} from '../src/ai/doubles-response-features.mjs';
import {championsDex as dex} from '../src/teams/champions-engine.mjs';

// A short synthetic open-sheet game in Showdown's log format.
const P1='Houndoom||Houndoominite|EarlyBird|Protect,NastyPlot,HeatWave,DarkPulse|Timid||F|||50|]Floette-Eternal||Floettite|FlowerVeil|Protect,CalmMind,DazzlingGleam,DrainingKiss|Modest||F|||50|]Basculegion||ChoiceScarf|Adaptability|AquaJet,WaveCrash,FlipTurn,LastRespects|Adamant||M|||50|]Maushold-Four||FocusSash|FriendGuard|Protect,Feint,FollowMe,SunnyDay|Adamant|||||50|]Sinistcha||KasibBerry|Hospitality|Protect,LifeDew,RagePowder,MatchaGotcha|Bold|||||50|]Sneasler||WhiteHerb|Unburden|Protect,FakeOut,DireClaw,CloseCombat|Adamant||M|||50|';
const P2='Skeledirge||Leftovers|Unaware|WillOWisp,TorchSong,SlackOff,Protect|Bold||F|||50|]Sinistcha||ColburBerry|Hospitality|MatchaGotcha,RagePowder,TrickRoom,Protect|Bold|||||50|]Froslass||Froslassite|SnowCloak|Blizzard,AuroraVeil,ShadowBall,Protect|Modest||F|||50|]Hydreigon||ChoiceScarf|Levitate|Snarl,DarkPulse,DracoMeteor,Tailwind|Timid||M|||50|]Sneasler||WhiteHerb|Unburden|CloseCombat,DireClaw,FakeOut,Protect|Adamant||F|||50|]Sylveon||FairyFeather|Pixilate|HyperVoice,HyperBeam,QuickAttack,Detect|Modest||F|||50|';
const LOG=['|player|p1|Alice|1|1300','|player|p2|Bob|2|1250','|gametype|doubles',
 ...['Houndoom, L50, F','Floette-Eternal, L50, F','Basculegion, L50, M','Maushold-Four, L50','Sinistcha, L50','Sneasler, L50, M'].map(x=>'|poke|p1|'+x+'|'),
 ...['Skeledirge, L50, F','Sinistcha, L50','Froslass, L50, F','Hydreigon, L50, M','Sneasler, L50, F','Sylveon, L50, F'].map(x=>'|poke|p2|'+x+'|'),
 '|teampreview|4','|showteam|p1|'+P1,'|showteam|p2|'+P2,'|start',
 '|switch|p1a: Floette|Floette-Eternal, L50, F|100/100','|switch|p1b: Maushold|Maushold-Four, L50|100/100',
 '|switch|p2a: Hydreigon|Hydreigon, L50, M|100/100','|switch|p2b: Sneasler|Sneasler, L50, F|100/100',
 '|turn|1',
 '|move|p1b: Maushold|Protect|p1b: Maushold','|-singleturn|p1b: Maushold|Protect',
 '|move|p1a: Floette|Protect|p1a: Floette','|-singleturn|p1a: Floette|Protect',
 '|move|p2b: Sneasler|Fake Out|p1a: Floette','|-activate|p1a: Floette|move: Protect',
 '|move|p2a: Hydreigon|Snarl|p1a: Floette|[spread] ','|-activate|p1a: Floette|move: Protect','|-activate|p1b: Maushold|move: Protect',
 '|','|upkeep','|turn|2',
 '|switch|p1a: Basculegion|Basculegion, L50, M|100/100',
 '|move|p1b: Maushold|Follow Me|p1b: Maushold','|-singleturn|p1b: Maushold|move: Follow Me',
 '|move|p2a: Hydreigon|Snarl|p1b: Maushold|[spread] p1a,p1b','|-damage|p1a: Basculegion|90/100','|-damage|p1b: Maushold|80/100',
 '|move|p2b: Sneasler|Close Combat|p1b: Maushold','|-damage|p1b: Maushold|0 fnt','|faint|p1b: Maushold',
 '|','|upkeep','|switch|p1b: Sinistcha|Sinistcha, L50|100/100','|turn|3',
 '|switch|p2a: Froslass|Froslass, L50, F|100/100',
 '|move|p1a: Basculegion|Wave Crash|p2b: Sneasler','|-damage|p2b: Sneasler|0 fnt','|faint|p2b: Sneasler',
 '|cant|p1b: Sinistcha|move: Taunt|Life Dew',
 '|win|Alice'].join('\n');

const decisionsOf=r=>({find:(turn,side,label)=>r.decisions.find(d=>d.turn===turn&&d.side===side&&d.keys[d.y]===label)});
const feature=(d,key,name)=>d.x[d.keys.indexOf(key)][RESPONSE_FEATURES.indexOf(name)];

test('every active Pokémon that acted yields one labelled decision with its legal options',()=>{
 const r=gameDecisions(LOG),f=decisionsOf(r);
 assert.equal(r.stats.unmatched,0);
 const fakeOut=f.find(1,'p2','move:fakeout');
 assert.ok(fakeOut,'Sneasler used Fake Out on turn 1');
 assert.equal(fakeOut.rating,1250);
 assert.equal(fakeOut.kinds[fakeOut.y],'fakeout');
 assert.equal(feature(fakeOut,'move:fakeout','fakeout.eligible'),1);
 assert.deepEqual(fakeOut.keys.filter(k=>k.startsWith('move:')).sort(),['move:closecombat','move:direclaw','move:fakeout','move:protect']);
 // Turn 2: Fake Out no longer works; Close Combat is the label.
 const later=f.find(2,'p2','move:closecombat');
 assert.ok(later);
 assert.equal(feature(later,'move:fakeout','fakeout.ineligible'),1);
 // Protect on turn 1, then a voluntary switch on turn 2 for the same slot.
 assert.equal(f.find(1,'p1','move:protect')?.kinds.includes('switch'),true,'Basculegion was brought, so switching was an option');
 const sw=r.decisions.find(d=>d.turn===2&&d.side==='p1'&&d.kinds[d.y]==='switch');
 assert.ok(sw,'switching Floette out on turn 2 is labelled as a switch');
 assert.equal(f.find(2,'p1','move:followme')?.kinds[f.find(2,'p1','move:followme').y],'redirect');
});

test('fainting before acting keeps the options it could have chosen; a cant line names its move',()=>{
 const r=gameDecisions(LOG);
 // Wave Crash (priority 0) KO'd Sneasler first: it had chosen a move of priority 0 or less,
 // so not Protect (+4), Fake Out (+3) or a switch.
 const fainted=r.decisions.find(d=>d.turn===3&&d.side==='p2'&&d.y===-1);
 assert.ok(fainted);
 assert.equal(fainted.censor,'faint');
 assert.deepEqual(fainted.partial.map(j=>fainted.keys[j]).sort(),['move:closecombat','move:direclaw']);
 const taunted=r.decisions.find(d=>d.turn===3&&d.side==='p1'&&d.species==='sinistcha');
 assert.equal(taunted?.keys[taunted.y],'move:lifedew');
});

test('choice lock leaves only the locked move plus switches',()=>{
 const r=gameDecisions(LOG);
 const hydreigon=r.decisions.find(d=>d.turn===2&&d.side==='p2'&&d.keys.includes('move:snarl'));
 assert.ok(hydreigon);
 assert.deepEqual(hydreigon.keys.filter(k=>k.startsWith('move:')),['move:snarl']);
 assert.ok(hydreigon.keys.some(k=>k.startsWith('switch:')),'Froslass, brought and healthy, is a switch option');
});

test('rules probabilities, when asked for, are a distribution over the same options',()=>{
 const r=gameDecisions(LOG,{rules:true});
 assert.ok(r.decisions.length>=5);
 for(const d of r.decisions){assert.equal(d.rules.length,d.keys.length);assert.ok(d.y>=0||d.partial.length>0);const t=d.rules.reduce((a,b)=>a+b,0);assert.ok(t>=0&&t<=1+1e-4);}
});

test('features are name-free, kinds cover every move, and probabilities form a softmax',()=>{
 assert.ok(RESPONSE_FEATURES.every(k=>/^(kind|[a-z]+)\.[a-zA-Z0-9]+$/.test(k)));
 for(const m of ['Protect','Fake Out','Follow Me','Tailwind','Swords Dance','U-turn','Recover','Helping Hand','Wide Guard','Trick Room','Taunt','Will-O-Wisp','Close Combat'])assert.ok(RESPONSE_KINDS.includes(moveKind(dex.moves.get(m))),m);
 const r=gameDecisions(LOG),d=r.decisions[0],options=d.x.map(x=>({x}));
 const flat=responseProbabilities(options,RESPONSE_FEATURES.map(()=>0));
 assert.ok(flat.every(p=>Math.abs(p-1/options.length)<1e-12));
 const w=RESPONSE_FEATURES.map((k,i)=>k==='kind.protect'?2:i%7===0?.3:0),p=responseProbabilities(options,w);
 assert.ok(Math.abs(p.reduce((a,b)=>a+b,0)-1)<1e-12);
});

test('stored replays keep battle lines and drop account names and chat',()=>{
 const raw=['|j|☆Alice','|player|p1|Alice|1|1300','|player|p2|Bob Smith|2|','|c|☆Alice|gl hf','|raw|Alice\'s rating: 1300','|-sidestart|p1: Alice|move: Tailwind','|switch|p2a: Alice|Sneasler, L50|100/100','|win|Bob Smith'].join('\n');
 const out=stripNames(raw);
 assert.equal(out,['|player|p1|p1||1300','|player|p2|p2||','|-sidestart|p1: p1|move: Tailwind','|switch|p2a: p1|Sneasler, L50|100/100','|win|p2'].join('\n'));
 // A nickname equal to an account name is replaced the same way everywhere.
 assert.ok(!out.includes('Alice')&&!out.includes('Bob Smith'));
 assert.deepEqual(gameDecisions(stripNames(LOG)).decisions,gameDecisions(LOG).decisions);
});

test('fitted models load, give a distribution, and read Protect streaks',async()=>{
 const {RESPONSE_MODELS,fittedResponseProbabilities}=await import('../src/ai/doubles-response-model.mjs');
 assert.deepEqual(Object.keys(RESPONSE_MODELS),['linear','neural','attacks','habits','threats','turn','full']);
 const r=gameDecisions(LOG),options=d=>d.x.map((x,j)=>({x:Float64Array.from(x),key:d.keys[j]}));
 const floette=turn=>r.decisions.find(d=>d.turn===turn&&d.side==='p1'&&d.species==='floetteeternal');
 for(const model of ['linear','neural']){
  const p1=fittedResponseProbabilities(options(floette(1)),{model}),p2=fittedResponseProbabilities(options(floette(2)),{model});
  assert.ok(Math.abs(p1.reduce((a,b)=>a+b,0)-1)<1e-12);
  // Floette Protected on turn 1: a second Protect on turn 2 is much less likely.
  const protect=(d,p)=>p[d.keys.indexOf('move:protect')];
  assert.ok(protect(floette(2),p2)<protect(floette(1),p1)/2,model);
 }
 // An unseen reserve that may not have been brought counts with its chance.
 const d=floette(1),j=d.keys.findIndex(k=>k.startsWith('switch:')),offsets=d.keys.map((k,i)=>i===j?Math.log(.5):0);
 const plain=fittedResponseProbabilities(options(d)),offset=fittedResponseProbabilities(options(d),{offsets});
 assert.ok(offset[j]<plain[j]);
});

test('Prediction ladder: contiguous tiers, rising share, and what each tier expects',async()=>{
 const {PREDICTION_TIERS,predictionLadder}=await import('../src/ai/doubles-prediction-ladder.mjs');
 const {RESPONSE_MODELS,fittedResponseProbabilities}=await import('../src/ai/doubles-response-model.mjs');
 for(let p=1;p<=20;p++)assert.equal(PREDICTION_TIERS.filter(t=>p>=t.from&&p<=t.to).length,1,'P'+p);
 for(const t of PREDICTION_TIERS)assert.ok(RESPONSE_MODELS[t.model],t.model);
 const shares=Array.from({length:20},(_,i)=>predictionLadder(i+1).share);
 assert.ok(shares.every((s,i)=>!i||s>shares[i-1]));assert.equal(shares[0],.75);assert.equal(shares[19],.97);
 assert.equal(predictionLadder(undefined).tier,'turn');
 const r=gameDecisions(LOG),d=r.decisions.find(x=>x.turn===1&&x.side==='p1'&&x.species==='floetteeternal'),options=d.x.map(x=>({x:Float64Array.from(x)}));
 const protect=model=>fittedResponseProbabilities(options,{model})[d.keys.indexOf('move:protect')];
 // The novice expects attacks only; from the habits tier up, Protect is a real option.
 assert.ok(protect('attacks')<1e-3);
 for(const model of ['habits','threats','turn','full','neural'])assert.ok(protect(model)>.05,model);
});
