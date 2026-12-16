// Encore, Taunt and priority blockers (Alpha.6.5.8) for the primary policy.
//
// The turn simulator (doubles-alpha62-sequence.mjs) plays Encore and Taunt as
// the pinned simulator does (@pkmn/sim-champions data/moves.js):
//   Taunt   lasts 3 turns (4 if the target already moved this turn); a status
//           move the target tries after it fails (onBeforeMove).
//   Encore  lasts 3 turns (4 if the target already moved); fails without a
//           last move, on `failencore` moves and on a target already Encored.
//           If the target has not moved yet, its action this turn becomes the
//           Encored move at the priority of the move it chose, on a valid
//           target (onOverrideAction).
// and values the turns after this one: an Encore lock is worth the gap
// between the target's best option and the locked move, a Taunt the status
// moves it denies. Both values count against us when the opponent uses them.
//
// Battle Knowledge decides what the trainer knows (DISRUPTION_TIERS); the
// battle itself always follows the real rules. Tactical Coordination decides
// how much of the next turns' value the trainer sees (`foresight`). A Taunt is
// never worth anything against a target without status moves, at any rating.
import {effectiveAbility,effectiveItem} from './doubles-knowledge.mjs';
import {battleKnowledgeRating} from './battler-profile.mjs';
export const DISRUPTION_REVISION='disruption-1';
const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const PROTECTION=new Set(['protect','detect','spikyshield','kingsshield','banefulbunker','silktrap','burningbulwark']);
const SETUP=new Set(['swordsdance','dragondance','nastyplot','calmmind','bulkup','quiverdance','agility','shellsmash','coil','irondefense','bellydrum','growth','workup','victorydance','tidyup','shiftgear','coaching','clangoroussoul','noretreat','tailglow','geomancy','cottonguard','acidarmor','amnesia','autotomize','rockpolish','howl','curse','cosmicpower','defendorder','stockpile']);
// Battle Knowledge tiers. sameTurn: a Taunt or Encore that goes first acts on
// the target's move this turn. blockers: Armor Tail, Queenly Majesty, Dazzling
// and Psychic Terrain stop priority moves. reflect: Magic Bounce reflects them,
// Mental Herb and Aroma Veil cancel them. Dark-type immunity to Prankster is
// known at every rating, as before.
export const DISRUPTION_TIERS=Object.freeze([
 {tier:'basics',from:1,to:4,sameTurn:false,blockers:false,reflect:false},
 {tier:'same turn',from:5,to:8,sameTurn:true,blockers:false,reflect:false},
 {tier:'blockers',from:9,to:12,sameTurn:true,blockers:true,reflect:false},
 {tier:'full',from:13,to:20,sameTurn:true,blockers:true,reflect:true},
].map(Object.freeze));
const rating=x=>Number.isFinite(x)?Math.max(1,Math.min(20,Math.round(x))):10;
export function disruptionKnowledge(bk){const x=rating(bk);return DISRUPTION_TIERS.find(t=>x>=t.from&&x<=t.to);}
// Share of the next turns' value a trainer sees: 0 at TC 1, 1 at TC 20.
export function disruptionForesight(tc){return (rating(tc)-1)/19;}
// lock / denial: weights on the next turns' values; cancel: weight on a status
// move cancelled this turn. Set so carriers use Encore and Taunt about as often
// as real players at every attribute 12 (Long: within half to one and a half
// times their rates); discount per turn; stay: chance a locked or Taunted
// Pokemon stays in each turn (real players: 30% of Encored targets switched
// out by the end of the next turn); a switch still costs the target `switchShare`
// of a turn.
export const DISRUPTION_WEIGHTS=Object.freeze({lock:1,denial:5,cancel:3,discount:.8,stay:.7,switchShare:.5});
export const isProtection=m=>PROTECTION.has(id(m));
// What a status move is worth to its user, on the hand-set scale the opponent
// rules use (doubles-alpha62-agent.mjs predict): Tailwind .36, Trick Room .22,
// support .18, setup .16, Protect .10.
export function statusValue(move,{tailwindUp=false,trickRoom=false}={}){
 const m=id(move);
 if(m==='tailwind')return tailwindUp?0:.36;
 if(m==='trickroom')return trickRoom?0:.22;
 if(PROTECTION.has(m))return .10;
 if(['followme','ragepowder','helpinghand','wideguard','quickguard','willowisp','thunderwave','spore','sleeppowder','yawn','partingshot','taunt','encore','disable','haze','clearsmog','reflect','lightscreen','auroraveil','perishsong','snarl','icywind'].includes(m))return .18;
 if(SETUP.has(m))return .16;
 if(['recover','roost','slackoff','lifedew','moonlight','morningsun','synthesis','softboiled','milkdrink','shoreup','strengthsap','junglehealing','healpulse','pollenpuff'].includes(m))return .15;
 if(['sunnyday','raindance','sandstorm','snowscape','electricterrain','psychicterrain','grassyterrain','mistyterrain'].includes(m))return .10;
 return .08;
}
// Value of a move once locked into it for later turns: repeating Protect or
// Fake Out fails, Tailwind and Trick Room cannot help again, other status
// moves keep half their worth.
export function lockedMoveValue(move,attackValue){
 const m=id(move);
 if(PROTECTION.has(m)||m==='fakeout'||m==='tailwind'||m==='trickroom'||m==='firstimpression')return 0;
 if(Number.isFinite(attackValue))return attackValue;
 return .5*statusValue(m);
}
export function futureFactor(turns,w=DISRUPTION_WEIGHTS){let n=0;for(let t=1;t<=turns;t++)n+=w.discount**t;return n*(w.stay+(1-w.stay)*w.switchShare);}
const grounded=p=>!(p?.types||[]).includes('Flying')&&effectiveAbility(p)!=='levitate'&&effectiveItem(p)!=='airballoon';
const PRIORITY_GUARDS=new Set(['armortail','queenlymajesty','dazzling']);
const BREAKERS=new Set(['moldbreaker','teravolt','turboblaze']);
// A priority move aimed at an opponent fails against Armor Tail, Queenly
// Majesty or Dazzling on the target's side, or a grounded target in Psychic
// Terrain. Returns the reason, or '' when it lands.
export function priorityBlock({source,target,targetAlly,priority,field}){
 if(!(priority>0)||!target)return '';
 if(!BREAKERS.has(effectiveAbility(source))&&[target,targetAlly].some(p=>p&&!p.fainted&&(p.hp??100)>0&&PRIORITY_GUARDS.has(effectiveAbility(p))))return 'guard';
 if(field?.conditions?.['Psychic Terrain']&&grounded(target))return 'terrain';
 return '';
}
export function encoreable(dex,move){const m=dex.moves.get(move);return !!m?.exists&&!m.flags?.failencore&&!m.isZ&&!m.isMax&&m.id!=='struggle';}
// The trainer's view of Encore and Taunt for one decision. `values` supplies
// the per-Pokemon numbers (see disruptionValues in doubles-alpha62-agent.mjs).
export function disruptionContext(profile,extra={}){
 const knowledge=disruptionKnowledge(battleKnowledgeRating(profile?.battling)),foresight=disruptionForesight(profile?.battling?.tacticalCoordination);
 return {revision:DISRUPTION_REVISION,knowledge,foresight,weights:DISRUPTION_WEIGHTS,...extra};
}
