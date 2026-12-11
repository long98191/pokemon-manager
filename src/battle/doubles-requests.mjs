import {condition,speciesOf} from './requests.mjs';
import {effectiveAbility,effectiveItem,knowledgeID} from '../ai/doubles-knowledge.mjs';
const alive=p=>p&&!p.fainted&&(p.hp??100)>0;
// Showdown orders side.pokemon by current position, with active slots first.
// Fainted actives can still have a full moves array in request.active.
export function slotRequiresPass(req,i){
 const p=req.side?.pokemon?.[i];
 return !req.active?.[i]||!p||!p.active||condition(p.condition).fainted||!!p.commanding;
}
export function previewChoices(team,n=4){
 const out=[];function walk(seq){if(seq.length===n){out.push({id:'team '+seq.map(i=>i+1).join(''),kind:'preview',slots:seq,label:seq.map(i=>speciesOf(team[i].details)).join(' / ')});return;}for(let i=0;i<team.length;i++)if(!seq.includes(i))walk([...seq,i]);}walk([]);return out;
}
export function targetLocations(target,slot,foes,allies){
 const observed=[1,2].filter((_,i)=>alive(foes[i]));
 // Target locations are positions, not Pokémon identities. If the opponent
 // board is incomplete, retain explicit foe positions rather than an untargeted move.
 const enemy=observed.length?observed:[1,2],ally=-((1-slot)+1),self=-(slot+1),partner=alive(allies[1-slot])?[ally]:[];
 switch(target){case 'normal':case 'any':return [...enemy,...partner];case 'adjacentFoe':return enemy;case 'adjacentAlly':return partner;case 'adjacentAllyOrSelf':return [...partner,self];default:return [null];}
}
export function combineChoices(lists){
 const out=[];for(const a of lists[0])for(const b of lists[1]){
 if(a.kind==='switch'&&b.kind==='switch'&&a.teamSlot===b.teamSlot)continue;
 if(a.mega&&b.mega)continue;
 out.push({id:a.id+', '+b.id,kind:'joint',parts:[a,b],label:a.label+' + '+b.label});
 }return out;
}
// Request-confirmed trapping is authoritative. In uncertain requests only
// suppress a voluntary switch if public Shadow Tag is active and unambiguous.
// Never use unobserved opponent sets, or block forced replacements/pivot moves.
export function knownShadowTagTrap(active,own,foes,allies=[]){
 if(active?.trapped)return true;
 if(!active?.maybeTrapped||!own||!alive(own)||own.types?.includes('Ghost')||effectiveItem(own)==='shedshell'||effectiveAbility(own)==='shadowtag')return false;
 const live=[...foes,...allies].filter(alive),suppressed=p=>Object.keys(p.volatiles||{}).some(k=>['gastroacid','abilitysuppressed'].includes(knowledgeID(k)));
 if(live.some(p=>effectiveAbility(p)==='neutralizinggas'&&!suppressed(p)))return false;
 return foes.some(p=>alive(p)&&effectiveAbility(p)==='shadowtag'&&!suppressed(p)&&!Object.keys(p.volatiles||{}).some(k=>knowledgeID(k)==='illusion'));
}
// Learn only from an actual trapping rejection, never from omniscient data.
// If the offending slot is ambiguous, preserve normal joint-choice retry.
export function trappedSlotsFromError(error,choice,req){
 if(!/trapped/i.test(error||'')||req?.forceSwitch?.some(Boolean))return [];
 const parts=String(choice||'').split(',').map(x=>x.trim()),slots=parts.flatMap((p,i)=>/^switch\s+\d+$/.test(p)?[i]:[]);
 const explicit=slots.filter(i=>req?.active?.[i]?.trapped);if(explicit.length)return explicit;
 if(slots.length===1)return slots;
 const named=slots.filter(i=>{const name=String(req?.side?.pokemon?.[i]?.ident||'').split(': ').slice(1).join(': ');return name&&String(error).toLowerCase().includes(name.toLowerCase()+' is trapped');});
 return named.length===1?named:[];
}
export function doublesActions(req,view,rejected=new Set(),confirmedTrapped=new Set()){
 if(!req||req.wait)return {actions:[],slots:[]};
 const team=req.side?.pokemon||[];
 if(req.teamPreview)return {actions:previewChoices(team).filter(a=>!rejected.has(a.id)),slots:[]};
 const bench=team.flatMap((p,i)=>!p.active&&!condition(p.condition).fainted&&condition(p.condition).hp>0?[{id:'switch '+(i+1),kind:'switch',teamSlot:i,label:'Switch to '+speciesOf(p.details),species:speciesOf(p.details)}]:[]);
 const force=req.forceSwitch||[],forced=force.some(Boolean),allies=[0,1].map(i=>team[i]?.active?condition(team[i].condition):null),foes=view.activeOpp||[];
 const lists=[0,1].map(i=>{
 const active=req.active?.[i],pass={id:'pass',kind:'pass',label:'Pass',slot:i};
 if(forced){if(!force[i])return [pass];return [...bench.map(b=>({...b,slot:i})),...(bench.length<force.filter(Boolean).length?[pass]:[])];}
 if(slotRequiresPass(req,i))return [pass];
 const moves=(active.moves||[]).flatMap((m,j)=>{
 if(m.disabled||(m.pp===0&&!['struggle','recharge'].includes(m.id)))return [];
 const targets=targetLocations(m.target,i,foes,allies);
 return targets.flatMap(loc=>{const suffix=loc==null?'':' '+loc,id='move '+(j+1)+suffix,label=m.move+(loc==null?'':loc>0?' → foe '+loc:' → ally '+(-loc));
 const a={id,kind:'move',slot:i,move:m.id,name:m.move,pp:m.pp,maxpp:m.maxpp,target:m.target,targetLoc:loc,label};
 return active.canMegaEvo?[a,{...a,id:'move '+(j+1)+suffix+' mega',mega:true,megaSpecies:active.canMegaEvo,label:'Mega + '+label}]:[a];});
 });
 return [...moves,...(!confirmedTrapped.has(i)&&!knownShadowTagTrap(active,view.activeOwn?.[i],foes,view.activeOwn||[])?bench.map(b=>({...b,slot:i,uncertain:!!active.maybeTrapped})):[])];
 });
 let actions=combineChoices(lists).filter(a=>!rejected.has(a.id));
 if(forced){const max=Math.min(bench.length,force.filter(Boolean).length);actions=actions.filter(a=>a.parts.filter(p=>p.kind==='switch').length===max);}
 if(!actions.length&&!rejected.has('default'))actions=[{id:'default',kind:'default',label:'Automatic legal choice'}];
 return {actions,slots:lists};
}
