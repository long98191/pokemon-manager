import {readFileSync} from 'node:fs';
import {championsDex as dex,championsValidator,ChampionsTeams} from '../src/teams/champions-engine.mjs';
import {auditReplicaTeams,buildPriorDatabase} from '../src/ai/doubles-speed-priors.mjs';
export const sourceURL=new URL('../data/competitive/reg-ma/replica-teams.json',import.meta.url);
export const replicaTeams=JSON.parse(readFileSync(sourceURL,'utf8'));
export const audit=auditReplicaTeams({dex,teams:replicaTeams,validateTeam:sets=>championsValidator.validateTeam(ChampionsTeams.import(ChampionsTeams.export(sets).replace(/^Stat Points:/gm,'EVs:')))});
if(!audit.accepted.length)throw Error('No legal replica teams; inspect source and pinned format');
export const legalSpecies=dex.species.all().filter(s=>s.exists&&Number.isFinite(s.baseStats?.spe)&&!championsValidator.checkSpecies({species:s.name,ability:s.abilities?.[0],item:'',moves:[]},s,s,{}));
export const databaseFor=(teams,config)=>buildPriorDatabase({dex,teams,legalSpecies,config});
