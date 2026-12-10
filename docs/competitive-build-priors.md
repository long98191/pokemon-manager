# Alpha 6.5.4.2.1 — Joint Competitive Build Priors (shadow)
 
The canonical ladder and replica archive are unchanged. Reuse the existing pinned legality audit, verified form mappings, public build keys, duplicate weighting and grouped exclusion logic. The new module is not imported by any live decision code. Production version remains 6.5.4.1.1.
 
Each distribution is a finite list of explicit six-stat vectors plus implicit uniform mass over **all legal SP vectors**, including unspent points. A dynamic program counts these vectors and provides exact per-stat marginals, joint probability and sampling without enumerating the legal space. The uniform floor is not six independent distributions. Replica duplicates receive inverse frequency weights based on the existing full-build key. Species-only rule templates are deliberately simple; nature/item/ability/moves/team conditioning is next cycle. Known nature is used for stat projection only. Archived replica associations are retained for later conditioning, not synthesized from ladder rows.
 
Published percentages retain their original mass (only rounding above 100% is normalized). Blend the replica-smoothed distribution Q with listed mass L using (1-w*M)Q+w*L, w=.5, species smoothing strength 8 and rule background floor .1. The floor is a component of the rule prior, not a guaranteed final .1 mass after blending. Cosmetic equivalent forms share the same mapped archive entry; mapped rank counts remain distinct from mapped form counts. Unknown parent identity does not silently inherit a form. Full sheet is a separate exact point distribution. No stat averages are used as a joint hypothesis.
 
## Validation
```sh
npm run test:build-priors
npm run benchmark:build-priors -- --max-folds 1 --out alpha65421-smoke.json
npm run benchmark:build-priors -- --out alpha65421-priors.json
```
 
Benchmark uses the same grouped folds and held-out exact public build exclusions as speed prior validation. It reports per-stat SP/actual-stat MAE, marginal NLL/Brier, equal-tailed 90% interval coverage/width, exact joint NLL, explicit support, background probability, source coverage and speed marginal total variation vs the existing frozen species Speed prior. The old role point estimate is evaluated without mirror hypotheses to avoid leaking held-out sets. For complete runs expect all accepted replica sets; smoke covers one fold. Structural failure causes nonzero exit after report write. Accuracy improvement is not a structural gate. External ladder population overlap is unknown. No new damage evaluation, action benchmarking, compression, public conditioning or Battle Knowledge/Damage Calculation changes in this cycle.
