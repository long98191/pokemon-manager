// Lineup blunders (Alpha.6.5.7.1): below Team Selection 12, a trainer may
// bring one of its worst lineups at team preview. "Worst" is judged by the
// full preview scorer (the TS 20 ranking against this opponent), so a blunder
// is a lineup a strong trainer would rate among the bottom `worst` of 90.
//
// The chance falls by the same step at every rating, from `max` at TS 1 to 0
// at TS `below`; TS `below` and up never blunder. The roll comes from its own
// random stream (doubles-session.mjs), so a game without a blunder picks
// exactly as before.
//
// Measured floor (benchmark only, Bo1 replica teams, 800 games each): a TS 12
// trainer forced into one of these lineups won 41.1% (95% CI +-4.5) against
// TS 12.
export const PREVIEW_BLUNDERS=Object.freeze({max:1,below:12,worst:15});

export function blunderChance(rating){
 const x=Number.isFinite(rating)?Math.max(1,Math.min(20,Math.round(rating))):10;
 if(x>=PREVIEW_BLUNDERS.below)return 0;
 return Math.round(PREVIEW_BLUNDERS.max*(PREVIEW_BLUNDERS.below-x)/(PREVIEW_BLUNDERS.below-1)*1e4)/1e4;
}

// The profile a blunder is judged with: the trainer's own, at TS 20.
export const expertProfile=profile=>({...profile,battling:{...profile?.battling,teamSelection:20}});

// rows: legal lineups ranked best first. Uniform over the last `worst`.
export function pickBlunder(rows,r,worst=PREVIEW_BLUNDERS.worst){
 if(!rows.length)throw Error('No lineup to blunder into');
 const bottom=rows.slice(-Math.min(worst,rows.length));
 return bottom[Math.min(bottom.length-1,Math.floor(r()*bottom.length))];
}
