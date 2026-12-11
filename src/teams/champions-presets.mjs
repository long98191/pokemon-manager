import {ChampionsTeams} from './champions-engine.mjs';
import {showdownValidate} from './validator.mjs';
import {DEVELOPMENT_FORMAT} from './formats.mjs';
// Development fixtures, not tournament-proven teams. Validate every generated roster.
// Different orderings and roles use the same conservative pool until the competitive team library expands.
// Audited against pkmn/ps a0d35250e9c928f525ef19e9ac3141601a8eda45 (Reg M-A).
const rows=[
  [
    "Garchomp",
    "Rough Skin",
    "Yache Berry",
    "Jolly",
    "atk",
    "spe",
    [
      "Earthquake",
      "Dragon Claw",
      "Rock Slide",
      "Protect"
    ]
  ],
  [
    "Incineroar",
    "Intimidate",
    "Sitrus Berry",
    "Careful",
    "hp",
    "spd",
    [
      "Fake Out",
      "Flare Blitz",
      "Throat Chop",
      "Parting Shot"
    ]
  ],
  [
    "Whimsicott",
    "Prankster",
    "Focus Sash",
    "Timid",
    "hp",
    "spe",
    [
      "Tailwind",
      "Moonblast",
      "Taunt",
      "Protect"
    ]
  ],
  [
    "Charizard",
    "Blaze",
    "Charizardite Y",
    "Timid",
    "spa",
    "spe",
    [
      "Heat Wave",
      "Solar Beam",
      "Air Slash",
      "Protect"
    ]
  ],
  [
    "Milotic",
    "Competitive",
    "Leftovers",
    "Modest",
    "hp",
    "spa",
    [
      "Scald",
      "Ice Beam",
      "Recover",
      "Protect"
    ]
  ],
  [
    "Kingambit",
    "Defiant",
    "Black Glasses",
    "Adamant",
    "hp",
    "atk",
    [
      "Kowtow Cleave",
      "Sucker Punch",
      "Iron Head",
      "Protect"
    ]
  ],
  [
    "Pelipper",
    "Drizzle",
    "Mystic Water",
    "Modest",
    "hp",
    "spa",
    [
      "Hurricane",
      "Weather Ball",
      "Tailwind",
      "Protect"
    ]
  ],
  [
    "Sneasler",
    "Unburden",
    "White Herb",
    "Jolly",
    "atk",
    "spe",
    [
      "Close Combat",
      "Dire Claw",
      "Fake Out",
      "Protect"
    ]
  ],
  [
    "Talonflame",
    "Gale Wings",
    "Sharp Beak",
    "Jolly",
    "atk",
    "spe",
    [
      "Brave Bird",
      "Flare Blitz",
      "Tailwind",
      "Protect"
    ]
  ],
  [
    "Primarina",
    "Liquid Voice",
    "Lum Berry",
    "Modest",
    "hp",
    "spa",
    [
      "Hyper Voice",
      "Moonblast",
      "Ice Beam",
      "Protect"
    ]
  ],
  [
    "Farigiraf",
    "Armor Tail",
    "Mental Herb",
    "Quiet",
    "hp",
    "spa",
    [
      "Trick Room",
      "Psychic",
      "Hyper Voice",
      "Protect"
    ]
  ],
  [
    "Tyranitar",
    "Sand Stream",
    "Tyranitarite",
    "Adamant",
    "hp",
    "atk",
    [
      "Rock Slide",
      "Crunch",
      "Low Kick",
      "Protect"
    ]
  ],
  [
    "Excadrill",
    "Sand Rush",
    "Soft Sand",
    "Adamant",
    "atk",
    "spe",
    [
      "Iron Head",
      "Earthquake",
      "Rock Slide",
      "Protect"
    ]
  ]
];
const preferred={Balance:[0,1,2,3,4,5],'Hyper offense':[0,2,3,5,7,8],'Bulky offense':[0,1,4,5,9,11],Stall:[1,2,4,9,10,11],Rain:[6,0,1,4,5,9],Sun:[3,2,0,1,5,8],'Trick room':[10,1,4,11,5,9],Sand:[11,12,0,1,2,9]};
function make(row){const [species,ability,item,nature,x,y,moves]=row;return {name:species,species,ability,item,nature,level:50,evs:{[x]:32,[y]:32,[x==='hp'?'def':'hp']:2},ivs:{hp:31,atk:31,def:31,spa:31,spd:31,spe:31},moves};}
const cache=new Map();
export function championsPreset(style){
 if(cache.has(style))return cache.get(style);
 if(!preferred[style])throw Error('Unknown Champions preset');
 const sets=preferred[style].map(i=>make(rows[i]));
 const text=ChampionsTeams.export(sets).replace(/^Stat Points:/gm,'EVs:');
 // Fail closed rather than launch with illegal or wrong-format teams.
 showdownValidate(text,DEVELOPMENT_FORMAT);
 cache.set(style,text);return text;
}
