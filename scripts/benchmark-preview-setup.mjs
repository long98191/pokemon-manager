import {readFileSync,writeFileSync} from 'node:fs';
import {championsDex} from '../src/teams/champions-engine.mjs';
import * as current from '../src/ai/own-team-preview.mjs';
import * as legacy from '../src/ai/own-team-preview-v6.mjs';
const argv=process.argv.slice(2);
if(argv.length&&(argv.length!==2||argv[0]!=='--out'||!argv[1]||argv[1].startsWith('--')))throw Error('Usage: --out filename.json');
const teams=JSON.parse(readFileSync(new URL('../test/fixtures/own-preview-teams.json',import.meta.url),'utf8'));
const clone=x=>JSON.parse(JSON.stringify(x));
const char=teams[1].sets,perish=teams[5].sets;
const cases=[
 {name:'Dragon Dance + Fake Out',sets:[char[0],char[4],char[3],char[5]],setup:'dragondance',helper:'fakeout'},
 {name:'Dragon Dance + redirection',sets:[char[0],char[3],char[4],char[5]],setup:'dragondance',helper:'ragepowder'},
 {name:'Clangorous Soul + redirection',sets:[perish[5],perish[2],perish[0],perish[3]],setup:'clangoroussoul',helper:'ragepowder'},
 {name:'Clangorous Soul + Fake Out',sets:[perish[5],perish[0],perish[2],perish[3]],setup:'clangoroussoul',helper:'fakeout'},
 {name:'Swords Dance + Fake Out',sets:[{...clone(char[1]),moves:['Kowtow Cleave','Iron Head','Sucker Punch','Swords Dance']},char[4],char[3],char[5]],setup:'swordsdance',helper:'fakeout'},
 {name:'Nasty Plot + Fake Out',sets:[{...clone(char[2]),moves:['Hydro Pump','Thunderbolt','Nasty Plot','Protect']},char[4],char[3],char[5]],setup:'nastyplot',helper:'fakeout'},
 {name:'Unsuitable physical boost on special attacker (negative control)',sets:[{...clone(char[2]),moves:['Hydro Pump','Thunderbolt','Swords Dance','Protect']},char[4],char[3],char[5]],setup:'swordsdance',helper:'fakeout',synthetic:true},
 ...[['Quiver Dance',char[2]],['Calm Mind',char[2]],['Bulk Up',char[1]]].map(([move,set])=>({name:move+' + Fake Out',sets:[{...clone(set),moves:[...(move==='Bulk Up'?['Kowtow Cleave','Iron Head','Sucker Punch']:['Hydro Pump','Thunderbolt','Protect']),move]},char[4],char[3],char[5]],setup:move.toLowerCase().replaceAll(' ',''),helper:'fakeout',synthetic:true})),
 {name:'Aurora Veil + Fake Out',sets:[{...clone(char[5]),ability:'Snow Warning',moves:['Aurora Veil','Blizzard','Protect']},char[4],char[0],char[3]],setup:'auroraveil',helper:'fakeout',synthetic:true},
 {name:'Reflect + Fake Out',sets:[{...clone(char[2]),moves:['Hydro Pump','Thunderbolt','Reflect','Protect']},char[4],char[3],char[5]],setup:'reflect',helper:'fakeout',synthetic:true},
 {name:'Light Screen + Fake Out',sets:[{...clone(char[2]),moves:['Hydro Pump','Thunderbolt','Light Screen','Protect']},char[4],char[3],char[5]],setup:'lightscreen',helper:'fakeout',synthetic:true},
 {name:'Dragon Dance without assistance',sets:[char[0],char[4],char[3],char[5]],setup:'dragondance',helper:'closecombat'}
];
const profiles=[{name:'neutral',opts:{}},...['setup','aggression'].flatMap(axis=>[1,5,15,20].map(value=>({name:axis+'-'+value,opts:{[axis]:value}}))),{name:'hyper-offense',opts:{aggression:20,setup:1}},{name:'setup-sweeper',opts:{aggression:18,setup:20}}];
const attack=a=>['attack','speeddrop'].includes(a.kind)&&!['thunderwave','stringshot'].includes(a.move);
function compare(api,c,opts){
 const [a,b,d,e]=api.describeTeam(c.sets,championsDex),pair=[a,b],reserves=[d,e],weights=api.previewPersonality(opts).weights;
 const plans=api.openingPlans(a,b,weights.lead,{all:true});
 // Fixed four Pokemon: synergy is identical for every opening, so omit it
 // from both scores. The gap is exactly the complete utility difference.
 const scored=plans.map(p=>{const r=api.evaluateReserves(pair,reserves,p,weights.reserve);return {actions:p.actions,immediateOffense:p.immediateOffense??p.components.offense,setupOffenseCredit:p.setupOffenseCredit||0,lead:p.lead,leadComponents:p.components,reserve:r.score,reserveComponents:r.components,utilityWithoutConstantSynergy:.4*p.lead+.3*r.score,payoff:p.payoff,states:p.states};}).sort((a,b)=>b.utilityWithoutConstantSynergy-a.utilityWithoutConstantSynergy);
 if(!scored.length||scored.some(p=>!Number.isFinite(p.utilityWithoutConstantSynergy)))throw Error('Invalid setup scores: '+c.name);
 const protectedSetup=scored.find(p=>p.actions[0].move===c.setup&&p.actions[1].move===c.helper)||null;
 const doubleAttack=scored.find(p=>p.actions.every(attack))||null;
 if(api===current&&(!protectedSetup||!doubleAttack))throw Error('Missing current comparison: '+c.name);
 const diagnostics=api===current?api.openingDiagnostics(scored.map(p=>({plan:{actions:p.actions,components:p.leadComponents,setupOffenseCredit:p.setupOffenseCredit,immediateOffense:p.immediateOffense,payoff:p.payoff,states:p.states},finalScore:p.utilityWithoutConstantSynergy}))):null;
 return {diagnostics,protectedSetup,doubleAttack,gap:protectedSetup&&doubleAttack?protectedSetup.utilityWithoutConstantSynergy-doubleAttack.utilityWithoutConstantSynergy:null,best:scored[0],candidateCount:scored.length,allPlans:scored.map(({states,...p})=>p)};
}
const results=cases.map(c=>({name:c.name,sets:c.sets,synthetic:!!c.synthetic,profiles:profiles.map(p=>({name:p.name,settings:p.opts,current:compare(current,c,p.opts),legacy:compare(legacy,c,p.opts)}))}));
writeFileSync(argv[1]||'alpha6416-setup.json',JSON.stringify({version:'0.2.0-beta.2-alpha.6.4.1.6',benchmark:'controlled-setup',revision:current.PREVIEW_REVISION,capacityModel:current.PRODUCTIVE_CAPACITY,notes:'Fixed four Pokemon, constant synergy omitted. Legacy is frozen 6.4.1.5; null means unsupported or unavailable in its enumerated plans, not zero utility. Negative control intentionally synthetic; fixtures are evaluator tests, not format-validated tournament teams. No battle simulation. Gap is signed setup minus double attack utility.',results},null,2)+'\n');
console.log('Setup benchmark saved to '+(argv[1]||'alpha6416-setup.json'));
