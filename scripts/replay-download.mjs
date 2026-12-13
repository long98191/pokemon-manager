// Alpha 6.5.5.2: download public open-team-sheet replays from Pokémon Showdown
// for training the Pokémon response model.
//
//   node scripts/replay-download.mjs list  <format> <dir> [--pages N]
//   node scripts/replay-download.mjs fetch <format> <dir> [--concurrency 3] [--limit N]
//
// `list` pages replay.pokemonshowdown.com/search.json (50 per page, newest
// first) and saves [id, uploadtime, rating, bot] rows; account names are only
// read to flag bot accounts (/bot/i) and are not saved. `fetch` downloads the
// non-bot games (unrated first, where open sheets are most common, then
// rated), keeps those with `|showteam|` lines, and writes them with account
// names and chat removed to <dir>/ots-<format>.jsonl. It is resumable: checked
// ids go to <dir>/checked-<format>.txt. Behind a proxy, run Node with
// NODE_USE_ENV_PROXY=1. Keep concurrency low: the replay server is shared.
import {readFileSync,writeFileSync,appendFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';

const HOST='https://replay.pokemonshowdown.com',HEADERS={'user-agent':'replay-research-script'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getJSON(url,tries=5){for(let k=0;k<tries;k++){try{const r=await fetch(url,{headers:HEADERS});if(r.status===404)return null;if(!r.ok)throw new Error('HTTP '+r.status);return await r.json();}catch{await sleep(1500*(k+1));}}return undefined;}

// Battle lines only; player names become p1/p2.
const DROP=new Set(['j','J','l','L','n','N','c','c:','raw','html','uhtml','uhtmlchange','inactive','inactiveoff','chat','message','bigerror','error','t:','badge','-message']);
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function stripNames(log){
 const lines=log.split('\n'),names={};
 for(const l of lines){const p=l.split('|');if(p[1]==='player'&&p[2]&&p[3])names[p[2]]=p[3];}
 const out=[];
 for(const l of lines){const p=l.split('|');if(DROP.has(p[1]))continue;
  if(p[1]==='player'){out.push(['','player',p[2],p[2],'',p[5]||''].join('|'));continue;}
  if(p[1]==='win'){out.push('|win|'+(Object.entries(names).find(([,v])=>v===p[2])?.[0]||''));continue;}
  out.push(l);}
 // Side references ("p2: Name"), and nicknames equal to an account name ("p1a: Name"),
 // replaced the same way everywhere so the log still parses. No global replace:
 // a name can also equal a species.
 let text=out.join('\n');
 for(const [side,name] of Object.entries(names))text=text.replace(new RegExp('(p[12][ab]?): '+escape(name)+'(?=\\||$)','gm'),'$1: '+side);
 return text;
}

const [command,format,dir='replays']=process.argv.slice(2),flag=(k,d)=>{const i=process.argv.indexOf('--'+k);return i<0?d:Number(process.argv[i+1]);};
if(import.meta.url===`file://${process.argv[1]}`){
 if(!format||!['list','fetch'].includes(command)){console.error('usage: replay-download.mjs list|fetch <format> <dir>');process.exit(1);}
 mkdirSync(dir,{recursive:true});
 const listFile=join(dir,'list-'+format+'.json');
 if(command==='list'){
  const rows=[],seen=new Set();let before=null,pages=0,stop='page cap';
  for(;pages<flag('pages',1e5);pages++){
   const r=await getJSON(HOST+'/search.json?format='+format+(before?'&before='+before:''));
   if(!r){stop='fetch failed';break;}if(!r.length){stop='end';break;}
   for(const x of r.slice(0,50))if(!seen.has(x.id)){seen.add(x.id);rows.push([x.id,x.uploadtime,x.rating||0,(x.players||[]).some(n=>/bot/i.test(n))?1:0]);}
   if(r.length<51){stop='end';break;}before=r[49].uploadtime;
  }
  writeFileSync(listFile,JSON.stringify(rows));
  console.log(JSON.stringify({format,pages,games:rows.length,bots:rows.filter(r=>r[3]).length,stop}));
 }else{
  const rows=JSON.parse(readFileSync(listFile,'utf8')).filter(r=>!r[3]);
  let s=11;const rand=()=>(s=(s*1103515245+12345)%2147483648)/2147483648,shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
  const plan=[...shuffle(rows.filter(r=>!r[2])),...shuffle(rows.filter(r=>r[2]))];
  const progress=join(dir,'checked-'+format+'.txt'),output=join(dir,'ots-'+format+'.jsonl');
  const done=new Set(existsSync(progress)?readFileSync(progress,'utf8').split('\n').filter(Boolean).map(l=>l.split('\t')[0]):[]);
  const todo=plan.filter(r=>!done.has(r[0])).slice(0,flag('limit',Infinity));
  let next=0,checked=0,open=0,failed=0;const started=Date.now();
  // A game is marked checked only after its log is written.
  async function worker(){while(next<todo.length){const [id,,rating]=todo[next++];const j=await getJSON(HOST+'/'+id+'.json');
   if(!j){failed++;if(j===null)appendFileSync(progress,id+'\tmissing\n');continue;}
   const isOpen=j.log.includes('|showteam|');
   if(isOpen){open++;appendFileSync(output,JSON.stringify({id,uploadtime:j.uploadtime,rating:j.rating||rating||0,log:stripNames(j.log)})+'\n');}
   appendFileSync(progress,id+'\t'+(isOpen?1:0)+'\n');
   if(++checked%500===0)console.log(JSON.stringify({format,checked,of:todo.length,open,failed,perSecond:+(checked/((Date.now()-started)/1000)).toFixed(1)}));}}
  await Promise.all(Array.from({length:flag('concurrency',3)},worker));
  console.log(JSON.stringify({format,done:true,checked,open,failed,minutes:+((Date.now()-started)/60000).toFixed(1)}));
 }
}
