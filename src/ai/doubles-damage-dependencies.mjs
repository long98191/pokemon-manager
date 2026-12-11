// Stat axes are inferred from move mechanics, not the sampled metagame.
// A structural classification is not a certificate of calculator equivalence.
import {effectiveAbility,knowledgeID as id} from './doubles-knowledge.mjs';
export const DAMAGE_DEPENDENCY_REVISION='mechanical-dependencies-2';
const blockedAbilities=new Set(['protosynthesis','quarkdrive','download','trace','imposter','illusion','receiver','powerofalchemy']);
const blockedMoves=new Set(['counter','mirrorcoat','metalburst','comeuppance','bide','beatup','shellsidearm','photongeyser','lightthatburnsthesky','terablast','terastarstorm','struggle','present','magnitude','fling','naturalgift','spitup','storedpower','powertrip','punishment','ragefist','lastrespects','trumpcard','return','frustration','lowkick','grassknot','heavyslam','heatcrash','crushgrip','wringout','hardpress','facade','brine','assurance','payback','revenge','avalanche','acrobatics','knockoff','lashout','risingvoltage','terrainpulse','poltergeist','fishiousrend','boltbeak','pursuit','round','echoedvoice','rollout','iceball','furycutter','reversal','flail','electroball','gyroball','finalgambit']);
const hooks=['basePowerCallback','damageCallback','onBasePower','onModifyMove','onModifyType','onModifyCategory','onModifyAtk','onModifySpA','onModifyDef','onModifySpD','onModifyDamage','onDamage','onEffectiveness','onFractionalPriority','onModifyAccuracy'];
const ordinary=(move)=>({attacker:[move.category==='Physical'?'atk':'spa'],defender:['hp',move.category==='Physical'?'def':'spd']});
const result=(axes,kind,context=[],reason=null)=>({axes,kind,context,reason});
export function resolveDamageDependencies(move,a={},b={}){
 if(!move||move.exists===false||!['Physical','Special'].includes(move.category))return result(null,'unsupported',[],'not-damaging');
 if([effectiveAbility(a),effectiveAbility(b)].some(x=>blockedAbilities.has(x)))return result(null,'unsupported',[],'dynamic-ability');
 const m=id(move.id||move.name),std=ordinary(move);
 if(m==='bodypress')return result({attacker:['def'],defender:['hp','def']},'ordinary');
 if(m==='foulplay')return result({attacker:[],defender:['hp','atk','def']},'ordinary');
 if(['psyshock','psystrike','secretsword'].includes(m))return result({attacker:['spa'],defender:['hp','def']},'ordinary');
 if(['gyroball','electroball'].includes(m))return result({attacker:[...std.attacker,'spe'],defender:[...std.defender,'spe']},'dynamic',['speed'],'speed-dependent-power');
 if(m==='finalgambit')return result({attacker:['hp'],defender:['hp']},'dynamic',['attacker-hp'],'hp-dependent-damage');
 if(['seismictoss','nightshade','superfang','naturesmadness','ruination','endeavor'].includes(m))return result({attacker:[],defender:['hp']},'fixed',['health']);
 if(['eruption','waterspout','dragonenergy'].includes(m))return result({attacker:['hp','spa'],defender:['hp','spd']},'dynamic',['attacker-hp'],'hp-dependent-power');
 if(m==='weatherball')return result(std,'dynamic',['weather'],'weather-dependent-power-type');
 if(m==='stompingtantrum')return result(std,'dynamic',['previous-failure'],'previous-move-failure');
 // Previously supported context-dependent moves retain their stat axes;
 // evidence must independently validate their contextual modifiers.
 if(m==='hex'||m==='expandingforce')return result(std,'dynamic',[m==='hex'?'target-status':'terrain'],'context-dependent-power');
 if(blockedMoves.has(m))return result(null,'unsupported',[],'special-damage-mechanic');
 if((move.damage!=null&&move.damage!==false)||move.ohko||move.damageCallback||move.basePowerCallback||hooks.some(k=>typeof move[k]==='function')||Object.keys(move).some(k=>typeof move[k]==='function'&&/damage|basepower|modify(?:atk|spa|def|spd|category|type|move)|effectiveness/i.test(k)))return result(null,'unsupported',[],'unresolved-damage-hook');
 // Generic stat/owner overrides cannot be safely treated as ordinary.
 if(move.overrideOffensiveStat||move.overrideDefensiveStat||move.overrideOffensivePokemon||move.overrideDefensivePokemon||move.useTargetOffensive||move.useSourceDefensive)return result(null,'unsupported',[],'unresolved-stat-override');
 if(!Number.isFinite(move.basePower)||move.basePower<=0)return result(null,'unsupported',[],'missing-fixed-base-power');
 return result(std,'ordinary');
}
// The old reference explicitly supported a few dynamic axes at full HP.
// New context-required moves remain opt-in to the evidence path until audited.
export function damageDependencies(move,a,b){
 const r=resolveDamageDependencies(move,a,b),m=id(move?.id||move?.name);
 return r.kind==='dynamic'&&!['gyroball','electroball','finalgambit','hex','expandingforce'].includes(m)?null:r.axes;
}
