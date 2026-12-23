import {getFormat,DEFAULT_FORMAT} from './formats.mjs';
// The player's registered team lives on their trainer (Kanto career) or on
// state.human (circuit career).
const holder=s=>s.human||s.trainers.find(t=>t.id==='p');
export function initLibrary(s){if(!s.teamLibrary){const p=holder(s);s.teamLibrary={activeId:'team-1',nextId:2,entries:[{id:'team-1',name:'Starting team',formatId:s.formatId||DEFAULT_FORMAT,text:p.team,style:p.style}]};}}
function teamLabel(v){const s=String(v??'').trim();if(!s||s.length>60)throw Error('Team name must be 1–60 characters');return s;}
function libraryEntry(l,id){const x=l.entries.find(t=>t.id===id);if(!x)throw Error('Team not found');return x;}
function addTeam(l,v){if(l.entries.length>=60)throw Error('Team library limit reached');const x={...v,id:'team-'+l.nextId++};l.entries.push(x);return x;}
export function libraryAction(s,kind,p,validate){initLibrary(s);const l=s.teamLibrary,me=holder(s);
 if(kind==='library-new')return addTeam(l,{name:teamLabel(p.name),formatId:getFormat(p.formatId||s.formatId).id,text:'',style:'Custom'});
 const x=libraryEntry(l,p.id);
 if(kind==='library-copy')return addTeam(l,{...x,name:teamLabel(p.name)});
 if(kind==='library-rename'){x.name=teamLabel(p.name);return;}
 if(kind==='library-delete'){if(x.id===l.activeId)throw Error('Register another team before deleting this one');l.entries=l.entries.filter(t=>t.id!==x.id);return;}
 if(kind==='library-save'){if(typeof p.text!=='string'||p.text.length>14000)throw Error('Invalid draft text');x.text=p.text.trim();x.style='Custom';return;}
 if(kind==='library-register'){if(s.active)throw Error('Team locked during a tournament');
  // A career that moved on to a later regulation takes its older teams along when they are still legal.
  if(x.formatId!==s.formatId&&!(getFormat(x.formatId).champions&&getFormat(s.formatId).champions))throw Error('Team format does not match career');
  validate(x.text,s.formatId);x.formatId=s.formatId;me.team=x.text;me.style=x.style;l.activeId=x.id;return;}
 throw Error('Unknown library action');
}
export function syncLegacyTeam(s){initLibrary(s);const me=holder(s),x=libraryEntry(s.teamLibrary,s.teamLibrary.activeId);x.text=me.team;x.style=me.style;}
