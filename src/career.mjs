import {archetypes,exportTeam,first,last,parseTeam} from './data.mjs';
import {rng,hash,clone} from './util.mjs';
export const PLAYER='p';
export const events=[['Pallet Town Cup','Jan 16','Local'],['Pewter Invitational','Feb 13','Local'],['Cerulean Open','Mar 13','Local'],['Vermilion Cup','Apr 17','Local'],['Celadon Masters','May 15','Local'],['Saffron Open','Jun 19','Local'],['Kanto Regional','Aug 21','Regional'],['Indigo Championship','Nov 20','Championship']];
export function newCareer(name='Rookie',seed=Date.now()>>>0,mode='demo'){
 const r=rng(seed),styles=Object.keys(archetypes);const trainers=[{id:PLAYER,name:name.trim().slice(0,32)||'Rookie',style:'Balance',skill:3,rating:1200,cp:0,w:0,l:0,d:0,titles:0,team:exportTeam(archetypes.Balance)}];
 for(let i=0;i<32;i++){let style=styles[i%8];trainers.push({id:'ai'+i,name:first[i]+' '+last[Math.floor(i/4)],style,skill:1+Math.floor(r()*4),rating:1200+Math.floor(r()*101)-50,cp:0,w:0,l:0,d:0,titles:0,team:exportTeam(archetypes[style])});}
 return {version:1,mode,seed,year:2027,index:0,trainers,events:[],matches:[],seasons:[],active:null,news:['Welcome to the Kanto competitive circuit. Six locals, one Regional, one Championship.']};
}
export const trainer=(s,id)=>s.trainers.find(t=>t.id===id);
export const ranks=s=>[...s.trainers].sort((a,b)=>b.cp-a.cp||b.rating-a.rating||a.id.localeCompare(b.id));
export function standings(e){return Object.values(e.rows).sort((a,b)=>b.score-a.score||b.opponents.reduce((n,id)=>n+e.rows[id].score,0)-a.opponents.reduce((n,id)=>n+e.rows[id].score,0)||a.seed-b.seed);}
export function qualification(s){return {regional:ranks(s).slice(0,24).some(t=>t.id===PLAYER),championship:ranks(s).slice(0,16).some(t=>t.id===PLAYER)};}
export function startEvent(s,enter=true){if(s.active)throw Error('Event already active');if(s.index>=events.length)throw Error('Start the next season first');const [name,date,tier]=events[s.index];let all=ranks(s);let field=tier==='Local'?all:all.slice(0,tier==='Regional'?24:16);if(!enter)field=field.filter(t=>t.id!==PLAYER);if(tier==='Local'){const human=field.find(t=>t.id===PLAYER);const bots=field.filter(t=>t.id!==PLAYER);let r=rng(hash(s.seed,s.year,s.index,'entry'));for(let i=bots.length-1;i>0;i--){let j=Math.floor(r()*(i+1));[bots[i],bots[j]]=[bots[j],bots[i]];}field=human?[human,...bots.slice(0,15)]:bots.slice(0,16);}
 const rows={};field.sort((a,b)=>b.rating-a.rating).forEach((t,i)=>rows[t.id]={id:t.id,score:0,w:0,l:0,d:0,opponents:[],bye:false,seed:i});
 s.active={id:`${s.year}-${s.index}`,name,date,tier,round:0,phase:'swiss',swiss:tier==='Regional'?5:4,rows,teams:Object.fromEntries(field.map(t=>[t.id,{team:t.team,style:t.style,skill:t.skill}])),pairs:[],eliminated:[],bracket:[],champion:null};s.news.unshift(`${name}: ${field.length} registered trainers.`);makeRound(s);}
function makeRound(s){let e=s.active;e.round++;let pairs=[];if(e.phase==='swiss'){let pool=standings(e);if(pool.length%2){let idx=pool.findLastIndex(x=>!x.bye);if(idx<0)idx=pool.length-1;let [bye]=pool.splice(idx,1);bye.bye=true;bye.score+=1;bye.w++;}while(pool.length){let a=pool.shift();let ix=pool.findIndex(b=>!a.opponents.includes(b.id));if(ix<0)ix=0;let b=pool.splice(ix,1)[0];pairs.push([a.id,b.id]);}}else{let pool=e.bracket;for(let i=0;i<pool.length/2;i++)pairs.push([pool[i],pool[pool.length-1-i]]);}
 e.pairs=pairs.map(([a,b],i)=>({id:`${e.id}-${e.phase}-${e.round}-${i}`,a,b,seed:hash(s.seed,e.id,e.phase,e.round,i),done:false}));}
