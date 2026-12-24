import {createServer} from 'node:http';
import {readFileSync,writeFileSync,renameSync,mkdirSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archetypes,exportTeam} from './src/data.mjs';
import {DEFAULT_FORMAT,DEVELOPMENT_FORMAT,getFormat,regulationFormat} from './src/teams/formats.mjs';
import {Controller} from './src/controller.mjs';
import {demoBattle,demoValidate} from './src/demo-engine.mjs';
import {checkRequest,readJson,errorStatus} from './src/http/guard.mjs';
import {checkInstall} from './src/check-install.mjs';
const root=dirname(fileURLToPath(import.meta.url)),mode=process.argv.includes('--demo')?'demo':'showdown';let battle=demoBattle,validate=demoValidate,builder=null,championsPreset=null;
checkInstall(root);
// --regulation M-B|M-C|M-D plays the Kanto career in a later regulation; the circuit career changes regulation by itself.
const regulationAt=process.argv.indexOf('--regulation'),championsFormat=regulationAt<0?DEVELOPMENT_FORMAT:regulationFormat(String(process.argv[regulationAt+1]||'').toUpperCase());
const defaultFormat=mode==='demo'||process.argv.includes('--singles')?DEFAULT_FORMAT:championsFormat;
let battlePool=null;
if(mode==='showdown'){try{const engine=await import('./src/showdown.mjs');battle=engine.showdownBattle;validate=engine.showdownValidate;builder=await import('./src/teams/catalog.mjs');championsPreset=(await import('./src/teams/champions-presets.mjs')).championsPreset;}catch(e){console.error('Showdown dependency not available. Run npm install first, or npm run demo for the simplified preview.\n'+e.message);process.exit(1);}}
// Unattended tournament matches play on worker threads (POKEMON_BATTLE_WORKERS, default half the cores; 0 or 1 turns this off).
if(mode==='showdown'){const {createBattlePool,battleWorkers}=await import('./src/battle/battle-pool.mjs');const workers=battleWorkers();if(workers>1)battlePool=createBattlePool({workers});}
// Champions mode plays the competitive circuit career (save version 2, its own
// file); --kanto keeps the Kanto career there. Demo and singles modes play Kanto.
const circuit=mode==='showdown'&&defaultFormat===DEVELOPMENT_FORMAT&&!process.argv.includes('--kanto');
const dir=join(root,'saves');mkdirSync(dir,{recursive:true});const savePath=join(dir,circuit?'circuit-regma.json':`${getFormat(defaultFormat).champions?'champions-'+defaultFormat.slice(-5):mode}.json`);
const load=()=>existsSync(savePath)?JSON.parse(readFileSync(savePath,'utf8')):null,save=s=>{writeFileSync(savePath+'.tmp',JSON.stringify(s));renameSync(savePath+'.tmp',savePath);};
const debug=process.env.POKEMON_AI_DEBUG==='1';
const ctrl=circuit?new (await import('./src/circuit/controller.mjs')).CircuitController({battle,battlePool,validate,load,save,debug,replayDir:join(dir,'circuit-replays'),startingTeam:()=>championsPreset('Balance')})
 :new Controller({mode,battle,battlePool,validate,defaultFormat,debug,presetFor:(style,id)=>getFormat(id).champions?championsPreset(style):exportTeam(archetypes[style]),load,save});
