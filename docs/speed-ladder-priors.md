# Alpha 6.5.3.3.5: partial ladder marginal integration

Archive: Pokemon Zone Season 1 Regulation M-A, 22 of 213 entries, 220 spreads. Prior collection blocked by 403; no new source retrieval. Floette is quarantined pending form verification; Wash Rotom maps to Rotom-Wash; no transfer to female Basculegion or other distinct forms. All six investments and original percentages retained. Replica list unchanged.

For an existing species marginal q, listed partial probability L (mass m), fixed trust w=0.5, new marginal before uniform floor is (1-w*m)q+wL. Unknown mass is assigned using q, not renormalized away. Nature and build use the existing conditional distributions with a bounded ratio (new floored species marginal / old floored species marginal, clipped to [1/3,3]), then renormalize and apply the existing 10% uniform floor. This is a heuristic marginal shift, not a learned conditional ladder distribution. No pseudo counts or synthetic teams. Uncovered species and Rule/Uniform predictions remain identical. Disable with config ladderWeight:0. Weight fixed before paired evaluation; not fitted to benchmark outcomes. Shadow-only, no Battle Knowledge change.

Run npm run benchmark:speed-priors -- --out alpha65335-priors.json for grouped held-out identical-set comparisons and npm run benchmark:speed-ladder -- --verify-actions --out alpha65335-speed.json for paired speed order comparisons on the existing 400 battles. Report includes covered/uncovered comparisons. Ladder data is external aggregate and exact overlap with archived teams is unknown. Accuracy improvement is not assumed; assess both NLL and Speed order error before further tuning.

## 6.5.3.3.5.1 expansion

Ranks 25–60 added from individual cached URLs (pages 2–3); 58 profiles, 580 rows. Source page 1 explicitly lacks stat tables for Sinistcha and Archaludon; do not infer or synthesize them. Pages 4–11 remain untranscribed. Explicit regional and female Basculegion mappings are separate; unqualified Maushold and Floette excluded pending form verification. Existing weight and ratio bounds unchanged. Revision competitive-speed-4 records the data expansion. No new conditional samples or chooser changes.


### Page 4 expansion
Ranks 61–80 added, for 78 profiles and 780 listed spreads. Ranks 6 and 9 remain explicitly unavailable; ranks 81–213 are not yet transcribed. The existing build-model correction consumes the expanded archive without retuning.

## Alpha 6.5.3.3.5.2 — complete ladder archive

The new canonical input is ladder-season1-spreads.json (213 ranked entries, 2,130 top-ten spread rows, pages 1–11). The 78-entry partial archive and v4 mapper remain frozen for paired comparison. Floette is mapped using the source species URL /champions/pokemon/floette-eternal-flower/; regional and size forms have explicit aliases. Maushold and Vivillon cosmetic family priors may be shared only after the pinned dex confirms equal stats, types and abilities; these are not extra observations. Strict completeness and simulator mapping audit before validation. All published percentages and missing mass retained; no synthetic builds. Existing ladder weight .5, ratio bounds [1/3,3], 10% floor and similarity model unchanged to isolate the database expansion. The grouped and battle benchmarks compare replica-only, old partial, and full model; external population overlap unknown. Full source re-transcription not performed; structural archive validity is not a guarantee of transcription accuracy. Shadow-only. No Battle Knowledge integration.

## Alpha 6.5.3.3.5.2.1: Sinistcha coverage correction

The single rank-6 ladder marginal is shared by Sinistcha (Unremarkable) and Sinistcha-Masterpiece, subject to the existing pinned simulator stat/type/ability equivalence guard. Registered form identities and replica build records remain separate; no duplicated source rows or synthetic samples. Frozen partial baseline, probability weights, inference and chooser are unchanged. The pinned simulator audit now asserts both forms consume the identical raw ladder marginal. The grouped benchmark measures actual held-out coverage and scores; no accuracy improvement is assumed from this mapping fix.
