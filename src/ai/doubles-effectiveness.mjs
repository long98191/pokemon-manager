// Shared state-dependent support checks for prediction and actual evaluation.
import {effectiveAbility,effectiveItem} from './doubles-knowledge.mjs';
import {statusMoveLands} from './doubles-status-moves.mjs';
const mid=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const stage=x=>Math.max(-6,Math.min(6,Math.round(Number.isFinite(x)?x:0)));
export const live=p=>!!p&&!p.fainted&&(p.hp??100)>0;
export function targetOf(side,loc,slot){return loc<0?{side,slot:-loc-1}:loc>0?{side:1-side,slot:loc-1}:{side,slot};}
export function changeStages(p,delta,hostile=false){
 const boosts={...p.boosts},a=effectiveAbility(p),blocked=hostile&&(['clearbody','whitesmoke','fullmetalbody'].includes(a)||effectiveItem(p)==='clearamulet');
 let requested=0,applied=0,lowered=false;
 for(const [k,v] of Object.entries(delta||{})){if(!Number.isFinite(v)||!v)continue;requested+=Math.abs(v);let d=v;if(a==='contrary')d=-d;if(a==='simple')d*=2;if(d<0&&hostile&&(blocked||(a==='hypercutter'&&k==='atk')||(a==='bigpecks'&&k==='def')||(a==='keeneye'&&k==='accuracy')))continue;
 const old=stage(boosts[k]),next=stage(old+d);boosts[k]=next;applied+=next-old;if(next<old)lowered=true;
 }
 if(hostile&&lowered&&a==='defiant'){const old=stage(boosts.atk);boosts.atk=stage(old+2);applied+=boosts.atk-old;}
 if(hostile&&lowered&&a==='competitive'){const old=stage(boosts.spa);boosts.spa=stage(old+2);applied+=boosts.spa-old;}
 const changed=Object.keys(boosts).some(k=>stage(boosts[k])!==stage(p.boosts?.[k]));
 return {boosts,applied,requested,changed,lowered};
}
export function statusAllowed(target,status,source,move){
 if(!live(target)||target.status||effectiveAbility(target)==='comatose')return false;
 if(effectiveAbility(source)==='prankster'&&move?.category==='Status'&&target.types?.includes('Dark')&&move.hostile)return false;
 if(status==='brn'&&(target.types?.includes('Fire')||effectiveAbility(target)==='waterveil'||effectiveAbility(target)==='waterbubble'))return false;
 if(status==='par'&&(target.types?.includes('Electric')||(move?.id==='thunderwave'&&target.types?.includes('Ground'))||effectiveAbility(target)==='limber'))return false;
 return true;
}
export function canTaunt(target){return live(target)&&!Object.keys(target.volatiles||{}).some(k=>mid(k)==='taunt')&&!['oblivious','aromaveil'].includes(effectiveAbility(target));}
export function reserveCandidates(view,side){
 if(side===0)return view.own.filter(p=>live(p)&&!p.active&&!view.activeOwn.some(x=>x?.id===p.id));
 const seen=view.opponent.pokemon.filter(p=>p.seen).length;
 return view.opponent.pokemon.filter(p=>live(p)&&!p.active&&!view.activeOpp.some(x=>x?.id===p.id)&&(p.seen||(p.sheet&&seen<4)));
}
export function fakeOutEligible(p,turn,last){return p?.enteredTurn!=null?turn<=p.enteredTurn+1:!last;}
export function estimatedPP(dex,p,m,view){
 const known=view.slots?.flat().find(x=>x.move===m.id&&Number.isFinite(x.maxpp))?.maxpp;
 // Champions caps fully boosted PP at 20; track publicly observed uses as
 // a lower bound (Pressure, called moves and PP restoration are approximations).
 const max=known??(Number.isFinite(m.pp)?Math.min(20,Math.floor(m.pp*8/5)):Infinity);
 return Math.max(0,max-(p.moveUses?.[m.id]||0));
}
export function supportEffect(e,source,target,hostile,field){
 // Alpha.6.5.10.1: the status moves' own immunities; an ally's status is a loss.
 if(e.statusMove)return statusMoveLands(e.move,target,source,field)?(hostile?1:-1):0;
 if(e.boosts){const x=changeStages(source,e.boosts);return x.requested?x.applied/x.requested:0;}
 if(e.targetBoosts){if(!live(target)||(hostile&&effectiveAbility(source)==='prankster'&&target.types?.includes('Dark')))return 0;const x=changeStages(target,e.targetBoosts,hostile);return x.requested?(hostile?-1:1)*x.applied/x.requested:0;}
 if(e.targetStatus)return statusAllowed(target,e.targetStatus,source,{id:e.move,category:'Status',hostile})?(hostile?1:-1):0;
 if(e.taunt)return canTaunt(target)&&!(hostile&&effectiveAbility(source)==='prankster'&&target.types?.includes('Dark'))?(hostile?1:-1):0;
 return 0;
}
