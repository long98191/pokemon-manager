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

## 6.5.4.2.2 — Public conditioning and neighbourhood smoothing
The new shadow module leaves joint-v1 intact. A finite single-transfer kernel moves 1–4 points between stats (or unused SP), decreases weights with distance, prefers unchanged budget, and redistributes 35% of each explicit seed's mass. This is a bounded subset, not an exhaustive multi-transfer ball. At least 2% global legal background is retained before reconciliation. Width 2/4/8 and smoothing mass are CLI parameters. Known public features softly tilt seed probabilities; smoothed similarity-weighted replica evidence supplies an additional bounded mixture. Raw ladder percentages remain species marginals, not conditional observations. Similar-role transfer is restricted to sparse/masked cases, capped at 35% mixture, 24 candidate rows, excludes registered species family and equivalent shared ladder rank. These weights are provisional. The model caches public contexts and finite kernels. No hidden stat access.
 
The experimental reconciliation applies P_speed(s)/P_joint(s) to all vectors, including implicit uniform background via exact conditional combinatorial counts. It matches the dedicated public-build-conditioned speed marginal without making any illegal investment or independently sampling six stats.
 
```sh
npm run test:build-conditioning
npm run benchmark:build-conditioning -- --max-folds 1 --out alpha65422-smoke.json
npm run benchmark:build-conditioning -- --out alpha65422-priors.json
npm run benchmark:build-conditioning -- --width 2 --out alpha65422-width2.json
npm run benchmark:build-conditioning -- --width 8 --out alpha65422-width8.json
```
 
Compare joint-v1, smoothed, nature, build, context, speed-reconciled. Report explicit support, actual archive/replica support, generated-or-rule-only support, joint/marginal NLL, MAE/median MAE, interval coverage, latency and reconciliation TV. The masked-species test removes target species information at inference, excludes related transfer donors, does not use dedicated speed reconciliation, and evaluates up to 3 observations per species per fold by default. It is not a fresh globally retrained leave-species-out database. Existing benchmark:build-priors stays frozen. No live damage projection or compression, no action selection, attributes or runtime version changes.

## 6.5.4.2.3 — Build-weighted damage reference
The shadow reference projects SP axes by move dependency, sums explicit probability and exact implicit background using legal-vector counts conditional on Speed, and uses the production 6.5.4.1.1 estimator with synthetic full-sheet hypotheses. All omitted coordinates in a projected representative are zero; its legality is preserved. No opponent truth enters inferred evaluation. The frozen full-health board restricts support to an explicit move whitelist and excludes several dynamic abilities. Projection equivalence is checked per completed benchmark case with an isolated truth point prior versus the full-sheet calculator; broader move-dependency equivalence remains provisional. More than three uncertain axes or 120,000 paired classes are rejected, not truncated. The reference includes nominal misses as zero damage, uses each hypothesis's own HP denominator, retains defender build across combined attacks, and assumes independent builds across distinct opponents. Combined attacks do not simulate inter-hit triggers, speed, survival, recoil, or status changes. KO thresholds are raw damage cutoffs on frozen rolls, not live low-HP states. Both hidden and masked cases are limited for runtime. No production code imports this module.

```sh
npm run test:build-damage
npm run benchmark:build-damage -- --max-folds 1 --teams-per-fold 1 --both-hidden-per-fold 0 --out alpha65423-smoke.json
npm run benchmark:build-damage -- --out alpha65423-damage.json
npm run benchmark:build-damage -- --teams-per-fold 8 --eye-limit 60 --out alpha65423-expanded.json
```

The benchmark uses grouped held-out replica splits, evenly spaced teams per fold, a known own roster from another held-out team, and public move selection. Oracle investments are used only for scoring. The oracle is the same corrected calculator, not independent engine truth; run benchmark:damage-audit separately. Report mean damage MAE, W1, expected/excess CRPS, KO MAE and expected/excess Brier, uncertain KO errors, false near-certain (>=95%) and false-safe (<=5%) predictions, projection size and calculator/cache costs. Oracle-derived raw damage thresholds supplement fixed cutoffs and never feed inference. Shared cache timings depend on model order and are not live latency. Masked tests alias speed-reconciled to context. Unsupported or unavailable matchups are logged as skips; calculator failures produce error records and nonzero exit. Case selection is sampled, not all 5,688 builds. No production integration or approximate compression until later cycles.

