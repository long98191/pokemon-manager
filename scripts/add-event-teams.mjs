// Add a real event's team lists to a regulation's AI team pool.
//
//   npm run add:event-teams -- --lists <file> --event <id> --format gen9championsvgc2026regmc
//     [--pool <team-pool.json>] [--seed 2027]
//
// --lists is a JSON array of players, each {place, sets: [{species, item,
// ability, nature, moves, slug?}]}, as an open team sheet shows them (Limitless
// team lists, for one). A species the regulation's dex does not know by its
// shown name ('Eternal Flower Floette') is looked up by its slug
// ('floette-eternal'). Lists without six complete sets are left out. Each list
// goes through the same steps as a paste (scripts/add-pastes-to-pool.mjs):
// Mega formes corrected, legality checked, repeats dropped, Stat Points from
// the spread guesser. New teams go at the end of the pool as
// 'Event <event>-<place>', marked `event`; a team the pool already has is
// marked `event` too and keeps its title. AI players pick event teams
// `teamPool.eventWeight` times as often as other teams of about the same
// quality (teamPicker in src/circuit/teams.mjs). Running it again changes
// nothing.
import {readFileSync,writeFileSync} from 'node:fs';
import {championsEngine} from '../src/teams/champions-engine.mjs';
import {getFormat} from '../src/teams/formats.mjs';
import {teamPoolFile} from '../src/teams/team-pool.mjs';
import {poolText} from './build-team-pool.mjs';
import {addPastes} from './add-pastes-to-pool.mjs';
import {isEntryModule} from './parallel-games.mjs';

export function parseArgs(args){
 const o={lists:null,event:null,format:null,pool:null,seed:2027};
 for(let i=0;i<args.length;i+=2){const k=args[i].slice(2),v=args[i+1];if(!args[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+args[i]);o[k]=k==='seed'?Number(v):v;}
 for(const k of ['lists','event','format'])if(!o[k])throw Error('--'+k+' is required');
 if(!/^[a-z0-9-]+$/.test(o.event))throw Error('--event takes a short id of lower-case letters, digits and dashes');
 if(!getFormat(o.format).champions)throw Error('--format takes a Champions regulation');
 o.pool??=teamPoolFile(o.format);
 return o;
}

const text=v=>typeof v==='string'?v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim():'';
// A set is complete when the sheet shows its species, item, ability, nature and four moves
// (a sheet writes an empty slot as '-', and a missing item as 'Held Item:').
const complete=s=>text(s.species)&&text(s.item)&&!/^held item:?$/i.test(text(s.item))&&text(s.ability)&&text(s.nature)
 &&Array.isArray(s.moves)&&s.moves.length===4&&s.moves.every(m=>text(m)&&!/^-+$/.test(text(m)));

// The species' name in the dex, by its shown name or else its slug.
const speciesName=(s,dex)=>{for(const n of [s.species,s.slug]){const x=dex.species.get(text(n));if(x?.exists)return x.name;}return text(s.species);};
// One player's list as team text, or null when it is not six complete sets.
export function listPaste(sets,dex){
 if(!Array.isArray(sets)||sets.length!==6||!sets.every(complete))return null;
 return sets.map(s=>[`${speciesName(s,dex)} @ ${text(s.item)}`,`Ability: ${text(s.ability)}`,'Level: 50',`${text(s.nature)} Nature`,...s.moves.map(m=>'- '+text(m))].join('\n')).join('\n\n');
}

/**
 * @param {object} pool    a team pool file's content; not changed
 * @param {Array}  lists   [{place, sets}]
 * @param {string} event   a short id for the event
 */
export function addEventTeams(pool,lists,event,{seed=2027}={}){
 const pastes=[],incomplete=[],{dex}=championsEngine(pool.format);
 for(const p of lists){
  const id=`${event}-${String(p.place).padStart(4,'0')}`,paste=listPaste(p.sets,dex);
  if(paste)pastes.push({id,paste});else incomplete.push(id);
 }
 const {pool:out,report}=addPastes(pool,pastes,{seed,event});
 return {pool:out,report:{lists:lists.length,incomplete,...report}};
}

if(isEntryModule(import.meta.url)){
 const o=parseArgs(process.argv.slice(2));
 const {pool,report}=addEventTeams(JSON.parse(readFileSync(o.pool,'utf8')),JSON.parse(readFileSync(o.lists,'utf8')),o.event,{seed:o.seed});
 if(report.added||report.known)writeFileSync(o.pool,poolText(pool));
 console.log(JSON.stringify({...report,incomplete:report.incomplete.length,teams:pool.teams.length},null,1));
}
