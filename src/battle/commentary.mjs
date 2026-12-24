// Public protocol presentation. Unknown events remain available in raw replay.
const actor=v=>String(v||'').replace(/^p[1-4][a-z]?:\s*/,'')||'Pokémon';
const effect=v=>String(v||'').replace(/^(?:move|ability|item): /,'');
const statNames={atk:'Attack',def:'Defense',spa:'Special Attack',spd:'Special Defense',spe:'Speed',accuracy:'accuracy',evasion:'evasion'};
const statusNames={brn:'burned',par:'paralyzed',slp:'put to sleep',psn:'poisoned',tox:'badly poisoned',frz:'frozen'};
const weatherNames={RainDance:'rain',SunnyDay:'harsh sunlight',Sandstorm:'a sandstorm',Snow:'snow',Snowscape:'snow',Hail:'hail',DesolateLand:'extremely harsh sunlight',PrimordialSea:'heavy rain',DeltaStream:'strong winds'};
const percent=v=>{const [raw,st]=String(v||'').split(' ');if(st==='fnt'||raw==='0')return 0;const m=/^(\d+)\/(\d+)[gyr]?$/.exec(raw);return m&&+m[2]>0?100*m[1]/m[2]:null;};
export function formatCommentary(lines,{perspective=null,names={}}={}){
 const groups=[];let group={turn:0,title:'Team preview / opening',events:[]};groups.push(group);const active={},hp=new Map();
 const add=(text,kind='info',key=false)=>{if(text)group.events.push({text,kind,key});};
 for(const line of lines||[]){
  if(!line||typeof line!=='string')continue;
  if(!line.startsWith('|')){add(line);continue;}
  const [,tag,a,b,c,...rest]=line.split('|'),tags=[c,...rest].filter(Boolean);
  const side=String(a||'').slice(0,2),name=actor(a),src=effect(tags.find(x=>x.startsWith('[from] '))?.slice(7)||'');
  const owner=side===perspective?'You':names[side]||'The '+(side==='p1'?'first':'second')+' trainer';
  if(tag==='turn'){group={turn:Number(a),title:'Turn '+a,events:[]};groups.push(group);continue;}
  switch(tag){
  case 'start':add('The battle begins!','start',true);break;
  case 'switch':case 'drag':{if(active[String(a||'').slice(0,3)]&&active[side]!==name)add(owner+' withdrew '+active[side]+'.','switch');active[side]=name;hp.set(a,c);add(tag==='drag'?name+' was forced onto the field!':owner+' sent out '+name+'!','switch',true);break;}
  case 'replace':active[side]=name;hp.set(a,c);add(name+' revealed its true identity!','ability',true);break;
  case 'move':add(name+' used '+b+'!','move',true);break;
  case '-damage':case '-heal':{const prev=percent(hp.get(a)),next=percent(b);hp.set(a,b);const delta=prev!==null&&next!==null?Math.round(Math.abs(next-prev)):null;add(name+(tag==='-heal'?' recovered':' lost')+(delta!==null?' '+delta+'% of its HP':' HP')+(src?' from '+src:'')+(next!==null?' ('+Math.max(next>0?1:0,Math.round(next))+'% remaining)':'')+'.',tag==='-heal'?'heal':'damage');break;}
  case '-sethp':hp.set(a,b);add(name+' had its HP adjusted.','heal');break;
  case '-supereffective':add("It's super effective!",'damage');break;
  case '-resisted':add("It's not very effective…",'damage');break;
  case '-immune':add('It had no effect on '+name+'.','damage');break;
  case '-crit':add('A critical hit!','damage',true);break;
  case '-miss':add(name+"'s attack missed"+(b?' '+actor(b):'')+'!','damage');break;
  case '-fail':add(name+"'s action failed"+(b?' ('+effect(b)+')':'')+'.','info');break;
  case 'cant':add(name+' could not act'+(b?' ('+effect(b)+')':'')+'.','status',true);break;
  case '-status':add(name+' was '+(statusNames[b]||b)+'!','status',true);break;
  case '-curestatus':add(name+' recovered from its status condition.','status');break;
  case '-boost':case '-unboost':{const n=Number(c);add(name+"'s "+(statNames[b]||b)+' '+(tag==='-boost'?'rose':'fell')+(n>=2?' sharply':'')+'!','boost',true);break;}
  case '-setboost':add(name+"'s "+(statNames[b]||b)+' was set to '+c+'.','boost');break;
  case '-clearboost':add(name+"'s stat changes were reset.",'boost');break;
  case '-clearallboost':add('All active Pokémon had their stat changes reset.','boost',true);break;
  case '-ability':add(name+"'s "+b+' activated!','ability',true);break;
  case '-item':add(name+' revealed '+b+'.','item',true);break;
  case '-enditem':add(name+' lost or consumed '+b+'.','item',true);break;
  case '-weather':if(b==='[upkeep]')break;add(a==='none'?'The weather returned to normal.':'The weather became '+(weatherNames[a]||a)+'.','field',true);break;
  case '-fieldstart':case '-fieldend':add(effect(a)+(tag==='-fieldstart'?' began!':' ended.'),'field',true);break;
  case '-sidestart':case '-sideend':add(effect(b)+(tag==='-sidestart'?' was set on ':' was removed from ')+(side===perspective?'your side':names[side]?names[side]+"'s side":'the '+side+' side')+'.','field',true);break;
  case '-start':case '-end':add(name+(tag==='-start'?' was affected by ':' was freed from ')+effect(b)+'.','field');break;
  case '-activate':add(name+' activated '+effect(b)+'.','ability');break;
  case '-mega':add(name+' Mega Evolved!','ability',true);break;
  case '-terastallize':add(name+' Terastallized into '+b+'!','tera',true);break;
  case 'detailschange':case '-formechange':add(name+' changed form to '+String(b||'').split(',')[0]+'.','ability',true);break;
  case '-transform':add(name+' transformed into '+actor(b)+'!','ability',true);break;
  case 'faint':delete active[side];add(name+' fainted!','faint',true);break;
  case 'win':add((a===perspective?'You':names[a]||a)+' won the battle!','result',true);break;
  case 'tie':add('The battle ended in a draw.','result',true);break;
  case '-message':case 'message':add(a,'info');break;
  }
 }
 return groups.filter(g=>g.events.length);
}