## 6.5.4.2.4.1–3 — Shadow damage optimization
Eligible fixed-board damage calls reuse integer absolute rolls across defender HP SP; full-health, ordinary fixed-power whitelist and conservative item/ability exclusions only. Unverified conditions retain the exact path. Every benchmark lossless result must equal exact distribution and KO probabilities. Weighted recursive partitioning selects legal representatives and retains cluster probability, including background. Adaptive begins with four representatives, compares at least one finer budget and refines to 32 near public KO cutoffs or if mean/KO convergence fails. It is heuristic, not a certified error bound. Same defender representative retained across combined attacks. The exact reference defaults are unchanged.
 
```sh
npm run test:build-damage-optimization
npm run benchmark:build-damage-optimization -- --max-folds 1 --teams-per-fold 1 --both-hidden-per-fold 0 --special-outgoing-per-fold 0 --out alpha654243-smoke.json
npm run benchmark:build-damage-optimization -- --out alpha654243-performance.json
```
 
Compare same cases, both context and speed-reconciled. Cold stage caches independently reset; warm repeats reuse only their own stage. Stage order rotates, CPU and wall time measured, prior construction excluded. Accuracy relative to exact and oracle separated; fractions multiply by 100 for pp. Full-health raw damage thresholds only. Develop-push CI runs an independent smoke and full paired performance job, retaining the JSON reports as artifacts. No live integration or final budget selection until calibration.

## 6.5.4.2.4.4 — Calibration and complete-turn timing
Benchmark-only injection into chooseDoubles, default unchanged. The adapter evaluates actual public HP state, uses corrected hit-conditional rolls/nominal accuracy, reuses legal projections across decisions, and compares fixed 8, fixed 16 and calibrated 8 with one optional refinement to 16 or 32 (both-hidden capped at 16). Unsupported dynamic dependencies, transformed/unknown identities and multi-hit moves retain baseline. This is a marginal timing proxy: it does not preserve one opponent build across sequential events or condition on action-order evidence. No production integration, no attribute behavior changes. The old adaptive and exact reference are frozen.
 
```sh
npm run test:build-damage-calibration
npm run benchmark:build-damage-turns -- --teams-per-side 1 --max-states 8 --out alpha654244-smoke.json
npm run benchmark:build-damage-turns -- --out alpha654244-turns.json
```
 
Default: 3 teams per side, 9 cross blocks, 18 baseline-driven capture games, all non-forced move requests, both perspectives. Each state replay uses identical seed/profile (BK and DC 20), no diagnostics; match-side prior/projection caches persist, raw calculator resets per decision. Warm repeat checks deterministic decisions. Separate initial/session/prior time, complete decision time, CPU, p50/p95/max, under-100ms fraction, action agreement, calculator and mixture coverage, partial HP and first/later decisions. Action agreement is not strength. An untimed partial-HP audit compares fixed8/fixed16/calibrated to exact marginal mixtures on up to four single-hidden requests per selected state (24 states by default). No oracle-based action accuracy or win rate claimed. Full turn CI artifact on develop.

## 6.5.4.2.4.5.1 — Evaluator compatibility
Inferred opponent stats are stored separately from disclosed stats. The Alpha62 board and reserve enrichment, predicted switches and Mega hypotheses preserve provenance; the shared sequence HP helper keeps legacy berry/survival/recoil/drain denominators. Hidden raw stats are rejected, not relabeled. The shadow marginal adapter accepts inferred-only fields and removes them before inserting a synthetic SP hypothesis. Phase counts (preliminary, prediction, setup, sequential) include requests, hidden requests, eligible/covered, cache hits, calculator calls, and distinct fallback reasons. Replay fails on undisclosed stats, mixture errors, coverage gaps or no eligible sequential requests. This is not a common-build sequential simulation or a production integration. HP factoring and cache signatures are deliberately unchanged for the next subcycle.

```sh
npm run test:build-damage-calibration
npm run benchmark:build-damage-turns -- --teams-per-side 1 --max-states 8 --accuracy-states 0 --out alpha6542451-smoke.json
npm run benchmark:build-damage-turns -- --teams-per-side 3 --seeds 2 --repeats 3 --out alpha6542451-turns36.json
```