export function record(s,p,result){let e=s.active;if(!e||p.done)throw Error('Match not pending');if(result.winner!==null&&![p.a,p.b].includes(result.winner))throw Error('Invalid winner');p.done=true;p.winner=result.winner;let a=trainer(s,p.a),b=trainer(s,p.b);let score=result.winner===null?.5:result.winner===a.id?1:0;let delta=Math.round(24*(score-1/(1+10**((b.rating-a.rating)/400))));a.rating+=delta;b.rating-=delta;
 for(const [t,x,other] of [[a,score,b],[b,1-score,a]]){const key=x===1?'w':x===0?'l':'d';t[key]++;if(e.phase==='swiss'){let row=e.rows[t.id];row[key]++;row.score+=x;row.opponents.push(other.id);}}
 s.matches.push({id:p.id,event:e.name,year:s.year,phase:e.phase,round:e.round,a:p.a,b:p.b,winner:result.winner,seed:p.seed,teams:[e.teams[p.a].team,e.teams[p.b].team],log:result.log,turns:result.turns||0});}
export function finishRound(s){let e=s.active;if(!e||e.pairs.some(p=>!p.done))return false;
 if(e.phase==='swiss'&&e.round<e.swiss){makeRound(s);return true;}
 if(e.phase==='swiss'){e.phase='cut';e.round=0;e.bracket=standings(e).slice(0,8).map(r=>r.id);makeRound(s);return true;}
 let winners=e.pairs.map(p=>p.winner??(e.rows[p.a].seed<e.rows[p.b].seed?p.a:p.b)); // explicit higher-seed tie-break for knockout draws
 e.eliminated.push(e.pairs.map((p,i)=>p.a===winners[i]?p.b:p.a));e.bracket=winners;
 if(winners.length>1){makeRound(s);return true;}
 e.champion=winners[0];let ordered=[e.champion,...e.eliminated.slice().reverse().flat(),...standings(e).map(r=>r.id).filter(id=>!e.eliminated.flat().includes(id)&&id!==e.champion)];const multiplier=e.tier==='Local'?1:e.tier==='Regional'?3:5;
 const placements=ordered.map((id,i)=>{let points=(i===0?30:i===1?20:i<4?12:i<8?8:i<16?3:1)*multiplier;trainer(s,id).cp+=points;if(i===0)trainer(s,id).titles++;return {id,place:i+1,points};});s.events.push({id:e.id,year:s.year,name:e.name,tier:e.tier,champion:e.champion,placements,swiss:standings(e)});s.news.unshift(`${trainer(s,e.champion).name} wins ${e.name}.`);s.active=null;s.index++;return true;
}
export function nextSeason(s){if(s.active||s.index!==events.length)throw Error('Finish the season first');s.seasons.push({year:s.year,standings:ranks(s).map(t=>({id:t.id,name:t.name,cp:t.cp,rating:t.rating})),champion:s.events.at(-1)?.champion});s.year++;s.index=0;for(const t of s.trainers){t.cp=0;if(t.id===PLAYER)continue;let r=rng(hash(s.seed,s.year,t.id));if(r()<.2)t.skill=Math.min(4,t.skill+1);if(r()<.25){let styles=Object.keys(archetypes);t.style=styles[Math.floor(r()*styles.length)];t.team=exportTeam(archetypes[t.style]);}}s.news.unshift(`Season ${s.year} begins. Championship points reset.`);}
export function summary(s){let out=clone({...s,matches:s.matches.map(({log,teams,...m})=>m)});return out;}
export function basicValidate(text){if(typeof text!=='string'||text.length>14000)throw Error('Invalid team text');let team=parseTeam(text);if(team.length!==6||new Set(team.map(p=>p.name)).size!==6||team.some(p=>!p.name||p.moves.length!==4||new Set(p.moves).size!==4))throw Error('Use six unique Pokémon, each with four unique moves.');return team;}
