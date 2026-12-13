// Alpha 6.5.5.2: fit the Pokémon response model (conditional logit) on replay
// decisions and score it on held-out decisions.
//
// Each decision lists its options' feature vectors and the chosen option. The
// model gives option j probability exp(w·x_j) / Σ_k exp(w·x_k). Weights are fitted
// by Newton's method on the L2-penalised log-likelihood (few dozen weights, so
// the exact Hessian is cheap). Decisions are streamed from JSONL and kept sparse,
// so millions of them fit in memory.
//
// Usage: node scripts/fit-response-model.mjs --train a.jsonl,b.jsonl --test d.jsonl
//        [--l2 1] [--partial 1] [--curve 300,1000,3000] [--mlp 32 --epochs 12] [--ablate 1]
//        [--tiers 1 [--tiers-out data/response-model/prediction-tiers.json]]
//        [--out data/ai/response-model.json]
//        [--report reports/x.json]
import {createReadStream,writeFileSync,mkdirSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {dirname} from 'node:path';
import {RESPONSE_FEATURES,RESPONSE_KINDS,RESPONSE_FEATURE_REVISION,RESPONSE_FEATURE_GROUPS} from '../src/ai/doubles-response-features.mjs';

const args=Object.fromEntries(process.argv.slice(2).reduce((a,x,i,all)=>x.startsWith('--')?[...a,[x.slice(2),all[i+1]]]:a,[]));
const F=RESPONSE_FEATURES.length,l2=Number(args.l2??1),KIND=new Map(RESPONSE_KINDS.map((k,i)=>[k,i]));

class Grow{constructor(T){this.T=T;this.a=new T(1<<16);this.n=0;}
 push(v){if(this.n===this.a.length){const b=new this.T(this.a.length*2);b.set(this.a);this.a=b;}this.a[this.n++]=v;}
 done(){return this.a.slice(0,this.n);}}

// Decisions → flat typed arrays. Per decision: its options [dStart[i], dStart[i+1]),
// chosen option y, rating, turn, source file, game. Per option: kind, rules
// probability, and its non-zero features [oStart[o], oStart[o+1]).
async function load(files,ref=null){
 const g={dStart:new Grow(Uint32Array),y:new Grow(Uint8Array),rating:new Grow(Uint16Array),turn:new Grow(Uint8Array),src:new Grow(Uint8Array),game:new Grow(Uint32Array),hasRules:new Grow(Uint8Array),
  oStart:new Grow(Uint32Array),kind:new Grow(Uint8Array),inS:new Grow(Uint8Array),rules:new Grow(Float32Array),idx:new Grow(Uint8Array),val:new Grow(Float32Array)};
 const games=new Map(),formats=new Map(),names=String(files).split(',').filter(Boolean),species=new Set(),moves=new Set(),newSpecies=new Grow(Uint8Array),newMove=new Grow(Uint8Array);
 for(const [s,f] of names.entries())for await(const line of createInterface({input:createReadStream(f),crlfDelay:Infinity})){
  if(!line)continue;const d=JSON.parse(line);
  if(!games.has(d.game))games.set(d.game,games.size);
  // Novelty against the training set: a species, or any move option, it never saw.
  const ms=d.keys.filter(k=>k.startsWith('move:'));if(d.species)species.add(d.species);for(const k of ms)moves.add(k);
  newSpecies.push(ref&&d.species&&!ref.species.has(d.species)?1:0);newMove.push(ref&&ms.some(k=>!ref.moves.has(k))?1:0);
  g.dStart.push(g.oStart.n);g.y.push(d.y>=0?d.y:255);g.rating.push(Math.min(65535,d.rating||0));g.turn.push(Math.min(255,d.turn||0));const fmt=String(d.game).replace(/^smogtours-/,'').split('-')[0];if(!formats.has(fmt))formats.set(fmt,formats.size);g.src.push(formats.get(fmt));g.game.push(games.get(d.game));g.hasRules.push(d.rules?1:0);
  const S=new Set(d.partial||[]);d.x.forEach((x,j)=>{g.oStart.push(g.idx.n);g.inS.push(S.has(j)?1:0);g.kind.push(KIND.get(d.kinds[j])??255);g.rules.push(d.rules?d.rules[j]:0);for(let k=0;k<F;k++)if(x[k]){g.idx.push(k);g.val.push(x[k]);}});
 }
 g.dStart.push(g.oStart.n);g.oStart.push(g.idx.n);
 const D=Object.fromEntries(Object.entries(g).map(([k,v])=>[k,v.done()]));
 D.n=D.y.length;D.files=names.map(f=>f.split('/').pop());D.formats=[...formats.keys()];D.games=games.size;D.species=species;D.moves=moves;D.newSpecies=newSpecies.done();D.newMove=newMove.done();D.all=Uint32Array.from({length:D.n},(_,i)=>i);D.full=D.all.filter(i=>D.y[i]!==255);D.part=D.all.filter(i=>D.y[i]===255);
 return D;
}

const scratch=new Float64Array(64);
function probs(D,i,w,out=scratch){const a=D.dStart[i],n=D.dStart[i+1]-a;let m=-Infinity;
 for(let j=0;j<n;j++){const o=a+j;let z=0;for(let k=D.oStart[o];k<D.oStart[o+1];k++)z+=w[D.idx[k]]*D.val[k];out[j]=z;if(z>m)m=z;}
 let t=0;for(let j=0;j<n;j++){out[j]=Math.exp(out[j]-m);t+=out[j];}for(let j=0;j<n;j++)out[j]/=t;return n;}

// Observed-data likelihood of decision i given option probabilities in `p`: the
// chosen option's probability, or for a partial label (fainted or flinched
// before acting) the probability of its consistent set. label() writes the
// matching target distribution q (one-hot, or p restricted to the set).
function logLik(D,i,p=scratch){const y=D.y[i];if(y!==255)return Math.log(Math.max(1e-12,p[y]));const a=D.dStart[i],n=D.dStart[i+1]-a;let t=0;for(let j=0;j<n;j++)if(D.inS[a+j])t+=p[j];return Math.log(Math.max(1e-12,t));}
const qScratch=new Float64Array(64);
function label(D,i,p=scratch,q=qScratch){const y=D.y[i],a=D.dStart[i],n=D.dStart[i+1]-a;if(y!==255){q.fill(0,0,n);q[y]=1;return q;}let t=0;for(let j=0;j<n;j++)if(D.inS[a+j])t+=p[j];for(let j=0;j<n;j++)q[j]=D.inS[a+j]?p[j]/Math.max(1e-12,t):0;return q;}

// Newton's method with a step-halving line search over decisions `rows`;
// `active` restricts which weights are free (the rest stay 0).
function fit(D,rows,active=RESPONSE_FEATURES.map(()=>true),iterations=40,init=null){
 const w=init?Float64Array.from(init):new Float64Array(F),on=Uint8Array.from(active,Boolean),idx=[...active.keys()].filter(k=>active[k]),A=idx.length;
 const objective=w=>{let ll=0;for(const i of rows){probs(D,i,w);ll+=logLik(D,i);}let pen=0;for(const k of idx)pen+=w[k]*w[k];return ll-.5*l2*pen;};
 let current=objective(w),iters=0;
 const m=new Float64Array(F),touched=new Uint8Array(F),list=[];
 for(let it=0;it<iterations;it++){iters++;
  const g=new Float64Array(F),H=new Float64Array(F*F);
  for(const i of rows){const a=D.dStart[i],n=probs(D,i,w);list.length=0;
   for(let j=0;j<n;j++){const o=a+j,p=scratch[j];
    for(let k=D.oStart[o];k<D.oStart[o+1];k++){const f=D.idx[k];if(!on[f])continue;const v=D.val[k];m[f]+=p*v;if(!touched[f]){touched[f]=1;list.push(f);}
     for(let k2=D.oStart[o];k2<D.oStart[o+1];k2++){const f2=D.idx[k2];if(on[f2])H[f*F+f2]+=p*v*D.val[k2];}}}
   // Gradient: E_q[x] - E_p[x]. Partial labels use the Fisher (PSD) curvature only.
   const q=label(D,i);for(let j=0;j<n;j++){if(!q[j])continue;const o=a+j;for(let k=D.oStart[o];k<D.oStart[o+1];k++){const f=D.idx[k];if(on[f])g[f]+=q[j]*D.val[k];}}
   for(const f of list){g[f]-=m[f];for(const f2 of list)H[f*F+f2]-=m[f]*m[f2];}
   for(const f of list){m[f]=0;touched[f]=0;}
  }
  const gs=idx.map(k=>g[k]-l2*w[k]),Hs=idx.map((k,r)=>Float64Array.from(idx,(k2,c)=>H[k*F+k2]+(r===c?l2:0)));
  const step=solve(Hs,gs);let t=1,moved=false;
  for(let k=0;k<20;k++){const next=Float64Array.from(w);for(let r=0;r<A;r++)next[idx[r]]+=t*step[r];const v=objective(next);
   if(v>=current-1e-9){const gain=v-current;w.set(next);current=v;moved=true;if(gain<1e-7*rows.length)it=iterations;break;}t/=2;}
  if(!moved)break;
 }
 return {w,iterations:iters};
}
function solve(H,g){const n=g.length,M=H.map((r,i)=>[...r,g[i]]);
 for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;[M[c],M[p]]=[M[p],M[c]];const v=M[c][c]||1e-12;for(let r=0;r<n;r++){if(r===c)continue;const f=M[r][c]/v;if(!f)continue;for(let k=c;k<=n;k++)M[r][k]-=f*M[c][k];}}
 return M.map((r,i)=>r[n]/(r[i]||1e-12));}

