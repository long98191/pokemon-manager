# Regulation M-A competitive team import

The original 117 replica teams remain in replica-teams.json. The supplied 965 unique Pokepaste URLs are in pokepaste-sources.txt. No contents have been retrieved in the chat environment; the source list is not a training corpus.

On a machine with Internet access, from the repository root:

```sh
npm install
node --test test/pokepaste-import.test.mjs
node scripts/import-pokepaste-teams.mjs
npm run generate:speed-priors
npm run benchmark:speed-priors -- --out alpha65331-merged-priors.json
npm run benchmark:speed-priors-battles
```

The importer downloads raw plain text with bounded concurrency, retries transient failures and caches responses locally. It requires six sets, explicit investments in the Champions 0–32 SP convention (EVs is accepted as a label), positive total up to 66, explicit nature, ability and four moves; it never converts conventional 252-EV spreads. It validates the pinned format with the existing Champions validator and deduplicates by full normalized team content, retaining distinct investments. Original teams take precedence. Rejected or unavailable sources are recorded in pokepaste-import-report.json. Failed fetches stage pokepaste-partial-teams.json instead of replacing the active corpus; --allow-partial explicitly opts into partial ingestion. --offline uses only cached raw texts. The accepted archive is pokepaste-teams.json. Titles are generated from paste IDs; trainer names and nicknames are not used. Source URLs are retained.

The prior generator and both existing benchmark entry points consume the merged reference corpus automatically when pokepaste-teams.json exists. No change to rule weights, similarity coefficients, Battle Knowledge, or tactical decision-making is made until the expanded dataset has been evaluated. Review the report, compare held-out error on fixed test teams and verify zero privacy or deterministic-order regressions before merging to develop. Commit the accepted archive and import report for future development; generated profiles are ignored by the existing policy.
