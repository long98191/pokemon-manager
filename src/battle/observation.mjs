import {condition,speciesOf} from './requests.mjs';
const copy = value => structuredClone(value);
const normalize = value => String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const nickname = ident => String(ident||'').split(': ').slice(1).join(': ');
const effect = value => String(value||'').replace(/^(move|ability|item): /,'');
const slotSide = ident => String(ident||'').slice(0,2);
function emptySide() {return {pokemon:[],activeId:null,sideConditions:{},size:null};}
function entry(side,details) {
  return {id:side+'-'+details.index, species:speciesOf(details.value),previewSpecies:speciesOf(details.value),name:speciesOf(details.value),seen:false,active:false,hp:null,status:null,fainted:false,revealedMoves:[],revealedAbility:null,revealedItem:null,itemRemoved:false,revealedTeraType:null,boosts:{},volatiles:{},ident:null,transformed:false,typeOverride:null,typeAdded:null,level:Number(String(details.value).match(/(?:^|, )L(\d+)/)?.[1]||100),moveUsage:{},lastMove:null};
}
function matches(mon, species) {
  const a=mon.previewSpecies,b=species;
  return normalize(a)===normalize(b)||normalize(mon.species)===normalize(b)||(a.endsWith('-*')&&normalize(b).startsWith(normalize(a.slice(0,-2))));
}
function putCondition(mon,value,exact=false) {
  const c=condition(value);
  if(c.hp!==null)mon.hp=c.hp;
  mon.status=c.status;mon.fainted=c.fainted;
  if(exact){mon.currentHP=c.current;mon.maxHP=c.max;}
}
export class BattleObservation {
  constructor(side) {
    if(!['p1','p2'].includes(side))throw Error('Invalid battle perspective');
    this.side=side;this.enemy=side==='p1'?'p2':'p1';
    this.sides={p1:emptySide(),p2:emptySide()};this.turn=0;this.phase='preview';
    this.field={weather:null,conditions:{}};this.log=[];this.own=[];this.prior={};
  }
  active(side) {const s=this.sides[side];return s?.pokemon.find(p=>p.id===s.activeId);}
  find(ident) {
    const s=this.sides[slotSide(ident)];if(!s)return null;
    if(/^p[12]a: /.test(ident))return this.active(slotSide(ident));
    const candidates=s.pokemon.filter(p=>p.ident===nickname(ident));
    return candidates.length===1?candidates[0]:null;
  }
  switchIn(ident,details,health,replace=false) {
    const side=slotSide(ident),s=this.sides[side];if(!s)return;
    const species=speciesOf(details),name=nickname(ident)||species,previous=this.active(side);
    let carried=null;
    if(replace&&previous) {
      // Illusion: undo the tentative attribution to the disguised preview slot.
      carried=copy(previous);
      if(this.prior[side]?.id===previous.id)Object.assign(previous,this.prior[side]);
      else {previous.active=false;previous.seen=false;previous.hp=null;previous.revealedMoves=[];previous.revealedAbility=null;previous.revealedItem=null;}
    }
    if(previous){previous.active=false;previous.boosts={};previous.volatiles={};previous.transformed=false;previous.typeOverride=null;previous.typeAdded=null;}
    let candidates=s.pokemon.filter(p=>matches(p,species)&&!p.fainted);
    let mon=candidates.find(p=>p.ident===name)|| (candidates.length===1?candidates[0]:null);
    if(!mon){mon=entry(side,{index:s.pokemon.length,value:details});s.pokemon.push(mon);}
    this.prior[side]=copy(mon);
    mon.species=species;mon.name=name;mon.ident=name;mon.seen=true;mon.active=true;
    mon.boosts=carried?.boosts||{};mon.volatiles=carried?.volatiles||{};mon.transformed=false;mon.typeOverride=carried?.typeOverride||null;mon.typeAdded=carried?.typeAdded||null;mon.level=Number(String(details).match(/(?:^|, )L(\d+)/)?.[1]||100);
    if(carried&&mon.id!==carried.id){
      const before=this.prior[side]; // Attribute only observations made during this appearance.
      const prevMoves=this.illusionBaseline?.[side]||[];
      for(const move of carried.revealedMoves.filter(m=>!prevMoves.includes(m)))if(!mon.revealedMoves.includes(move))mon.revealedMoves.push(move);
    }
    this.illusionBaseline??={};this.illusionBaseline[side]=[...mon.revealedMoves];
    putCondition(mon,health,side===this.side);
    const tera=String(details).match(/(?:^|, )tera:([^,]+)/);if(tera)mon.revealedTeraType=tera[1];
    s.activeId=mon.id;
  }
  ingest(line) {
    if(!line.startsWith('|')||/^\|(request|error|t:|split|debug)\|/.test(line))return;
    this.log.push(line);
    const [,tag,a,b,c,...rest]=line.split('|');
    if(tag==='clearpoke'){this.sides={p1:emptySide(),p2:emptySide()};return;}
    if(tag==='teamsize'&&this.sides[a]){this.sides[a].size=Number(b);return;}
    if(tag==='poke'&&this.sides[a]){let s=this.sides[a];s.pokemon.push(entry(a,{index:s.pokemon.length,value:b}));return;}
    if(tag==='teampreview'){this.phase='preview';return;}
    if(tag==='start'){this.phase='battle';return;}
    if(tag==='turn'){this.turn=Number(a);this.phase='battle';return;}
    if(tag==='switch'||tag==='drag'||tag==='replace'){this.switchIn(a,b,c,tag==='replace');return;}
    if(tag==='-weather'){this.field.weather=a==='none'?null:a;return;}
    if(tag==='-fieldstart'||tag==='-fieldend'){const key=effect(a);if(tag==='-fieldstart')this.field.conditions[key]=true;else delete this.field.conditions[key];return;}
    if(tag==='-sidestart'||tag==='-sideend'){
      const side=this.sides[slotSide(a)],key=effect(b);
      if(side){if(tag==='-sideend')delete side.sideConditions[key];else side.sideConditions[key]=['Spikes','Toxic Spikes'].includes(key)?(side.sideConditions[key]||0)+1:1;}return;
    }
    if(tag==='-clearallboost'){for(const side of ['p1','p2']){const p=this.active(side);if(p)p.boosts={};}return;}
    if(tag==='-cureteam'){const s=this.sides[slotSide(a)];if(s)for(const p of s.pokemon)if(!p.fainted)p.status=null;return;}
    if(tag==='win'||tag==='tie'){this.phase='complete';return;}
    const mon=this.find(a);if(!mon)return;
    switch(tag){
      case '-damage':case '-heal':case '-sethp':putCondition(mon,b,slotSide(a)===this.side);break;
      case 'faint':mon.hp=0;mon.fainted=true;mon.status='fnt';break;
      case 'move':
        mon.lastMove=b;mon.moveUsage??={};mon.moveUsage[b]=(mon.moveUsage[b]||0)+1;
        // Called/copied moves do not prove that the move belongs to the set.
        if(!mon.transformed&&![c,...rest].some(v=>v?.startsWith('[from]'))&&!['Struggle','Recharge'].includes(b)&&!mon.revealedMoves.includes(b))mon.revealedMoves.push(b);
        break;
      case '-status':mon.status=b;break;
      case '-curestatus':mon.status=null;break;
      case '-ability':mon.revealedAbility=b;break;
      case '-endability':mon.revealedAbility=null;break;
      case '-item':mon.revealedItem=b;mon.itemRemoved=false;break;
      case '-enditem':mon.revealedItem=b;mon.itemRemoved=true;break;
      case '-terastallize':mon.revealedTeraType=b;break;
      case 'detailschange':case '-formechange':mon.species=speciesOf(b);if(tag==='detailschange'&&c)putCondition(mon,c,slotSide(a)===this.side);break;
      case '-transform':{mon.transformed=true;const target=this.find(b);if(target){mon.typeOverride=target.typeOverride||null;mon.typeAdded=target.typeAdded||null;mon.transformedSpecies=target.species;}break;}
      case '-boost':case '-unboost':case '-setboost':{
        const n=Number(c);if(Number.isFinite(n))mon.boosts[b]=Math.max(-6,Math.min(6,tag==='-setboost'?n:(mon.boosts[b]||0)+(tag==='-boost'?n:-n)));break;
      }
      case '-clearboost':mon.boosts={};break;
      case '-start':if(effect(b)==='typechange'){mon.typeOverride=String(c||'').split('/').filter(Boolean);mon.typeAdded=null;}else if(effect(b)==='typeadd')mon.typeAdded=c;else mon.volatiles[effect(b)]=true;break;
      case '-end':if(effect(b)==='typechange')mon.typeOverride=null;else if(effect(b)==='typeadd')mon.typeAdded=null;else delete mon.volatiles[effect(b)];break;
    }
    // Passive item/ability announcements often arrive as [from] tags.
    const tags=[c,...rest].filter(Boolean);
    const source=tags.find(v=>v.startsWith('[of] '))?.slice(5);
    const owner=source?this.find(source):mon;
    if(owner)for(const t of tags){
      if(t.startsWith('[from] ability: '))owner.revealedAbility=t.slice(16);
      if(t.startsWith('[from] item: '))owner.revealedItem=t.slice(13);
    }
  }
  request(req) {
    this.own=(req.side?.pokemon||[]).map((p,i)=>{
      const species=speciesOf(p.details), c=condition(p.condition);
      const known=this.sides[this.side].pokemon.find(x=>x.ident===nickname(p.ident)&&matches(x,species))||this.sides[this.side].pokemon.find(x=>matches(x,species));
      return {...(known?copy(known):{}),id:known?.id||this.side+'-own-'+i,name:species,species,level:Number(String(p.details).match(/(?:^|, )L(\d+)/)?.[1]||100),ident:p.ident,active:Boolean(p.active),hp:c.hp,status:c.status,fainted:c.fainted,currentHP:c.current,maxHP:c.max,item:p.item??null,ability:p.ability??p.baseAbility??null,stats:p.stats??null,moves:p.moves??[],teraType:p.teraType??null};
    });
    this.phase=req.teamPreview?'preview':req.forceSwitch?.[0]?'forced-switch':req.wait?'waiting':'move';
  }
  snapshot(actions=[],error=null) {
    const other=this.sides[this.enemy],active=this.active(this.enemy);
    // Opponent HP is an observed ratio, never the true max HP. Bench values are last seen.
    const opponentTeam=other.pokemon.map(p=>{const {currentHP,maxHP,ident,...visible}=p;return {...visible,hpLastSeen:!p.active&&p.seen&&!p.fainted};});
    const own=this.own;
    return copy({turn:this.turn,phase:this.phase,own,opponent:{name:active?.species||'Team preview',hp:active?.hp??null,activeId:other.activeId,pokemon:opponentTeam,sideConditions:other.sideConditions},ownSideConditions:this.sides[this.side].sideConditions,field:this.field,log:this.log.slice(),actions,forced:this.phase==='forced-switch',choiceError:error});
  }
}
