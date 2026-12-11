# Notes for Claude

## Benchmarks in Damage Calculation cycles (Alpha 6.5.4.x)

- Speed and accuracy benchmarks use `attributes-build-point` as the default baseline (`DAMAGE_BENCHMARK_BASELINE` in `src/ai/doubles-policies.mjs`), for capture games and frozen-state replays alike. Don't compare against `attributes` as the baseline: it runs the build posterior, which needs a per-battle tracker.
- Include the oracle (`attributes-build-oracle`, `DAMAGE_BENCHMARK_ORACLE`) as the ceiling: the same agent with the opponents' true builds. Use `scripts/damage-benchmark-oracle.mjs` for the baseline option and oracle replay in new benchmarks.
- Policy names live only in `src/ai/doubles-policies.mjs`; `test/doubles-policies.test.mjs` pins them.