// Optional non-linear variant (--mlp H): option utility = w·x + a·tanh(Wx + b),
// a one-hidden-layer network on the same name-free features, warm-started from
// the fitted logit (a = 0 reproduces it) and trained by Adam on mini-batches,
// stopping on held-out training games. It answers whether the linear model is
// limited by its form rather than by data.
function mlpProbs(P,D,i,out=scratch){const a=D.dStart[i],n=D.dStart[i+1]-a,H=P.H;let m=-Infinity;
 for(let j=0;j<n;j++){const o=a+j;let u=0;const z=P.z;z.set(P.b);
  for(let k=D.oStart[o];k<D.oStart[o+1];k++){const f=D.idx[k],v=D.val[k];u+=P.v[f]*v;for(let h=0;h<H;h++)z[h]+=P.W[h*F+f]*v;}
  for(let h=0;h<H;h++){const t=Math.tanh(z[h]);P.T[j*H+h]=t;u+=P.a[h]*t;}out[j]=u;if(u>m)m=u;}
 let t=0;for(let j=0;j<n;j++){out[j]=Math.exp(out[j]-m);t+=out[j];}for(let j=0;j<n;j++)out[j]/=t;return n;}
function fitMLP(D,rows,valRows,init,{H=32,epochs=12,lr=2e-3,batch=512,decay=1e-6}={}){
 let s=11;const rand=()=>(s=(s*1103515245+12345)%2147483648)/2147483648,gauss=()=>Math.sqrt(-2*Math.log(rand()+1e-12))*Math.cos(2*Math.PI*rand());
 const P={H,v:Float64Array.from(init),W:Float64Array.from({length:H*F},()=>.1*gauss()),b:Float64Array.from({length:H},()=>.1*gauss()),a:new Float64Array(H),z:new Float64Array(H),T:new Float64Array(64*H)};
 const names=['v','W','b','a'],G=Object.fromEntries(names.map(k=>[k,new Float64Array(P[k].length)])),M1=Object.fromEntries(names.map(k=>[k,new Float64Array(P[k].length)])),M2=Object.fromEntries(names.map(k=>[k,new Float64Array(P[k].length)]));
 const valLoss=()=>{let ll=0;for(const i of valRows){mlpProbs(P,D,i);ll-=logLik(D,i);}return ll/Math.max(1,valRows.length);};
 let best=valLoss(),bestP=structuredClone({v:P.v,W:P.W,b:P.b,a:P.a}),step=0,log=[{epoch:0,validation:+best.toFixed(4)}];
 const order=Uint32Array.from(rows);
 for(let e=1;e<=epochs;e++){
  for(let i=order.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));const t=order[i];order[i]=order[j];order[j]=t;}
  for(let start=0;start<order.length;start+=batch){const end=Math.min(order.length,start+batch);for(const k of names)G[k].fill(0);
   for(let r=start;r<end;r++){const i=order[r],a=D.dStart[i],n=mlpProbs(P,D,i),q=label(D,i);
    for(let j=0;j<n;j++){const o=a+j,d=scratch[j]-q[j];if(Math.abs(d)<1e-9)continue;
     for(let h=0;h<H;h++){const t=P.T[j*H+h];G.a[h]+=d*t;const dz=d*P.a[h]*(1-t*t);if(!dz)continue;G.b[h]+=dz;for(let k=D.oStart[o];k<D.oStart[o+1];k++)G.W[h*F+D.idx[k]]+=dz*D.val[k];}
     for(let k=D.oStart[o];k<D.oStart[o+1];k++)G.v[D.idx[k]]+=d*D.val[k];}}
   step++;const scale=1/(end-start),c1=1-Math.pow(.9,step),c2=1-Math.pow(.999,step);
   for(const k of names){const p=P[k],g=G[k],m1=M1[k],m2=M2[k];for(let x=0;x<p.length;x++){const gx=g[x]*scale+decay*p[x];m1[x]=.9*m1[x]+.1*gx;m2[x]=.999*m2[x]+.001*gx*gx;p[x]-=lr*(m1[x]/c1)/(Math.sqrt(m2[x]/c2)+1e-8);}}
  }
  const v=valLoss();log.push({epoch:e,validation:+v.toFixed(4)});console.error(JSON.stringify({mlpEpoch:e,validation:+v.toFixed(4)}));
  if(v<best-1e-5){best=v;bestP=structuredClone({v:P.v,W:P.W,b:P.b,a:P.a});}else if(e>2&&v>best+5e-4)break;
 }
 Object.assign(P,bestP);return {P,log};
}

