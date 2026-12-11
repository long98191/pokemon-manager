// Baseline and oracle for Damage Calculation speed and accuracy benchmarks.
//
// The baseline is the policy the frozen-state replays run (with or without an
// estimator factory) and the policy that plays the capture games. It defaults
// to DAMAGE_BENCHMARK_BASELINE (the point-build AI) so reports stay comparable
// across cycles; --baseline overrides it.
//
// The oracle replays the same frozen state with the same seed, but with the
// opponent's full team sheet (true SP spreads). It is untimed and never gates a
// report: agreement with it says how often a mode already picks what perfect
// build knowledge would pick.
import {chooseDoubles} from '../src/ai/doubles-agent.mjs';
import {oracleView} from '../src/ai/doubles-knowledge.mjs';
import {DAMAGE_BENCHMARK_BASELINE,DAMAGE_BENCHMARK_ORACLE,acceptsBenchmarkEstimator,doublesPolicy} from '../src/ai/doubles-policies.mjs';

export function damageBenchmarkBaseline(name=DAMAGE_BENCHMARK_BASELINE){
 if(!acceptsBenchmarkEstimator(doublesPolicy(name)))throw Error('Damage benchmark baseline must accept estimator factories: '+name);
 return name;
}

// Capture games seat team k as player 'R'+k; the opponent is the block's other team.
export const opponentTeam=(block,playerId)=>playerId==='R'+block.a?block.b:block.a;

export function createOracleReplay({teams,dex,profile,tuning,rng,enabled=true}){
 const errors=[];
 return {
  policy:DAMAGE_BENCHMARK_ORACLE,
  action({input,block,session,seed,where}){
   if(!enabled)return null;
   try{
    const view=oracleView(input.view,teams[opponentTeam(block,input.playerId)].sets,dex);
    return chooseDoubles({...input,view,policy:DAMAGE_BENCHMARK_ORACLE,profile,tuning,r:rng(seed),diagnostics:false,priorModel:session.speed,evidenceCache:session.evidence}).actionId;
   }catch(e){errors.push({...where,error:String(e.stack||e)});return null;}
  },
  summary(rows,modes){
   const xs=rows.filter(r=>r.oracleAction);
   return {policy:DAMAGE_BENCHMARK_ORACLE,enabled,states:xs.length,errors,agreement:Object.fromEntries(modes.map(m=>[m,xs.length?xs.filter(r=>r.models[m]?.actionId===r.oracleAction).length/xs.length:null]))};
  }
 };
}
