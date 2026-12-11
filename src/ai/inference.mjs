import {Dex} from '@pkmn/sim';
const id=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
// Offline, authored priors, not a lookup of registered opponents. Generic templates cover custom species.
// These are hypothetical competitive roles, not guaranteed legal complete sets.
export const PRIORS={
 Dragapult:[['special','Choice Specs',['Shadow Ball','Draco Meteor','U-turn']],['physical','Choice Band',['Dragon Darts','U-turn']],['utility','Heavy-Duty Boots',['Hex','Will-O-Wisp','U-turn']]],
 'Great Tusk':[['physical','Heavy-Duty Boots',['Headlong Rush','Close Combat','Rapid Spin','Knock Off']],['defensive','Leftovers',['Earthquake','Knock Off','Stealth Rock','Rapid Spin']]],
 Gholdengo:[['special','Choice Scarf',['Make It Rain','Shadow Ball','Trick']],['special','Air Balloon',['Make It Rain','Shadow Ball','Nasty Plot','Recover']]],
 Kingambit:[['physical','Black Glasses',['Kowtow Cleave','Sucker Punch','Iron Head','Swords Dance']],['physical','Leftovers',['Kowtow Cleave','Sucker Punch','Swords Dance']]],
 Rillaboom:[['physical','Choice Band',['Wood Hammer','Grassy Glide','Knock Off','U-turn']],['physical','Life Orb',['Grassy Glide','Knock Off','Swords Dance']]],
 Dragonite:[['physical','Heavy-Duty Boots',['Dragon Dance','Extreme Speed','Earthquake','Ice Spinner']]],
 Pelipper:[['defensive','Damp Rock',['Hurricane','Surf','U-turn','Roost']],['special','Choice Specs',['Hurricane','Hydro Pump','U-turn']]],
 Barraskewda:[['physical','Choice Band',['Liquidation','Close Combat','Flip Turn','Psychic Fangs']]],
 Corviknight:[['defensive','Leftovers',['Roost','Brave Bird','U-turn','Body Press']]],
 'Rotom-Wash':[['defensive','Leftovers',['Hydro Pump','Volt Switch','Will-O-Wisp','Pain Split']]],
 'Slowking-Galar':[['special','Heavy-Duty Boots',['Future Sight','Sludge Bomb','Chilly Reception','Slack Off']]],
 Blissey:[['specialdef','Heavy-Duty Boots',['Seismic Toss','Soft-Boiled','Thunder Wave','Stealth Rock']]],
 Gliscor:[['defensive','Toxic Orb',['Earthquake','Knock Off','Protect','Spikes']]],
 Torkoal:[['defensive','Heat Rock',['Lava Plume','Rapid Spin','Stealth Rock','Body Press']]],
 'Walking Wake':[['special','Choice Specs',['Draco Meteor','Hydro Steam','Flamethrower']]],
 'Iron Valiant':[['mixed','Booster Energy',['Close Combat','Moonblast','Knock Off','Thunderbolt']]],
 Meowscarada:[['physical','Choice Scarf',['Flower Trick','Knock Off','U-turn','Triple Axel']]],
 Ursaluna:[['physical','Flame Orb',['Facade','Headlong Rush','Fire Punch','Swords Dance']]],
 Hatterene:[['special','Leftovers',['Psychic','Dazzling Gleam','Trick Room','Draining Kiss']]],
 'Ting-Lu':[['specialdef','Leftovers',['Earthquake','Ruination','Whirlwind','Spikes']]],
 Alomomola:[['defensive','Heavy-Duty Boots',['Wish','Protect','Flip Turn','Scald']]],
 Clefable:[['defensive','Leftovers',['Moonblast','Moonlight','Knock Off','Calm Mind']]],
 Tyranitar:[['physical','Smooth Rock',['Stone Edge','Crunch','Stealth Rock','Thunder Wave']]],
 Excadrill:[['physical','Life Orb',['Earthquake','Iron Head','Rapid Spin','Rock Slide']]]
};
const stab={Normal:['Body Slam','Hyper Voice'],Fire:['Fire Punch','Flamethrower'],Water:['Liquidation','Surf'],Electric:['Wild Charge','Thunderbolt'],Grass:['Seed Bomb','Energy Ball'],Ice:['Ice Spinner','Ice Beam'],Fighting:['Close Combat','Aura Sphere'],Poison:['Poison Jab','Sludge Bomb'],Ground:['Earthquake','Earth Power'],Flying:['Brave Bird','Air Slash'],Psychic:['Zen Headbutt','Psychic'],Bug:['X-Scissor','Bug Buzz'],Rock:['Stone Edge','Power Gem'],Ghost:['Shadow Claw','Shadow Ball'],Dragon:['Dragon Claw','Dragon Pulse'],Dark:['Crunch','Dark Pulse'],Steel:['Iron Head','Flash Cannon'],Fairy:['Play Rough','Moonblast']};
function spread(role){return role==='defensive'?{nature:'Bold',evs:{hp:252,def:252,spd:4}}:role==='specialdef'?{nature:'Careful',evs:{hp:252,spd:252,def:4}}:role==='special'?{nature:'Timid',evs:{spa:252,spe:252,spd:4}}:role==='utility'?{nature:'Timid',evs:{hp:252,spe:252,spd:4}}:role==='mixed'?{nature:'Naive',evs:{atk:128,spa:128,spe:252}}:{nature:'Jolly',evs:{atk:252,spe:252,spd:4}};}
export function inferSets(p,limit=3){
 const sp=Dex.species.get(p.species),physical=(sp.baseStats?.atk||0)>=(sp.baseStats?.spa||0),types=sp.types||[],revealed=p.revealedMoves||[];
 const generic=types.map(t=>stab[t]?.[physical?0:1]).filter(Boolean);
 const rows=[...(PRIORS[sp.name]||[]),[physical?'physical':'special','',generic],['defensive','Leftovers',generic],['specialdef','Heavy-Duty Boots',generic]];
 const candidates=rows.map(([role,item,moves],i)=>{
  const missing=revealed.filter(m=>!moves.some(x=>id(x)===id(m))).length;
  const conflict=!!p.revealedItem&&!p.itemRemoved&&id(p.revealedItem)!==id(item);
  const weight=(i<(PRIORS[sp.name]?.length||0)?2:0.7)*Math.pow(.35,missing)*(conflict?.12:1);
  return {...spread(role),species:p.species,level:p.level||100,ivs:{},item:p.itemRemoved?'':p.revealedItem||item,ability:p.revealedAbility||sp.abilities?.[0]||'',moves:[...new Set([...revealed,...moves])].slice(0,4),weight,role,proxy:i>=(PRIORS[sp.name]?.length||0),...Object.fromEntries(Object.entries(p).filter(([k])=>!['moves','item','ability','evs','ivs','nature'].includes(k)))};
 }).sort((a,b)=>b.weight-a.weight).slice(0,limit);
 const sum=candidates.reduce((n,x)=>n+x.weight,0)||1;return candidates.map(x=>({...x,weight:x.weight/sum}));
}
