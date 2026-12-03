import {createServer} from 'node:http';
import {readFileSync,writeFileSync,renameSync,mkdirSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archetypes,exportTeam} from './src/data.mjs';
import {Controller} from './src/controller.mjs';
import {demoBattle,demoValidate} from './src/demo-engine.mjs';
const root=dirname(fileURLToPath(import.meta.url)),mode=process.argv.includes('--demo')?'demo':'showdown';let battle=demoBattle,validate=demoValidate,builder=null;
if(mode==='showdown'){try{const engine=await import('./src/showdown.mjs');battle=engine.showdownBattle;validate=engine.showdownValidate;builder=await import('./src/teams/catalog.mjs');}catch(e){console.error('Showdown dependency not available. Run npm install first, or npm run demo for the simplified preview.\n'+e.message);process.exit(1);}}
const dir=join(root,'saves');mkdirSync(dir,{recursive:true});const savePath=join(dir,`${mode}.json`);const ctrl=new Controller({mode,battle,validate,load:()=>existsSync(savePath)?JSON.parse(readFileSync(savePath,'utf8')):null,save:s=>{writeFileSync(savePath+'.tmp',JSON.stringify(s));renameSync(savePath+'.tmp',savePath);}});
const routes={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/team-builder.js':'team-builder.js','/battle-ui.js':'battle-ui.js','/battle-commentary.js':'../src/battle/commentary.mjs','/team-stats.js':'../src/teams/stats.mjs'};const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));}
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1');if(req.method==='GET'&&routes[u.pathname]){let file=routes[u.pathname];res.writeHead(200,{'Content-Type':mime[file.split('.').at(-1)]});res.end(readFileSync(join(root,'public',file)));return;}if(u.pathname.startsWith('/api/builder/')){
 if(!builder)throw Error('Full team builder requires Showdown mode');
 const format=ctrl.state?.formatId||'gen9ou',op=u.pathname.slice('/api/builder/'.length);
 if(req.method==='GET'&&op==='catalog')return json(res,200,builder.catalog(format));
 if(req.method==='GET'&&op==='species')return json(res,200,await builder.speciesDetails(format,u.searchParams.get('name')));
 if(req.method==='POST'){let body='';for await(const chunk of req){body+=chunk;if(body.length>64000)throw Error('Request too large');}const p=JSON.parse(body);
 if(op==='import')return json(res,200,{sets:builder.importSets(p.text)});
 if(op==='export'){const text=builder.exportSets(p.sets);return json(res,200,{text,...builder.validateDraft(text,format)});}
 if(op==='validate')return json(res,200,builder.validateDraft(p.text,format));}
 return json(res,404,{error:'Unknown builder operation'});
}if(req.method==='GET'&&u.pathname==='/api/preset'){let style=u.searchParams.get('style');if(!Object.hasOwn(archetypes,style))throw Error('Unknown preset');return json(res,200,{text:exportTeam(archetypes[style])});}if(req.method==='GET'&&u.pathname==='/api/state')return json(res,200,ctrl.view());if(req.method==='GET'&&u.pathname==='/api/replay')return json(res,200,ctrl.replay(u.searchParams.get('id')));if(req.method==='POST'&&u.pathname==='/api/action'){let body='';for await(const chunk of req){body+=chunk;if(body.length>20000)throw Error('Request too large');}let {type,payload}=JSON.parse(body);ctrl.action(type,payload);return json(res,200,ctrl.view());}json(res,404,{error:'Not found'});}catch(e){json(res,400,{error:e.message});}});
const port=Number(process.env.PORT||4173);server.listen(port,'127.0.0.1',()=>console.log(`Pokémon Manager (${mode}) — http://127.0.0.1:${port}`));
