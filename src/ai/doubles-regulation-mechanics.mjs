// Alpha.6.5.13: items, abilities and moves that arrived with Regulations M-B
// to M-D.
//
// Damage. The pinned @smogon/calc covers Champions up to Regulation M-C, so
// for M-D it leaves out Assault Vest, Transistor, Dragon's Maw, Storm Drain,
// Toxic Boost, Dragon Energy's loss of power with the user's HP, the weight of
// the new species (Heavy Slam, Low Kick) and the new Mega Stones Knock Off
// cannot remove. regulationMove and applyRegulationStats add them to one
// calculation. test/regulation-mechanics.test.mjs compares the result with the
// simulator: when a later @smogon/calc handles one of these, the test fails and
// its rule here must go.
//
// Turn rules, for the turn simulator (policy option `regulationRules`, primary
// only): terrain setters and terrain seeds, Grassy Glide's priority, Grassy
// Terrain's healing, Good as Gold, Commander and First Impression. Every
// trainer knows them: they are on the Pokémon's own card.
import {effectiveAbility,effectiveItem} from './doubles-knowledge.mjs';

const id=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const BREAKERS=new Set(['moldbreaker','teravolt','turboblaze']);

// ---- Damage ----

// [type, multiplier out of 4096] on the attacking stat.
export const TYPE_BOOST_ABILITIES=Object.freeze({'Transistor':['Electric',5325],"Dragon's Maw":['Dragon',6144],'Dragons Maw':['Dragon',6144]});
// As the simulator rounds a chained stat modifier.
const modify=(value,mod)=>Math.max(1,Math.floor((value*mod+2047)/4096));
// calculate() works on clones, which recompute their stats: change the clone.
function onClone(p,change){const clone=p.clone.bind(p);p.clone=()=>{const q=clone();change(q);return q;};}
const scale=(p,stat,mod)=>onClone(p,q=>{q.rawStats[stat]=modify(q.rawStats[stat],mod);q.stats[stat]=q.rawStats[stat];});

// The move as this user uses it. a is a calc Pokémon, m a dex move.
export function regulationMove(a,m){
 let basePower=m.basePower;
 if(m.id==='dragonenergy')basePower=Math.max(1,Math.floor(m.basePower*a.curHP()/a.maxHP()));
 if(a.ability==='Toxic Boost'&&['psn','tox'].includes(a.status)&&m.category==='Physical')basePower*=2;
 return basePower===m.basePower?m:{...m,basePower};
}
// Adjusts the two calc Pokémon for one hit; call it after any other change to
// their clones. vest: false when the caller handles Assault Vest itself.
export function applyRegulationStats(a,b,m,{dex,embargo=false,magicRoom=false,vest=true}={}){
 const boost=TYPE_BOOST_ABILITIES[a.ability];
 if(boost&&m.type===boost[0])scale(a,m.category==='Physical'?'atk':'spa',boost[1]);
 if(vest&&b.item==='Assault Vest'&&m.category==='Special'&&b.ability!=='Klutz'&&!magicRoom)scale(b,'spd',6144);
 // Same immunity to Water moves; the Sp. Atk boost comes after the hit.
 if(b.ability==='Storm Drain')b.ability='Water Absorb';
 if(m.id==='knockoff'&&dex&&keepsStone(dex,b))b.item=undefined;
}
// Knock Off gains no power against a Mega Stone its holder can use.
function keepsStone(dex,p){
 const item=p.item&&dex.items.get(p.item),stone=item?.megaStone;if(!stone)return false;
 const species=dex.species.get(p.name),names=[species.name,species.baseSpecies];
 return typeof stone==='string'?names.includes(stone)||names.includes(item.megaEvolves):Object.entries(stone).flat().some(x=>names.includes(x));
}

// ---- Turn rules ----

export const TERRAINS=Object.freeze(['Electric Terrain','Grassy Terrain','Misty Terrain','Psychic Terrain']);
const SURGES={electricsurge:'Electric Terrain',hadronengine:'Electric Terrain',grassysurge:'Grassy Terrain',mistysurge:'Misty Terrain',psychicsurge:'Psychic Terrain'};
const TERRAIN_MOVES={electricterrain:'Electric Terrain',grassyterrain:'Grassy Terrain',mistyterrain:'Misty Terrain',psychicterrain:'Psychic Terrain'};
const SEEDS={electricseed:['Electric Terrain','def'],grassyseed:['Grassy Terrain','def'],mistyseed:['Misty Terrain','spd'],psychicseed:['Psychic Terrain','spd']};
export const TERRAIN_ENDERS=new Set(['steelroller','icespinner']);
export const terrainOf=conditions=>TERRAINS.find(k=>conditions?.[k])||null;
export const terrainForAbility=p=>SURGES[effectiveAbility(p)]||null;
export const terrainForMove=move=>TERRAIN_MOVES[id(move)]||null;
// The stat a held seed raises in this terrain, or null.
export function seedStat(p,terrain){const s=SEEDS[effectiveItem(p)];return s&&terrain&&s[0]===terrain?s[1]:null;}
// Field conditions with the given terrain (or none) up.
export function withTerrain(conditions,terrain){
 const out={};for(const [k,v] of Object.entries(conditions||{}))if(!TERRAINS.includes(k))out[k]=v;
 if(terrain)out[terrain]=true;return out;
}
export const isGrounded=p=>effectiveItem(p)==='ironball'||!(p?.types||[]).includes('Flying')&&!['levitate','eelevate'].includes(effectiveAbility(p))&&effectiveItem(p)!=='airballoon';
// Grassy Glide goes first (+1) while its user stands on Grassy Terrain.
export const terrainPriority=(move,p,terrain)=>id(move)==='grassyglide'&&terrain==='Grassy Terrain'&&isGrounded(p)?1:0;
// Good as Gold: no other Pokémon's status move works on the holder, its
// partner's included.
export const blocksStatus=(target,source)=>effectiveAbility(target)==='goodasgold'&&!BREAKERS.has(effectiveAbility(source));
// Commander: beside an active Dondozo, Tatsugiri is in its mouth. It neither
// acts nor can be hit, and Dondozo cannot leave.
const up=p=>!!p&&!p.fainted&&(p.hp??100)>0;
const isTatsugiri=p=>up(p)&&id(p.species).startsWith('tatsugiri')&&effectiveAbility(p)==='commander';
const isDondozo=p=>up(p)&&id(p.species)==='dondozo';
export const isCommanding=(p,ally)=>isTatsugiri(p)&&isDondozo(ally);
export const isCommanded=(p,ally)=>isDondozo(p)&&isTatsugiri(ally);
export const COMMANDER_BOOSTS=Object.freeze({atk:2,def:2,spa:2,spd:2,spe:2});

// The trainer's estimator for the board in view: nothing can hit a commanding
// Tatsugiri. The turn simulator checks its own board instead, because Dondozo
// may faint during the turn.
export function commanderEstimator(est,view){
 const hidden=[view.activeOwn,view.activeOpp].flatMap(side=>[0,1].filter(i=>isCommanding(side?.[i],side?.[1-i])).map(i=>side[i]));
 if(!hidden.length)return est;
 const none=Object.freeze({damage:0,ko:0,rolls:[0],weights:[1],accuracy:1,helpingHandApplied:true});
 return {...est,damage:(p,q,...rest)=>hidden.some(x=>x===q||x.id!=null&&x.id===q?.id)?none:est.damage(p,q,...rest)};
}