## 6.5.4.2.4.5.2 — Damage calculator pipeline
Shadow pipeline only: compact keys derived from resolved calculator inputs and exact target KO threshold; mixture keys retain actual attacker/defender HP and public prior identity. Eligible fixed-power defender HP factoring canonicalizes defender HP to full and SP HP to zero; attacker HP stays unchanged, threshold/survival abilities and items excluded. Ordinary variable-hit Bullet Seed/Rock Blast/Icicle Spear reuse a single hit distribution and incremental convolution; other mechanics use old path. Choice compatibility skips manual stat patch under Embargo/Magic Room; this does not implement full item suppression across all calculator mechanics. Fixed8-reference preserves previous pipeline; fixed8/fixed16/calibrated use new pipeline. Compare calls, actual Smogon invocations, mean serialized key length, partial factoring, CPU and action agreement. Production defaults remain unchanged pending regression.

```sh
npm run test:build-damage-calibration
npm run test:build-damage
npm run test:damage-audit
npm run benchmark:build-damage-turns -- --teams-per-side 1 --max-states 8 --accuracy-states 0 --out alpha6542452-smoke.json
npm run benchmark:build-damage-turns -- --teams-per-side 3 --seeds 2 --repeats 3 --out alpha6542452-turns36.json
```

## 6.5.4.2.4.5.3 — Build prior optimization
Memoized lazy conditioning layers, separate context/reconciliation caches, 256-entry LRU caches, role buckets and lazy explicit probability indices. A shared conditioning model per experimental policy reuses public-build results across match sides. Mirror keys are indexed by exact and wildcard nature, with mutable roster validation. Background projection precomputes 67 total-SP probabilities when Speed is absent; explicit and conditional mass are unchanged. Paired fixed8-prior-reference uses eager per-match conditioning, whereas fixed8 shares lazy conditioning across games. The projection and mirror optimizations are common to all modes and separately regression-tested. No live competitive damage integration. Team-preview scheduling and further compact mechanical signature reuse are deferred; first-use cost remains reported, not hidden.

```sh
npm run test:build-conditioning
npm run test:build-damage
npm run benchmark:build-damage-turns -- --teams-per-side 1 --max-states 8 --accuracy-states 0 --out alpha6542453-smoke.json
npm run benchmark:build-damage-turns -- --teams-per-side 3 --seeds 2 --repeats 3 --out alpha6542453-turns36.json
```

## 6.5.4.2.4.5.4 — Conditional hypothesis compression
For factor-safe one-axis defense plus HP, group exact joint projection by defense SP and pool conditional HP mass in each weighted partition. One canonical integer-roll evaluation per offensive/defensive representative pair, then normalize all HP rows arithmetically. Conditional exact uses every axis value and must match the uncompressed joint reference. Conditional4/6/8 are approximations on the non-HP axis only; conditional-adaptive starts at 8 and uses the existing actual-HP refinement rule. A cached split hierarchy retains unchanged cluster rows and canonical rolls can be reused, but a changed representative may require a new calculation. Incoming-only and unsafe/multi-axis cases retain joint compression. This is still a marginal model, not common-build sequential sampling or Speed-evidence conditioning. Benchmark compares eight modes, with isolated audit projection caches and at most two both-hidden exact audit cases. Previous reference modes remain in historical reports.

```sh
npm run test:build-damage-calibration
npm run test:build-damage
npm run benchmark:build-damage-turns -- --teams-per-side 1 --max-states 8 --accuracy-states 0 --out alpha6542454-smoke.json
npm run benchmark:build-damage-turns -- --teams-per-side 3 --seeds 2 --repeats 3 --out alpha6542454-turns36.json
```

## 6.5.4.2.4.5.5 — Sequential evaluator optimization
Benchmark opt-in only. Queue comparisons use lazy cached numeric effective speeds per event and share the board context across an unchanged ordering state. Actor replacement, alive membership, weather, Trick Room and Tailwind invalidate all speeds conservatively. A decision-local bounded public modifier cache shares contexts across scenarios, keyed by the actual modifier dependencies and observation identity. Hit outcomes accumulate scaled rolls directly and memoize validated normalized weights for estimator results; low precision scales before quantizing. A per-decision move-ID map avoids repeated Dex lookup without changing serialized event metadata. No prefix-sum approximation or hybrid compression policy introduced. Paired reference/optimized replay uses identical production, Fixed8 and Conditional4 models, with full action agreement and separate low/medium/elite rollout/score/evidence audits. Observation cost is not yet included.

