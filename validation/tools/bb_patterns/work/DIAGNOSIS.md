# bb_patterns cost decomposition — measured before any change

Index: SampleApp 7baab08f (5,711 files / 262,865 symbols / 980,916 relationships, 3.1 GB),
byte read-only, `BB_NO_AUTO_REFRESH=1`.

## End-to-end, before the fix

| Path | wall | CPU |
|---|---|---|
| `bb tool bb_patterns --args '{"scope":"orphaned","limit":2}'` | **126.4 s** | 45.1 s |
| same, in-process `detectOrphans(maxResults:2)` | 92.9 s | |
| same, in-process `detectOrphans(maxResults:20)` | 37.8 s | |

Two runs of the SAME query differ by 2.5x (92.9 s vs 37.8 s). It is the page cache, not the
page size: running `limit:20` FIRST costs 83.8 s and `limit:2` after it costs 37.7 s / 38.7 s
again. So the cost is entirely in the pre-slice scan, and it is cold-read dominated —
which is exactly why a `limit:2` call crosses the 90 s client timeout on a cold index.

## Where the time goes (statement profile, 12 statements = 62.1 s)

| ms | statement |
|---|---|
| 20,078 | (6) referencedFiles — DISTINCT over s/t join, `brain_rel_proj_type_idx` (forced off the covering index) |
| 12,024 | (5) externals — DISTINCT target_external, `brain_rel_target_ext_idx` |
| 10,487 | (4) used/incoming — GROUP BY over a CASE expression (computed key) |
| 9,010 | (10) allDeclRows — **every** symbol row in the project, for import-name ambiguity |
| 3,524 | (3) refusal counters — GROUP BY (type, reason, target) |
| 2,135 | (7) fileIncomingUsage |
| 2,123 | (2) symbols |
| 1,368 | (8) names |
| 565 | (9) importTargets |
| 462 | (11) qualifiedCalls |
| 270 | (12) brainImport |
| 51 | (1) files |

Plus the handler's own passes on the same call (measured in-process):
`parseCompleteness` 2.94 s (4 passes incl. a per-file correlated EXISTS),
`partialParseFiles` 0.50 s, `storeBoundImports` 0.10 s.

## The plan defect that dominates

`EXPLAIN QUERY PLAN` on the reference schema:

```
(4) used/incoming   SEARCH r USING INDEX brain_rel_proj_target_idx (project_id=? AND target_symbol_id>?)
(5) externals       SEARCH r USING INDEX brain_rel_target_ext_idx (target_external>?)
(6) referencedFiles SEARCH r USING INDEX brain_rel_proj_type_idx (project_id=? AND relationship_type=?)
```

The covering index the tool was built for —
`brain_rel_pattern_cover_idx(project_id, relationship_type, target_symbol_id,
source_symbol_id, confidence, evidence_class, target_external)` — exists on this index and
is NOT chosen by any of the three. Forcing it (`INDEXED BY`) and rewriting the
aggregates so SQLite can stream the index order instead of sorting a computed key:

| statement | before | rewritten |
|---|---|---|
| used/incoming + externals (folded to one pass over `(type, target, external)`) | 22,511 | 2,088 |
| referencedFiles | 20,078 | 1,915 |
| externals alone (when not folded) | 12,024 | 1,852 |

## The one that was not a plan defect

`allDeclRows` loaded **262,865** rows to build `declaredNamesByFile`, a map consulted only
for symbols whose declaring file has an importer. That is genuinely unnecessary work, not a
missing index: see PATT-006.
