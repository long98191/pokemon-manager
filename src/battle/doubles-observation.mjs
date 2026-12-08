import {condition,speciesOf} from './requests.mjs';
import {eventBefore,eventAfter} from './doubles-events.mjs';
import {sameSpeciesFamily,speciesFamily} from './form-identity.mjs';
const moveKey=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const clean=x=>String(x||'').replace(/^(move|ability|item): /,'');
const identName=x=>String(x||'').split(': ').slice(1).join(': ');
export class DoublesObservation{
 constructor(side,dex){this.side=side;this.dex=dex;this.enemy=side==='p1'?'p2':'p1';this.turn=0;this.log=[];this.battleEvents=[];this.ownIdentities=new Map();this.own=[];this.roster=[];this.board={p1:[null,null],p2:[null,null]};this.field={weather:null,conditions:{}};this.sides={p1:{},p2:{}};}
 types(species){return this.dex.species.get(species).types||[];}
 ingest(line){
 if(!line.startsWith('|')||/^\|(request|split|debug|showteam|t:)\|/.test(line))return;
 this.log.push(line);const event=eventBefore(this,line);try{this.applyLine(line);}finally{eventAfter(this,event);}
 }
 applyLine(line){const [,tag,a,b,c,...tail]=line.split('|'),side=String(a||'').slice(0,2),slot=String(a||'')[2]==='b'?1:0,board=this.board[side];
 if(tag==='turn'){this.turn=Number(a);return;}
 if(tag==='poke'&&side===this.enemy){const species=speciesOf(b);this.roster.push({id:'opp-'+this.roster.length,species,registeredSpecies:species,types:this.types(species),hp:null,seen:false,revealedMoves:[],boosts:{},volatiles:{}});return;}
 if(tag==='-weather'){this.field.weather=a==='none'?null:a;return;}
 if(tag==='-clearallboost'){for(const p of Object.values(this.board).flat())if(p)p.boosts={};return;}
 if(tag==='-fieldstart'||tag==='-fieldend'){if(tag==='-fieldstart')this.field.conditions[clean(a)]=true;else delete this.field.conditions[clean(a)];return;}
 if(board&&(tag==='-sidestart'||tag==='-sideend')){if(tag==='-sidestart')this.sides[side][clean(b)]=(this.sides[side][clean(b)]||0)+1;else delete this.sides[side][clean(b)];return;}
 if(!board)return;
 if(tag==='swap'){const dest=Number(b);if(Number.isInteger(dest)&&dest>=0&&dest<board.length){[board[slot],board[dest]]=[board[dest],board[slot]];if(board[slot])board[slot].slot=slot;if(board[dest])board[dest].slot=dest;}return;}
 if(['switch','drag','replace'].includes(tag)){
 const old=board[slot];if(old){old.active=false;old.boosts={};old.volatiles={};old.hpLastSeen=true;}
 const species=speciesOf(b),name=identName(a);
 const ownKey=name+'|'+speciesFamily(this.dex,species);
 const available=this.roster.filter(x=>!x.active),named=available.filter(x=>x.name===name&&sameSpeciesFamily(this.dex,x.registeredSpecies||x.species,species)),exact=available.filter(x=>!x.seen&&moveKey(x.registeredSpecies||x.species)===moveKey(species)),family=available.filter(x=>!x.seen&&sameSpeciesFamily(this.dex,x.registeredSpecies||x.species,species));
 let p=side===this.enemy?(named.length===1?named[0]:exact.length===1?exact[0]:family.length===1?family[0]:null):null;
 if(side===this.side)p=this.ownIdentities.get(ownKey)||null;
 if(!p){p={id:side+'-'+slot+'-'+this.turn+'-'+name,species,registeredSpecies:species,revealedMoves:[],boosts:{},volatiles:{}};if(side===this.enemy)this.roster.push(p);else this.ownIdentities.set(ownKey,p);}
 p.observationId=p.id;p.registeredSpecies??=species;
 Object.assign(p,{species,name,types:this.types(species),level:Number(String(b).match(/, L(\d+)/)?.[1]||50),...condition(c),seen:true,active:true,hpLastSeen:false,boosts:{},volatiles:{},slot,lastMove:'',enteredTurn:tag==='replace'?(p.enteredTurn??this.turn):this.turn,moveUses:p.moveUses||{}});board[slot]=p;return;
 }
 const p=board[slot];if(!p)return;
 if(tag==='move'){p.lastMove=b;if(!p.revealedMoves.includes(b))p.revealedMoves.push(b);if(![c,...tail].some(x=>x?.startsWith('[from] move:'))){p.moveUses??={};const k=moveKey(b);p.moveUses[k]=(p.moveUses[k]||0)+1;}}
 if(tag==='-damage'||tag==='-heal'||tag==='-sethp'){const update=condition(b);if(update.hp!=null||update.fainted)Object.assign(p,update);if(tag==='-sethp'&&/^p[12][ab]: /.test(c||'')){const q=this.board[c.slice(0,2)]?.[c[2]==='b'?1:0],other=condition(tail[0]);if(q&&(other.hp!=null||other.fainted))Object.assign(q,other);}}
 if(tag==='faint'){p.hp=0;p.fainted=true;p.active=false;}
 if(tag==='-status')p.status=b;if(tag==='-curestatus')p.status=null;
 if(tag==='-item'){p.revealedItem=b;p.itemRemoved=false;}if(tag==='-enditem'){p.revealedItem=b;p.itemRemoved=true;}
 if(tag==='-ability')p.revealedAbility=b;
 if(tag==='-boost'||tag==='-unboost')p.boosts[b]=Math.max(-6,Math.min(6,(p.boosts[b]||0)+(tag==='-boost'?1:-1)*Number(c)));
 if(tag==='-setboost')p.boosts[b]=Number(c);if(tag==='-clearboost')p.boosts={};
 if(tag==='-clearnegativeboost'||tag==='-clearpositiveboost')for(const [k,v] of Object.entries(p.boosts))if(tag==='-clearnegativeboost'?v<0:v>0)delete p.boosts[k];
 if(tag==='-invertboost')for(const k of Object.keys(p.boosts))p.boosts[k]=-p.boosts[k];
 if(tag==='-start'){if(clean(b)==='typechange')p.types=String(c).split('/');else p.volatiles[clean(b)]=true;}if(tag==='-end')delete p.volatiles[clean(b)];
 if(['detailschange','-formechange'].includes(tag)){const previous=p.species;p.species=speciesOf(b);p.types=this.types(p.species);if(previous!==p.species){const form=this.dex.species.get(p.species);if(form.isMega||form.forme?.startsWith('Mega')){p.mega=true;p.revealedAbility=form.abilities?.[0]||p.revealedAbility;}}}
 if(tag==='-mega'){p.mega=true;p.revealedItem=c||p.revealedItem;}
 for(const t of [c,...tail])if(t?.startsWith('[from] ability: ')&&!tail.some(x=>x.startsWith('[of]')))p.revealedAbility=t.slice(16);
 }
 snapshot(req){
 const own=(req.side?.pokemon||[]).map((p,i)=>{const requestSpecies=speciesOf(p.details),matches=this.board[this.side].filter(x=>x?.name===identName(p.ident)&&sameSpeciesFamily(this.dex,x.species,requestSpecies)),observed=p.active&&matches.length===1?matches[0]:null,species=observed?.species||requestSpecies;return {...(observed||{}),id:'own-'+i,teamSlot:i,name:identName(p.ident),registeredSpecies:observed?.registeredSpecies||requestSpecies,requestSpecies,species,types:observed?.types||this.types(species),level:50,...condition(p.condition),active:!!p.active,itemRemoved:!p.item,item:p.item||'',itemName:p.item?this.dex.items.get(p.item).name:'',ability:p.ability||p.baseAbility||'',stats:p.stats,moves:p.moves||[],boosts:observed?.boosts||{},volatiles:observed?.volatiles||{}};});
 // Private request order is authoritative, including fainted slots. Never compact
 // the active array or shift a surviving slot-B Pokémon into slot A.
 const activeOwn=[0,1].map(i=>own[i]?.active?own[i]:null);
 return structuredClone({gameType:'doubles',turn:this.turn,phase:req.teamPreview?'preview':req.forceSwitch?.some(Boolean)?'switch':'move',forced:!!req.forceSwitch?.some(Boolean),own,activeOwn,activeOpp:this.board[this.enemy],opponent:{pokemon:this.roster,sideConditions:this.sides[this.enemy]},ownSideConditions:this.sides[this.side],field:this.field,log:this.log.slice(),battleEvents:this.battleEvents,perspective:this.side});
 }
}