// Probability sources: a weight vector, uniform, or the hand-set rules.
const model=w=>(D,i)=>probs(D,i,w);
const uniform=(D,i)=>{const n=D.dStart[i+1]-D.dStart[i];scratch.fill(1/n,0,n);return n;};
const rulesFloored=(D,i)=>{const a=D.dStart[i],n=D.dStart[i+1]-a;let t=0;for(let j=0;j<n;j++)t+=D.rules[a+j];t=t||1;let u=0;for(let j=0;j<n;j++){scratch[j]=Math.max(1e-3,D.rules[a+j]/t);u+=scratch[j];}for(let j=0;j<n;j++)scratch[j]/=u;return n;};
const rulesMixed=e=>(D,i)=>{const a=D.dStart[i],n=D.dStart[i+1]-a;let t=0;for(let j=0;j<n;j++)t+=D.rules[a+j];t=t||1;for(let j=0;j<n;j++)scratch[j]=(1-e)*D.rules[a+j]/t+e/n;return n;};

const BINS=[0,.02,.1,.25,.5,.75,.9,.98,1.0000001];
function evaluate(D,rows,source){
 let ll=0,top=0;const byKind=RESPONSE_KINDS.map(()=>({available:0,forecast:0,realized:0,bins:BINS.slice(0,-1).map(()=>({n:0,p:0,y:0}))})),mass=new Float64Array(RESPONSE_KINDS.length);
 for(const i of rows){const a=D.dStart[i],n=source(D,i),y=D.y[i];ll-=Math.log(Math.max(1e-12,scratch[y]));let best=0;for(let j=1;j<n;j++)if(scratch[j]>scratch[best])best=j;if(best===y)top++;
  mass.fill(-1);for(let j=0;j<n;j++){const k=D.kind[a+j];if(k===255)continue;mass[k]=Math.max(0,mass[k])+scratch[j];}
  const chosen=D.kind[a+y];
  for(let k=0;k<mass.length;k++){if(mass[k]<0)continue;const b=byKind[k],v=Math.min(1,mass[k]),hit=chosen===k?1:0;b.available++;b.forecast+=v;b.realized+=hit;const bin=b.bins[Math.max(0,BINS.findIndex((lo,x)=>v>=lo&&v<BINS[x+1]))];bin.n++;bin.p+=v;bin.y+=hit;}}
 const n=rows.length||1;
 return {decisions:rows.length,logLoss:ll/n,top1:top/n,byKind:Object.fromEntries(byKind.map((b,k)=>[RESPONSE_KINDS[k],b]).filter(([,b])=>b.available).map(([k,b])=>[k,{available:b.available,forecast:b.forecast/b.available,realized:b.realized/b.available,ece:b.bins.reduce((s,x)=>s+(x.n?x.n/b.available*Math.abs(x.p/x.n-x.y/x.n):0),0)}]))};
}
function partialLoss(D,rows,source){let ll=0;for(const i of rows){source(D,i);ll-=logLik(D,i);}return rows.length?+(ll/rows.length).toFixed(4):null;}
// Log loss over every observed decision: full labels and partial ones together.
function observedLoss(D,source){let ll=0;for(const i of D.all){source(D,i);ll-=logLik(D,i);}return D.n?+(ll/D.n).toFixed(4):null;}
const brief=m=>({logLoss:+m.logLoss.toFixed(4),top1:+m.top1.toFixed(4)});
const where=(D,rows,f)=>rows.filter(i=>f(i));

