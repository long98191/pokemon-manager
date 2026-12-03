// Curated starter sets. All actual legality is checked by the Showdown adapter.
const raw = [
['Great Tusk','Leftovers','Protosynthesis','Impish','252 HP / 252 Def / 4 SpD','Earthquake|Close Combat|Rapid Spin|Knock Off','Ground/Fighting'],
['Gholdengo','Air Balloon','Good as Gold','Timid','252 SpA / 4 SpD / 252 Spe','Make It Rain|Shadow Ball|Recover|Nasty Plot','Steel/Ghost'],
['Dragapult','Choice Specs','Infiltrator','Timid','252 SpA / 4 SpD / 252 Spe','Draco Meteor|Shadow Ball|Flamethrower|U-turn','Dragon/Ghost'],
['Kingambit','Black Glasses','Supreme Overlord','Adamant','252 HP / 252 Atk / 4 SpD','Kowtow Cleave|Sucker Punch|Iron Head|Swords Dance','Dark/Steel'],
['Corviknight','Leftovers','Pressure','Impish','252 HP / 252 Def / 4 SpD','Brave Bird|Roost|U-turn|Body Press','Flying/Steel'],
['Rillaboom','Choice Band','Grassy Surge','Adamant','252 Atk / 4 SpD / 252 Spe','Wood Hammer|Grassy Glide|Knock Off|U-turn','Grass'],
['Dragonite','Heavy-Duty Boots','Multiscale','Adamant','252 Atk / 4 SpD / 252 Spe','Dragon Dance|Extreme Speed|Earthquake|Fire Punch','Dragon/Flying'],
['Rotom-Wash','Leftovers','Levitate','Bold','252 HP / 252 Def / 4 SpD','Hydro Pump|Volt Switch|Will-O-Wisp|Pain Split','Electric/Water'],
['Ting-Lu','Leftovers','Vessel of Ruin','Careful','252 HP / 4 Def / 252 SpD','Earthquake|Ruination|Spikes|Whirlwind','Dark/Ground'],
['Alomomola','Heavy-Duty Boots','Regenerator','Bold','252 HP / 252 Def / 4 SpD','Wish|Protect|Flip Turn|Scald','Water'],
['Clefable','Leftovers','Magic Guard','Bold','252 HP / 252 Def / 4 SpD','Moonblast|Soft-Boiled|Knock Off|Calm Mind','Fairy'],
['Gliscor','Toxic Orb','Poison Heal','Careful','244 HP / 12 Def / 252 SpD','Earthquake|Protect|Spikes|Knock Off','Ground/Flying'],
['Pelipper','Damp Rock','Drizzle','Bold','252 HP / 252 Def / 4 SpD','Surf|Hurricane|U-turn|Roost','Water/Flying'],
['Barraskewda','Choice Band','Swift Swim','Adamant','252 Atk / 4 SpD / 252 Spe','Liquidation|Close Combat|Psychic Fangs|Flip Turn','Water'],
['Torkoal','Heat Rock','Drought','Bold','252 HP / 252 Def / 4 SpD','Lava Plume|Rapid Spin|Stealth Rock|Body Press','Fire'],
['Walking Wake','Choice Specs','Protosynthesis','Timid','252 SpA / 4 SpD / 252 Spe','Hydro Steam|Draco Meteor|Flamethrower|Dragon Pulse','Water/Dragon'],
['Slowking-Galar','Heavy-Duty Boots','Regenerator','Sassy','252 HP / 4 Def / 252 SpD','Future Sight|Sludge Bomb|Chilly Reception|Thunder Wave','Poison/Psychic'],
['Hatterene','Leftovers','Magic Bounce','Quiet','252 HP / 252 SpA / 4 SpD','Trick Room|Psychic|Dazzling Gleam|Mystical Fire','Psychic/Fairy'],
['Ursaluna','Flame Orb','Guts','Brave','252 HP / 252 Atk / 4 SpD','Facade|Headlong Rush|Fire Punch|Swords Dance','Ground/Normal'],
['Tyranitar','Smooth Rock','Sand Stream','Careful','252 HP / 4 Atk / 252 SpD','Stone Edge|Crunch|Stealth Rock|Thunder Wave','Rock/Dark'],
['Excadrill','Life Orb','Sand Rush','Jolly','252 Atk / 4 SpD / 252 Spe','Earthquake|Iron Head|Rapid Spin|Rock Slide','Ground/Steel'],
['Iron Valiant','Booster Energy','Quark Drive','Naive','252 SpA / 4 Atk / 252 Spe','Moonblast|Close Combat|Thunderbolt|Psyshock','Fairy/Fighting'],
['Meowscarada','Choice Scarf','Protean','Jolly','252 Atk / 4 SpD / 252 Spe','Flower Trick|Knock Off|U-turn|Play Rough','Grass/Dark'],
['Blissey','Heavy-Duty Boots','Natural Cure','Bold','252 HP / 252 Def / 4 SpD','Seismic Toss|Soft-Boiled|Thunder Wave|Stealth Rock','Normal']
];
// Gen 9 Clefable cannot use Soft-Boiled; Moonlight is the legal recovery option.
raw[10][5]=raw[10][5].replace('Soft-Boiled','Moonlight');
export const dex=Object.fromEntries(raw.map(([name,item,ability,nature,evs,moves,types])=>[name,{name,item,ability,nature,evs,moves:moves.split('|'),types:types.split('/')} ]));
export const archetypes={
 'Balance':['Great Tusk','Gholdengo','Dragapult','Kingambit','Corviknight','Rillaboom'],
 'Hyper offense':['Dragonite','Gholdengo','Dragapult','Kingambit','Iron Valiant','Meowscarada'],
 'Bulky offense':['Great Tusk','Rotom-Wash','Dragonite','Kingambit','Rillaboom','Slowking-Galar'],
 'Stall':['Alomomola','Blissey','Corviknight','Clefable','Gliscor','Ting-Lu'],
 'Rain':['Pelipper','Barraskewda','Great Tusk','Gholdengo','Dragonite','Rillaboom'],
 'Sun':['Torkoal','Walking Wake','Great Tusk','Rillaboom','Kingambit','Dragapult'],
 'Trick room':['Hatterene','Ursaluna','Slowking-Galar','Kingambit','Torkoal','Corviknight'],
 'Sand':['Tyranitar','Excadrill','Corviknight','Rotom-Wash','Gholdengo','Dragapult']};
export function exportTeam(names){return names.map(n=>{const s=dex[n];return `${n} @ ${s.item}\nAbility: ${s.ability}\nEVs: ${s.evs}\n${s.nature} Nature\n${s.moves.map(m=>'- '+m).join('\n')}`}).join('\n\n');}
export function parseTeam(text){return text.trim().split(/\n\s*\n/).map(block=>{let lines=block.trim().split('\n');let head=lines[0].split(' @ ')[0].trim();let name=head.match(/\(([^)]+)\)(?: \([MF]\))?$/)?.[1]||head.replace(/ \([MF]\)$/,'');return {name,moves:lines.filter(x=>x.startsWith('- ')).map(x=>x.slice(2).trim())};});}
export const first=['Ari','Mika','Ren','Sora','Nico','Leah','Tess','Kai','Milo','Juno','Rin','Akira','Remy','Noa','Iris','Luca','Maya','Theo','Yuki','Zane','Cora','Finn','Asha','Hana','Ravi','Jade','Nina','Ezra','Lumi','Taro','Zoe','Eli'];
export const last=['Kuroda','Vale','Chen','Sato','Park','Reyes','Silva','Moreau'];
