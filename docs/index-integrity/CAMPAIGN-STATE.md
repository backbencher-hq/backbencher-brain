# Index integrity campaign — state at round 27

## Committed (5 fixes this round, 8 total)
- R12 refuse cross-file binding the analyzer proved external (13,179 -> 0)
- R13 embedding backfill: a refused batch is progress, not an outage
- R14 health: stop claiming semantic search is dead when it is live
- R11 delete removed file's embeddings with its symbols
- R3/R8/R10 external import claim, canonical test layer, working BB_LOG_LEVEL

## Index state (code-only denominator, reindexed)
files 7,218 | symbols 221,610 | edges 773,449 | FTS 221,610
vectors 220,882 (99.67%) | orphans 0

## Verified working after fixes
- FTS: 0 -> 221,610 (exact match to its own filter)
- Embeddings: 182,608 -> 220,882, missing 39,671 -> 728 (all content-safety refusals)
- Semantic search: bb_ask answers with real similarity scores
- Cross-language: 2 evidenced edges, bridge_mechanism populated
- Health: honest, 18 checks, reports taint VOID explicitly

## Open (documented, not regressions)
- C7 full-pass resolution wall-time never measured to completion
- R1/R2/R9 ranking+gravity semantics pending C7
- R4/R5/R6/R7 need per-phase outcome records (schema addition)
- K16/K17 duplicate-edge id/line divergence needs a schema-semantics ruling
- taint produces 0 flows in 0ms — declared as VOID, root cause not isolated

## Next: A/B benchmarking campaign
benchmarks/ manifest status W1-pinned; T1 (replay real fix) and T3 (localization)
tracks defined. Campaign not yet run against the repaired index.