```sh
npm run test:sequence-performance
npm run benchmark:sequence-performance -- --teams-per-side 1 --max-states 8 --audit-states 4 --out alpha6542455-smoke.json
npm run benchmark:sequence-performance -- --teams-per-side 3 --seeds 2 --repeats 3 --out alpha6542455-turns36.json
```

## 6.5.4.2.4.5.6 — Observation pipeline
Opt-in shadow tracker appends detached deeply frozen historical events and snapshots only current mutable state plus shallow log/event arrays. No log pruning or evidence loss. Incremental slot summaries preserve the legacy parsers, including replace resets and historical swap behavior; legacy views without valid summaries still scan logs. Both sides' reference and optimized trackers ingest identical public protocol streams, compare raw snapshots and summaries at every request, and report paired ingest/snapshot costs by turn. Chooser replay uses the same optimized sequential path in both modes and measures historical rescans plus action/score/evidence equivalence. Complete-turn replay latency includes ingestion since prior request, snapshot, sheet attachment, legal-action generation, prior conditioning and decision; excludes simulator, request parsing, audit and UI. Reference production tracker drives capture; no production defaults changed. No immutable ledger sharing across the benchmark's explicit structuredClone capture boundary.

```sh
npm run test:observation-performance
npm run benchmark:observation-performance -- --teams-per-side 1 --max-states 8 --audit-states 4 --out alpha6542456-smoke.json
npm run benchmark:observation-performance -- --teams-per-side 3 --seeds 2 --repeats 3 --out alpha6542456-turns36.json
```

## 6.5.4.2.4.5.7 — Final performance and regression benchmark
Cumulative Fixed8-reference reconstructs pre-pipeline optimization using eager priors, original background projection, legacy keys/full-HP factoring, reference sequence and observation. Fixed8 uses current optimized paths. Shared provenance and mirror/probability indexing remain common (not an exact historical checkout). Production-damage and Conditional4 pairs isolate sequence/observation; Conditional4 has no pre-cycle equivalent. Accuracy audits compare unique public requests against uncompressed joint marginals, with exact conditional equivalence and actual-HP plus supplemental thresholds. Replay audit quota is distributed across games, BK/DC 4/12/20. Separate integration-review gates require complete 36 games, 24 sequence and accuracy states, exercised conditional and uncertain KO cases, zero correctness regressions, paired action agreement, mean later complete-turn latency below 100ms and p95 below 150ms, mean KO error below 2pp and p95 below 5pp, exact conditional error <=1e-8. Missing coverage or latency failure does not masquerade as readiness. Process heap/RSS are sampled, not isolated model memory; no automatic production enablement. Long-battle subset >=12 turns reported when present, not guaranteed. No new compression algorithm or live integration.

```sh
npm run test:final-performance
npm run benchmark:final-performance -- --teams-per-side 1 --max-states 8 --audit-states 4 --accuracy-states 2 --out alpha6542457-smoke.json
npm run benchmark:final-performance -- --teams-per-side 3 --seeds 2 --repeats 3 --out alpha6542457-turns36.json
```

### Live competitive comparison (6.5.4.2.4.5.7)
Run `npm run benchmark:competitive-damage -- --teams-per-side 3 --seeds 2 --out alpha6542457-competitive.json` (72 games per control, 144 total), or use one team per side and one seed for an eight-game smoke run. Current is the experimental Conditional4 estimator with optimized sequence/observation, not the production default. Controls are retained attributes-speed-legacy and attributes-damage-legacy policies. Equal BK/DC 20 by default, other attributes neutral, fixed preview, open sheets, choice noise disabled, held-out teams and four-way policy/side balancing. Use `--model fixed8` for a separate sensitivity benchmark. No production defaults changed.

## 6.5.4.3.1 — Historical damage observation extraction
Revised order: damage evidence 6.5.4.3, cognition 6.5.4.4, action integration 6.5.4.5, calibration 6.5.4.6. Opt-in ledger retains protocol HP fractions, stat stages and hit markers. Public rounded HP uses conservative one-unit bounds; own exact HP observer-local. Direct single-hit cross-side records with confirmed identity and explicit spread list are structural candidates. KO raw damage is right-censored. Critical/multi-hit, substitute/survival, called moves, unsupported dependencies, uncertain identities and indirect HP changes deferred/excluded. Context retained, not mechanically certified. Live capture uses latest request; terminal events and incomplete tails may be absent. Fixture oracle checks observed HP loss, not inference. No posterior updates or production changes.

