import {writeFileSync,renameSync} from 'node:fs';
import {audit,databaseFor,replicaTeams,originalReplicaTeams,pokepasteTeams} from './speed-prior-data.mjs';
const db=databaseFor(audit.accepted),out=new URL('../data/competitive/reg-ma/speed-prior-profiles.json',import.meta.url);
const report={...db,source:{url:'https://victoryroad.pro/champions-replica-m-a/',replicaTeams:originalReplicaTeams.length,pokepasteTeams:pokepasteTeams.length,rawTeams:replicaTeams.length,acceptedTeams:audit.accepted.length,rejected:audit.rejected}};
writeFileSync(new URL(out.href+'.tmp'),JSON.stringify(report,null,2)+'\n');renameSync(new URL(out.href+'.tmp'),out);
console.log(JSON.stringify({revision:db.revision,rawTeams:replicaTeams.length,acceptedTeams:audit.accepted.length,sets:db.setCount,effectiveCount:db.effectiveCount,profiles:Object.keys(db.profiles).length,aliases:Object.keys(db.aliases).length,rejected:audit.rejected},null,2));
