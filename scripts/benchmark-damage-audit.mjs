import {writeFileSync,renameSync} from 'node:fs';
import {auditDamage} from './damage-audit-fixtures.mjs';
const o={samples:16,seed:2027,filter:'',out:'reports/alpha65411-damage.json'};
for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i].slice(2),v=process.argv[i+1];if(!process.argv[i].startsWith('--')||!Object.hasOwn(o,k)||v==null)throw Error('Invalid option '+process.argv[i]);o[k]=typeof o[k]==='number'?Number(v):v;}
if(!Number.isInteger(o.samples)||o.samples<1||o.samples>512||!Number.isInteger(o.seed)||o.seed<0||o.seed>4294967295||!o.out)throw Error('Invalid arguments');
const {out,...config}=o,r=await auditDamage(config);
writeFileSync(out+'.tmp',JSON.stringify(r,null,2)+'\n');renameSync(out+'.tmp',out);
console.log(JSON.stringify({out,planned:r.planned,completed:r.completed,complete:r.complete,summary:r.summary,fixtures:r.fixtures,errors:r.errors},null,2));
if(!r.complete)process.exitCode=1;
