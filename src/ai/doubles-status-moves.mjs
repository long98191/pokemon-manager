// Alpha.6.5.10.1: moves that put the target to sleep, poison or paralyse it.
//
// Before this, the turn simulator only knew Will-O-Wisp and Thunder Wave.
// Sleep Powder, Spore, Hypnosis, Yawn, Toxic, Stun Spore and Glare did
// nothing in it, wherever they were aimed, so a plan that slept its own
// partner scored the same as one that slept a foe (an in-game report: Venusaur
// Sleep Powdering its own Charizard).
//
// With the primary's option statusMoves:
// - the AI never aims one of these moves (or Will-O-Wisp, Thunder Wave) at its
//   partner;
// - each move carries its status, so the simulator applies it with the game's
//   immunities, and a Pokémon put to sleep before it moves loses its action;
// - a Pokémon already asleep acts only with the chance it wakes up this turn;
// - each status has a value for the turns after this one (STATUS_UTILITY),
//   scaled like Will-O-Wisp's by the trainer's grasp of mechanics.
import {effectiveAbility,effectiveItem} from './doubles-knowledge.mjs';

const mid=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');

export const STATUS_MOVES=Object.freeze({
 spore:'slp',sleeppowder:'slp',hypnosis:'slp',sing:'slp',lovelykiss:'slp',grasswhistle:'slp',darkvoid:'slp',
 yawn:'yawn',toxic:'tox',poisonpowder:'psn',stunspore:'par',glare:'par',thunderwave:'par',willowisp:'brn'
});
// Value of the status for the turns after this one, before the mechanics
// scale. Will-O-Wisp and Thunder Wave keep their old .12. Sleep and Yawn were
// tuned on 160 games at every attribute 12 so carriers use them within half to
// one times real players' rates (Sleep Powder 19% vs 41%, Hypnosis 25% vs
// 26%, Yawn 13% vs 28%); higher values did not raise Sleep Powder further.
export const STATUS_UTILITY=Object.freeze({slp:3,yawn:3,tox:.1,psn:.06,par:.12,brn:.12});
const POWDER=new Set(['spore','sleeppowder','poisonpowder','stunspore']);
// Sleep Talk and Snore are used while asleep.
const ASLEEP_MOVES=new Set(['sleeptalk','snore']);

const grounded=p=>!(p?.types||[]).includes('Flying')&&effectiveAbility(p)!=='levitate'&&effectiveItem(p)!=='airballoon';
const statusOf=move=>STATUS_MOVES[mid(move)]||null;
export const isStatusMove=move=>!!statusOf(move);

// Whether the move can give the target its status (also used for Yawn, which
// needs a target that could fall asleep). field: {conditions, weather}.
export function statusMoveLands(move,target,source,field={}){
 const m=mid(move),status=statusOf(m);
 if(!status||!target||target.fainted||(target.hp??100)<=0||target.status)return false;
 const ability=effectiveAbility(target),types=target.types||[],conditions=field?.conditions||{};
 if(['goodasgold','magicbounce','comatose','purifyingsalt'].includes(ability))return false;
 if(effectiveAbility(source)==='prankster'&&types.includes('Dark'))return false;
 if(POWDER.has(m)&&(types.includes('Grass')||ability==='overcoat'||effectiveItem(target)==='safetygoggles'))return false;
 if(ability==='leafguard'&&field?.weather==='SunnyDay')return false;
 if(grounded(target)&&conditions['Misty Terrain'])return false;
 if(status==='slp'||status==='yawn'){
  if(['insomnia','vitalspirit','sweetveil'].includes(ability))return false;
  if(grounded(target)&&conditions['Electric Terrain'])return false;
  if(status==='yawn'&&Object.keys(target.volatiles||{}).some(k=>mid(k)==='yawn'))return false;
 }
 if(status==='tox'||status==='psn'){
  if(['immunity','pastelveil'].includes(ability))return false;
  if((types.includes('Poison')||types.includes('Steel'))&&effectiveAbility(source)!=='corrosion')return false;
 }
 if(status==='par'){
  if(ability==='limber'||types.includes('Electric'))return false;
  if(m==='thunderwave'&&types.includes('Ground'))return false;
 }
 if(status==='brn'&&(types.includes('Fire')||['waterveil','waterbubble','thermalexchange'].includes(ability)))return false;
 return true;
}

// Chance that a sleeping Pokémon wakes up when it tries to move this turn.
// The game puts it to sleep for 1-3 of its move attempts, evenly; sleepChecks
// counts the attempts it has already spent asleep (the observation tracks
// it from the log; missing means one). Early Bird spends two a turn.
export function wakeChance(p){
 if(p?.status!=='slp')return 1;
 const step=effectiveAbility(p)==='earlybird'?2:1,done=(p.sleepChecks??1)*step;
 if(done>=3)return 1;
 // Sleep lasts N attempts (N = 1, 2 or 3), woken on attempt N + 1.
 const left=[1,2,3].filter(n=>n>=done),wake=left.filter(n=>n<done+step).length;
 return left.length?wake/left.length:1;
}
export const actsWhileAsleep=move=>ASLEEP_MOVES.has(mid(move));
