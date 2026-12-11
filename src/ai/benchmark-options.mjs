// Strict parsing so a typo cannot silently invalidate an experiment.
export const DOUBLE_POLICIES=Object.freeze(['random','greedy','tactical','attributes-v4','attributes-v5','attributes-v61','attributes','attributes-build-point','attributes-speed-legacy','attributes-speed-v42','attributes-speed-v43','attributes-v44-execution','attributes-v44-beam','champteams-static','attributes-preview-legacy','attributes-own-only']);
const keys=new Set(['games','warmup','a','b','seed','battle-seed','team-a','team-b','attributes-a','attributes-b','tuning','tuning-a','tuning-b','tuning-file','tuning-file-a','tuning-file-b','preview-a','preview-b','pick-a','pick-b','out','trace','sheet','risk-a','risk-b','bk-a','bk-b']);
export function parseDoublesArgs(args){
 const out={};for(let i=0;i<args.length;i+=2){const k=args[i];if(!k.startsWith('--')||!keys.has(k.slice(2)))throw Error('Unknown benchmark option: '+k);if(Object.hasOwn(out,k.slice(2)))throw Error('Duplicate benchmark option: '+k);const v=args[i+1];if(v==null||v.startsWith('--')||!v.trim())throw Error('Missing value: '+k);out[k.slice(2)]=v;}
 const int=(k,d,min,max)=>{const v=Number(out[k]??d);if(!Number.isInteger(v)||v<min||v>max)throw Error('Invalid '+k+' (expected '+min+'–'+max+')');return v;};
 const games=int('games',1,1,10000),warmup=int('warmup',0,0,1000),seed=int('seed',2027,0,4294967295),battleSeed=out['battle-seed']===undefined?null:int('battle-seed',0,0,4294967295),attrA=int('attributes-a',12,1,20),attrB=int('attributes-b',12,1,20);
 const a=out.a||'random',b=out.b||a,previewA=out['preview-a'],previewB=out['preview-b'];for(const p of [a,b,previewA,previewB].filter(Boolean))if(!DOUBLE_POLICIES.includes(p))throw Error('Unknown policy: '+p);
 for(const k of ['pick-a','pick-b'])if(out[k]&&(!/^[1-6]{4}$/.test(out[k])||new Set(out[k]).size!==4))throw Error(k+' must be four distinct roster slots (1–6)');
 if(out.trace&&games>10)throw Error('Trace mode limited to 10 games; use --battle-seed for targeted replays');
 if(battleSeed!==null&&games>2)throw Error('--battle-seed permits one battle or one mirrored pair');
 const sheetMode=out.sheet||'open';if(!['open','closed','full'].includes(sheetMode))throw Error('Invalid --sheet (open, closed, full)');const riskA=int('risk-a',10,1,20),riskB=int('risk-b',10,1,20);
 return {sheetMode,riskA,riskB,out,games,warmup,seed,battleSeed,attrA,attrB,policyA:a,policyB:b,previewA,previewB,styleA:out['team-a']||'Balance',styleB:out['team-b']||out['team-a']||'Balance'};
}