```sh
npm run test:damage-evidence
npm run benchmark:damage-evidence -- --teams-per-side 1 --seeds 1 --fixture-samples 2 --out alpha65431-smoke.json
npm run benchmark:damage-evidence -- --teams-per-side 3 --seeds 2 --out alpha65431-evidence36.json
```

## 6.5.4.3.2 — Damage likelihood
The resolver classifies ordinary fixed-power physical/special attacks from move metadata, not names in the benchmark. Alternate stat owners/axes, fixed damage and known dynamic powers have explicit rules; unknown damage hooks/overrides fail closed. New dynamic moves remain deferred in shared damage estimation until verified. HP-dependent Eruption family and Weather Ball are attempted in the shadow likelihood path, prior-failure Stomping Tantrum is classified but deferred. Historical context, public initial registration, integer HP display and exact uncompressed legal axes yield likelihood conditional on a landed noncritical hit. Uniform compatible latent pre-HP is a modeling assumption. Conservative unverified ability/item/field/volatile guards deliberately reduce coverage. No posterior or live cognition integration. Run `npm run test:damage-likelihood`, then `npm run benchmark:damage-likelihood -- --teams-per-side 1 --seeds 1 --fixture-samples 1 --per-observer 2 --out alpha65432-smoke.json`, then `npm run benchmark:damage-likelihood -- --teams-per-side 3 --seeds 2 --out alpha65432-likelihood36.json`.

Percentage HP display uses floor with minimum 1 for a surviving target (100 only at full HP). Retrospective check of the 6.5.4.3.1 report: all 125 validated full-HP observations matched floor, 55 nearest-integer, zero ceiling. Near-zero and partial-HP engine fixtures provide additional checks.

## 6.5.4.3.2.1–3 — Corrective likelihood cycle
The successful-target list is not the spread execution count. Derive execution count from historical active board and move target, require observed target membership; replay original block 2-3-1. Public preview sheet retained independently of current form. Explicitly observed Mega form must have unique registered origin/ability, matching stone and unchanged base HP. Context changes, unverified dynamic board abilities and unresolved survival effects remain deferred. HP-sensitive defender abilities use all compatible pre-HP states. Exact integer display interval lookup and conservative HP factoring reuse absolute roll distributions without compressing SP hypotheses. Corrected reference and optimized path compared for every projected likelihood. Table cache is observer/match scoped and bounded; not enabled in production. Benchmark default audits all structural candidates; positive per-observer cap for smoke. Advisory readiness requires zero truth exclusions/fallbacks/contradictions, full reference parity, at least 80% usable candidate coverage and live mean below 10 ms. These are targets, not asserted results.

```sh
npm run test:damage-likelihood
npm run benchmark:damage-likelihood -- --teams-per-side 1 --seeds 1 --fixture-samples 1 --per-observer 2 --out alpha654323-smoke.json
npm run benchmark:damage-likelihood -- --teams-per-side 3 --seeds 2 --block 2-3-1 --fixture-samples 0 --out alpha654323-icywind.json
npm run benchmark:damage-likelihood -- --teams-per-side 3 --seeds 2 --out alpha654323-likelihood36.json
```

The protected-target Icy Wind fixture and targeted replay are separate validations; the replay requires four mirrored observer records at the original sequence with two execution targets and nonzero true likelihood. Additional new fixtures cover observed Mega defense, Multiscale at full and partial HP, common held damage modifiers and nontriggered Focus Sash. Unverified damage-affecting abilities remain deferred until their own audit.

Corrective fixture follow-up: Assault Vest cannot use Splash; Water Gun avoids forced Struggle. Direct-hit fixture oracle independently parses defender-private HP from engine protocol and is never supplied to the likelihood evaluator. End-of-turn HP is not used for likelihood fixture validation. Eviolite is an explicit unverified defender-item context following the failed Chansey fixture; both observers must defer it. No claim of Eviolite support until its mechanical mismatch is resolved. All evaluated observations still require nonzero truth likelihood.

