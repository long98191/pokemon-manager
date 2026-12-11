// Alpha 6.5.4.3.2: exact per-projection likelihood, no posterior update.
// Never consume the current private request or a truth build for the opponent.
import {resolveDamageDependencies} from './doubles-damage-dependencies.mjs';
import {championsStats,knowledgeID as id} from './doubles-knowledge.mjs';
import {weightedDamage} from './damage-distribution.mjs';
import {STAT_KEYS,legalInvestment} from './doubles-build-priors.mjs';
import {findRegisteredForm,originForms} from '../battle/form-identity.mjs';
import {canFactorHP} from './doubles-build-damage-optimized.mjs';
import {historicalFairyAuraMode} from './doubles-agent.mjs';
export const DAMAGE_LIKELIHOOD_REVISION='damage-likelihood-4.3-fairy-aura';
const at=(ctx,x)=>ctx?.board?.[x.side]?.[x.slot];
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const flag=(o,k)=>Object.entries(o||{}).some(([n,v])=>id(n)===k&&v);
const sideOrder=(p)=>p==='p1'?['p1','p2']:['p2','p1'];
// Pinned percentage display model. 100 is reserved for full HP, 0 for faint.
// The fixture audit checks engine public tokens against this function.
export function publicHPDisplay(hp,max){if(!Number.isInteger(hp)||!Number.isInteger(max)||max<=0||hp<0||hp>max)throw Error('Invalid integer HP');return hp===max?100:hp===0?0:Math.max(1,Math.floor(100*hp/max));}
export function compatibleHP(obs,max){
 if(!obs||!Number.isInteger(max)||max<=0)return [];
 if(obs.kind==='fainted')return [0];
 if(obs.kind==='own-exact')return obs.max===max&&Number.isInteger(obs.current)&&obs.current>=0&&obs.current<=max?[obs.current]:[];
 if(obs.kind!=='public-rounded'||obs.denominator!==100||!Number.isInteger(obs.display))return [];
 const n=obs.display;if(n<0||n>100)return [];if(n===0)return [0];if(n===100)return [max];
 const lo=n===1?1:Math.ceil(n*max/100),hi=Math.min(max-1,Math.ceil((n+1)*max/100)-1);return Array.from({length:Math.max(0,hi-lo+1)},(_,i)=>lo+i);
}
// P(after display | before display, landed noncritical hit, projected SP).
// Unknown pre-hit exact HP is marginalized uniformly over compatible integer
// states, not treated as a continuous interval. KO clamps HP at zero.
export function hitLikelihood({before,after,maxHP,rolls,weights,priorHP=null}){
 const pre=compatibleHP(before,maxHP).filter(x=>x>0),post=new Set(compatibleHP(after,maxHP));
 if(!pre.length||!post.size)return 0;
 const values=weightedDamage(rolls,weights);
 if(values.some(r=>!Number.isInteger(r.damage)))throw Error('Expected absolute integer damage rolls');
 const pm=priorHP?pre.map(h=>priorHP(h)):pre.map(()=>1),mass=sum(pm);if(!(mass>0)||pm.some(x=>!Number.isFinite(x)||x<0))throw Error('Invalid HP weights');
 let p=0;for(let i=0;i<pre.length;i++)for(const r of values)if(r.damage>0&&post.has(Math.max(0,pre[i]-r.damage)))p+=pm[i]/mass*r.weight;
 return Math.min(1,p);
}
export function exactInvestmentAxes(axes){
 if(new Set(axes).size!==axes.length||axes.some(k=>!STAT_KEYS.includes(k))||axes.length>3)throw Error('Unsupported likelihood axes');
 const keys=STAT_KEYS.filter(k=>axes.includes(k)),sp=Object.fromEntries(STAT_KEYS.map(k=>[k,0])),rows=[];
 function visit(i,used){if(i===keys.length){rows.push({key:keys.map(k=>sp[k]).join(','),sp:{...sp}});return;}const k=keys[i];for(let n=0;n<=Math.min(32,66-used);n++){sp[k]=n;visit(i+1,used+n);}sp[k]=0;}
 visit(0,0);return {keys,rows};
}
// Conservative guard: these mechanics require additional field/volatile
// reconstruction or per-hit state and are not safe likelihood constraints yet.
const fieldAbilities=new Set(['friendguard','aurabreak','darkaura','tabletsofruin','swordofruin','vesselofruin','beadsofruin','battery','powerspot','flowergift','neutralizinggas','cloudnine','airlock','steelyspirit','plus','minus','commander']);
const unsafeAbilities=new Set(['protosynthesis','quarkdrive','download','trace','imposter','illusion','receiver','powerofalchemy','parentalbond','disguise','iceface','terashell','slowstart','stakeout','analytic','flashfire','electromorphosis','windpower','supremeoverlord','sheerforce','tintedlens','punkrock','waterbubble','aerilate','pixilate','refrigerate','galvanize','normalize','liquidvoice']);
const hpAbilities=new Set(['blaze','torrent','overgrow','swarm','defeatist']);
const unsafeItems=new Set(['focusband','metronome','weaknesspolicy','roomservice','loadeddice','boosterenergy']);
const defenderHPAbilities=new Set(['multiscale','shadowshield']);
const resistBerries={chilanberry:'normal',occaberry:'fire',passhoberry:'water',wacanberry:'electric',rindoberry:'grass',yacheberry:'ice',chopleberry:'fighting',kebiaberry:'poison',shucaberry:'ground',cobaberry:'flying',payapaberry:'psychic',tangaberry:'bug',chartiberry:'rock',kasibberry:'ghost',habanberry:'dragon',colburberry:'dark',babiriberry:'steel',roseliberry:'fairy'};
const allowedVolatiles=new Set(['confusion','taunt','encore','disable','leechseed','yawn','substitute','trapped','partiallytrapped','protect','detect','mustrecharge','recharge','torment','attract','flinch','saltcure','ingrain','aquaring']);
const safeFields=new Set(['trickroom','electricterrain','grassyterrain','mistyterrain','psychicterrain']);
const safeSides=new Set(['reflect','lightscreen','auroraveil','tailwind','stealthrock','spikes','toxicspikes','stickyweb','safeguard','mist']);
const megaForm=p=>p?.damageContext?.mega;
function formRegistration(p,sets,own,dex){
 if(!p||p.transformed||p.identityUncertain||p.damageContext?.formTemporary)return null;
 const s=findRegisteredForm(dex,p,sets);if(!s?.nature||!s.ability)return null;
 if(!own&&(s.sp!=null||s.evs!=null||s.stats!=null))throw Error('Private opponent registration supplied');
 if(own&&!legalInvestment(Object.fromEntries(STAT_KEYS.map(k=>[k,s.evs?.[k]??0]))))return null;
 const form=dex.species.get(p.species),base=dex.species.get(s.species);
 let ability=s.ability;
 if(id(s.species)!==id(p.species)){
  if(!megaForm(p)||!form.isMega||!originForms(dex,p.species).has(id(s.species))&&id(form.baseSpecies)!==id(s.species)||form.baseStats.hp!==base.baseStats.hp)return null;
  const stone=dex.items.get(s.item),target=typeof stone.megaStone==='string'?stone.megaStone:stone.megaStone?.[base.name]||stone.megaStone?.[base.id];
  if(id(target)!==id(form.name)&&id(form.requiredItem)!==id(s.item))return null;
  const abilities=[...new Set(Object.values(form.abilities||{}).map(id))];if(abilities.length!==1)return null;ability=abilities[0];
 }
 if(p.ability&&id(p.ability)!==id(ability))return null;
 return {set:s,ability};
}
// Board-wide abilities are resolved from the observer's historical public
// board and registrations, not the current battle request or hidden builds.
export function resolveHistoricalBoardDamage({start,pre,move,perspective,dex,ownSets,opponentSheet}){
 const scan=ctx=>{
  const sources=[];for(const [side,ps] of Object.entries(ctx.board))for(let slot=0;slot<ps.length;slot++){
   const p=ps[slot];if(!p||p.fainted||p.damageContext?.health?.fainted||p.damageContext?.health?.current===0)continue;
   const s=formRegistration(p,side===perspective?ownSets:opponentSheet,side===perspective,dex);
   if(!s)return {reason:'unknown-board-ability'};
   const ability=id(s.ability);
   if(fieldAbilities.has(ability))return {reason:'unverified-board-ability',ability};
   if(ability==='fairyaura'&&!flag(p.volatiles,'gastroacid')&&!flag(p.volatiles,'abilitysuppressed'))sources.push({side,slot,id:p.id});
  }return {sources};
 };
 const before=scan(start);if(before.reason)return before;
 // Fairy Aura never affects ordinary non-Fairy attacks. Dynamic typing
 // that might change into Fairy is already excluded by the move/ability guards.
 const relevant=move.type==='Fairy',active=relevant&&before.sources.length>0;
 if(relevant){
  const after=scan(pre);if(after.reason)return after;
  if(active!==(after.sources.length>0))return {reason:'changed-fairy-aura-context'};
 }
 return {fairyAura:active,fairyAuraSources:before.sources};
}
const safeAuraCompatibilityAbilities=new Set(['fairyaura','pressure','prankster','unaware','magicguard','intimidate','roughskin','clearbody','innerfocus','keeneye','naturalcure','stormdrain','stickyhold','sandforce','levitate','sturdy','multiscale','shadowshield','cursedbody','frisk','oblivious','regenerator','shellarmor','battlearmor','soundproof','waterabsorb','voltabsorb','overgrow','blaze','torrent','swarm','infiltrator','competitive','defiant','quickfeet','unburden','scrappy','hyper cutter'.replace(' ',''),'synchronize','telepathy','justified','moxie','chlorophyll','drought','drizzle']);
const safeAuraCompatibilityItems=new Set(['','lifeorb','expertbelt','choiceband','choicespecs','choicescarf','assaultvest','focussash','leftovers','sitrusberry','lumberry','rockyhelmet','covertcloak','clearamulet','mentalherb','whiteherb','safetygoggles','heatrock','damprock','lightclay','airballoon','shedshell']);
function canUseAuraCompatibility(a,b,move,dex,dependency){
 // Restrict manual base-power fallback to ordinary Fairy attacks with
 // known non-BP abilities and items (or inert Mega stones). Native
 // calculator mode retains its normal compound modifier behavior.
 const itemOK=p=>{const i=id(p.revealedItem);return safeAuraCompatibilityItems.has(i)||!!dex.items.get(i).megaStone;};
 return dependency.kind==='ordinary'&&move.type==='Fairy'&&safeAuraCompatibilityAbilities.has(id(a.revealedAbility))&&safeAuraCompatibilityAbilities.has(id(b.revealedAbility))&&itemOK(a)&&itemOK(b);
}
function reconstruct(p,reg,own){
 if(!p||!reg||!p.damageContext)return null;
 const s=reg.set,ability=reg.ability,item=p.itemRemoved?'':p.item??s.item;
 return {species:p.species,name:p.name,types:[...p.types],boosts:{...p.damageContext.boosts},status:p.status||'',volatiles:{...p.volatiles},revealedAbility:ability,revealedItem:item,itemRemoved:p.itemRemoved,sheet:{species:s.species,nature:s.nature,ability:id(ability),item:id(item),...(own?{sp:{...s.evs}}:{})}};
}
function observationHealth(p,side,perspective){
 const h=p?.damageContext?.health;if(!h)return null;
 if(h.fainted)return {kind:'fainted'};
 if(side===perspective&&h.max!==100&&h.max!==48)return {kind:'own-exact',max:h.max,current:h.current};
 if(h.max!==100)return null;
 return {kind:'public-rounded',denominator:100,display:h.current};
}
function guardMon(p,{attacker=false,move,after}={}){
 if(!p)return 'missing-registration';
 const a=id(p.revealedAbility),i=id(p.revealedItem);
 if(unsafeAbilities.has(a))return 'unverified-ability';
 // Eviolite is not certified against the pinned Champions calculator.
 // Do not turn its failed fixture into an investment constraint.
 if(!attacker&&i==='eviolite')return 'unverified-eviolite';
 if(unsafeItems.has(i)||i.endsWith('gem'))return 'unverified-item';
 if(i.endsWith('berry')&&!['sitrusberry','oranberry','figyberry','wikiberry','magoberry','aguavberry','iapapaberry','lumberry','chestoberry','rawstberry','aspearberry','cheriberry','pechaberry','persimberry'].includes(i)){
  if(!resistBerries[i]||!attacker&&(move.id==='weatherball'||resistBerries[i]===id(move.type)))return 'unverified-item';
 }
 // A surviving target with >1 displayed HP cannot have triggered Sash/Sturdy.
 // Preserve conservative deferral when an unobserved activation could affect likelihood.
 if(!attacker&&(i==='focussash'||a==='sturdy')&&(after.kind==='fainted'||after.kind==='own-exact'&&after.current<=1||after.kind==='public-rounded'&&after.display<=1))return 'survival-context';
 if(Object.entries(p.volatiles||{}).some(([k,v])=>v&&!allowedVolatiles.has(id(k))))return 'unverified-volatile';
 return null;
}
function mechanicallySame(a,b){return !!a&&!!b&&a.id===b.id&&a.species===b.species&&JSON.stringify([a.types,a.status,a.item,a.itemRemoved,a.ability,a.damageContext?.boosts,a.volatiles])===JSON.stringify([b.types,b.status,b.item,b.itemRemoved,b.ability,b.damageContext?.boosts,b.volatiles]);}
export function prepareDamageLikelihood({row,perspective,dex,ownSets,opponentSheet,estimator,maxHypotheses=40000,optimize=true}){
 const defer=reason=>({status:'deferred',reason});
 if(row.status!=='candidate'||!row.context)return defer('not-candidate');
 if(!['p1','p2'].includes(perspective)||row.attacker.side===row.target.side)return defer('invalid-perspective');
 if(opponentSheet.some(s=>s.sp!=null||s.evs!=null||s.stats!=null))throw Error('Private opponent registration supplied');
 if(row.context.historyUnsafe)return defer('incomplete-historical-state');
 const start=row.context.moveStart,pre=row.context.preHit,ar=row.attacker,tr=row.target,pa=at(start,ar),pb=at(start,tr),foe=ar.side!==perspective;
 if(!mechanicallySame(pa,at(pre,ar))||!mechanicallySame(pb,at(pre,tr))||JSON.stringify(start.field)!==JSON.stringify(pre.field)||JSON.stringify(start.sideConditions)!==JSON.stringify(pre.sideConditions))return defer('changed-hit-context');
 if(!pa||!pb)return defer('missing-historical-participant');
 const move=dex.moves.get(row.move),ra=formRegistration(pa,foe?opponentSheet:ownSets,!foe,dex),rb=formRegistration(pb,foe?ownSets:opponentSheet,foe,dex),a=reconstruct(pa,ra,!foe),b=reconstruct(pb,rb,foe);
 const rejection=guardMon(a,{attacker:true,move})||guardMon(b,{move,after:row.health.after});if(rejection)return defer(rejection);
 if([pa,pb].some(p=>p.damageContext.level!==50))return defer('unsupported-level');
 const dependency=resolveDamageDependencies(move,a,b);
 if(!dependency.axes)return defer(dependency.reason);
 // The legacy compatibility path is exact for ordinary special attacks
 // against an unboosted SpD stat without other defensive stat modifiers.
 // Do not extend a verified single modifier to compound mechanics.
 const vest=id(b.revealedItem)==='assaultvest'&&dependency.axes.defender.includes('spd');
 if(vest&&(dependency.kind!=='ordinary'||move.category!=='Special'||(b.boosts.spd||0)!==0||id(start.field.weather)==='sandstorm'&&b.types.includes('Rock')||!['pressure','stormdrain','stickyhold','sandforce','naturalcure','unaware','roughskin','intimidate','clearbody','innerfocus','keeneye','overgrow','blaze','torrent','swarm','levitate','sturdy','multiscale','shadowshield','cursedbody','frisk','oblivious','regenerator','shellarmor','battlearmor','soundproof','waterabsorb','voltabsorb','flashfire','immunity','own tempo'.replace(' ','')].includes(id(b.revealedAbility))))return defer('unverified-assault-vest-context');
 // Explicitly supported dynamic cases only. Native calculator must still
 // pass fixture truth validation before any posterior may consume these.
 const dynamicHP=['eruption','waterspout','dragonenergy'].includes(move.id);
 if(dependency.kind==='dynamic'&&!dynamicHP&&move.id!=='weatherball'&&move.id!=='hex')return defer(dependency.reason||'dynamic-context');
 if(dependency.kind==='fixed')return defer('fixed-damage-context');
 if(move.multihit||move.multiaccuracy||move.ohko)return defer('multihit-or-ohko');
 if(Object.keys(start.field.conditions||{}).some(k=>!safeFields.has(id(k))))return defer('unverified-field');
 if(Object.values(start.sideConditions||{}).some(x=>Object.keys(x).some(k=>!safeSides.has(id(k)))))return defer('unverified-side-condition');
 const weatherNames={raindance:'RainDance',sunnyday:'SunnyDay',sandstorm:'Sandstorm',snow:'Snow',snowscape:'Snow'};
 if(start.field.weather&&!weatherNames[id(start.field.weather)])return defer('unverified-weather');
 const board=resolveHistoricalBoardDamage({start,pre,move,perspective,dex,ownSets,opponentSheet});if(board.reason)return defer(board.reason);
 const auraMode=board.fairyAura?historicalFairyAuraMode():null;
 if(auraMode==='unsupported')return defer('unverified-fairy-aura-calculator');
 const manualAura=auraMode==='compatibility'||auraMode==='participant'&&![id(a.revealedAbility),id(b.revealedAbility)].includes('fairyaura');
 if(manualAura&&!canUseAuraCompatibility(a,b,move,dex,dependency))return defer('unverified-fairy-aura-combination');
 const ah=observationHealth(pa,ar.side,perspective),bh=row.health.before,after=row.health.after;
 if(!ah||bh.kind==='public-rounded'&&bh.denominator!==100||after.kind==='public-rounded'&&after.denominator!==100)return defer('unsupported-health-display');
 // Exact attacker HP matters for HP-powered moves and low-HP abilities.
 // Include HP as an inferred axis if the hidden attacker has such a modifier.
 const needsAttackerHP=dynamicHP||hpAbilities.has(id(a.revealedAbility)),axes=[...(foe?dependency.axes.attacker:dependency.axes.defender)];
 if(foe&&needsAttackerHP&&!axes.includes('hp'))axes.push('hp');
 if(axes.length>3)return defer('projection-budget');
 const projection=exactInvestmentAxes(axes);if(projection.rows.length>maxHypotheses)return defer('projection-budget');
 const order=sideOrder(perspective),ctx={...start.field,weather:weatherNames[id(start.field.weather)]||null,sideConditions:order.map(s=>start.sideConditions[s]||{}),spreadTargets:row.spreadTargets,helpingHand:row.context.helpingHand?1:0,fairyAura:board.fairyAura};
 // Both reconstructed participants carry explicit SP sheets. Passing no own
 // sets prevents the shared calculator from rematching a historical nickname.
 const raw=estimator({field:ctx,ownSideConditions:ctx.sideConditions[0],opponent:{sideConditions:ctx.sideConditions[1]}},[],3,false,false,{pipeline:true,historicalAssaultVest:vest,historicalFairyAura:board.fairyAura});
 const rollCache=new Map(),reuse={factored:0,rollCacheHits:0,rollCacheMisses:0},needsDefenderHP=defenderHPAbilities.has(id(b.revealedAbility));
 function evaluate(sp){
  if(!legalInvestment(sp))throw Error('Illegal likelihood investment');
  const aa=foe?{...a,sheet:{...a.sheet,sp}}:a,bb=foe?b:{...b,sheet:{...b.sheet,sp}};
  const maxA=championsStats(dex,a.species,aa.sheet.sp,aa.sheet.nature).hp,maxB=championsStats(dex,b.species,bb.sheet.sp,bb.sheet.nature).hp;
  // When HP is irrelevant to attacker damage, do not condition on its
  // display using a fictitious projected HP stat. Own exact HP is checked.
  const preA=needsAttackerHP||!foe?compatibleHP(ah,maxA).filter(h=>h>0):[maxA];
  const preB=compatibleHP(bh,maxB).filter(h=>h>0);if(!preA.length||!preB.length)return 0;
  let likelihood=0;
  const aaHP=needsAttackerHP?preA:[preA[0]],bbHP=needsDefenderHP?preB:[preB[0]];
  const factor=optimize&&!foe&&!needsDefenderHP&&dependency.kind==='ordinary'&&canFactorHP({...aa,hp:100*aaHP[0]/maxA},{...bb,hp:100*bbHP[0]/maxB},move,false,false,{partial:true,dex});
  // Reference path visits each compatible HP state whenever HP can change
  // rolls. Factored path caches absolute rolls only, never likelihood mass.
  for(const h of aaHP)for(const hb of bbHP){
   const aNow={...aa,hp:100*h/maxA},bNow={...bb,hp:100*hb/maxB},canonical=factor?{...bNow,hp:100,sheet:{...bNow.sheet,sp:{...bNow.sheet.sp,hp:0}}}:bNow;
   const calcHP=factor?championsStats(dex,b.species,canonical.sheet.sp,canonical.sheet.nature).hp:maxB;
   const k=factor?JSON.stringify([h,...projection.keys.filter(k=>k!=='hp').map(k=>sp[k])]):null;
   let dist=factor?rollCache.get(k):null;if(factor){reuse.factored++;if(dist)reuse.rollCacheHits++;else reuse.rollCacheMisses++;}
   if(!dist){
    const beforeFallbacks=raw.metrics().fallbacks,q=raw.damage(aNow,canonical,move,foe,false,ctx);
    if(raw.metrics().fallbacks!==beforeFallbacks||!Array.isArray(q.rolls)||q.maxHP!==calcHP)throw Error('Likelihood calculator fallback/HP mismatch: '+move.id);
    const rolls=q.rolls.map(r=>Math.round(r*calcHP));if(q.rolls.some((r,i)=>Math.abs(r*calcHP-rolls[i])>1e-7))throw Error('Noninteger calculator roll');
    dist={rolls,weights:q.weights};if(factor)rollCache.set(k,dist);
   }
   likelihood+=hitLikelihood({before:bh,after,maxHP:maxB,...dist,...(needsDefenderHP?{priorHP:x=>Number(x===hb)}:{})});
  }
  return likelihood/(aaHP.length*bbHP.length);
 }
 return {status:'ready',axes:projection.keys,projection,evaluate,metrics:()=>({...raw.metrics(),...reuse,fairyAura:board.fairyAura,fairyAuraSources:board.fairyAuraSources.length}),dependency};
}
export function evaluateDamageLikelihood(args){
 const prepared=prepareDamageLikelihood(args);if(prepared.status!=='ready')return prepared;
 const rows=prepared.projection.rows.map(r=>({...r,likelihood:prepared.evaluate(r.sp)}));
 const nonzero=rows.filter(r=>r.likelihood>0).length;
 return {status:nonzero?'evaluated':'contradiction',axes:prepared.axes,rows,nonzero,possible:rows.length,metrics:prepared.metrics(),dependency:prepared.dependency};
}

// Cache is scoped to an observer and one match. Context changes invalidate
// the key rather than silently sharing likelihoods across identities.
export function createDamageLikelihoodCache(args,{limit=128}={}){
 if(!Number.isInteger(limit)||limit<1)throw Error('Invalid evidence cache limit');
 const cache=new Map(),scope={...args,ownSets:structuredClone(args.ownSets),opponentSheet:structuredClone(args.opponentSheet)};let hits=0,misses=0;
 return {get(row){const key=JSON.stringify(row);if(cache.has(key)){const v=cache.get(key);cache.delete(key);cache.set(key,v);hits++;return v;}misses++;const v=evaluateDamageLikelihood({...scope,row});for(const r of v.rows||[]){Object.freeze(r.sp);Object.freeze(r);}if(v.rows)Object.freeze(v.rows);if(v.axes)Object.freeze(v.axes);if(v.metrics)Object.freeze(v.metrics);Object.freeze(v);cache.set(key,v);if(cache.size>limit)cache.delete(cache.keys().next().value);return v;},metrics:()=>({hits,misses,size:cache.size})};
}
