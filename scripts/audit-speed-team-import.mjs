import {replicaTeams} from './speed-prior-data.mjs';
import {prepareSpeedBenchmarkTeam} from './speed-benchmark-import.mjs';
const ids=['52914a9bd3142c97','f59ce04a2db987be','509b9d1d61166064'];
for(const suffix of ids){
 const t=replicaTeams.find(t=>t.title==='Pokepaste '+suffix);
 if(!t)throw Error('Missing archive '+suffix);
 try{prepareSpeedBenchmarkTeam(t);console.log(JSON.stringify({title:t.title,status:'unchanged'}));}
 catch(e){console.log(JSON.stringify({title:t.title,status:'excluded',reason:e.message,changes:e.changes??[]}));}
}
