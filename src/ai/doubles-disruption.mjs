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
//   Disable (Alpha.6.5.9.1) fails without a last move, on Struggle and on a
//           target already Disabled; the last move fails for 4 turns counting
//           this one (5 if the target already moved this turn), and a Disable
//           that goes first stops that move this turn (onBeforeMove).
//   Cursed Body Disables the move that hit it 30% of the time, for the
//           attacker's next 3 turns (Battle Knowledge 13+).
//   Imprison (Alpha.6.5.9.2) targets the user: while it is in, its foes'
//           moves that it also knows fail as they start (onFoeBeforeMove);
//           not stopped by Protect, the priority blockers or Magic Bounce,
//           but a Taunt stops it like any status move.
//   Torment (Alpha.6.5.9.3, rule only) stops the target using its last move
//           next turn (onDisableMove, at the choice, so not this turn): the
//           primary leaves it out of a Tormented foe's predicted responses.
//           No value and no usage target until Torment appears in the pool.
// and values the turns after this one: an Encore lock is worth the gap
// between the target's best option and the locked move, a Taunt the status
// moves it denies, a Disable the gap between the Disabled move and the
// target's next best option, an Imprison the shared moves it denies the foes
// (mostly an opposing Trick Room). All count against us when the opponent uses them.
//
// Battle Knowledge decides what the trainer knows (DISRUPTION_TIERS); the
// battle itself always follows the real rules. Tactical Coordination decides
// how much of the next turns' value the trainer sees (`foresight`). A Taunt is
// never worth anything against a target without status moves, at any rating.
import {effectiveAbility,effectiveItem} from './doubles-knowledge.mjs';
import {battleKnowledgeRating} from './battler-profile.mjs';
export const DISRUPTION_REVISION='disruption-4';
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
// of a turn. disable: weight on a Disable's next turns; disableNow: weight, in
// the quick score, on the move a Disable that goes first stops this turn (the
// turn simulator plays that move out instead). imprison: weight on what an
// Imprison denies the foes over the next turns (set like the others: 8.4% of
// carriers' moves at attribute 12 against real players' 9.0%).
export const DISRUPTION_WEIGHTS=Object.freeze({lock:1,denial:5,cancel:3,disable:1,disableNow:1,imprison:5,discount:.8,stay:.7,switchShare:.5});
export const CURSED_BODY_CHANCE=.3;
// Turns after this one that a Disable covers (duration 5, one less when the
// target is still to move) and that Cursed Body covers (the attacker's turn
// counts as its first).
export const disableTurns=acted=>acted?4:3;
export const CURSED_BODY_TURNS=3;
// Turns after this one an Imprison is valued over (it lasts while the user stays in).
export const IMPRISON_TURNS=3;
export const isImprisoning=p=>Object.keys(p?.volatiles||{}).some(k=>id(k)==='imprison');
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
// Terrain. Returns the reason, or '' when it lands. guards false checks the
// terrain only (a trainer who knows no other blocker).
export function priorityBlock({source,target,targetAlly,priority,field,guards=true}){
 if(!(priority>0)||!target)return '';
 if(guards&&!BREAKERS.has(effectiveAbility(source))&&[target,targetAlly].some(p=>p&&!p.fainted&&(p.hp??100)>0&&PRIORITY_GUARDS.has(effectiveAbility(p))))return 'guard';
 if(field?.conditions?.['Psychic Terrain']&&grounded(target))return 'terrain';
 return '';
}
// Whether the battle log shows a priority move stopped by Psychic Terrain
// (either side's): with terrainPriority 'seen', a trainer below the blockers
// tier knows the terrain's block from then on.
export function terrainBlockSeen(view){return Array.isArray(view?.log)&&view.log.some(l=>typeof l==='string'&&l.startsWith('|-activate|')&&l.includes('|move: Psychic Terrain'));}
// The move a Pokemon is Disabled out of (the observation keeps it as the
// Disable volatile's value), or '' when it is not Disabled or the move is unknown.
export function disabledMove(p){for(const [k,v] of Object.entries(p?.volatiles||{}))if(id(k)==='disable')return typeof v==='string'?id(v):'';return '';}
export const isDisabled=p=>Object.keys(p?.volatiles||{}).some(k=>id(k)==='disable');
export function disableable(dex,move){const m=dex.moves.get(move);return !!m?.exists&&!m.isZ&&!m.isMax&&m.id!=='struggle';}
export function encoreable(dex,move){const m=dex.moves.get(move);return !!m?.exists&&!m.flags?.failencore&&!m.isZ&&!m.isMax&&m.id!=='struggle';}
// The trainer's view of Encore, Taunt and Disable for one decision. `values` supplies
// the per-Pokemon numbers (see disruptionValues in doubles-alpha62-agent.mjs).
// Which moves the policy option `disruption` plays: true is the current set,
// 'encore-taunt' the Alpha.6.5.8 one (baseline attributes-encore-taunt),
// 'disable' the Alpha.6.5.9.1 one (baseline attributes-disable), 'imprison'
// the Alpha.6.5.9.2 one (baseline attributes-imprison). DISRUPTION_RULES are
// prediction rules without a value of their own.
export const DISRUPTION_MOVES=Object.freeze({'encore-taunt':Object.freeze(['encore','taunt']),disable:Object.freeze(['encore','taunt','disable']),imprison:Object.freeze(['encore','taunt','disable','imprison']),current:Object.freeze(['encore','taunt','disable','imprison'])});
export const DISRUPTION_RULES=Object.freeze({'encore-taunt':Object.freeze([]),disable:Object.freeze([]),imprison:Object.freeze([]),current:Object.freeze(['torment'])});
const disruptionSet=option=>option===true?'current':DISRUPTION_MOVES[option]?option:'current';
export function disruptionMoves(option){if(!option)return null;return new Set(DISRUPTION_MOVES[disruptionSet(option)]);}
export function disruptionRules(option){if(!option)return null;return new Set(DISRUPTION_RULES[disruptionSet(option)]);}
export const isTormented=p=>Object.keys(p?.volatiles||{}).some(k=>id(k)==='torment');
export function disruptionContext(profile,extra={}){
 // terrainPriority (Alpha.6.5.13.1): Psychic Terrain's block is known (the
 // agent passes it once the trainer has seen the terrain stop a priority
 // move, terrainBlockSeen); below the blockers tier knowledge.blockers is 'terrain' (that
 // block only), from it true (every blocker).
 const tier=disruptionKnowledge(battleKnowledgeRating(profile?.battling)),knowledge=extra.terrainPriority&&!tier.blockers?Object.freeze({...tier,blockers:'terrain'}):tier,foresight=disruptionForesight(profile?.battling?.tacticalCoordination);
 return {revision:DISRUPTION_REVISION,knowledge,foresight,weights:DISRUPTION_WEIGHTS,moves:disruptionMoves(true),...extra};
}
