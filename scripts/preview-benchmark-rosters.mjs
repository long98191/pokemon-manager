// The complete shared fixture remains available for battle-AI testing.
// Perish is temporarily excluded from full-roster team-preview experiments.
export const PREVIEW_EXCLUDED_ROSTERS=Object.freeze(['UB_Slow Perish']);
export function previewBenchmarkTeams(teams){
 if(!Array.isArray(teams)||teams.length!==6||new Set(teams.map(t=>t.title)).size!==6||PREVIEW_EXCLUDED_ROSTERS.some(n=>!teams.some(t=>t.title===n)))throw Error('Expected the six unique shared fixtures including reserved battle-AI rosters');
 return teams.filter(t=>!PREVIEW_EXCLUDED_ROSTERS.includes(t.title));
}
