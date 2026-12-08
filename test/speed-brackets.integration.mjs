// Deliberately isolated mechanical fixtures, not legal competitive team builds.
// Simulator truth and handler instrumentation never enter the observer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {championsDex as dex,ChampionsStreams,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {DEVELOPMENT_FORMAT} from '../src/teams/formats.mjs';
import {DoublesObservation} from '../src/battle/doubles-observation.mjs';
import {publicSheet,knowledgeID as id} from '../src/ai/doubles-knowledge.mjs';
import {extractSpeedEvidence,solveSpeedConstraints} from '../src/ai/doubles-speed-evidence.mjs';
import {entryAbilityBracket,residualEffectBracket} from '../src/ai/doubles-speed-brackets.mjs';
const set=(species,ability,spe,item='',move='Protect')=>({name:species,species,ability,item,moves:[move],nature:'Serious',level:50,evs:{hp:32,atk:Math.min(32,34-spe),def:Math.max(0,2-spe),spa:0,spd:0,spe},ivs:{hp:31,atk:31,def:31,spa:31,spd:31,spe:31}});
const fill=(xs)=>[...xs,...['Talonflame','Gastrodon','Gardevoir','Lucario','Dragonite','Weavile'].filter(s=>!xs.some(x=>x.species===s)).slice(0,6-xs.length).map(s=>set(s,dex.species.get(s).abilities[0],0))];
function publicLog(lines){const out=[];for(let i=0;i<lines.length;i++){if(lines[i].startsWith('|split|')){i+=2;if(lines[i])out.push(lines[i]);}else out.push(lines[i]);}return out;}
async function battleFixture(a,b,run){
 const teams={p1:fill(a),p2:fill(b)},stream=new ChampionsStreams.BattleStream({noCatch:true},dex),captures=[];
 try{
  await stream.write('>start '+JSON.stringify({formatid:DEVELOPMENT_FORMAT,seed:[7,12,23,41]}));
  const battle=stream.battle,original=battle.fieldEvent;
  assert.equal(typeof original,'function');
  battle.fieldEvent=function(eventid,targets){
   const record={eventid,turn:this.turn,handlers:null,nested:[],start:this.log.length},sort=this.speedSort;
   this.speedSort=function(list,cmp){
    const out=sort.call(this,list,cmp);
    if(record.handlers===null&&list.some(h=>h.effect&&h.effectHolder)){
     record.handlers=list.filter(h=>h.effectHolder?.side?.id&&h.effectHolder?.storedStats).map(h=>({effect:id(h.effect.id),side:h.effectHolder.side.id,species:id(h.effectHolder.species.name),order:h.order||4294967296,priority:h.priority||0,subOrder:h.subOrder||0,speed:h.speed,raw:h.effectHolder.storedStats.spe}));
    }else if(eventid==='Residual'&&list.length&&list.every(p=>p.side?.id&&p.storedStats)){
     record.nested.push(list.map(p=>({side:p.side.id,species:id(p.species.name),speed:p.speed,raw:p.storedStats.spe})));
    }
    return out;
   };
   try{return original.call(this,eventid,targets);}finally{this.speedSort=sort;record.log=publicLog(this.log.slice(record.start));captures.push(record);}
  };
  await stream.write(['p1','p2'].map(side=>'>player '+side+' '+JSON.stringify({name:side,team:ChampionsTeams.pack(teams[side])})).join('\n'));
  await stream.write('>p1 team 1234\n>p2 team 1234');
  assert.equal(battle.turn,1,'expected opening leads');
  const observe=()=>{
   const tracker=new DoublesObservation('p1',dex);for(const line of publicLog(battle.log))tracker.ingest(line);
   const view={perspective:'p1',sheetMode:'open',battleEvents:tracker.battleEvents,opponent:{pokemon:publicSheet(teams.p2).map(sheet=>({species:sheet.species,sheet}))}};
   const r=extractSpeedEvidence({dex,view,sets:teams.p1});
   assert.equal(solveSpeedConstraints(r.relations).contradictions.length,0);
   for(const e of r.relations){
    const truth=(key,species)=>{const t=teams[key.split(':')[0]].find(t=>id(t.species)===id(species));assert.ok(t,'registered species '+species);return '100:'+t.evs.spe;};
    const x=e.earlierSpeeds[truth(e.earlier,e.earlierRegistered)],y=e.laterSpeeds[truth(e.later,e.laterRegistered)];
    assert.ok(Number.isFinite(x)&&Number.isFinite(y)&& (e.trickRoom?x<=y:x>=y),JSON.stringify({raw:e.raw,x,y,kind:e.kind}));
    if(!e.abilities&&!e.effects)continue;
    const entry=!!e.abilities,ids=e.abilities||e.effects.map(x=>x.split(':')[1]);
    const match=(h,side,species)=>h.side===side.split(':')[0]&&h.species===id(species);
    const weather=e.bracket.category.startsWith('weather-tick:');
    const found=captures.some(c=>{
     if(c.eventid!==(entry?'SwitchIn':'Residual')||c.turn!==e.turn||!e.raw.every(l=>c.log.includes(l)))return false;
     const lists=weather?c.nested:[c.handlers||[]];
     return lists.some(list=>{
      const i=list.findIndex(h=>match(h,e.earlier,e.earlierSpecies)&&(weather||h.effect===ids[0])),j=list.findIndex(h=>match(h,e.later,e.laterSpecies)&&(weather||h.effect===ids[1]));
      if(i<0||j<=i)return false;
      const a=list[i],b=list[j];
      if(!weather&&(a.order!==e.bracket.order||a.priority!==e.bracket.priority||b.order!==e.otherBracket.order||b.priority!==e.otherBracket.priority))return false;
      // SwitchIn subtracts a fractional field-position tie-break from cached
      // action Speed. Ceil recovers the signed integer, including Trick Room.
      return entry?Math.ceil(a.speed)===(e.trickRoom?-x:x)&&Math.ceil(b.speed)===(e.trickRoom?-y:y):a.speed===(e.trickRoom?-x:x)&&b.speed===(e.trickRoom?-y:y);
     });
    });
    assert.ok(found,'no matching actual sorted handler pair: '+JSON.stringify({raw:e.raw,kind:e.kind,bracket:e.bracket,x,y}));
   }
   return r;
  };
  await run({battle,stream,observe,captures});
 }finally{await stream.writeEnd();}
}
test('pinned SwitchIn metadata inventory and actual mixed public ability order',async()=>{
 await battleFixture([set('Charizard','Frisk',32,'Choice Scarf'),set('Incineroar','Intimidate',0)],[set('Sneasler','Pressure',20,'Leftovers'),set('Garchomp','Drought',20,'Sitrus Berry')],async({battle,observe})=>{
  let checked=0;const p=battle.sides[0].active[0];
  for(const a of dex.abilities.all().filter(a=>a.exists)){
   const cb=battle.getCallback(p,a,'onSwitchIn'),b=entryAbilityBracket(dex,a.id);
   if(typeof cb!=='function'||typeof a.onAnySwitchIn==='function'){assert.equal(b,null,a.id);continue;}
   assert.ok(b,a.id);const actual=battle.resolvePriority({effect:a,callback:cb,state:p.abilityState,end:null,effectHolder:p},'onSwitchIn');
   assert.equal(b.order,actual.order||4294967296,a.id);assert.equal(b.priority,actual.priority||0,a.id);checked++;
  }
  assert.ok(checked>10);
  const r=observe();for(const name of ['frisk','pressure','intimidate','drought'])assert.ok(r.announcements[name],name);
  const edge=r.relations.find(e=>e.abilities?.join(',')==='frisk,pressure');assert.ok(edge,'Scarf Frisk must precede Pressure');assert.equal(edge.earlierSpeeds['100:32'],228);assert.equal(edge.laterSpeeds['100:20'],160);assert.equal(edge.speedBasis,'cached-entry-effective');
 });
});
test('different weather and terrain setter announcements share compatible entry brackets',async()=>{
 await battleFixture([set('Incineroar','Sand Stream',0),set('Garchomp','Grassy Surge',20)],[set('Sneasler','Snow Warning',32),set('Charizard','Drought',12)],async({observe})=>{
  const r=observe();for(const name of ['sandstream','grassysurge','snowwarning','drought'])assert.ok(r.announcements[name],name);
  assert.ok(r.relations.some(e=>e.abilities?.includes('grassysurge')&&e.abilities.includes('drought')));
 });
});
for(const room of [false,true])test('actual residual handler order and compatible effects'+(room?' under Trick Room':''),async()=>{
 await battleFixture([set('Incineroar','Grassy Surge',0,'Leftovers'),set('Sneasler','Pressure',32,'Black Sludge')],[set('Garchomp','Sand Stream',12,'Leftovers'),set('Rotom-Wash','Pressure',8,'Black Sludge')],async({battle,stream,observe})=>{
  const p=battle.sides[0].active[0];
  for(const [type,effects] of [['ability',dex.abilities.all()],['item',dex.items.all()]]){
   for(const e of effects.filter(e=>e.exists&&typeof e.onResidual==='function')){
    const b=residualEffectBracket(dex,type,e.id),h=battle.resolvePriority({effect:e,callback:e.onResidual,state:type==='ability'?p.abilityState:p.itemState,end:null,effectHolder:p},'onResidual');
    assert.equal(b.order,h.order||4294967296,e.id);assert.equal(b.priority,h.priority||0,e.id);
   }
  }
  for(const side of battle.sides)for(const q of side.active)q.hp=Math.floor(q.maxhp/2);
  assert.ok(p.setStatus('psn'));assert.ok(battle.sides[1].active[0].setStatus('tox'));assert.ok(battle.sides[1].active[1].setStatus('brn'));
  if(room)assert.ok(battle.field.addPseudoWeather('trickroom',p));
  await stream.write('>p1 move 1, move 1\n>p2 move 1, move 1');
  assert.equal(battle.turn,2);
  const r=observe(),res=r.relations.filter(e=>e.kind==='residual-order');
  assert.ok(res.length,'no residual evidence');assert.ok(res.some(e=>e.effects.includes('condition:grassyterrain')&&e.effects.some(x=>x.startsWith('item:'))));
  assert.ok(res.some(e=>e.effects.includes('condition:tox')&&e.effects.includes('condition:psn')));
  assert.ok(res.some(e=>e.bracket.category==='weather-tick:sandstorm'));
  assert.ok(res.every(e=>e.trickRoom===room));
  assert.ok(r.rejected.some(e=>e.reason==='different-residual-bracket'));
 });
});
test('Supreme Overlord and other publicly announcing abilities in a forced replacement batch',async()=>{
 await battleFixture([set('Sneasler','Pressure',32,'','Explosion'),set('Incineroar','Intimidate',0,'','Splash'),set('Kingambit','Supreme Overlord',0),set('Rotom-Wash','Pressure',16)],[set('Garchomp','Pressure',0,'','Splash'),set('Charizard','Blaze',0,'','Splash'),set('Incineroar','Intimidate',12),set('Sneasler','Frisk',24,'Leftovers')],async({battle,stream,observe})=>{
  for(const side of battle.sides)for(const p of side.active)if(p.species.id!=='sneasler')p.hp=1;
  await stream.write('>p1 move 1, move 1\n>p2 move 1, move 1');
  assert.equal(battle.requestState,'switch');
  await stream.write('>p1 switch 3, switch 4\n>p2 switch 3, switch 4');
  const r=observe();assert.ok(r.announcements.supremeoverlord);assert.ok(r.relations.some(e=>e.kind==='replacement-ability'&&e.abilities.includes('supremeoverlord')));
 });
});