const page=u=>({offset:Math.max(0,Number(u.searchParams.get('offset'))||0),limit:Math.min(100,Math.max(1,Number(u.searchParams.get('limit'))||50))});
// Circuit pages: leaderboards, the event standings, past events and their
// final standings, usage and replays, the human's games and player profiles.
function circuitRoute(u){switch(u.pathname){case '/api/leaderboard':return ctrl.leaderboard(String(u.searchParams.get('region')),page(u));case '/api/standings':return ctrl.standings(page(u));case '/api/event':return ctrl.event(String(u.searchParams.get('id')));case '/api/replay':return ctrl.replay(String(u.searchParams.get('event')),String(u.searchParams.get('match')),Number(u.searchParams.get('game')));case '/api/events':return ctrl.events(Number(u.searchParams.get('year'))||null);case '/api/my-games':return ctrl.myGames(Number(u.searchParams.get('year'))||null);case '/api/final-standings':return ctrl.finalStandings(String(u.searchParams.get('event')),page(u));case '/api/usage':return ctrl.usage(String(u.searchParams.get('event')),{scope:['cut','day2'].includes(u.searchParams.get('scope'))?u.searchParams.get('scope'):'all',megas:u.searchParams.get('megas')==='1'});case '/api/player':return ctrl.player(String(u.searchParams.get('id')));case '/api/ladder':return ctrl.ladder();case '/api/meta':return ctrl.metaBoard(String(u.searchParams.get('region')));case '/api/meta-usage':return ctrl.usageWeeks(String(u.searchParams.get('region')),Number(u.searchParams.get('year'))||null);case '/api/players':return ctrl.searchPlayers(String(u.searchParams.get('q')||''));default:return undefined;}}
const routes={'/':'index.html','/app.js':'app.js','/circuit-ui.js':'circuit-ui.js','/timeline-ui.js':'timeline-ui.js','/style.css':'style.css','/team-builder.js':'team-builder.js','/battle-ui.js':'battle-ui.js','/doubles-ui.js':'doubles-ui.js','/battle-commentary.js':'../src/battle/commentary.mjs','/turn-playback.js':'../src/battle/turn-playback.mjs','/game-recap.js':'../src/battle/game-recap.mjs','/team-stats.js':'../src/teams/stats.mjs','/damage-calc.js':'damage-calc.js'};const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));}
const port=Number(process.env.PORT||4173);
const server=createServer(async(req,res)=>{try{checkRequest(req,port);const u=new URL(req.url,'http://127.0.0.1');if(req.method==='GET'&&routes[u.pathname]){let file=routes[u.pathname];res.writeHead(200,{'Content-Type':mime[file.split('.').at(-1)]});res.end(readFileSync(join(root,'public',file)));return;}if(u.pathname.startsWith('/api/builder/')){
 if(!builder)throw Error('Full team builder requires Showdown mode');
 // ?regulation=M-A to M-D: the Damage Calc tab can look at another regulation than the career's.
 const asked=u.searchParams.get('regulation'),format=asked?regulationFormat(asked):ctrl.state?.formatId||defaultFormat,op=u.pathname.slice('/api/builder/'.length);
 if(req.method==='GET'&&op==='catalog')return json(res,200,builder.catalog(format));
 if(req.method==='GET'&&op==='species')return json(res,200,await builder.speciesDetails(format,u.searchParams.get('name')));
 if(req.method==='POST'){const p=await readJson(req,64000);
 if(op==='import')return json(res,200,{sets:builder.importSets(p.text,format)});
 if(op==='export'){const text=builder.exportSets(p.sets,format);return json(res,200,{text,...builder.validateDraft(text,format)});}
 if(op==='validate')return json(res,200,builder.validateDraft(p.text,format));}
 return json(res,404,{error:'Unknown builder operation'});
}if(u.pathname==='/api/calc'||u.pathname==='/api/calc/sets'){
 // Damage calculator tab (Champions, any regulation): src/calc/damage-calc.mjs.
 if(!builder)throw Error('The damage calculator requires Showdown mode');
 const calc=await import('./src/calc/damage-calc.mjs');
 if(req.method==='GET'&&u.pathname==='/api/calc/sets')return json(res,200,calc.commonSets(String(u.searchParams.get('species')||''),{regulation:u.searchParams.get('regulation')||undefined}));
 if(req.method==='POST'&&u.pathname==='/api/calc')return json(res,200,calc.calculateMatchup(await readJson(req,20000)));
 return json(res,405,{error:'Method not allowed'});
}if(circuit&&u.pathname==='/api/report'){
 // In-game bug and AI behaviour reports (src/report/): saved to saves/reports/,
 // and filed as a GitHub issue when POKEMON_REPORT_TOKEN is set.
 const {storeReport,reportSettings,currentCommit}=await import('./src/report/report-store.mjs'),settings=reportSettings();
 if(req.method==='GET')return json(res,200,{issues:!!settings.token,repo:settings.repo});
 if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
 const p=await readJson(req,20000)??{},turn=Number.isInteger(p.turn)?p.turn:null,args={category:p.category==='bug'?'bug':'ai',note:String(p.note??''),about:String(p.about??''),turn,commit:currentCommit(root)};
 const report=p.source==='replay'?ctrl.replayReport({...args,event:p.event,match:p.match,game:p.game}):ctrl.battleReport(args);
 const out=await storeReport(report,{dir:join(dir,'reports'),settings});
 return json(res,200,{file:out.file.slice(root.length+1),issue:out.issue,issueError:out.issueError,repo:settings.repo});
}if(req.method==='GET'&&u.pathname==='/api/preset'){let style=u.searchParams.get('style');if(!Object.hasOwn(archetypes,style))throw Error('Unknown preset');return json(res,200,{text:getFormat(ctrl.state?.formatId||defaultFormat).champions?championsPreset(style):exportTeam(archetypes[style])});}if(circuit&&req.method==='GET'){const v=circuitRoute(u);if(v!==undefined)return json(res,200,v);}if(req.method==='GET'&&u.pathname==='/api/state')return json(res,200,ctrl.view());if(req.method==='GET'&&u.pathname==='/api/progress')return json(res,200,ctrl.progressView());if(req.method==='GET'&&u.pathname==='/api/replay')return json(res,200,ctrl.replay(u.searchParams.get('id')));if(req.method==='POST'&&u.pathname==='/api/action'){let {type,payload}=await readJson(req,20000)??{};if(typeof type!=='string')throw Error('Missing action type');ctrl.action(type,payload??{});return json(res,200,ctrl.view());}json(res,404,{error:'Not found'});}catch(e){const status=errorStatus(e);if(status>=500)console.error(e);if(!res.headersSent)json(res,status,{error:status>=500?'Internal server error: '+(e?.message||String(e)):e.message});}});
server.listen(port,'127.0.0.1',()=>console.log(`Pokémon Manager (${mode}${circuit?', circuit career':''}) — http://127.0.0.1:${port}`));
