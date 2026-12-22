// Legacy fallback is intentionally stable for historical saves and singles tests.
export const DEFAULT_FORMAT='gen9ou';
export const DEVELOPMENT_FORMAT='gen9championsvgc2026regma';
// The Champions regulation sets the game can play, oldest first. Each has its
// own simulator rules (champions-engine.mjs): later sets add Pokémon, Mega
// Evolutions and items to the ones before.
export const REGULATIONS=Object.freeze(['M-A','M-B','M-C','M-D']);
export const regulationFormat=regulation=>{
 if(!REGULATIONS.includes(regulation))throw Error('Unknown regulation: '+regulation+' (use '+REGULATIONS.join(', ')+')');
 return 'gen9championsvgc2026reg'+regulation.replace('-','').toLowerCase();
};
const champions=regulation=>Object.freeze({id:regulationFormat(regulation),name:'Pokémon Champions Regulation '+regulation,regulation,generation:9,gameType:'doubles',teamSize:6,pickedTeamSize:4,level:50,statMax:32,statTotal:66,informationPolicy:'closed-team-sheet',mechanic:'mega',champions:true});
export const FORMATS=Object.freeze({
 gen9ou:Object.freeze({id:'gen9ou',name:'Gen 9 OU',generation:9,gameType:'singles',teamSize:6,pickedTeamSize:6,level:100,statMax:252,statTotal:510,informationPolicy:'closed-team-sheet'}),
 ...Object.fromEntries(REGULATIONS.map(r=>[regulationFormat(r),champions(r)]))
});
export function getFormat(id=DEFAULT_FORMAT){if(!Object.hasOwn(FORMATS,id))throw Error('Unsupported battle format: '+id);return FORMATS[id];}
