// Alpha.6.4.1.3: strictly opponent-independent preview. No observation of foes.
import {championsStats,knowledgeID as id} from './doubles-knowledge.mjs';
export const PREVIEW_REVISION='own-plan-4';
export const FUTURE_PREVIEW_WEIGHTS=Object.freeze({lead:35/90,matchup:20/90,synergy:20/90,reserve:15/90});
export const OWN_PREVIEW_WEIGHTS=Object.freeze({lead:.40,synergy:.30,reserve:.30});
const clamp=x=>Math.max(0,Math.min(1,x));
const mean=xs=>xs.reduce((a,b)=>a+b,0)/Math.max(1,xs.length);
const weatherAbility={drought:'sun',drizzle:'rain',sandstream:'sand',snowwarning:'snow'};
const weatherMove={sunnyday:'sun',raindance:'rain',sandstorm:'sand',snowscape:'snow'};
const weatherSpeed={chlorophyll:'sun',swiftswim:'rain',sandrush:'sand',slushrush:'snow'};
const spreadTargets=new Set(['allAdjacent','allAdjacentFoes','all']);
const pivotMoves=['partingshot','uturn','voltswitch','flipturn','chillyreception','batonpass'];
const SETUP={dragondance:{atk:1,spe:1},swordsdance:{atk:2},nastyplot:{spa:2},calmmind:{spa:1,spd:1},bulkup:{atk:1,def:1},quiverdance:{spa:1,spd:1,spe:1},clangoroussoul:{atk:1,def:1,spa:1,spd:1,spe:1},shellsmash:{atk:2,spa:2,spe:2,def:-1,spd:-1},irondefense:{def:2},bellydrum:{atk:6}};
const setupMoves=Object.keys(SETUP);
export const COMPONENT_WEIGHTS=Object.freeze({lead:{offense:.25,board:.35,reliability:.25,safety:.15},synergy:{leadPair:.35,links:.35,reservePair:.15,diversity:.10,mega:.05},reserve:{support:.30,offense:.25,defense:.20,alternative:.15,sustain:.10}});
const rating=x=>Number.isFinite(x)?Math.max(1,Math.min(20,Math.round(x))):10;
export function previewPersonality(opts={}){
 const aggression=rating(opts.aggression),setup=rating(opts.setup),risk=rating(opts.risk),switching=rating(opts.switching);
 const a=(aggression-10)/10,s=(setup-10)/10,r=(risk-10)/10,p=(switching-10)/10;
 const norm=o=>{const total=Object.values(o).reduce((n,v)=>n+v,0);return Object.fromEntries(Object.entries(o).map(([k,v])=>[k,v/total]));};
 return {aggression,setup,risk,switching,weights:{lead:norm({offense:.25*(1+.6*a-.25*s),board:.35*(1+.65*s),reliability:.25*(1-.45*r),safety:.15*(1-.4*a-.35*r)}),synergy:COMPONENT_WEIGHTS.synergy,reserve:norm({support:.30*(1+.45*s),offense:.25*(1+.6*a),defense:.20*(1-.35*a+.3*p),alternative:.15,sustain:.10*(1+.65*p)})}};
}
export const TURN2_LIMITS=Object.freeze({openingCandidates:2,actionsPerSlot:2,continuationWeight:.25,switchCost:.06,pivotCost:.035});
const weighted=(values,weights)=>Object.entries(weights).reduce((n,[k,w])=>n+w*(values[k]||0),0);
const smooth=(x,scale)=>Math.max(0,x)/(Math.max(0,x)+scale);
const mult=n=>n>=0?(2+n)/2:2/(2-n);
const priorityGuard=a=>['armortail','queenlymajesty','dazzling'].includes(a);
const speedControlMoves=['electroweb','icywind','rocktomb','bulldoze','stringshot','thunderwave'];
const sleepMoves=['sleeppowder','spore','hypnosis','yawn'];
const hpCost={clangoroussoul:1/3,bellydrum:.5};
const protection=['protect','detect','kingsshield','spikyshield','banefulbunker'];
const caches=new WeakMap(),limit=2048;
const CHOICE=new Set(['choiceband','choicespecs','choicescarf']);
const SELF_DROPS={leafstorm:{spa:-2},dracometeor:{spa:-2},overheat:{spa:-2},fleurcannon:{spa:-2},psychoboost:{spa:-2},closecombat:{def:-1,spd:-1},superpower:{atk:-1,def:-1},hammerarm:{spe:-1},icehammer:{spe:-1},clangingscales:{def:-1},makeitrain:{spa:-1},headlongrush:{def:-1,spd:-1},vcreate:{def:-1,spd:-1,spe:-1}};
const RECOIL={flareblitz:[1,3],doubleedge:[1,3],wavecrash:[1,3],woodhammer:[1,3],bravebird:[1,3],headsmash:[1,2],lightofruin:[1,2],wildcharge:[1,4],takedown:[1,4]};
const ATTACK_TYPES=['Normal','Fire','Water','Electric','Grass','Ice','Fighting','Poison','Ground','Flying','Psychic','Bug','Rock','Ghost','Dragon','Dark','Steel','Fairy'];
const moveAccuracy=m=>typeof m?.accuracy==='number'?clamp(m.accuracy/100):1;
const stages=(boosts,delta)=>{for(const [k,n] of Object.entries(delta||{}))if(Number.isFinite(n))boosts[k]=Math.max(-6,Math.min(6,(boosts[k]||0)+n));};
function typeFactors(dex,types){
 return Object.fromEntries(ATTACK_TYPES.map(t=>[t,types.reduce((v,d)=>{
  const n=dex.types?.get?.(d)?.damageTaken?.[t];
  return v*(n===1?2:n===2?.5:n===3?0:(!dex.types&&t==='Ground'&&d==='Flying'?0:1));
 },1)]));
}
export function describeTeam(sets,dex){
 return sets.map(s=>{
  const base=dex.species.get(s.species),item=dex.items.get(s.item||''),stone=item.megaStone;
  const form=typeof stone==='string'?stone:stone?.[base.name]||stone?.[base.id]||(base.otherFormes||[]).find(x=>id(dex.species.get(x).requiredItem)===id(s.item));
  const mega=!!(base.isMega||form),sp=form&&!base.isMega?dex.species.get(form):base;
  if(!sp.baseStats||!base.baseStats)throw Error('Unknown preview species '+s.species);
  const stats=championsStats(dex,sp.name,s.evs,s.nature),ability=id(form||base.isMega?sp.abilities?.[0]:s.ability||base.abilities?.[0]),originalAbility=id(s.ability||base.abilities?.[0]);
  const moves=(s.moves||[]).map(x=>dex.moves.get(x)),ids=moves.map(m=>m.id),has=x=>ids.includes(x),attacks=moves.filter(m=>m.category!=='Status'&&m.basePower>0);
  const offensiveStats=ability==='stancechange'&&dex.species.get('Aegislash-Blade')?.baseStats?championsStats(dex,'Aegislash-Blade',s.evs,s.nature):stats;
  const raw=m=>attackRaw({stats:offensiveStats,types:sp.types,ability,item:id(s.item)},m,{},null);
  const power=smooth(Math.max(0,...attacks.filter(m=>m.id!=='fakeout').map(raw)),16000),bulk=smooth(stats.hp*(stats.def+stats.spd)/2,17000),speed=stats.spe*(id(s.item)==='choicescarf'?1.5:1);
  const fake=has('fakeout'),redirect=has('ragepowder')||has('followme'),pivot=ids.some(x=>pivotMoves.includes(x)),guard=ids.some(x=>protection.includes(x)),heal=ids.some(x=>['lifedew','heal pulse','healpulse','recover','roost','strengthsap','pollenpuff'].includes(x))||ability==='hospitality';
  const setup=ids.some(x=>setupMoves.includes(x)),tailwind=has('tailwind'),room=has('trickroom'),slow=clamp((140-speed)/65),fast=clamp((speed-95)/95);
  const weather=weatherAbility[ability]||ids.map(x=>weatherMove[x]).find(Boolean)||null;
  const weatherBenefits={sun:clamp((weatherSpeed[ability]==='sun'?.85:0)+(has('solar beam')||has('solarbeam')?.25:0)+(attacks.some(m=>m.type==='Fire')?.25:0)+(has('weatherball')?.25:0)),rain:clamp((weatherSpeed[ability]==='rain'?.85:0)+(attacks.some(m=>m.type==='Water')?.3:0)+(has('hurricane')||has('thunder')?.25:0)),sand:clamp((weatherSpeed[ability]==='sand'?.85:0)+(sp.types.includes('Rock')?.2:0)),snow:clamp((weatherSpeed[ability]==='snow'?.85:0)+(has('blizzard')?.55:0)+(has('auroraveil')?.55:0)+(sp.types.includes('Ice')?.2:0))};
  const sleep=ids.some(x=>sleepMoves.includes(x)),speedDrop=ids.some(x=>speedControlMoves.includes(x));
  const support=smooth(.20*fake+.24*redirect+.18*pivot+.22*tailwind+.22*room+.20*heal+.20*(ability==='intimidate')+.20*priorityGuard(ability)+.14*has('willowisp')+.20*has('auroraveil')+.13*has('encore')+.13*has('helpinghand')+.18*sleep+.15*speedDrop,.55);
  return {name:s.species,types:sp.types,ability,originalAbility,mega,stats,offensiveStats,item:id(s.item),typeFactors:typeFactors(dex,sp.types),moves:moves.map(m=>({id:m.id,category:m.category,type:m.type,basePower:m.basePower||0,accuracy:m.accuracy,target:m.target,priority:m.priority||0,flags:m.flags||{},selfBoosts:m.self?.boosts||m.selfBoost?.boosts||SELF_DROPS[m.id]||null,recoil:m.recoil||RECOIL[m.id]||null,drain:m.drain||null})),setupMoves:ids.filter(x=>SETUP[x]),weatherEntry:weatherAbility[ability]||null,weatherMoves:ids.filter(x=>weatherMove[x]),sleep,speedDrop,speed,power,bulk,support,fake,redirect,pivot,guard,heal,setup,tailwind,room,slow,fast,weather,weatherBenefits,perish:has('perishsong'),trap:ability==='shadowtag',soundproof:ability==='soundproof',veil:has('auroraveil'),sash:id(s.item)==='focussash',priority:attacks.some(m=>m.priority>0&&m.id!=='fakeout'),attackTypes:[...new Set(attacks.map(m=>m.type))],physical:Math.max(0,...attacks.filter(m=>m.category==='Physical').map(raw)),special:Math.max(0,...attacks.filter(m=>m.category==='Special').map(raw)),earthquake:has('earthquake')||has('bulldoze'),groundSafe:sp.types.includes('Flying')||ability==='levitate'};
 });
}
// Generic opponent-free offensive potential: no invented opposing HP or type.
function attackRaw(m,move,boosts={},weather=null){
 let bp=move.id==='lastrespects'?50:move.id==='lowkick'?75:move.basePower;
 if(move.id==='dualwingbeat'||move.id==='doublehit')bp*=2;
 if(move.id==='fakeout')bp*=.35; // first-turn-only utility is valued separately
 let type=move.type,accuracy=typeof move.accuracy==='number'?move.accuracy/100:1;
 if(move.id==='weatherball'&&weather){bp=100;type={sun:'Fire',rain:'Water',sand:'Rock',snow:'Ice'}[weather]||type;}
 if(move.id==='solarbeam'&&weather!=='sun')bp*=.5;
 if(move.id==='blizzard'&&weather==='snow'||['thunder','hurricane'].includes(move.id)&&weather==='rain')accuracy=1;
 if(['thunder','hurricane'].includes(move.id)&&weather==='sun')accuracy=.5;
 const physical=move.category==='Physical',key=physical?'atk':'spa',stats=m.offensiveStats||m.stats;
 let atk=stats[key]*mult(boosts[key]||0);
 if(physical&&['hugepower','purepower'].includes(m.ability))atk*=2;
 if(physical&&m.item==='choiceband'||!physical&&m.item==='choicespecs')atk*=1.5;
 if(m.ability==='toughclaws'&&move.flags?.contact)bp*=1.3;
 if(m.ability==='fairyaura'&&type==='Fairy')bp*=4/3;
 if(weather==='sun'&&type==='Fire'||weather==='rain'&&type==='Water')bp*=1.5;
 if(weather==='sun'&&type==='Water'||weather==='rain'&&type==='Fire')bp*=.5;
 return Math.max(0,bp*atk*(m.types.includes(type)?m.ability==='adaptability'?2:1.5:1)*accuracy*(spreadTargets.has(move.target)?1.25:1));
}
function offense(m,boosts={},weather=null,lock=null){return smooth(Math.max(0,...m.moves.filter(x=>x.category!=='Status'&&x.basePower>0&&x.id!=='fakeout'&&(!lock||x.id===lock)).map(x=>attackRaw(m,x,boosts,weather))),16000);}
export function projectedSpeed(m,field={},boosts={},unburden=false){
 return m.speed*mult(boosts.spe||0)*(weatherSpeed[m.ability]===field.weather&&field.weather?2:1)*(field.tailwind?2:1)*(unburden?2:1);
}
// Generic speed bands, not opponent species or observed stats. Smooth
// threshold crossings reward useful speed increases more than excess speed.
const SPEED_BANDS=[80,110,140,170,200,240,300];
const speedCoverage=(s,room=false)=>mean(SPEED_BANDS.map(b=>clamp(.5+(room?b-s:s-b)/80)));
const mobility=(m,field,boosts,unburden)=>{const s=projectedSpeed(m,field,boosts,unburden);return .35*(field.room?1-smooth(s,100):smooth(s*(field.speedControl?1.25:1),130))+.65*speedCoverage(s*(field.speedControl&&!field.room?1.25:1),field.room);};
export function pairValue(a,b){
 const dir=(x,y)=>({
  speedControl:.14*Number(x.tailwind)*y.power+.14*Number(x.room)*y.power*y.slow,
  weather:.23*(x.weather?y.weatherBenefits[x.weather]:0),
  enabling:.10*Number(x.fake||x.redirect)*Number(y.setup||y.room||y.perish||y.veil)+.08*Number(priorityGuard(x.ability))*y.power,
  pivot:.08*Number(x.pivot)*(.5*y.bulk+.5*y.power),
  sustain:.08*Number(x.heal)*y.power,
  perish:.23*Number(x.perish&&x.trap)*(.45*Number(y.guard)+.35*Number(y.fake||y.redirect||y.pivot)+.20*Number(y.soundproof)),
  spread:.09*Number(x.earthquake&&y.groundSafe)-.07*Number(x.earthquake&&!y.groundSafe)*(x.attackTypes.length>1?.5:1)
 });
 const x=dir(a,b),y=dir(b,a),details=Object.fromEntries(Object.keys(x).map(k=>[k,x[k]+y[k]]));
 details.weatherConflict=a.weatherEntry&&b.weatherEntry&&a.weatherEntry!==b.weatherEntry?-.12:0;
 details.overlap=a.fake&&b.fake?-.06:0;
 return {score:clamp(.35+Object.values(details).reduce((n,v)=>n+v,0)),details};
}
function entryField(pair){
 // Simultaneous weather entry abilities resolve fastest first (slower setter wins).
 const setters=pair.filter(m=>m.weatherEntry).sort((a,b)=>b.speed-a.speed);
 return {weather:setters.at(-1)?.weatherEntry||null,weatherTurns:setters.length?5:0,tailwind:false,tailwindTurns:0,room:false,roomTurns:0,veil:false,veilTurns:0,perish:false,perishTurns:0};
}
function openingActions(m,weather){
 const rows=[];
 for(const x of m.moves){
  const kind=SETUP[x.id]?'setup':x.id==='fakeout'?'fakeout':['ragepowder','followme'].includes(x.id)?'redirect':x.id==='tailwind'?'tailwind':x.id==='trickroom'?'room':x.id==='auroraveil'?'veil':weatherMove[x.id]?'weather':x.id==='perishsong'?'perish':speedControlMoves.includes(x.id)?'speeddrop':sleepMoves.includes(x.id)?'sleep':pivotMoves.includes(x.id)?'pivot':protection.includes(x.id)?'protect':x.category!=='Status'&&x.basePower>0?'attack':null;
  if(kind)rows.push({kind,move:x.id,moveData:x});
 }
 return rows.length?rows:[{kind:'hold',move:'hold'}];
}
const strategic=new Set(['setup','tailwind','room','veil','weather','perish']);
const enable=new Set(['fakeout','redirect','sleep']);
function planName(actions,field){
 if(actions.some(a=>a.kind==='perish'))return 'Perish Trap';
 if(actions.some(a=>a.kind==='setup'))return 'Protected or direct setup';
 if(actions.some(a=>a.kind==='room'))return 'Trick Room';
 if(actions.some(a=>a.kind==='tailwind'))return 'Tailwind offense';
 if(actions.some(a=>a.kind==='veil'))return 'Aurora Veil';
 if(actions.some(a=>a.kind==='weather')||field.weather)return 'Weather offense';
 if(actions.some(a=>a.kind==='pivot'))return 'Repositioning';
 if(actions.some(a=>a.kind==='speeddrop'))return 'Offensive speed control';
 return 'Immediate pressure';
}
function actionPriority(m,a){
 const known={fakeout:3,redirect:2,protect:4,room:-7};
 const p=known[a.kind]??a.moveData?.priority??0;
 return p+Number(m.ability==='prankster'&&a.moveData?.category==='Status');
}
function firstActor(pair,actions,field,boosts=[{},{}],unburden=[false,false]){
 const p=actionPriority(pair[0],actions[0])-actionPriority(pair[1],actions[1]);
 if(p)return p>0?0:1;
 const s=projectedSpeed(pair[0],field,boosts[0],unburden[0])-projectedSpeed(pair[1],field,boosts[1],unburden[1]);
 return (field.room?-s:s)>=0?0:1;
}
function setupReliability(pair,actions,initial){
 const details=[];
 for(let i=0;i<2;i++){
  const a=actions[i],m=pair[i],helper=actions[1-i],partner=pair[1-i];
  if(!strategic.has(a.kind))continue;
  const priority=actionPriority(m,a),bulk=m.bulk||0,early=mobility(m,initial,{},false);
  // Generic conditional reliability, not actual matchup probabilities.
  const base=a.kind==='room'?.46:a.kind==='perish'?.61:a.kind==='veil'?.62:a.kind==='tailwind'?.66:a.kind==='weather'?.65:.54;
  const priorityBonus=priority>0?.17:priority<0?-.03:0;
  const resilience=.16*(bulk-.40)+.10*early+.07*Number(m.sash)+.04*Number(priorityGuard(partner.ability)||priorityGuard(m.ability));
  const assistance=helper.kind==='redirect'?.24:helper.kind==='fakeout'?.19:helper.kind==='sleep'&&firstActor(pair,actions,initial)===1-i?.16*moveAccuracy(helper.moveData):0;
  const cost=(hpCost[a.move]||0)*.15;
  const value=Math.max(.20,Math.min(.96,(base+priorityBonus+resilience+assistance-cost)*moveAccuracy(a.moveData)));
  details.push({slot:i,move:a.move,base,priority,priorityBonus,resilience,assistance,cost,accuracy:moveAccuracy(a.moveData),value});
 }
 const control=actions.filter(a=>a.kind==='speeddrop'||a.kind==='sleep');
 const value=details.length?Math.min(...details.map(d=>d.value)):.86*(control.length?Math.min(...control.map(a=>moveAccuracy(a.moveData))):1);
 return {value,details};
}
function damageEstimate(m,move,boosts,field,defender=null,defBoosts={}){
 // Neutral reference (120 defense) for foe-dependent recoil/drain only.
 // Ally damage uses own exact stats, type matchup and spread modifier.
 const physical=move.category==='Physical',key=physical?'def':'spd';
 const defense=defender?defender.stats[key]*mult(defBoosts[key]||0):120;
 const type=move.id==='weatherball'&&field.weather?({sun:'Fire',rain:'Water',sand:'Rock',snow:'Ice'}[field.weather]||move.type):move.type;
 const effectiveness=defender?(type==='Ground'&&defender.groundSafe?0:((type==='Water'&&['waterabsorb','stormdrain','dryskin'].includes(defender.ability)||type==='Electric'&&['voltabsorb','lightningrod','motordrive'].includes(defender.ability)||type==='Fire'&&defender.ability==='flashfire'||type==='Grass'&&defender.ability==='sapsipper'||type==='Ground'&&defender.item==='airballoon')?0:defender.typeFactors?.[type]??1)):1;
 if(!effectiveness)return 0;
 const spread=spreadTargets.has(move.target),raw=attackRaw(m,move,boosts,field.weather);
 return ((.44*raw/(spread?1.25:1)/Math.max(1,defense))+2)*.925*(spread?.75:1)*effectiveness;
}
export function projectOpening(pair,actions,initial,success=true,pressured=false,previous=null){
 const field={...initial},boosts=previous?previous.boosts.map(x=>({...x})):[{},{}],hp=previous?[...previous.hp]:[1,1],unburden=previous?[...previous.unburden]:[false,false],locks=previous?[...previous.locks]:[null,null],consumed=previous?[...previous.consumed]:[false,false],protectedSlots=[false,false],actionOffense=[0,0],events=[];
 const justEntered=previous?[...previous.justEntered||[false,false]]:[true,true];
 const lost=(i,fraction,reason)=>{const before=hp[i];hp[i]=before<=0?0:clamp(before-fraction);if(before!==hp[i])events.push({slot:i,reason,hpDelta:hp[i]-before});};
 const applyStages=(i,delta)=>{const m=pair[i],change=Object.fromEntries(Object.entries(delta||{}).map(([k,n])=>[k,m.ability==='contrary'?-n:m.ability==='simple'?2*n:n]));stages(boosts[i],change);
  if(m.item==='whiteherb'&&!consumed[i]&&Object.values(boosts[i]).some(n=>n<0)){for(const k of Object.keys(boosts[i]))if(boosts[i][k]<0)delete boosts[i][k];consumed[i]=true;unburden[i]=m.ability==='unburden';events.push({slot:i,reason:'whiteherb'});}
 };
 // Abstract pressure is not a claim about opposing damage.
 if(pressured&&!previous){const redirect=actions.findIndex(a=>a.kind==='redirect');if(redirect>=0)hp[redirect]=.55;else{hp[0]=.78;hp[1]=.78;}}
 if(!success&&!previous){hp[0]=.72;hp[1]=.72;}
 const first=firstActor(pair,actions,field,boosts,unburden),order=[first,1-first];
 for(const i of order){
  const a=actions[i],m=pair[i],move=a.moveData,j=1-i;
  if(!success||hp[i]<=0||a.kind==='fakeout'&&!justEntered[i]||locks[i]&&move&&locks[i]!==a.move)continue;
  if(CHOICE.has(m.item)&&move)locks[i]=a.move;
  if(a.kind==='protect'){protectedSlots[i]=true;continue;}
  if(a.kind==='setup'){
   if(hp[i]<=(hpCost[a.move]||0)){events.push({slot:i,reason:'insufficient-setup-hp'});continue;}
   applyStages(i,SETUP[a.move]);lost(i,hpCost[a.move]||0,'setup-cost');
  }
  if(a.kind==='tailwind'){field.tailwind=true;field.tailwindTurns=4;}
  if(a.kind==='room'){field.room=!field.room;field.roomTurns=field.room?5:0;}
  if(a.kind==='weather'){field.weather=weatherMove[a.move];field.weatherTurns=5;}
  if(a.kind==='perish'&&pair.some((x,k)=>x.trap&&hp[k]>0)&&!field.perish){field.perish=true;field.perishTurns=4;}
  if(a.kind==='veil'&&field.weather==='snow'){field.veil=true;field.veilTurns=m.item==='lightclay'?8:5;}
  if(a.kind==='speeddrop'&&move?.category==='Status')field.speedControl=true;
  if(move&&move.category!=='Status'&&move.basePower>0){
   const attackBoosts={...boosts[i]};
   actionOffense[i]=a.kind==='fakeout'?.13:smooth(attackRaw(m,move,boosts[i],field.weather),16000);
   let allyDamage=0;
   if(['allAdjacent','all'].includes(move.target)&&hp[j]>0&&!protectedSlots[j]){
    allyDamage=damageEstimate(m,move,boosts[i],field,pair[j],boosts[j]);
    const before=hp[j];lost(j,allyDamage/pair[j].stats.hp,'friendly-fire');allyDamage=(before-hp[j])*pair[j].stats.hp;
    if(allyDamage>0&&a.move==='bulldoze'&&hp[j]>0)applyStages(j,{spe:-1});
   }
   if(a.kind==='speeddrop')field.speedControl=true;
   applyStages(i,move.selfBoosts||SELF_DROPS[a.move]);
   // Reference damage is deliberately opponent-independent; used only for
   // uncertain recoil/drain resource costs, never a predicted enemy KO.
   const neutral=damageEstimate(m,move,attackBoosts,field)*(spreadTargets.has(move.target)?1.5:1)+allyDamage;
   const recoil=move.recoil||RECOIL[a.move];
   if(recoil&&m.ability!=='rockhead'&&m.ability!=='magicguard')lost(i,neutral*recoil[0]/recoil[1]/m.stats.hp,'recoil');
   if(move.drain&&hp[i]>0)lost(i,-neutral*move.drain[0]/move.drain[1]/m.stats.hp,'drain');
   if(m.item==='lifeorb'&&m.ability!=='magicguard')lost(i,.10,'life-orb');
  }
 }
 for(let i=0;i<2;i++){if(hp[i]>0&&hp[i]<=.5&&pair[i].item==='sitrusberry'&&!consumed[i]){lost(i,-.25,'sitrusberry');consumed[i]=true;unburden[i]=pair[i].ability==='unburden';}}
 const state={field,boosts,hp,unburden,locks,consumed,actionOffense,events,success,pressured,order,justEntered:[false,false]};
 state.speed=pair.map((m,i)=>hp[i]>0?projectedSpeed(m,field,boosts[i],unburden[i]):0);
 state.offense=pair.map((m,i)=>hp[i]>0?offense(m,boosts[i],field.weather,locks[i]):0);
 return state;
}
function boardValue(pair,state){
 const p=state.offense.map((x,i)=>x*(.35+.65*state.hp[i]));
 const tempo=mean(pair.map((m,i)=>state.hp[i]>0?mobility(m,state.field,state.boosts[i],state.unburden[i])*(.25+.75*p[i]):0));
 const bulk=mean(pair.map((m,i)=>smooth(m.stats.hp*state.hp[i]*(m.stats.def*mult(state.boosts[i].def||0)+m.stats.spd*mult(state.boosts[i].spd||0))/2,17000)));
 const pressure=.60*Math.max(...p)+.40*Math.min(...p);
 return clamp(.49*pressure+.28*tempo+.23*bulk+.08*Number(state.field.veil)+.18*Number(state.field.perish));
}
function sustainedPayoff(pair,base,state){
 const damage=mean(pair.map((m,i)=>clamp((state.offense[i]-base.offense[i])/.20)*state.hp[i]));
 const speed=mean(pair.map((m,i)=>clamp((mobility(m,state.field,state.boosts[i],state.unburden[i])-mobility(m,base.field,base.boosts[i],base.unburden[i]))/.30)*(.4+.6*state.offense[i])*state.hp[i]));
 const durability=mean(pair.map((m,i)=>clamp(((mult(state.boosts[i].def||0)+mult(state.boosts[i].spd||0))/2-1)/.6)*state.hp[i]));
 const field=state.field;
 const special=Math.max(Number(field.veil)*.65,Number(field.perish&&pair.some((m,i)=>m.trap&&state.hp[i]>0))*.95);
 const cost=mean(pair.map((m,i)=>Math.max(0,base.offense[i]-state.offense[i])+.35*(1-state.hp[i])));
 const value=clamp(Math.max(special,.64*damage+.76*speed+.20*durability)-.60*cost);
 return {damage,speed,durability,special,cost,value};
}
export function openingPlans(a,b,weights=COMPONENT_WEIGHTS.lead){
 const pair=[a,b],initial=entryField(pair),base=projectOpening(pair,[{kind:'hold'},{kind:'hold'}],initial,true,false),baseValue=boardValue(pair,base),plans=[];
 for(const x of openingActions(a,initial.weather))for(const y of openingActions(b,initial.weather)){
  const actions=[x,y],main=actions.filter(z=>strategic.has(z.kind));
  if(actions.filter(z=>z.kind==='pivot').length>1)continue;
  if(main.length>1&&!(['weather','veil'].every(k=>main.some(z=>z.kind===k))))continue;
  if(actions.every(z=>enable.has(z.kind)||z.kind==='protect'))continue;
  if(actions.some(z=>z.kind==='protect')&&!actions.some(z=>['allAdjacent','all'].includes(z.moveData?.target)||strategic.has(z.kind)))continue;
  if(actions.some(z=>z.kind==='perish')&&!pair.some(m=>m.trap))continue;
  if(actions.some(z=>z.kind==='veil')&&initial.weather!=='snow'&&!actions.some(z=>z.move==='snowscape'))continue;
  if(actions.some(z=>z.kind==='weather'&&weatherMove[z.move]===initial.weather))continue;
  const reliabilityInfo=setupReliability(pair,actions,initial),reliability=reliabilityInfo.value,isSetup=main.length>0;
  const states=[projectOpening(pair,actions,initial,true,false),projectOpening(pair,actions,initial,true,true),projectOpening(pair,actions,initial,false,true)];
  const weights=[reliability*.70,reliability*.30,1-reliability];
  states.forEach((s,i)=>{s.probability=weights[i];s.value=boardValue(pair,s);s.outcome=['successful','pressured','disrupted'][i];});
  const expected=states.reduce((n,s)=>n+s.value*s.probability,0),delta=states[0].value-baseValue;
  const immediate=mean(states[0].actionOffense),intrinsic=.65*Math.max(a.power,b.power)+.35*Math.min(a.power,b.power);
  const offenseScore=.65*immediate+.35*intrinsic;
  const payoff=sustainedPayoff(pair,base,states[0]);
  const continuation=.85*reliability*payoff.value;
  const board=clamp(.60*expected+.40*clamp(.40+2*(expected-baseValue))+continuation);
  const safety=clamp(.60*mean(pair.map(m=>m.bulk))+.20*Number(pair.some(m=>m.guard))+.10*Number(pair.some(m=>m.sash))+.10*Number(actions.some(z=>z.kind==='redirect'||z.kind==='fakeout')));
  const components={offense:offenseScore,board,reliability,safety};
  plans.push({name:planName(actions,states[0].field),actions:actions.map(z=>({kind:z.kind,move:z.move})),states,components,lead:weighted(components,weights),baseValue,delta,continuation,payoff,reliabilityInfo,expectedBoard:expected,setup:isSetup});
 }
 // Keep the best opening of each mode, then fill to six, so an alternative
 // setup mode is not prematurely excluded by a similar attacking plan.
 plans.sort((x,y)=>y.lead-x.lead);
 const best=[],seen=new Set();for(const p of plans)if(!seen.has(p.name)&&best.length<6){seen.add(p.name);best.push(p);}
 for(const p of plans)if(best.length<6&&!best.includes(p))best.push(p);
 return best.length?best:[{name:'Hold',actions:[{kind:'hold'},{kind:'hold'}],states:[{...base,probability:1,outcome:'successful'}],components:{offense:0,board:baseValue,reliability:.5,safety:.5},lead:.35,baseValue,delta:0,expectedBoard:baseValue,setup:false}];
}
// Value a reserve's marginal entry benefit and delayed action options
// against the current own board. No opponent-specific counter is assumed.
function reserveForState(m,pair,state){
 const field=state.field,boosted=pair.map((p,i)=>Object.values(state.boosts[i]).some(n=>n>0)?1:0);
 const carry=pair.map((p,i)=>state.offense[i]*(.7+.3*boosted[i])*(.65+.35*state.hp[i]));
 const need=Math.max(...carry),missing=1-Math.min(...state.hp),locked=state.locks?.some(Boolean)||false;
 const entry=clamp(.23*Number(m.ability==='hospitality')*(.25+.75*missing)+.24*Number(m.ability==='intimidate')*need+.24*Number(priorityGuard(m.ability))*need+.12*Number(m.weatherEntry&&m.weatherEntry===field.weather));
 const delayed=clamp(.26*Number(m.redirect)*need+.18*Number(m.fake)*need+.20*Number(m.heal)*(.35+.65*missing)+.12*Number(m.sleep||m.speedDrop)+.16*Number(m.room&&!field.room||m.tailwind&&!field.tailwind)+ .12*Number(m.pivot));
 const support=clamp(.25+entry+.65*delayed);
 const nextField={...field,weather:m.weatherEntry||field.weather};
 const pressure=offense(m,{},nextField.weather);
 const offenseValue=clamp(.65*pressure+.35*mobility(m,nextField,{},false));
 const defense=clamp(.70*m.bulk+.15*Number(m.guard)+.15*Number(m.ability==='intimidate'||priorityGuard(m.ability)||m.redirect));
 const alternate=clamp(.30*m.power+.22*Number(m.room&&!field.room||m.tailwind&&!field.tailwind)+.18*Number(m.weatherEntry&&m.weatherEntry!==field.weather)+.14*Number(m.setup)+.12*Number(m.priority)+.10*Number(m.soundproof&&field.perish));
 const sustain=clamp(.20+(.26+.10*Number(locked))*Number(m.pivot)+.22*Number(m.heal)+.17*Number(m.ability==='hospitality')+.15*Number(m.guard));
 return {support,offense:offenseValue,defense,alternative:alternate,sustain,entry,delayed};
}
export function evaluateReserves(pair,reserves,plan,weights=COMPONENT_WEIGHTS.reserve){
 const values={support:0,offense:0,defense:0,alternative:0,sustain:0,entry:0,delayed:0};
 for(const state of plan.states){const rs=reserves.map(m=>reserveForState(m,pair,state));
  for(const k of Object.keys(values)){const a=rs[0][k],b=rs[1][k];values[k]+=state.probability*((k==='support'||k==='offense'||k==='alternative')?.65*Math.max(a,b)+.35*Math.min(a,b):mean([a,b]));}
 }
 // Protect a trapping plan without requiring every reserve to be a trapper.
 if(plan.states.some(s=>s.field.perish)){values.support=clamp(values.support+.14*Number(reserves.some(m=>m.soundproof))+.12*Number(reserves.some(m=>m.pivot||m.heal)));}
 return {score:weighted(values,weights),components:values};
}
// Bounded, own-side Turn 2 projection. No opponent actions or hidden data.
function tickField(field,clearControl=true){
 const f={...field};for(const k of ['weather','tailwind','room','veil','perish']){
  const key=k+'Turns';if(f[k]&&Number.isFinite(f[key])){f[key]=Math.max(0,f[key]-1);if(!f[key])f[k]=k==='weather'?null:false;}
 }
 // Enemy speed drops may be removed by switching: do not treat as a durable field effect.
 if(clearControl)f.speedControl=false;return f;
}
function refreshState(pair,s){
 s.speed=pair.map((m,i)=>s.hp[i]>0?projectedSpeed(m,s.field,s.boosts[i],s.unburden[i]):0);
 s.offense=pair.map((m,i)=>s.hp[i]>0?offense(m,s.boosts[i],s.field.weather,s.locks[i]):0);
 return s;
}
export function deployReserve(pair,state,slot,incoming,{canAct=false}={}){
 const p=[...pair];p[slot]=incoming;
 const s={...state,field:{...state.field},boosts:state.boosts.map(x=>({...x})),hp:[...state.hp],unburden:[...state.unburden],locks:[...state.locks],consumed:[...state.consumed],justEntered:[...state.justEntered||[false,false]],events:[]};
 s.hp[slot]=1;s.boosts[slot]={};s.unburden[slot]=false;s.locks[slot]=null;s.consumed[slot]=false;s.justEntered[slot]=canAct;
 if(incoming.weatherEntry){s.field.weather=incoming.weatherEntry;s.field.weatherTurns=5;}
 const other=1-slot;if(incoming.ability==='hospitality'&&s.hp[other]>0)s.hp[other]=clamp(s.hp[other]+.25);
 if(!p.some((m,i)=>m.trap&&s.hp[i]>0)){s.field.perish=false;s.field.perishTurns=0;}
 s.events.push({slot,reason:'reserve-entry',incoming:incoming.name});
 return {pair:p,state:refreshState(p,s),outgoingState:{hp:state.hp[slot],boosts:{...state.boosts[slot]},lock:state.locks[slot],consumed:state.consumed[slot]},entrySupport:.08*Number(incoming.ability==='intimidate')+.07*Number(priorityGuard(incoming.ability))};
}
function continuationActions(m,s,i,personality){
 if(s.hp[i]<=0)return [{kind:'hold',move:'hold'}];
 const options=openingActions(m,s.field.weather).filter(a=>(!s.locks[i]||s.locks[i]===a.move)&&!(a.kind==='fakeout'&&!s.justEntered[i])&&!(a.kind==='tailwind'&&s.field.tailwind)&&!(a.kind==='room'&&s.field.room)&&!(a.kind==='veil'&&(s.field.veil||s.field.weather!=='snow'))&&!(a.kind==='weather'&&weatherMove[a.move]===s.field.weather)&&!(a.kind==='perish'&&s.field.perish)&&a.kind!=='pivot');
 const attacks=options.filter(a=>a.moveData?.category!=='Status'&&a.moveData?.basePower>0&&a.kind!=='fakeout').sort((a,b)=>attackRaw(m,b.moveData,s.boosts[i],s.field.weather)-attackRaw(m,a.moveData,s.boosts[i],s.field.weather));
 const support=options.filter(a=>!attacks.includes(a)).sort((a,b)=>utility(b)-utility(a));
 function utility(a){if(a.kind==='setup')return 3+(personality.setup-10)/10;if(strategic.has(a.kind))return 2.7+(personality.setup-10)/10;if(a.kind==='redirect'||a.kind==='fakeout')return 2.5;if(a.kind==='protect')return 1;return 0;}
 const out=[attacks[0],support[0]||attacks[1]].filter(Boolean);
 return out.length?out:[{kind:'hold',move:'hold'}];
}
function continuationScore(pair,state,actions,personality,entrySupport=0,cost=0){
 const reliability=setupReliability(pair,actions,state.field).value;
 const after=projectOpening(pair,actions,state.field,true,false,state);
 const before=boardValue(pair,state),value=boardValue(pair,after);
 const immediate=mean(after.actionOffense);
 const gain=sustainedPayoff(pair,state,after).value;
 const projected=clamp(.75*(reliability*value+(1-reliability)*before)+.25*before+.25*reliability*gain);
 const safety=mean(after.hp);
 const raw=weighted({offense:immediate,board:projected,reliability,safety},personality.weights.lead);
 // Switching preference changes decision utility, not HP, speed or reliability.
 const preference=(personality.switching-10)/10*cost*.65;
 return {score:clamp(raw+entrySupport-cost+preference),remainingField:tickField(after.field,false),actions:actions.map(a=>({kind:a.kind,move:a.move})),state:after,components:{offense:immediate,board:projected,reliability,safety,entrySupport,cost}};
}
export function evaluateContinuation(pair,reserves,plan,personality=previewPersonality()){
 let expected=0,evaluated=0;const outcomes=[];
 for(const original of plan.states){
  const state=refreshState(pair,{...original,field:tickField(original.field),justEntered:[false,false]});
  const pivotSlot=original.success?plan.actions.findIndex((a,i)=>a.kind==='pivot'&&original.hp[i]>0):-1;
  const branches=pivotSlot<0?[{kind:'stay',pair,state,entrySupport:0,cost:0}]:[];
  // T1 pivot can bring in a reserve at the end of that turn. A hard T2
  // switch uses the slot's action. Only one replacement per branch.
  for(let slot=0;slot<2;slot++)for(let ri=0;ri<reserves.length;ri++){
   if(pivotSlot>=0&&slot!==pivotSlot)continue;
   const pivot=slot===pivotSlot;
   const forced=original.hp[slot]<=0;
   const kind=pivot?'pivot':forced?'replace':'switch';
   const d=deployReserve(pair,state,slot,reserves[ri],{canAct:pivot||forced});
   branches.push({kind,slot,reserve:reserves[ri].name,outgoing:pair[slot].name,...d,cost:pivot?TURN2_LIMITS.pivotCost:forced?0:TURN2_LIMITS.switchCost});
  }
  const results=[];
  for(const branch of branches){
   if(branch.kind==='stay'&&state.hp.some(x=>x<=0))continue;
   if(branch.state.hp.some(x=>x<=0))continue;
   const lists=branch.pair.map((m,i)=>branch.kind==='switch'&&i===branch.slot?[{kind:'switch',move:'switch'}]:continuationActions(m,branch.state,i,personality));
   for(const a of lists[0])for(const b of lists[1]){
    if([a,b].filter(x=>strategic.has(x.kind)).length>1)continue;
    if([a,b].some(x=>x.kind==='perish')&&!branch.pair.some(m=>m.trap))continue;
    const q=continuationScore(branch.pair,branch.state,[a,b],personality,branch.entrySupport,branch.cost);evaluated++;
    results.push({kind:branch.kind,slot:branch.slot??null,reserve:branch.reserve??null,outgoing:branch.outgoing??null,outgoingState:branch.outgoingState??null,active:branch.pair.map(m=>m.name),...q});
   }
  }
  results.sort((a,b)=>b.score-a.score);
  const best=results[0]||{kind:'no-continuation',score:0,actions:[],active:pair.map(m=>m.name),state};
  expected+=original.probability*best.score;
  outcomes.push({outcome:original.outcome,probability:original.probability,selected:best,alternatives:results.slice(1,3).map(x=>({kind:x.kind,reserve:x.reserve,actions:x.actions,score:x.score}))});
 }
 return {score:expected,evaluated,outcomes};
}
export function rankOwnTeam(sets,dex,opts={}){
 const selection=rating(opts.selection??20),personality=previewPersonality(opts),cw=personality.weights,enableTurn2=opts.turn2!==false;let continuationEvaluations=0;
 if(sets.length!==6)throw Error('Own preview requires six registered sets');
 const mons=describeTeam(sets,dex),pairs=new Map(),openings=new Map(),pair=(i,j)=>{const key=[i,j].sort().join(',');if(!pairs.has(key))pairs.set(key,pairValue(mons[i],mons[j]));return pairs.get(key);};
 const rows=[];
 for(let i=0;i<6;i++)for(let j=i+1;j<6;j++){
  const pairKey=i+','+j,leadMons=[mons[i],mons[j]],plans=openingPlans(...leadMons,cw.lead);openings.set(pairKey,plans);
  for(let k=0;k<6;k++)for(let l=k+1;l<6;l++){
   if(new Set([i,j,k,l]).size!==4)continue;
   const [a,b,c,d]=[i,j,k,l].map(x=>mons[x]),four=[a,b,c,d],leadPair=pair(i,j);
   const link=mean([pair(i,k).score,pair(i,l).score,pair(j,k).score,pair(j,l).score]);
   const diversity=.7*clamp(new Set(four.flatMap(x=>x.attackTypes)).size/8)+.3*Number(four.some(x=>x.physical>x.special)&&four.some(x=>x.special>x.physical));
   const megaCount=four.filter(x=>x.mega).length,megaValue=megaCount===1?1:megaCount===0?.35:.35;
   const synergyParts={leadPair:leadPair.score,links:link,reservePair:pair(k,l).score,diversity,mega:megaValue};
   const synergy=clamp(weighted(synergyParts,COMPONENT_WEIGHTS.synergy)-.08*Math.max(0,megaCount-1));
   const pressure=.65*Math.max(a.power,b.power)+.35*Math.min(a.power,b.power);
   const candidates=plans.map(plan=>{
    const res=evaluateReserves(leadMons,[c,d],plan,cw.reserve),components={lead:plan.lead,synergy,reserve:res.score};
    const score=weighted(components,OWN_PREVIEW_WEIGHTS),confidence=clamp((selection-1)/19);
    const basic=.50*pressure+.30*mean(four.map(x=>x.power))+.20*mean(four.map(x=>x.bulk));
    const neutralScore=weighted({lead:weighted(plan.components,COMPONENT_WEIGHTS.lead),synergy,reserve:weighted(res.components,COMPONENT_WEIGHTS.reserve)},OWN_PREVIEW_WEIGHTS);
    const styleDelta=score-neutralScore;
    const adjusted=confidence*score+(1-confidence)*(basic+styleDelta);
    return {plan,res,components,score,finalScore:adjusted,basic,confidence,styleDelta};
   }).sort((a,b)=>b.finalScore-a.finalScore);
   // Only refine the two best T1 plans; others remain diagnostic-only.
   const refined=candidates.slice(0,TURN2_LIMITS.openingCandidates);
   if(enableTurn2)for(const q of refined){
    q.turn2=evaluateContinuation(leadMons,[c,d],q.plan,personality);continuationEvaluations+=q.turn2.evaluated;
    q.components.reserve=(1-TURN2_LIMITS.continuationWeight)*q.res.score+TURN2_LIMITS.continuationWeight*q.turn2.score;
    q.score=weighted(q.components,OWN_PREVIEW_WEIGHTS);q.finalScore=q.confidence*q.score+(1-q.confidence)*(q.basic+q.styleDelta);
   }
   refined.sort((a,b)=>b.finalScore-a.finalScore);
   const best=refined[0];
   rows.push({slots:[i,j,k,l],actionId:'team '+[i,j,k,l].map(x=>x+1).join(''),lead:[a.name,b.name],reserve:[c.name,d.name],components:best.components,score:best.score,finalScore:best.finalScore,openingPlan:best.plan,turn2:best.turn2??null,details:{pressure,leadPair:leadPair.details,link,diversity,megaCount,synergy:synergyParts,reserve:best.res.components,alternativePlans:candidates.filter(x=>x!==best).map(x=>({turn2Evaluated:!!x.turn2,turn2Score:x.turn2?.score??null,name:x.plan.name,actions:x.plan.actions,score:x.finalScore,components:x.components,leadComponents:x.plan.components,payoff:x.plan.payoff,reliabilityInfo:x.plan.reliabilityInfo,continuation:x.plan.continuation,reserveComponents:x.res.components}))}});
  }
 }
 rows.sort((a,b)=>b.finalScore-a.finalScore||a.actionId.localeCompare(b.actionId));
 if(rows.some(x=>!Number.isFinite(x.finalScore)))throw Error('Non-finite own preview score');
 const temperature=.018+.035*(1-clamp((selection-1)/19)),max=rows[0].finalScore;
 const weights=rows.map(x=>Math.exp((x.finalScore-max)/temperature)),total=weights.reduce((a,b)=>a+b,0);
 rows.forEach((x,i)=>x.probability=weights[i]/total);
 return {rows,mons,temperature,weights:OWN_PREVIEW_WEIGHTS,componentWeights:cw,personality:{aggression:personality.aggression,setupPreference:personality.setup,riskTolerance:personality.risk,switchingTendency:personality.switching},turn2Limits:TURN2_LIMITS,turn2Enabled:enableTurn2,continuationEvaluations,revision:PREVIEW_REVISION,openingPairs:openings.size,openingPlans:[...openings.values()].reduce((n,p)=>n+p.length,0)};
}
export function chooseOwnPreview({actions,sets,dex,r,profile,diagnostics=false}){
 const opts={selection:rating(profile?.battling?.teamSelection),risk:rating(profile?.personality?.riskTolerance),setup:rating(profile?.personality?.setupPreference),aggression:rating(profile?.personality?.aggression),switching:rating(profile?.personality?.switchingTendency)};
 let cache=caches.get(dex);if(!cache){cache=new Map();caches.set(dex,cache);}
 const key=JSON.stringify([PREVIEW_REVISION,sets,opts]),hit=cache.has(key);
 let ranked=cache.get(key),full=null;
 if(!ranked){full=rankOwnTeam(sets,dex,opts);ranked={rows:full.rows.map(x=>({actionId:x.actionId,probability:x.probability}))};if(cache.size>=limit)cache.delete(cache.keys().next().value);cache.set(key,ranked);}
 const legal=new Set(actions.map(a=>a.id)),rows=ranked.rows.filter(x=>legal.has(x.actionId));if(!rows.length)throw Error('No legal own preview configuration');
 let u=r()*rows.reduce((n,x)=>n+x.probability,0),chosen=rows.at(-1);for(const x of rows){u-=x.probability;if(u<=0){chosen=x;break;}}
 // Compact distribution cache; detailed debug output is reconstructed only
 // when requested. Avoid retaining hundreds of projected boards per trainer.
 const diagnosticsRecomputed=diagnostics&&!full;
 if(diagnosticsRecomputed)full=rankOwnTeam(sets,dex,opts);
 return {actionId:chosen.actionId,metrics:{calls:0,fallbacks:0,hits:0,expanded:actions.length,retained:rows.length,responses:0,evaluated:full?full.rows.length:0,scenarios:full?.continuationEvaluations||0},...(diagnostics?{previewRevision:PREVIEW_REVISION,cacheHit:hit,diagnosticsRecomputed,cacheSize:cache.size,temperature:full.temperature,weights:full.weights,componentWeights:full.componentWeights,personality:full.personality,turn2Limits:full.turn2Limits,continuationEvaluations:full.continuationEvaluations,openingPairs:full.openingPairs,openingPlans:full.openingPlans,selected:full.rows.find(x=>x.actionId===chosen.actionId),candidates:full.rows.filter(x=>legal.has(x.actionId)).slice(0,12),roles:full.mons}: {})};
}
