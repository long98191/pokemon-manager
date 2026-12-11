// Legacy fallback is intentionally stable for historical saves and singles tests.
export const DEFAULT_FORMAT='gen9ou';
export const DEVELOPMENT_FORMAT='gen9championsvgc2026regma';
export const FORMATS=Object.freeze({
 gen9ou:Object.freeze({id:'gen9ou',name:'Gen 9 OU',generation:9,gameType:'singles',teamSize:6,pickedTeamSize:6,level:100,statMax:252,statTotal:510,informationPolicy:'closed-team-sheet'}),
 [DEVELOPMENT_FORMAT]:Object.freeze({id:DEVELOPMENT_FORMAT,name:'Pokémon Champions Regulation M-A',generation:9,gameType:'doubles',teamSize:6,pickedTeamSize:4,level:50,statMax:32,statTotal:66,informationPolicy:'closed-team-sheet',mechanic:'mega',champions:true})
});
export function getFormat(id=DEFAULT_FORMAT){if(!Object.hasOwn(FORMATS,id))throw Error('Unsupported battle format: '+id);return FORMATS[id];}
