import {decisionConfig,normalizeBattlerProfile} from '../battler-profile.mjs';
import {fraction,scoreAttributeFeatures,rankAttributeRows,weightedResponses,speedEstimate,actsBefore} from './doubles-attribute-evaluation.mjs';
const id=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const live=p=>!!p&&!p.fainted&&(p.hp??100)>0;
const hp=p=>p?(p.hp??100)/100:0;
const protect=new Set(['protect','detect','spikyshield','kingsshield','banefulbunker','silktrap','burningbulwark']);
const setup=new Set(['swordsdance','dragondance','nastyplot','calmmind','bulkup','quiverdance','agility','shellsmash']);
const speedMoves=new Set(['tailwind','trickroom','icywind','electroweb','thunderwave','bulldoze']);
const supportMoves=new Set(['fakeout','followme','ragepowder','helpinghand','wideguard','quickguard','partingshot','willowisp','taunt']);
const proxies={Normal:['Body Slam','Hyper Voice'],Fire:['Flare Blitz','Flamethrower'],Water:['Liquidation','Surf'],Electric:['Wild Charge','Thunderbolt'],Grass:['Seed Bomb','Energy Ball'],Ice:['Ice Spinner','Ice Beam'],Fighting:['Close Combat','Aura Sphere'],Poison:['Poison Jab','Sludge Bomb'],Ground:['Earthquake','Earth Power'],Flying:['Brave Bird','Air Slash'],Psychic:['Zen Headbutt','Psychic'],Bug:['X-Scissor','Bug Buzz'],Rock:['Rock Slide','Power Gem'],Ghost:['Shadow Claw','Shadow Ball'],Dragon:['Dragon Claw','Dragon Pulse'],Dark:['Crunch','Dark Pulse'],Steel:['Iron Head','Flash Cannon'],Fairy:['Play Rough','Moonblast']};
const spreadTarget=t=>['allAdjacentFoes','allAdjacent','all'].includes(t);
function potentialMoves(p,dex,c){
 const known=(p.revealedMoves||[]).map(m=>({move:dex.moves.get(m),source:'revealed'})).filter(x=>x.move.exists&&x.move.category!=='Status');
 const sp=dex.species.get(p.species),physical=(sp.baseStats?.atk||0)>=(sp.baseStats?.spa||0);
 // Generic type-based threat proxies, not asserted learnset entries.
 const hypothetical=(p.types||sp.types||[]).map(t=>({move:dex.moves.get(proxies[t]?.[physical?0:1]||''),source:'type proxy'})).filter(x=>x.move.exists&&x.move.category!=='Status'&&!known.some(y=>y.move.id===x.move.id));
 return [...known,...hypothetical.slice(0,c.hypotheses)].slice(0,6);
}
function speed(p,view,dex,c,own){return speedEstimate(p,dex.species.get(p.species).baseStats?.spe||80,own?view.ownSideConditions:view.opponent.sideConditions,view.field,c.speed,own);}
function coverage(p,q,dex){
 const types=p.types||dex.species.get(p.species).types||[],enemy=q.types||dex.species.get(q.species).types||[];
 return Math.max(0,...types.map(t=>enemy.reduce((v,e)=>v*(dex.getImmunity(t,e)?2**dex.getEffectiveness(t,e):0),1)));
}
function preview({view,actions,sets,dex,c,r,profile,diagnostics}){
 const foes=view.opponent.pokemon||[],lookup=p=>sets.find(s=>id(s.species)===id(p.species)),mons=view.own;
 const qualities=mons.map(p=>{const s=lookup(p),stats=dex.species.get(p.species).baseStats||{},support=(s?.moves||[]).some(m=>supportMoves.has(id(m))||speedMoves.has(id(m)));
  const match=foes.length?foes.reduce((n,q)=>n+coverage(p,q,dex)-.6*coverage(q,p,dex),0)/foes.length:0;
  return {match,support,speed:(stats.spe||80)/200,mega:!!dex.items.get(p.item||'').megaStone};});
 const cheap=actions.map(a=>({a,score:(a.slots||[]).reduce((n,i,j)=>n+(j<2?1:.6)*(qualities[i].speed+.2*Number(qualities[i].support)),0)})).sort((a,b)=>b.score-a.score);
 // Collapse equivalent lead/reserve orderings for the expensive evaluation.
 const unique=new Map();for(const row of cheap){const s=row.a.slots||[],key=[s.slice(0,2).sort().join(','),s.slice(2).sort().join(',')].join('|');if(!unique.has(key))unique.set(key,row);}
 const candidates=[...unique.values()].slice(0,c.previewCap).map(({a,score})=>{const s=a.slots||[],lead=s.slice(0,2),team=s.map(i=>qualities[i]),coverageValue=foes.reduce((n,q)=>n+Math.max(...s.map(i=>coverage(mons[i],q,dex))),0)/Math.max(1,foes.length),match=team.reduce((n,x)=>n+x.match,0)/4;
  const synergy=lead.some(i=>qualities[i].support)&&lead.some(i=>!qualities[i].support)?.25:0,mega=team.some(x=>x.mega)?.08:0;
  const components={opening:score*.3,matchup:match*(.4+.6*c.selection),coverage:coverageValue*.18,leadSynergy:synergy*(.4+.6*c.coordination),mega};
  return {actionId:a.id,label:a.label,score:Object.values(components).reduce((n,x)=>n+x,0),components,noiseAmplitude:.02+.30*(1-c.selection)};});
 const rows=rankAttributeRows(candidates,c,r);
 return {actionId:rows[0].actionId,metrics:{calls:0,fallbacks:0,hits:0,expanded:actions.length,retained:rows.length,responses:0},...(diagnostics?{profile,config:c,weights:{selection:c.selection},candidates:rows.slice(0,12)}:{})};
}
function predict(view,est,dex,c){
 return view.activeOpp.map((p,i)=>{
  if(!live(p))return [];
  const rows=[];
  for(const {move:m,source} of potentialMoves(p,dex,c)){
   const targets=view.activeOwn.flatMap((q,j)=>live(q)?[{slot:j,...est.damage(p,q,m,true)}]:[]);
   if(spreadTarget(m.target)){if(targets.length)rows.push({kind:'attack',move:m.name,priority:m.priority||0,targets,source,weight:.06+targets.reduce((n,t)=>n+t.damage+.5*t.ko,0)});}
   else for(const t of targets)rows.push({kind:'attack',move:m.name,priority:m.priority||0,targets:[t],source,weight:.04+t.damage+.5*t.ko});
  }
  if((p.revealedMoves||[]).some(m=>protect.has(id(m))))rows.push({kind:'protect',weight:.12+.20*(1-hp(p)),source:'revealed'});
  const bench=view.opponent.pokemon.filter(q=>live(q)&&!q.active&&q.seen&&!view.activeOpp.some(p=>p?.id===q.id));
  if(bench.length){const q=bench.sort((a,b)=>hp(b)-hp(a))[0];rows.push({kind:'switch',target:q,weight:.06+.22*(1-hp(p)),source:'observed reserve'});}
  // A low-prediction trainer considers fewer plausible responses; the personality
  // setting controls how much it acts on anticipated protection/switching.
  const scaled=rows.map(x=>({...x,weight:x.weight*(x.kind==='attack'?1:.35+1.3*c.anticipation)}));
  return weightedResponses(scaled,c.responseCap);
 });
}
function jointFeatures(a,individuals,view,est,dex,c,predictions){
 const parts=a.parts,foes=view.activeOpp,own=view.activeOwn,features={damage:0,ko:0,incoming:0,friendlyFire:0,coordination:0,support:0,setup:0,switching:0,resources:0};
 const details=[];
 for(const [i,p] of parts.entries()){
  const x=individuals[i],mon=own[i],m=p.kind==='move'?dex.moves.get(p.move):null,other=parts[1-i],partner=own[1-i];
  if(p.kind==='pass')continue;
  let incoming=0,incomingKO=0;
  const switched=p.kind==='switch'?view.own[p.teamSlot]:null,recipient=switched||mon;
  if(!view.forced&&live(recipient))for(const [j,rows] of predictions.entries())for(const response of rows){
   if(response.kind!=='attack')continue;
   const original=response.targets.find(t=>t.slot===i);if(!original)continue;
   const d=switched?est.damage(foes[j],recipient,dex.moves.get(response.move),true):original;
   let factor=1;
   if(m&&protect.has(m.id))factor=.08;
   if(m&&m.id==='wideguard'&&response.targets.length>1)factor=.15;
   if(other.kind==='move'&&id(other.move)==='wideguard'&&response.targets.length>1)factor=Math.min(factor,.15);
   if(m&&m.id==='fakeout'&&p.targetLoc===j+1&&!mon.lastMove&&!foes[j]?.types?.includes('Ghost'))factor*=.35+.45*(1-c.mechanics);
   const ourPriority=m?.priority||0,first=m&&mon?actsBefore(speed(mon,view,dex,c,true),speed(foes[j],view,dex,c,false),ourPriority,response.priority,!!(view.field.conditions['Trick Room']||view.field.conditions.TrickRoom),c.speed):0;
   const earlyKO=(x.targets||[]).find(t=>t.i===j)?.ko||0;
   factor*=1-first*earlyKO;
   incoming+=response.weight*d.damage*factor;incomingKO+=response.weight*d.ko*factor;
  }
  const survival=1-fraction(incomingKO)*(.5+.5*c.speed);
  if(p.kind==='switch'){
   const currentThreat=predictions.reduce((sum,rows)=>sum+rows.reduce((n,r)=>n+r.weight*(r.targets?.find(t=>t.slot===i)?.damage||0),0),0);
   const matchup=switched&&live(switched)?foes.filter(live).reduce((n,q)=>n+coverage(switched,q,dex)-.65*coverage(q,switched,dex),0)/Math.max(1,foes.filter(live).length):0;
   const gain=switched&&live(switched)?(hp(switched)-hp(mon))*.10+(.25+.55*c.switching)*(currentThreat-incoming)+.12*matchup*(.4+.6*c.switching):-.4;
   features.switching+=gain-(view.forced?0:.07);features.incoming+=incoming+.35*fraction(incomingKO);details.push({slot:i,action:p.label,incoming,incomingKO,switchGain:gain});continue;
  }
  for(const t of x.targets||[]){
   const responses=predictions[t.i]||[],block=responses.reduce((n,r)=>n+(r.kind==='protect'?r.weight:0),0),swap=responses.reduce((n,r)=>n+(r.kind==='switch'?r.weight:0),0);
   const replacement=responses.find(r=>r.kind==='switch')?.target;
   const alt=replacement&&live(mon)&&m?est.damage(mon,replacement,m).damage:t.damage;
   const expected=(t.damage*(1-swap)+alt*swap)*(1-block)*survival;
   features.damage+=Math.min(hp(foes[t.i]),expected);features.ko+=t.ko*(1-block)*(1-swap)*survival;
  }
  let ff=x.allyDamage||0;if(other.kind==='move'&&protect.has(id(other.move)))ff*=.08;
  features.friendlyFire+=ff;
  let util=x.utility||0;
  if(m&&setup.has(m.id)){const boosts=Object.values(mon?.boosts||{}).reduce((n,v)=>n+Math.max(0,v),0);features.setup+=util*survival*(.4+.6*c.endgame)*Math.max(0,1-boosts/6);util=0;}
  if(m&&speedMoves.has(m.id)){util*=.35+.85*c.speed;const allyFaster=live(partner)&&foes.filter(live).every(q=>speed(partner,view,dex,c,true)>speed(q,view,dex,c,false));if(allyFaster&&m.id==='tailwind')util*=.35;}
  if(m&&protect.has(m.id)){util*=.3;const before=mon?.lastMove;if(protect.has(id(before)))util-=.18;}
  if(m?.id==='fakeout'&&mon?.lastMove)util-=.2;
  if(m?.heal)util*=survival;
  features.support+=util*survival;
  features.incoming+=incoming+.35*fraction(incomingKO);
  if(p.mega){features.resources+=.035*(1-c.resources)*(own.filter(live).length>1?1:0);}
  if(m&&p.pp!=null&&p.pp<=2&&!m.heal)features.resources+=.015*c.resources;
  details.push({slot:i,action:p.label,incoming,incomingKO,survival,damage:x.targets,utility:util});
 }
 // Coordination: account for joint targeting, protection and support.
 const [x,y]=individuals;
 for(const i of [0,1]){const d=x.targets.find(t=>t.i===i),e=y.targets.find(t=>t.i===i);if(d&&e){const remaining=hp(foes[i]);features.coordination-=Math.max(0,d.damage+e.damage-remaining);if(d.damage<remaining&&e.damage<remaining&&d.damage+e.damage>=remaining)features.coordination+=.30;if(d.ko>.95&&e.ko>.95)features.coordination-=.40;}}
 if(id(parts[0].move)==='helpinghand'&&y.targets.length)features.coordination+=.22*y.targets.reduce((n,t)=>n+t.damage,0);
 if(id(parts[1].move)==='helpinghand'&&x.targets.length)features.coordination+=.22*x.targets.reduce((n,t)=>n+t.damage,0);
 if(parts.every(p=>p.kind==='switch')&&!view.forced)features.switching-=.10;
 return {features,details};
}
export function chooseAttributeDoubles({view,actions,sets,r,profile,dex,est,individual,diagnostics=false}){
 profile=normalizeBattlerProfile(profile);const c=decisionConfig(profile);
 if(view.phase==='preview')return preview({view,actions,sets,dex,c,r,profile,diagnostics});
 const predictions=view.forced?[[],[]]:predict(view,est,dex,c),scored=new Map();
 for(const a of actions)for(const p of a.parts||[])if(!scored.has(p.slot+':'+p.id))scored.set(p.slot+':'+p.id,individual(p,view,est));
 // Alpha.4 scores every legal pair; alpha.5 will prune before expensive evaluation.
 const rows=actions.map(a=>{if(!a.parts)return {actionId:a.id,score:-10,components:{fallback:-10},noiseAmplitude:0};
 const xs=a.parts.map(p=>scored.get(p.slot+':'+p.id)),{features,details}=jointFeatures(a,xs,view,est,dex,c,predictions),sc=scoreAttributeFeatures(features,c);
 return {actionId:a.id,label:a.label,...sc,features,...(diagnostics?{details}:{})};});
 const ranked=rankAttributeRows(rows,c,r),chosen=ranked[0];
 return {actionId:chosen.actionId,metrics:{...est.metrics(),expanded:actions.length,retained:Math.min(12,ranked.length),responses:predictions.reduce((n,x)=>n+x.length,0)},...(diagnostics?{profile,config:c,weights:chosen.weights,predictions,candidates:ranked.slice(0,12)}:{})};
}
