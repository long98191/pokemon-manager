// Stable per-trainer attributes; independent of battle RNG and team choice.
import {rng,hash} from '../util.mjs';
const names=['calculation','prediction','lead','resources','endgame','adaptability','risk'];
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
export function makeProfile(id,seed,skill=3){
 const level=clamp(Math.round(Number(skill)||3),1,4),r=rng(hash(seed,id,'ai-profile-v1')),attributes={};
 // One draw before lead keeps earlier seeded ratings for every kept attribute.
 for(const k of names){if(k==='lead')r();attributes[k]=clamp(3+level*3+Math.floor(r()*5)-2,1,20);}
 return {level,attributes,aggression:.25+r()*.5,riskAversion:.25+r()*.5};
}
export function profileFor(player,seed=0){const level=clamp(Math.round(Number(player.skill)||3),1,4),p=player.aiProfile||makeProfile(player.id,seed,level);return {...p,level,attributes:Object.fromEntries(names.map(k=>[k,clamp((p.attributes?.[k]||12)+(level-(p.level||level))*3,1,20)]))};}
export function initProfiles(state){for(const t of state.trainers){if(!t.aiProfile)t.aiProfile=makeProfile(t.id,state.seed,t.skill);else if(t.aiProfile.attributes)t.aiProfile.attributes=Object.fromEntries(Object.entries(t.aiProfile.attributes).filter(([k])=>names.includes(k)));}}
export function limits(p){const n=p.level;return {hypotheses:[0,1,2,3,4][n],responses:[0,2,3,4,6][n],noise:[0,.30,.15,.06,.015][n],budget:[0,45,80,140,220][n]};}