const started=performance.now(),train=await load(args.train),test=await load(args.test,train);
const seconds=()=>+((performance.now()-started)/1000).toFixed(0);
console.error(JSON.stringify({train:train.n,trainGames:train.games,test:test.n,testGames:test.games,loadSeconds:seconds()}));
const kindsOnly=RESPONSE_FEATURES.map(k=>k.startsWith('kind.'));
// --partial 1 trains on fainted/flinched turns too (as partial labels); scores
// always use fully observed decisions, with the partial ones reported apart.
const fitRowsAll=args.partial?train.all:train.full;
const fullFit=fit(train,fitRowsAll),priorFit=fit(train,fitRowsAll,kindsOnly),full=fullFit.w,prior=priorFit.w;
console.error(JSON.stringify({fitted:fullFit.iterations,seconds:seconds()}));
// Learning curve: the same model fitted on the first N games of a seeded shuffle.
const curve=[];
if(args.curve){const order=Uint32Array.from({length:train.games},(_,i)=>i);let s=7;const rand=()=>(s=(s*1103515245+12345)%2147483648)/2147483648;
 for(let i=order.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
 const rank=new Uint32Array(train.games);order.forEach((g,r)=>rank[g]=r);
 for(const games of String(args.curve).split(',').map(Number).filter(g=>g<train.games)){const rows=where(train,fitRowsAll,i=>rank[train.game[i]]<games),w=fit(train,rows).w;curve.push({games,decisions:rows.length,test:brief(evaluate(test,test.full,model(w)))});console.error(JSON.stringify(curve.at(-1)));}
 curve.push({games:train.games,decisions:fitRowsAll.length,test:brief(evaluate(test,test.full,model(full)))});}
let mlp=null;
if(args.mlp){const val=where(train,fitRowsAll,i=>train.game[i]%20===0),fitRows=where(train,fitRowsAll,i=>train.game[i]%20!==0);
 const r=fitMLP(train,fitRows,val,full,{H:Number(args.mlp)||32,epochs:Number(args.epochs||12)});mlp={P:r.P,log:r.log,source:(D,i)=>mlpProbs(r.P,D,i)};
 console.error(JSON.stringify({mlp:'done',seconds:seconds()}));}
// Ablation (--ablate): refit without one group of features and score on the
// test set, to show which kinds of evidence the model leans on.
const ablation=[];
if(args.ablate){const has=(k,...words)=>words.some(w=>k.split('.')[1]?.toLowerCase().includes(w.toLowerCase()));
 const groups={
  'damage and KO estimates':k=>has(k,'damage','ko','threat','best','gap','matchup'),
  'speed order':k=>has(k,'slower','priority','speedDrop'),
  'history and turn':k=>has(k,'repeat','consecutive','firstTurnOnly','eligible','active','turn1','lateGame','lastTwo'),
  'HP':k=>has(k,'lowHP','missing','replacementHP'),
  ...Object.fromEntries(RESPONSE_KINDS.map(kind=>[kind+' features',k=>k.startsWith(kind+'.')])),
  'all but kind':k=>!k.startsWith('kind.')};
 const base=evaluate(test,test.full,model(full)).logLoss;
 for(const [group,drop] of Object.entries(groups)){const removed=RESPONSE_FEATURES.filter(drop);if(!removed.length)continue;
  const w=fit(train,fitRowsAll,RESPONSE_FEATURES.map(k=>!drop(k))).w,ll=evaluate(test,test.full,model(w)).logLoss;
  ablation.push({group,removed,testLogLoss:+ll.toFixed(4),delta:+(ll-base).toFixed(4)});console.error(JSON.stringify(ablation.at(-1)));}}
// Candidate Prediction ladder (--tiers): each band's model is fitted on only
// what that band knows. 'attacks' expects an attack (other kinds held near 0)
// chosen by what it would do; 'habits' knows how often each kind is used;
// then what moves would do and who is in danger; then turn and history; then
// speed order, HP and boosts (the full model); then the neural variant.
const tiers=[];
if(args.tiers){const G=RESPONSE_FEATURE_GROUPS,kinds=k=>k.startsWith('kind.'),inGroups=(k,gs)=>gs.some(g=>G[g].includes(k));
 const defs=[
  {tier:'attacks',from:1,to:2,features:k=>k==='kind.fakeout'||inGroups(k,['damage']),attacksOnly:true},
  {tier:'habits',from:3,to:4,features:kinds},
  {tier:'threats',from:5,to:8,features:k=>kinds(k)||inGroups(k,['damage','threat'])},
  {tier:'turn',from:9,to:12,features:k=>kinds(k)||inGroups(k,['damage','threat','history'])},
  {tier:'full',from:13,to:15,features:()=>true}];
 const summary=(t,source,w)=>{const ev=evaluate(test,test.full,source);return {tier:t.tier,from:t.from,to:t.to,test:brief(ev),allObserved:observedLoss(test,source),protect:{forecast:+ev.byKind.protect.forecast.toFixed(4),realized:+ev.byKind.protect.realized.toFixed(4)},switch:{forecast:+ev.byKind.switch.forecast.toFixed(4),realized:+ev.byKind.switch.realized.toFixed(4)},...(w?{weights:Array.from(w,v=>+v.toFixed(5))}:{})};};
 for(const t of defs){const active=RESPONSE_FEATURES.map(t.features);let init=null,rows=fitRowsAll;
  if(t.attacksOnly){init=new Float64Array(F);for(const k of RESPONSE_KINDS)if(!['attack','fakeout'].includes(k))init[RESPONSE_FEATURES.indexOf('kind.'+k)]=-12;
   rows=train.full.filter(i=>['attack','fakeout'].includes(RESPONSE_KINDS[train.kind[train.dStart[i]+train.y[i]]]));}
  const w=fit(train,rows,active,40,init).w,m=model(w);
  // Scored like the rules: options it rules out are floored at 1e-3.
  const source=t.attacksOnly?(D,i)=>{const n=m(D,i);let u=0;for(let j=0;j<n;j++){scratch[j]=Math.max(1e-3,scratch[j]);u+=scratch[j];}for(let j=0;j<n;j++)scratch[j]/=u;return n;}:m;
  tiers.push(summary(t,source,w));console.error(JSON.stringify({...tiers.at(-1),weights:undefined}));}
 if(mlp){tiers.push(summary({tier:'neural',from:16,to:20},mlp.source,null));console.error(JSON.stringify(tiers.at(-1)));}
 if(args['tiers-out']){mkdirSync(dirname(args['tiers-out']),{recursive:true});writeFileSync(args['tiers-out'],JSON.stringify({revision:RESPONSE_FEATURE_REVISION,features:RESPONSE_FEATURES,trainedOn:train.formats,testedOn:test.formats,tiers},null,1)+'\n');}}
// The hand-set rules (current AI at Prediction 12): options they leave out get
// probability 0, floored at 1e-3 as in the evaluator diagnostics; and a fairer
// version mixed with uniform, the mixing share tuned on the training decisions.
const rulesTrain=where(train,train.full,i=>train.hasRules[i]),rulesTest=where(test,test.full,i=>test.hasRules[i]);
let epsilon=null;if(rulesTrain.length){let best=Infinity;for(const e of [.01,.02,.05,.1,.15,.2,.3,.4,.5,.6,.7,.8,.9]){const v=evaluate(train,rulesTrain,rulesMixed(e)).logLoss;if(v<best){best=v;epsilon=e;}}}
const bands=[[0,1199],[1200,1399],[1400,1599],[1600,9999]],turns=[[1,1],[2,3],[4,6],[7,255]];
const slice=(D,rows)=>({decisions:rows.length,uniform:brief(evaluate(D,rows,uniform)),kindPrior:brief(evaluate(D,rows,model(prior))),full:brief(evaluate(D,rows,model(full))),...(mlp?{mlp:brief(evaluate(D,rows,mlp.source))}:{})});
const report={revision:RESPONSE_FEATURE_REVISION,l2,iterations:fullFit.iterations,
 train:{formats:train.formats,files:train.files.length,decisions:train.full.length,partialDecisions:train.part.length,games:train.games},test:{formats:test.formats,files:test.files.length,decisions:test.full.length,partialDecisions:test.part.length,games:test.games},
 weights:Object.fromEntries(RESPONSE_FEATURES.map((k,i)=>[k,+full[i].toFixed(4)])),
 kindPriorWeights:Object.fromEntries(RESPONSE_FEATURES.filter(k=>k.startsWith('kind.')).map(k=>[k,+prior[RESPONSE_FEATURES.indexOf(k)].toFixed(4)])),
 models:{
  uniform:{train:evaluate(train,train.full,uniform),test:evaluate(test,test.full,uniform)},
  kindPrior:{train:evaluate(train,train.full,model(prior)),test:evaluate(test,test.full,model(prior))},
  full:{train:evaluate(train,train.full,model(full)),test:evaluate(test,test.full,model(full))},
  partialLabels:{trainRows:train.part.length,testRows:test.part.length,usedInFit:!!args.partial,allObservedTestLoss:{uniform:observedLoss(test,uniform),kindPrior:observedLoss(test,model(prior)),full:observedLoss(test,model(full)),...(mlp?{mlp:observedLoss(test,mlp.source)}:{}),...(test.all.every(i=>test.hasRules[i])?{rulesFloored:observedLoss(test,rulesFloored),rulesMixed:observedLoss(test,rulesMixed(epsilon??.1))}:{})},testLoss:{uniform:partialLoss(test,test.part,uniform),kindPrior:partialLoss(test,test.part,model(prior)),full:partialLoss(test,test.part,model(full)),...(mlp?{mlp:partialLoss(test,test.part,mlp.source)}:{}),...(test.part.some(i=>test.hasRules[i])?{rulesFloored:partialLoss(test,test.part.filter(i=>test.hasRules[i]),rulesFloored),rulesMixed:partialLoss(test,test.part.filter(i=>test.hasRules[i]),rulesMixed(epsilon??.1))}:{})}},
  ...(mlp?{mlp:{hidden:mlp.P.H,epochs:mlp.log,train:evaluate(train,train.full,mlp.source),test:evaluate(test,test.full,mlp.source)}}:{}),
  ...(rulesTest.length?{rulesFloored:{test:evaluate(test,rulesTest,rulesFloored),missRate:rulesTest.filter(i=>!(test.rules[test.dStart[i]+test.y[i]]>0)).length/rulesTest.length},
   rulesMixed:{epsilon,test:evaluate(test,rulesTest,rulesMixed(epsilon??.1))},fullOnRulesSubset:{test:evaluate(test,rulesTest,model(full))}}:{}),
 },
 trainByFormat:train.formats.map((f,s)=>({format:f,...slice(train,where(train,train.full,i=>train.src[i]===s))})),
 testByRating:bands.map(([lo,hi])=>({band:lo+'-'+hi,...slice(test,where(test,test.full,i=>test.rating[i]>=lo&&test.rating[i]<=hi))})),
 testByTurn:turns.map(([lo,hi])=>({turns:lo===hi?String(lo):hi===255?lo+'+':lo+'-'+hi,...slice(test,where(test,test.full,i=>test.turn[i]>=lo&&test.turn[i]<=hi))})),
 testByNovelty:test.species.size?[['species seen in training, all moves seen',i=>!test.newSpecies[i]&&!test.newMove[i]],['species new to the model',i=>test.newSpecies[i]],['species seen, a move option new',i=>!test.newSpecies[i]&&test.newMove[i]]].map(([group,f])=>({group,...slice(test,where(test,test.full,f))})):[],
 newInTest:{species:[...test.species].filter(x=>!train.species.has(x)),moves:[...test.moves].filter(x=>!train.moves.has(x)).map(k=>k.slice(5))},
 learningCurve:curve,ablation,ladderTiers:tiers.map(t=>({...t,weights:undefined})),seconds:0};
report.seconds=seconds();
if(args.out){mkdirSync(dirname(args.out),{recursive:true});writeFileSync(args.out,JSON.stringify({revision:RESPONSE_FEATURE_REVISION,features:RESPONSE_FEATURES,weights:Array.from(full,v=>+v.toFixed(5)),l2,trainedOn:train.formats,trainGames:train.games,trainDecisions:train.full.length,trainPartialDecisions:train.part.length,partialLabels:!!args.partial,testedOn:test.formats,test:brief(report.models.full.test)},null,1)+'\n');}
if(args.out&&mlp)writeFileSync(args.out.replace(/\.json$/,'')+'-mlp.json',JSON.stringify({revision:RESPONSE_FEATURE_REVISION,features:RESPONSE_FEATURES,hidden:mlp.P.H,linear:Array.from(mlp.P.v,v=>+v.toFixed(5)),W:Array.from(mlp.P.W,v=>+v.toFixed(5)),b:Array.from(mlp.P.b,v=>+v.toFixed(5)),a:Array.from(mlp.P.a,v=>+v.toFixed(5)),trainedOn:train.formats,test:brief(report.models.mlp.test)})+'\n');
if(args.report){mkdirSync(dirname(args.report),{recursive:true});writeFileSync(args.report,JSON.stringify(report,null,1)+'\n');}
console.log(JSON.stringify({train:report.train,test:report.test,uniform:brief(report.models.uniform.test),kindPrior:brief(report.models.kindPrior.test),full:brief(report.models.full.test),
 ...(report.models.rulesFloored?{rulesFloored:{...brief(report.models.rulesFloored.test),missRate:+report.models.rulesFloored.missRate.toFixed(4)},rulesMixed:{epsilon,...brief(report.models.rulesMixed.test)},fullOnRulesSubset:brief(report.models.fullOnRulesSubset.test)}:{}),
 partialLabels:report.models.partialLabels,fullTrain:brief(report.models.full.train),...(mlp?{mlp:brief(report.models.mlp.test),mlpTrain:brief(report.models.mlp.train)}:{}),learningCurve:curve,seconds:report.seconds},null,1));
