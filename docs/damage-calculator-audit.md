# Alpha 6.5.4.1 — Damage calculator audit (shadow)
 
Production policy is unchanged; the estimator export is for offline diagnostics. Runtime version stays 6.5.3.4.4, consistent with earlier shadow cycles. No attribute thresholds, scores, prediction budgets, preview or switching changes.
 
## Run
```sh
npm install
npm run test:damage-audit
npm run benchmark:damage-audit -- --samples 4 --out alpha6541-smoke.json
npm run benchmark:damage-audit -- --samples 64 --out alpha6541-damage.json
npm run benchmark:damage-audit -- --samples 64 --filter multi-hit --out alpha6541-multihit.json
```
 
Each seed runs a fresh pinned Reg M-A battle with scripted leads and non-interfering partners (except Helping Hand). Fixtures intentionally exercise mechanics without requiring legal competitive movesets. Exact target HP before/after is read offline. The exact production estimator is called with known investment (full sheet) and public information (open sheet), plus a repeat to verify caching. No actual hidden investment is exposed to an open-sheet estimate. Conditional hit roll comparison excludes misses, critical hits and non-isolated HP changes; engine errors are retained and cause a nonzero CLI exit after writing the report.
 
Read **full** first: if engine outcomes repeatedly fall outside the calculator's conditional range or discrete rolls, investigate formula/context or representation. **Open** adds uncertainty from the current inferred build. The observed mean-error metric includes natural random rolls, so it is not pure estimator bias. KO Brier is conditional on hit and only a sampled measure. Survival and Helping Hand fixtures intentionally record observed outcomes but do not compare raw estimator rolls to sequence-modified damage.
 
## Deferred coverage
This initial audit samples realized damage, not an exhaustive randomizer oracle. Accuracy calibration, one-target spread, Mega and switch-in dynamic context, terrain, recoil, multi-hit distributions, full sequential expected-state calibration and frozen action regret need deeper follow-up. Existing `benchmark:attributes` and `benchmark:speed-actions` remain available for baseline action selection; they are not engine damage truth. No formula correction should be accepted without a reproducing fixture and paired action regression. Treat failed/unsupported fixtures and unavailable rolls as coverage gaps, not as matches.

## 6.5.4.1.1 correction
The default attributes policy now uses the corrected estimator; historical policies retain the old estimator. Select `attributes-damage-legacy` for the same 6.5.3.4.4 speed, beam and execution policy with the original damage estimator. Frozen callers may pass `benchmarkLegacyDamage:true` to chooseDoubles. Raw fixture reports include both versions on identical seeds. For paired live action comparisons run `npm run benchmark:speed-actions -- --teams-per-side 1 --seeds 1 --test-policy attributes --control-policy attributes-damage-legacy --test-bk 20 --control-bk 20 --out alpha65411-actions.json`. New cases exercise uncertain KO thresholds, Choice Specs, Muscle Band, Wise Glasses, variable hit count and Triple Axel. Sequence records compare expected final HP/alive to actual sampled final HP/alive for Sash, Sturdy, Helping Hand and Sitrus; these are not exact distribution tests. Open-sheet normalized error uses actual HP only to express percentages, and the inferred HP denominator is separately reported. Do not interpret this as absolute hidden-build damage truth.
 
Choice Band/Specs compatibility is restricted to ordinary stat-source moves; interactions with compound stat modifiers remain unaudited. Multi-hit inter-hit item/survival/contact changes, accuracy stages, dynamically changing forms and switch-ins, single-target spread engine fixtures, terrain and frozen action regression remain follow-up coverage. The weighted distribution models independent random damage and hit counts; special multiaccuracy interactions require additional tests.