Assault Vest follow-up: the corrected Water Gun fixture still eliminated the true build. Historical likelihood opts into a native-versus-manual modifier probe, comparing several synthetic neutral contexts to a 1.5x SpD stat adjustment (half-down rounding). If native behavior matches, keep it; if native behavior is identical to no item, use the compatibility clone. Unsupported probe results fail validation. Only ordinary SpD-targeting special attacks with an unboosted defensive stat and a conservative supported ability set enter this path. Compound defensive contexts defer; production estimator defaults unchanged. The two-observer truth and lossless parity tests remain mandatory.

## 6.5.4.3.2.4 — Fairy Aura board context
Resolve living, unsuppressed historical Fairy Aura sources from public/own registrations on both sides. Ordinary non-Fairy moves are unaffected. Fairy moves receive the fixed-point 5448/4096 base-power modifier once regardless of source count. Compare the pinned calculator's native field and participant paths against independent power rounding, use native field support when present, otherwise guarded compatibility for ordinary known BP-neutral contexts (Helping Hand can be chained exactly). Unsupported compound contexts and changes in aura presence during spread resolution defer. Other board abilities remain guarded. Add fixtures and per-observer exact reference parity, source lifecycle tests and aura-specific benchmark summary. Offline truth matching uses the same normalized form resolver; private investments remain outside inference. Production estimator defaults are unchanged.

`npm run test:damage-likelihood`

`npm run benchmark:damage-likelihood -- --teams-per-side 3 --seeds 2 --out alpha654324-aura36.json`

## 6.5.4.3.3 — Build posterior in production
The `attributes` policy now replaces the role-hypothesis point build with a posterior over each opponent's joint SP vector (`src/ai/doubles-build-posterior.mjs`). `attributes-build-point` keeps the previous behaviour as a baseline.

- **Prior.** The 6.5.4.2 joint prior from the full audited archive, conditioned on the open sheet and roster context and reconciled with the species Speed prior (`speed-reconciled`). Disclosed full sheets bypass mixtures.
- **Damage evidence.** Each candidate observation from the captured event ledger goes through `prepareDamageLikelihood`. Deferred contexts stay deferred. Ready observations become one robust update: posterior = 0.98 × Bayes + 0.02 × previous. A zero-likelihood observation is counted as a contradiction and ignored. At most 8 new likelihood tables are prepared per decision.
- **Finite form.** Once evidence arrives, the implicit uniform background (about 2% mass) is replaced by 1,024 deterministic stratified representatives. Explicit rows stay exact, so projections, Conditional 4 hierarchies and caches work unchanged.
- **Speed.** The action-speed context is built before any damage request and exposes evidence-narrowed Speed candidates. The posterior restricts the same SP vector to them (2% outlier share), so Speed and damage agree on budget use.
- **Estimator.** `createCalibratedEstimator` in Conditional 4 mode with the posterior map; unsupported cases keep the corrected point-build estimator. Decision metrics carry a `posterior` block (observations, ready, deferred reasons, contradictions, updates, timing).

Checks:

```sh
npm run test:build-posterior
```

| Check | Result |
| --- | --- |
| Live battles, both directions | 0 errors, 0 contradictions, 0 mixture errors |
| Held-out truth (6 games, 20 observed opponents) | True-value probability up on average for every stat (mean log-ratio: HP +0.45, Atk +0.20, Def +0.28, SpA +0.28, SpD +0.12, Spe +0.40) |
| Paired live win rate vs `attributes-build-point` (180 games, side and team swapped) | 47.2% (95% CI 38–57%) |
| Prior-only mixtures vs `attributes-build-point` (120 games) | 47.5% (95% CI 36–59%) |
| Decision latency p50 / p95 | 127 / 393 ms (point build 44 / 114 ms) |

The posterior improves inference, but at this sample size it does not change win rate measurably. The evaluator's value constants and mean-field HP tracking (see the damage audit) are the expected bottleneck for 6.5.4.5–6.5.4.6. Not yet included: per-scenario coupling to the Speed order hypothesis (order classes do not keep their member SP values), one consistent build particle per opponent across a rollout, and DC tiering of the prior (6.5.4.4). Replica teams in the prior can include the opponent's exact public build, as the production Speed prior already does.
