// Scripted mechanical fixtures use pinned Champions BattleStream, not a ladder
// legality test. The engine's exact HP and registered SP are offline references.
import {championsDex as dex,ChampionsStreams,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {publicSheet,championsStats} from '../src/ai/doubles-knowledge.mjs';
import {simulateSequence} from '../src/ai/doubles-alpha62-sequence.mjs';
import {estimator} from '../src/ai/doubles-agent.mjs';
import {DoublesObservation} from '../src/battle/doubles-observation.mjs';
import {extractHistoricalDamage} from '../src/ai/doubles-damage-evidence.mjs';
import {compareDamage,summarizeDamage,DAMAGE_AUDIT_REVISION} from './damage-audit-core.mjs';
const set=(species,moves=['Splash'],extra={})=>({name:species,species,moves,ability:'Pressure',item:'',nature:'Serious',level:50,evs:{hp:32,atk:32,def:2},ivs:{hp:31,atk:31,def:31,spa:31,spd:31,spe:31},...extra});
const atk=set('Garchomp',['Dragon Claw']),spa=set('Gardevoir',['Psychic'],{evs:{hp:2,spa:32,spe:32},nature:'Modest'});
const foe=set('Incineroar'),special=set('Gastrodon',['Splash'],{evs:{hp:32,spd:32,def:2},nature:'Calm'});
export const fixtures=[
 {id:'physical-neutral',a:atk,b:foe},
 {id:'physical-super-effective',a:{...atk,moves:['Earthquake']},b:foe,spread:true},
 {id:'special-neutral',a:spa,b:special},
 {id:'special-spread',a:spa,b:foe,moves:['Dazzling Gleam'],spread:true},
 {id:'physical-boost',a:atk,b:foe,boosts:{atk:2}},
 {id:'physical-burn',a:atk,b:foe,status:'brn'},
 {id:'reflect',a:atk,b:foe,screen:'reflect'},
 {id:'light-screen',a:spa,b:special,screen:'lightscreen'},
 {id:'choice-band',a:{...atk,item:'Choice Band'},b:foe},
 {id:'sun-fire',a:set('Charizard',['Flamethrower'],{ability:'Blaze',evs:{hp:2,spa:32,spe:32}}),b:special,weather:'SunnyDay'},
 {id:'rain-fire',a:set('Charizard',['Flamethrower'],{ability:'Blaze',evs:{hp:2,spa:32,spe:32}}),b:special,weather:'RainDance'},
 {id:'type-immunity',a:spa,b:foe},
 {id:'multi-hit',a:{...atk,moves:['Dual Chop']},b:special},
 {id:'fixed-damage',a:{...atk,moves:['Seismic Toss']},b:special},
 {id:'low-hp-ko',a:atk,b:foe,targetHP:20},
 {id:'focus-sash',a:atk,b:set('Dragonite',['Splash'],{item:'Focus Sash',evs:{hp:2,atk:32,spe:32}}),boosts:{atk:6},survival:true},
 {id:'sturdy',a:atk,b:set('Dragonite',['Splash'],{ability:'Sturdy',evs:{hp:2,atk:32,spe:32}}),boosts:{atk:6},survival:true},
 {id:'helping-hand',a:atk,b:foe,help:true,external:true},
 {id:'ko-edge-high',a:atk,b:foe,targetHP:43},
 {id:'ko-edge-mid',a:atk,b:foe,targetHP:40},
 {id:'ko-edge-low',a:atk,b:foe,targetHP:38},
 {id:'choice-specs',a:{...spa,item:'Choice Specs'},b:special},
 {id:'muscle-band',a:{...atk,item:'Muscle Band'},b:foe},
 {id:'wise-glasses',a:{...spa,item:'Wise Glasses'},b:special},
 {id:'variable-multi-hit',a:{...atk,moves:['Rock Blast']},b:special},
 {id:'skill-link-multi-hit',a:{...atk,ability:'Skill Link',moves:['Rock Blast']},b:special},
 {id:'triple-axel',a:{...atk,moves:['Triple Axel']},b:special},
 {id:'sitrus-berry',a:atk,b:{...foe,item:'Sitrus Berry'},targetHP:60,survival:true},
];
export const likelihoodFixtures=[...fixtures,{id:'future-ordinary-kowtow',a:set('Kingambit',['Kowtow Cleave']),b:foe},{id:'future-ordinary-wavecrash',a:set('Gyarados',['Wave Crash']),b:foe},{id:'future-ordinary-throatchop',a:{...atk,moves:['Throat Chop']},b:foe},{id:'future-ordinary-flipturn',a:{...atk,moves:['Flip Turn']},b:foe},{id:'future-ordinary-lightofruin',a:{...spa,moves:['Light of Ruin']},b:foe},{id:'weather-ball',a:{...spa,moves:['Weather Ball']},b:special,weather:'RainDance'},{id:'eruption',a:{...spa,moves:['Eruption']},b:special}];
likelihoodFixtures.push({id:'icy-wind-protected-target',a:set('Clefable',['Icy Wind'],{ability:'Unaware',nature:'Bold',evs:{hp:30,def:17,spd:18}}),b:set('Garchomp',['Splash'],{ability:'Rough Skin',nature:'Adamant',evs:{hp:4,atk:30,spe:32}}),protectOther:true},{id:'likelihood-life-orb',a:{...atk,item:'Life Orb'},b:foe},{id:'likelihood-assault-vest',a:spa,b:{...special,item:'Assault Vest',moves:['Water Gun']}},{id:'likelihood-adaptability',a:{...atk,ability:'Adaptability'},b:foe},{id:'likelihood-technician',a:{...atk,moves:['Aerial Ace'],ability:'Technician'},b:foe},{id:'likelihood-multiscale',a:atk,b:set('Dragonite',['Splash'],{ability:'Multiscale'})},{id:'likelihood-focus-sash-nontrigger',a:atk,b:{...foe,item:'Focus Sash'}},{id:'likelihood-unburden',a:{...atk,ability:'Unburden'},b:foe},{id:'likelihood-multiscale-partial',a:atk,b:set('Dragonite',['Splash'],{ability:'Multiscale'}),targetHP:80},{id:'likelihood-mega-defender',a:{...spa,moves:['Ice Beam']},b:set('Venusaur',['Splash'],{ability:'Chlorophyll',item:'Venusaurite'}),megaTarget:true},{id:'likelihood-expert-belt',a:{...atk,moves:['Earthquake'],item:'Expert Belt'},b:foe},{id:'likelihood-eviolite',a:atk,b:set('Chansey',['Splash'],{ability:'Natural Cure',item:'Eviolite'})});
const auraAttacker={...spa,moves:['Moonblast'],ability:'Fairy Aura'},auraDefender={...special,ability:'Fairy Aura'};
likelihoodFixtures.push(
 {id:'fairy-aura-attacker',a:auraAttacker,b:special},
 {id:'fairy-aura-defender',a:{...spa,moves:['Moonblast']},b:auraDefender},
 {id:'fairy-aura-own-partner',a:{...spa,moves:['Moonblast']},b:special,allyAbility:'Fairy Aura'},
 {id:'fairy-aura-opposing-partner',a:{...spa,moves:['Moonblast']},b:special,otherAbility:'Fairy Aura'},
 {id:'fairy-aura-double-source',a:auraAttacker,b:auraDefender},
 {id:'fairy-aura-spread',a:{...spa,moves:['Dazzling Gleam']},b:special,otherAbility:'Fairy Aura'},
 {id:'fairy-aura-irrelevant',a:atk,b:foe,otherAbility:'Fairy Aura'},
 {id:'fairy-aura-helping-hand',a:auraAttacker,b:special,help:true,external:true},
 {id:'fairy-aura-physical',a:set('Azumarill',['Play Rough'],{ability:'Fairy Aura'}),b:special},
 {id:'fairy-aura-mega-floette',a:set('Floette-Eternal',['Dazzling Gleam'],{ability:'Flower Veil',item:'Floettite',nature:'Modest',evs:{hp:2,spa:32,spe:32}}),b:special,megaAttacker:true}
);
const fill=xs=>[...xs,...['Talonflame','Rotom-Wash','Lucario','Weavile','Venusaur','Blastoise'].filter(s=>!xs.some(x=>x.species===s)).slice(0,6-xs.length).map(s=>set(s))];
function observerLog(lines,side){const out=[];for(let i=0;i<lines.length;i++){if(lines[i].startsWith('|split|')){const own=lines[i].slice(7)===side;const line=lines[i+(own?1:2)];if(line)out.push(line);i+=2;}else out.push(lines[i]);}return out;}
// Independent fixture oracle: the defender's private engine HP tokens,
// never the extractor output or end-of-turn HP. Follow HP changes even
// after an attack so that recoil/residual/healing cannot contaminate a hit.
export function directHitOracle(lines,moveName,beforeHP,maxHP){
 let current=beforeHP,active=false;const hits=[];
 const target=x=>/^p2a: /.test(x||'');
 const read=x=>{const m=/^(\d+)(?:\/(\d+)[gyr]?)?(?:\s+.*)?$/.exec(x||'');if(!m||(+m[1]!==0&&(!m[2]||+m[2]!==maxHP)))throw Error('Invalid private fixture HP: '+x);return +m[1];};
 for(const line of lines){
  const [,tag,actor,...args]=line.split('|');
  if(tag==='move')active=/^p1a: /.test(actor)&&args[0]===moveName;
  else if(['switch','drag','replace','turn','upkeep','cant'].includes(tag))active=false;
  if(['-damage','-heal','-sethp'].includes(tag)&&target(actor)){
   const next=read(args[0]);
   if(active&&tag==='-damage'&&!args.slice(1).some(x=>x.startsWith('[from]')))hits.push({beforeHP:current,afterHP:next,maxHP});
   current=next;
  }else if(tag==='-sethp'&&target(args[1]))current=read(args[2]);
  else if(tag==='faint'&&target(actor))current=0;
 }
 return hits.length===1?hits[0]:null;
}
function publicLog(lines){const out=[];for(let i=0;i<lines.length;i++){if(lines[i].startsWith('|split|')){i+=2;if(lines[i])out.push(lines[i]);}else out.push(lines[i]);}return out;}
function mon(p,s,sheet){return {name:s.name,species:p.species.name,types:p.getTypes(),hp:100*p.hp/p.maxhp,boosts:{...p.boosts},status:p.status,item:p.item,ability:p.ability,stats:{...p.storedStats,hp:p.maxhp},max:p.maxhp,...(sheet?{sheet}: {})};}
function assertFixture(ok,msg){if(!ok)throw Error(msg);}
// Explicit target locations are required for selectable-target moves in doubles.
// Self/spread/field moves must not receive a location. The same rule applies
// to every slot on both sides, including auxiliary fixture moves.
export function fixtureMoveChoice(move,slot,{mega=false,foeSlot=0}={}){
 if(!move?.exists)throw Error('Missing fixture move '+(move?.name||''));
 const target=move.target,loc=['normal','any','adjacentFoe'].includes(target)?foeSlot+1:['adjacentAlly','adjacentAllyOrSelf'].includes(target)?-(2-slot):null;
 return 'move 1'+(loc==null?'':' '+loc)+(mega?' mega':'');
}
export async function runDamageFixture(f,seed,{captureEvidence=false,captureLikelihood=false}={}){
 const a={...f.a,moves:f.moves||f.a.moves},ally=set('Arcanine',[f.help?'Helping Hand':'Splash'],f.allyAbility?{ability:f.allyAbility}:{}),other=set('Snorlax',[f.protectOther?'Protect':'Splash'],f.otherAbility?{ability:f.otherAbility}:{});
 const teams=[fill([a,ally]),fill([f.b,other])],stream=new ChampionsStreams.BattleStream({noCatch:true},dex);
 try{
  await stream.write('>start '+JSON.stringify({formatid:DEVELOPMENT_FORMAT,seed:[seed&65535,(seed>>>16)&65535,23,41]}));
  const battle=stream.battle;
  await stream.write(teams.map((t,i)=>'>player p'+(i+1)+' '+JSON.stringify({name:'p'+(i+1),team:ChampionsTeams.pack(t)})).join('\n'));
  await stream.write('>p1 team 1234\n>p2 team 1234');
  assertFixture(battle.turn===1,'expected opening leads');
  const attacker=battle.sides[0].active[0],target=battle.sides[1].active[0];
  if(f.boosts){Object.assign(attacker.boosts,f.boosts);if(captureLikelihood)for(const [stat,n] of Object.entries(f.boosts))battle.add('-boost',attacker,stat,n);}
  if(f.status)assertFixture(attacker.setStatus(f.status),'status setup failed');
  if(f.weather)assertFixture(battle.field.setWeather(f.weather.toLowerCase(),attacker),'weather setup failed');
  if(f.screen)assertFixture(target.side.addSideCondition(f.screen,target),'screen setup failed');
  if(f.targetHP){target.hp=Math.max(1,Math.round(target.maxhp*f.targetHP/100));if(captureLikelihood)battle.add('-sethp',target,target.getHealth);}
  const beforeHP=target.hp,maxHP=target.maxhp,move=dex.moves.get(a.moves[0]);
  assertFixture(move.exists,'missing move '+a.moves[0]);
  // Spread moves cannot be submitted with a single-target location. Derive
  // this from the actual move, including new fixtures with no spread flag.
  const spread=['allAdjacent','allAdjacentFoes'].includes(move.target);
  const context={weather:f.weather||null,conditions:{},...(spread?{spreadTargets:move.target==='allAdjacent'?3:2}: {})},side=f.screen==='reflect'?{Reflect:1}:f.screen==='lightscreen'?{'Light Screen':1}:{};
  const view={field:context,ownSideConditions:{},opponent:{sideConditions:side}};
  const own=mon(attacker,a),full=mon(target,f.b,publicSheet([f.b],'full')[0]),open=mon(target,f.b,publicSheet([f.b],'open')[0]);
  // Explicitly do not leak actual stats into ordinary open-sheet estimator.
  delete open.stats;delete open.max;
  const referenceStats=championsStats(dex,f.b.species,f.b.evs,f.b.nature);
  const e=estimator(view,teams[0],3,true),start=performance.now(),fullEstimate=e.damage(own,full,move),openEstimate=e.damage(own,open,move),repeat=e.damage(own,full,move),ms=performance.now()-start;
  const rawMetrics=e.metrics(),rawFailures=[...e.failures];
  const legacy=estimator(view,teams[0],3,false,true),legacyEstimate=legacy.damage(own,full,move),legacyOpenEstimate=legacy.damage(own,open,move);
  const seq=f.survival||f.help?simulateSequence({board:[[own,mon(battle.sides[0].active[1],ally)],[full,null]],events:[...(f.help?[{side:0,slot:1,kind:'helpinghand',priority:5,move:'helpinghand'}]:[]),{side:0,slot:0,kind:'attack',move:move.id,targets:[{side:1,slot:0}]}],config:{precision:1},damageCorrections:true,field:context,sideConditions:[{},side],speed:p=>p?.stats?.spe||0,damage:(p,q,event,targetSide,ctx)=>e.damage(p,q,move,false,false,ctx)}):null;
  const cacheStable=repeat===fullEstimate;
  const from=battle.log.length;
  const commands=[fixtureMoveChoice(move,0,{mega:!!f.megaAttacker})+', '+fixtureMoveChoice(dex.moves.get(ally.moves[0]),1),fixtureMoveChoice(dex.moves.get(f.b.moves[0]),0,{mega:!!f.megaTarget})+', '+fixtureMoveChoice(dex.moves.get(other.moves[0]),1)];
  for(let i=0;i<2;i++){
   await stream.write('>p'+(i+1)+' '+commands[i]);
   const error=battle.sides[i].choice?.error;
   assertFixture(!error,'Fixture '+f.id+' p'+(i+1)+' rejected '+JSON.stringify(commands[i])+': '+error);
  }
  assertFixture(battle.log.length>from,'Fixture '+f.id+' produced no turn events; commands='+JSON.stringify(commands)+'; choices='+JSON.stringify(battle.sides.map(s=>({error:s.choice?.error,actions:s.choice?.actions?.length}))) );
  const log=publicLog(battle.log.slice(from)),afterHP=target.hp,directHit=captureLikelihood?directHitOracle(observerLog(battle.log.slice(from),'p2'),move.name,beforeHP,maxHP):null;
  const executed=log.some(l=>l.startsWith('|move|p1a:')&&l.split('|')[3]===move.name);
  const crit=log.some(l=>l.startsWith('|-crit|p2a:')),miss=log.some(l=>l.startsWith('|-miss|p1a:')),immune=log.some(l=>l.startsWith('|-immune|p2a:'));
  const targetDamageLines=log.filter(l=>l.startsWith('|-damage|p2a:'));
  const residual=targetDamageLines.some(l=>l.includes('[from]')),healed=log.some(l=>l.startsWith('|-heal|p2a:'));
  const exclude=!executed?'not-executed':crit?'critical-hit':miss?'miss':f.survival?'sequence-survival-effect':f.external?'sequence-helping-hand':residual||healed?'other-hp-change':null;
  const eligible=!exclude&&afterHP<=beforeHP;
  let evidence;if(captureEvidence){const tracker=new DoublesObservation('p1',dex,{optimizeObservation:true,captureDamageEvidence:true});for(const line of publicLog(battle.log))tracker.ingest(line);evidence=extractHistoricalDamage({view:tracker.snapshot({side:{pokemon:[]}}),dex,ownSets:teams[0],finalizeTail:true});}
  let likelihoodInput;if(captureLikelihood){likelihoodInput=['p1','p2'].map((side,i)=>{const tracker=new DoublesObservation(side,dex,{optimizeObservation:true,captureDamageEvidence:true});for(const line of observerLog(battle.log,side))tracker.ingest(line);return {perspective:side,ownSets:teams[i],opponentSheet:publicSheet(teams[1-i],'open'),evidence:extractHistoricalDamage({view:tracker.snapshot({side:{pokemon:[]}}),dex,ownSets:teams[i],finalizeTail:true}),truth:teams[1-i].map(s=>({species:s.species,sp:s.evs}))};});}
  return {...(captureLikelihood?{likelihoodInput,directHit}:{}),...(captureEvidence?{evidence}:{}),fixture:f.id,seed,move:move.id,attacker:a.species,target:f.b.species,beforeHP,afterHP,maxHP,executed,crit,miss,immune,exclude,log,fullEstimate,openEstimate,legacyEstimate,legacyOpenEstimate,legacyFull:compareDamage({estimate:legacyEstimate,maxHP,beforeHP,afterHP:Math.min(beforeHP,afterHP),eligible}),legacyOpen:compareDamage({estimate:legacyOpenEstimate,maxHP,beforeHP,afterHP:Math.min(beforeHP,afterHP),eligible}),sequence:seq?{expectedHP:seq.remaining[2].hp*maxHP,expectedAlive:seq.remaining[2].alive,actualHP:afterHP,actualAlive:Number(afterHP>0),eligible:executed&&!crit&&!miss,features:seq.features}:null,full:compareDamage({estimate:fullEstimate,maxHP,beforeHP,afterHP:Math.min(beforeHP,afterHP),eligible}),open:compareDamage({estimate:openEstimate,maxHP,beforeHP,afterHP:Math.min(beforeHP,afterHP),eligible}),calculator:rawMetrics,calculatorFailures:rawFailures,cacheStable,calculatorMs:ms,statsCheck:{engineHP:maxHP,formulaHP:referenceStats.hp},targetDamageLines};
 }finally{await stream.writeEnd();}
}
export async function auditDamage({samples=16,seed=2027,filter=''}={}){
 const selected=fixtures.filter(f=>!filter||f.id.includes(filter));if(!selected.length)throw Error('No matching fixtures');
 const rows=[],errors=[],start=performance.now();
 for(const f of selected)for(let i=0;i<samples;i++){try{rows.push(await runDamageFixture(f,(seed+i)>>>0));}catch(e){errors.push({fixture:f.id,seed:(seed+i)>>>0,error:String(e.stack||e)});}}
 const summarize=rs=>({full:summarizeDamage(rs.map(r=>r.full)),open:summarizeDamage(rs.map(r=>r.open)),legacyFull:summarizeDamage(rs.map(r=>r.legacyFull)),legacyOpen:summarizeDamage(rs.map(r=>r.legacyOpen)),sequence:rs.filter(r=>r.sequence?.eligible).map(r=>r.sequence).reduce((s,r)=>({n:s.n+1,absoluteHPErrorSum:s.absoluteHPErrorSum+Math.abs(r.expectedHP-r.actualHP),aliveBrierSum:s.aliveBrierSum+(r.expectedAlive-r.actualAlive)**2}),{n:0,absoluteHPErrorSum:0,aliveBrierSum:0}),fallbacks:rs.reduce((n,r)=>n+r.calculator.fallbacks,0),calls:rs.reduce((n,r)=>n+r.calculator.calls,0),hits:rs.reduce((n,r)=>n+r.calculator.hits,0),cacheFailures:rs.filter(r=>!r.cacheStable).length,hpStatMismatches:rs.filter(r=>r.statsCheck.engineHP!==r.statsCheck.formulaHP).length,meanCalculatorMs:rs.length?rs.reduce((n,r)=>n+r.calculatorMs,0)/rs.length:null});
 return {revision:DAMAGE_AUDIT_REVISION,config:{samples,seed,filter},planned:selected.length*samples,completed:rows.length,complete:errors.length===0,elapsedMs:performance.now()-start,summary:summarize(rows),fixtures:selected.map(f=>({id:f.id,...summarize(rows.filter(r=>r.fixture===f.id)),errors:errors.filter(e=>e.fixture===f.id).length})),errors,rows,notes:['Actual HP loss is an observed sampled outcome, not an exhaustive engine damage distribution. Critical hits and misses excluded from conditional roll comparison.','Full-sheet isolates known investments; open-sheet measures current combined formula/build assumptions. Survival and Helping Hand fixtures are excluded from raw-roll comparison; separate sequence expectations are compared with sampled engine outcomes.','Fixtures are mechanical, not team-legality tests. No simulator truth enters live action selection.']};
}
