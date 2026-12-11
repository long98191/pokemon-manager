// Adapted from ChampTeams.gg, MIT; see LICENSE and UPSTREAM.md.
// `mega` evaluator — a small nudge to actually Mega Evolve. The static damage
// model scores the move with the PRE-mega stats (so mega vs non-mega tie), and
// in Champions you get one mega per battle that's almost always a free upgrade.
// Lookahead difficulties already see the boosted form via simulation; this makes
// the non-lookahead tiers commit too. Kept modest so it only breaks the tie.


export const megaEvaluator = {
  name: 'mega',
  evaluate(_ctx, action, self) {
    if (!action.mega) return { score: 0, reason: '' };
    // Prefer megaing on a turn we're attacking (the boosted stats pay off now).
    const move = action.moveId ? self.battle.dex.moves.get(action.moveId) : null;
    const attacking = !!move && move.category !== 'Status' && !!move.basePower;
    return { score: attacking ? 14 : 8, reason: 'Mega Evolve' };
  },
};
