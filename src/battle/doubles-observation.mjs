import {condition,speciesOf} from './requests.mjs';
import {eventBefore,eventAfter} from './doubles-events.mjs';
import {createLogSummary,updateLogSummary,copyLogSummary} from './doubles-log-summary.mjs';
import {sameSpeciesFamily,speciesFamily,findRegisteredForm} from './form-identity.mjs';
const moveKey=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const clean=x=>String(x||'').replace(/^(move|ability|item): /,'');
const identName=x=>String(x||'').split(': ').slice(1).join(': ');
export class DoublesObservation{
 constructor(side,dex,{optimizeObservation=false,captureDamageEvidence=false}={}){this.captureDamageEvidence=captureDamageEvidence;this.optimizeObservation=optimizeObservation;this.logSummary=optimizeObservation?createLogSummary(side):null;this.side=side;this.dex=dex;this.enemy=side==='p1'?'p2':'p1';this.turn=0;this.log=[];this.battleEvents=[];this.ownIdentities=new Map();this.entryBackups={p1:[null,null],p2:[null,null]};this.own=[];this.roster=[];this.board={p1:[null,null],p2:[null,null]};this.fieldStarts={};this.field={weather:null,conditions:{}};this.sides={p1:{},p2:{}};}
 types(species){return this.dex.species.get(species).types||[];}
 ingest(line){
 if(!line.startsWith('|')||/^\|(request|split|debug|showteam|t:)\|/.test(line))return;
 this.log.push(line);if(this.logSummary)updateLogSummary(this.logSummary,line);const event=eventBefore(this,line);try{this.applyLine(line);}finally{eventAfter(this,event);}
 }
 applyLine(line){const [,tag,a,b,c,...tail]=line.split('|'),side=String(a||'').slice(0,2),slot=String(a||'')[2]==='b'?1:0,board=this.board[side];
 if(tag==='turn'){this.turn=Number(a);return;}
 if(tag==='poke'&&side===this.enemy){const species=speciesOf(b);this.roster.push({id:'opp-'+this.roster.length,species,registeredSpecies:species,persistentSpecies:species,types:this.types(species),hp:null,seen:false,revealedMoves:[],boosts:{},volatiles:{}});return;}
 if(tag==='-weather'){this.field.weather=a==='none'?null:a;return;}
 if(tag==='-clearallboost'){for(const p of Object.values(this.board).flat())if(p)p.boosts={};return;}
 if(tag==='-fieldstart'||tag==='-fieldend'){const key=clean(a);if(tag==='-fieldstart'){this.field.conditions[key]=true;const of=[b,c,...tail].find(t=>String(t||'').startsWith('[of] '));this.fieldStarts[key]={turn:this.turn,side:of?of.slice(5,7):null};}else{delete this.field.conditions[key];delete this.fieldStarts[key];}return;}
 if(board&&(tag==='-sidestart'||tag==='-sideend')){if(tag==='-sidestart')this.sides[side][clean(b)]=(this.sides[side][clean(b)]||0)+1;else delete this.sides[side][clean(b)];return;}
 if(!board)return;
 if(tag==='swap'){const dest=Number(b);if(Number.isInteger(dest)&&dest>=0&&dest<board.length){[board[slot],board[dest]]=[board[dest],board[slot]];if(board[slot])board[slot].slot=slot;if(board[dest])board[dest].slot=dest;[this.entryBackups[side][slot],this.entryBackups[side][dest]]=[this.entryBackups[side][dest],this.entryBackups[side][slot]];}return;}
 if(['switch','drag','replace'].includes(tag)){
 const old=board[slot],species=speciesOf(b),name=identName(a),replacement=tag==='replace',disguise=replacement&&old?structuredClone(old):null;
 // Illusion reveal replaces the apparent occupant; restore the decoy's pre-entry
 // roster data, rather than attributing its HP, moves or form history to the decoy.
 if(disguise){const backup=this.entryBackups[side][slot];if(backup?.p===old){if(backup.created){const j=this.roster.indexOf(old);if(j>=0)this.roster.splice(j,1);for(const [key,value] of this.ownIdentities)if(value===old)this.ownIdentities.delete(key);}else{for(const key of Object.keys(old))delete old[key];Object.assign(old,backup.state);}}else old.active=false;}
 else if(old){const temporary=old.transformed||old.formTemporary;old.active=false;old.boosts={};old.volatiles={};old.hpLastSeen=true;old.transformed=false;old.formTemporary=false;delete old.transformTargetId;delete old.transformedMoves;delete old.identityUncertain;old.species=old.persistentSpecies||old.registeredSpecies||old.species;old.types=this.types(old.species);if(temporary)old.revealedAbility=old.persistentAbility??old.registeredAbility;}
 const ownKey=name+'|'+speciesFamily(this.dex,species);
 const available=this.roster.filter(x=>!x.active),named=available.filter(x=>x.name===name&&sameSpeciesFamily(this.dex,x.registeredSpecies||x.species,species)),exact=available.filter(x=>!x.seen&&moveKey(x.registeredSpecies||x.species)===moveKey(species)),family=available.filter(x=>!x.seen&&sameSpeciesFamily(this.dex,x.registeredSpecies||x.species,species)),parent=findRegisteredForm(this.dex,{species},available.filter(x=>!x.seen));
 let p=side===this.enemy?(named.length===1?named[0]:exact.length===1?exact[0]:parent||(family.length===1?family[0]:null)):null;
 if(side===this.side)p=this.ownIdentities.get(ownKey)||null;
 const created=!p;if(!p){p={id:side+'-'+slot+'-'+this.turn+'-'+name+'-'+this.log.length,species,registeredSpecies:species,persistentSpecies:species,revealedMoves:[],boosts:{},volatiles:{}};if(side===this.enemy)this.roster.push(p);else this.ownIdentities.set(ownKey,p);}
 this.entryBackups[side][slot]={p,created,state:structuredClone(p)};
 p.observationId=p.id;p.registeredSpecies??=species;p.persistentSpecies??=p.registeredSpecies;
 Object.assign(p,{species,name,types:this.types(species),level:Number(String(b).match(/, L(\d+)/)?.[1]||50),...condition(c),seen:true,active:true,hpLastSeen:false,boosts:disguise?.boosts||{},volatiles:disguise?.volatiles||{},slot,lastMove:disguise?.lastMove||'',enteredTurn:disguise?.enteredTurn??this.turn,moveUses:p.moveUses||{},transformed:false,formTemporary:false,entryMoves:[]});
 if(disguise){p.entryMoves=[...(disguise.entryMoves||[])];p.revealedMoves=[...new Set([...p.revealedMoves,...(disguise.entryMoves||[])])];p.identityCorrected=true;p.disguiseObservationId=disguise.observationId;}
 // An explicit entry form supersedes the previous temporary form; only
 // detailschange or a known persistent entry updates persistentSpecies.
 const form=this.dex.species.get(species);if(form.isMega||form.forme?.startsWith('Mega')){p.mega=true;p.persistentSpecies=species;p.persistentAbility=form.abilities?.[0];p.revealedAbility=p.persistentAbility;}
 // A public roster with an unused possible Illusion user cannot certify the apparent identity.
 if(side===this.enemy&&!replacement&&this.roster.some(x=>x!==p&&!x.active&&!x.fainted&&Object.values(this.dex.species.get(x.registeredSpecies||x.species).abilities||{}).some(a=>moveKey(a)==='illusion')))p.identityUncertain=true;else delete p.identityUncertain;
 board[slot]=p;return;
 }
 const p=board[slot];if(!p)return;
 if(tag==='move'){p.lastMove=b;const observedMoves=p.transformed?(p.transformedMoves??=[]):p.revealedMoves;if(!observedMoves.includes(b))observedMoves.push(b);if(!p.transformed&&!p.entryMoves?.includes(b))(p.entryMoves??=[]).push(b);if(![c,...tail].some(x=>x?.startsWith('[from] move:'))){p.moveUses??={};const k=moveKey(b);p.moveUses[k]=(p.moveUses[k]||0)+1;}}
 if(tag==='-damage'||tag==='-heal'||tag==='-sethp'){const update=condition(b);if(update.hp!=null||update.fainted)Object.assign(p,update);if(tag==='-sethp'&&/^p[12][ab]: /.test(c||'')){const q=this.board[c.slice(0,2)]?.[c[2]==='b'?1:0],other=condition(tail[0]);if(q&&(other.hp!=null||other.fainted))Object.assign(q,other);}}
 if(tag==='faint'){p.hp=0;p.fainted=true;p.active=false;}
 if(tag==='-status')p.status=b;if(tag==='-curestatus')p.status=null;
 // Move attempts spent asleep: the AI's chance that it wakes (doubles-status-moves.mjs).
 if(tag==='-status'&&b==='slp')p.sleepChecks=0;if(tag==='cant'&&b==='slp')p.sleepChecks=(p.sleepChecks||0)+1;if(tag==='-curestatus')delete p.sleepChecks;
 if(tag==='-item'){p.revealedItem=b;p.itemRemoved=false;}if(tag==='-enditem'){p.revealedItem=b;p.itemRemoved=true;}
 if(tag==='-ability'){p.revealedAbility=b;if(!p.transformed&&!p.formTemporary&&!p.registeredAbility&&Object.values(this.dex.species.get(p.registeredSpecies||p.species).abilities||{}).map(moveKey).includes(moveKey(b)))p.registeredAbility=b;}
 if(tag==='-boost'||tag==='-unboost')p.boosts[b]=Math.max(-6,Math.min(6,(p.boosts[b]||0)+(tag==='-boost'?1:-1)*Number(c)));
 if(tag==='-setboost')p.boosts[b]=Number(c);if(tag==='-clearboost')p.boosts={};
 if(tag==='-clearnegativeboost'||tag==='-clearpositiveboost')for(const [k,v] of Object.entries(p.boosts))if(tag==='-clearnegativeboost'?v<0:v>0)delete p.boosts[k];
 if(tag==='-invertboost')for(const k of Object.keys(p.boosts))p.boosts[k]=-p.boosts[k];
 if(tag==='-start'){if(clean(b)==='typechange')p.types=String(c).split('/');else p.volatiles[clean(b)]=clean(b)==='Disable'&&c?moveKey(clean(c)):true;}if(tag==='-end')delete p.volatiles[clean(b)];
 if(['detailschange','-formechange'].includes(tag)){
 const previous=p.species;p.species=speciesOf(b);p.types=this.types(p.species);
 const form=this.dex.species.get(p.species),mega=form.isMega||form.forme?.startsWith('Mega');
 if(!p.transformed){
  if(tag==='detailschange'||mega){p.persistentSpecies=p.species;p.formTemporary=false;}
  else p.formTemporary=moveKey(p.species)!==moveKey(p.persistentSpecies);
  // Use the new form's unique natural ability when the old natural ability
  // is no longer possible; preserve observed acquired abilities otherwise.
  const oldAbilities=Object.values(this.dex.species.get(previous).abilities||{}).map(moveKey),next=Object.values(form.abilities||{}),known=moveKey(p.revealedAbility||p.persistentAbility||p.registeredAbility);
  if(mega||next.length===1&&oldAbilities.includes(known)&&!next.map(moveKey).includes(known))p.revealedAbility=next[0]||p.revealedAbility;
  if(tag==='detailschange'||mega)p.persistentAbility=p.revealedAbility;
  if(mega)p.mega=true;
 }
 }
 if(tag==='-transform'){
  const target=this.board[String(b||'').slice(0,2)]?.[String(b||'')[2]==='b'?1:0];
  p.transformed=true;p.volatiles.transform=true;p.transformTargetId=target?.observationId||target?.id||null;p.transformedMoves=target?[...(target.revealedMoves||[])]:[];
  if(target){p.species=target.species;p.types=[...target.types];p.boosts={...target.boosts};p.revealedAbility=target.revealedAbility;}
 }
 if(tag==='-mega'){p.mega=true;p.revealedItem=c||p.revealedItem;}
 for(const t of [c,...tail])if(t?.startsWith('[from] ability: ')&&!tail.some(x=>x.startsWith('[of]')))p.revealedAbility=t.slice(16);
 }
 snapshot(req){
 const own=(req.side?.pokemon||[]).map((p,i)=>{const requestSpecies=speciesOf(p.details),matches=this.board[this.side].filter(x=>x?.name===identName(p.ident)&&(sameSpeciesFamily(this.dex,x.registeredSpecies||x.species,requestSpecies)||sameSpeciesFamily(this.dex,x.species,requestSpecies))),observed=p.active&&matches.length===1?matches[0]:null,prior=this.ownIdentities.get(identName(p.ident)+'|'+speciesFamily(this.dex,requestSpecies)),registeredSpecies=observed?.registeredSpecies||prior?.registeredSpecies||requestSpecies,species=observed?.species||(!p.active&&prior?.persistentSpecies&&sameSpeciesFamily(this.dex,prior.persistentSpecies,requestSpecies)?prior.persistentSpecies:requestSpecies);return {...(observed||{}),id:'own-'+i,teamSlot:i,name:identName(p.ident),registeredSpecies,persistentSpecies:observed?.persistentSpecies||prior?.persistentSpecies||registeredSpecies,requestSpecies,species,types:observed?.types||this.types(species),level:50,...condition(p.condition),active:!!p.active,itemRemoved:!p.item,item:p.item||'',itemName:p.item?this.dex.items.get(p.item).name:'',ability:p.ability||p.baseAbility||'',stats:p.stats,moves:p.moves||[],boosts:observed?.boosts||{},volatiles:observed?.volatiles||{}};});
 // Private request order is authoritative, including fainted slots. Never compact
 // the active array or shift a surviving slot-B Pokémon into slot A.
 const activeOwn=[0,1].map(i=>own[i]?.active?own[i]:null);
 const current={gameType:'doubles',turn:this.turn,phase:req.teamPreview?'preview':req.forceSwitch?.some(Boolean)?'switch':'move',forced:!!req.forceSwitch?.some(Boolean),own,activeOwn,activeOpp:this.board[this.enemy],opponent:{pokemon:this.roster,sideConditions:this.sides[this.enemy]},ownSideConditions:this.sides[this.side],field:this.field,fieldStarts:this.fieldStarts,perspective:this.side};
 if(!this.optimizeObservation)return structuredClone({...current,log:this.log.slice(),battleEvents:this.battleEvents});
 // One clone retains aliases inside current mutable state. Historical event
 // records are detached/frozen at append time; only their array is copied.
 return {...structuredClone(current),log:this.log.slice(),battleEvents:this.battleEvents.slice(),logSummary:copyLogSummary(this.logSummary)};
 }
}
