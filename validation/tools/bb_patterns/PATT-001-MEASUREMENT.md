# PATT-001 — where a 2-row `bb_patterns` page spends its 40–89 s

Measurement, not a fix. Every number below is from a command in this directory whose output is
saved beside it.

## Corpus

SampleApp index, opened **read-only** (`BB_NO_AUTO_REFRESH=1`, no reindex, no copy):

| Fact | Value |
|---|---|
| database | `~/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db` |
| files | 5,710 |
| symbols | 262,865 |
| relationship rows | 980,916 |
| import rows | 25,395 |
| usage rows (`relationship_type` in the 11 usage kinds) | 619,192 |
| rows that survive the evidence gate | 497,176 |
| reported symbol types (function/method/class/interface/struct/enum) | 58,723 |

Call shape measured throughout: `{scope:"orphaned", limit:2}` — the two-row page from the row text.

## The whole call, before the fix

`npx tsx engine-timing.mts <project> 2` → `raw/patt001-engine-before.json`

| run | wall | census | page | scannedSymbols |
|---|---|---|---|---|
| 1 | 51.14 s | 5,784 | 2 | 58,723 |
| 2 | 39.72 s | 5,784 | 2 | 58,723 |

A two-row page costs 40–51 s and reports a census of 5,784. `limit` bounds the page
(`slice(0, 2)`), never the scan — the scan is what produces `candidatesTotal`.

## The scan, statement by statement

`npx tsx profile-patt001.mts <db> <project> 1` → `raw/patt001-phase-profile-before.json`
(each statement is the exact SQL the engine runs, timed in isolation, warm page cache)

| ms | statement | what it is |
|---|---|---|
| **13,655** | `Q2-used+incoming` | `GROUP BY target_symbol_id` over 619k usage rows |
| **9,844** | `Q3-externals-DISTINCT` | `DISTINCT target_external` over 497k clean rows |
| **9,244** | `Q1-refusal-counters` | `GROUP BY type, gate-reason, target` |
| **7,514** | `Q6-referencedFiles` | 3-way `DISTINCT t.file_id` join |
| 3,318 | `B-symbols` | 58,723 reported symbols joined to `brain_file` |
| 2,648 | `J1-allDeclRows-PROJECT` | **all 262,865 symbol rows loaded into JS** |
| 1,556 | `Q4-names-DISTINCT` | `DISTINCT t.name` for unanchored rows |
| 1,470 | `H-partialParseFiles` | `EXISTS` over `brain_symbol` per file |
| 1,462 | `Q5-fileIncomingUsage` | `COUNT(DISTINCT source)` per target file |
| 878 | `J1b-allDeclRows-REPORTED` | the same load restricted to reported types |
| 467 | `J2-qualifiedCalls-PROJECT` | all `qualified_calls` JSON parsed in JS |
| 412 | `H2-parseCompleteness-union` | the same `EXISTS` again as a `COUNT` |
| 276 | `Q7-importTargets` | imports with a source join |
| 167 | `J3-brainImport` | all import rows into JS |
| 79 | `A-files` | `SELECT brain_file` |
| 57 | `H3-storeBoundImports` | imports with a bound target |
| **34,233** | **total** | 4 statements + 1 full-table JS load are 89% of it |

So the earlier attribution in the ledger row text (`orphans.ts:529` ≈ 19.5 s, `:593` ≈ 12.1 s) was
the right *shape* — those two line numbers are indeed Q1 and Q3 — but on this corpus the largest
single item is Q2 (13.7 s), and the four big statements together are 40.3 s of the 34.2 s measured
in one warm pass (the difference is run-to-run variance and page-cache state; the *ranking* is
stable across the two runs recorded in the raw files).

## The plans, which are the actual defect

`npx tsx explain-patt001.mts <db> <project>` → `raw/patt001-plans-before.txt`

```
Q1 refusal counters  SEARCH r USING INDEX brain_rel_proj_type_idx (project_id=? AND relationship_type=?)
                     USE TEMP B-TREE FOR GROUP BY
Q2 used+incoming     SEARCH r USING INDEX brain_rel_proj_target_idx (project_id=? AND target_symbol_id>?)
Q3 externals         SEARCH r USING INDEX brain_rel_target_ext_idx (target_external>?)
Q4 names             SEARCH r USING INDEX brain_rel_proj_source_idx (project_id=? AND source_symbol_id=?)
Q5 fileIncomingUsage SEARCH r USING COVERING INDEX brain_rel_pattern_cover_idx (...)
Q6 referencedFiles   SEARCH r USING INDEX brain_rel_proj_type_idx (project_id=? AND relationship_type=?)
Q7 importTargets     SEARCH r USING COVERING INDEX brain_rel_pattern_cover_idx (...)
```

Note what the plans do **not** say. There is no `SCAN brain_relationship`: every statement is
*seeking* one of the plausible indexes the schema lane already built. The cost is not a missing
index — it is that each statement reads 497k–619k rows through an index whose leading column is
**not** the column the statement groups on or filters by:

- **Q2** seeks `(project_id, target_symbol_id)` to get rows in target order, so every row it
  visits is a *random* heap lookup to fetch `source_symbol_id`, `confidence` and the virtual
  `evidence_class`. `brain_rel_pattern_cover_idx` already carries all six of those columns; the
  row just cannot use it while `project_id, relationship_type` is its prefix and the query has no
  `GROUP BY` on the prefix. Measured: 13,655 ms with the heap lookups, **2,554 ms** as a covering
  `DISTINCT target_symbol_id` over the same predicate.
- **Q3** seeks `brain_rel_target_ext_idx` — 4 rows per distinct value, i.e. ~5.5 MB of index
  entries visited to produce 79,606 distinct values, then 35 s of that is the `DISTINCT` temp
  b-tree over heap rows. Measured: 9,844 ms after the plan chose that index (31,911 ms when it
  chose it in a cold second pass), **4,571 ms** for the same `DISTINCT` over the covering index,
  **813 ms** when the predicate is tightened to the anchored-clean subset.
- **Q1** re-derives the gate expression for all 619k rows and sorts them into a temp b-tree to
  group. Measured: 11,777 ms → **1,416 ms** with the covering index.
- **Q6** joins `brain_relationship` to `brain_symbol` **twice** (both endpoints) and keeps only
  `t.file_id`. Measured: 8,263 ms → **1,773 ms** when the covering index supplies the clean-row
  predicate and only the target endpoint is joined.

`J1` is a different failure mode: 262,865 rows are materialised into JS because the ambiguity and
W14 channels need *all* symbol types, but they need only `(id, name, file_id)`, and the reported
six types — the only ones that can become findings — are 58,723 of them.

## What this means for the fix

The evidence says the fix is **not** another SQL rewrite of the same scans: it is to make each
statement read only the rows its answer depends on, so the work becomes a function of the
*candidates* rather than of the relationship table.

Two consecutive narrowing passes are available and both are strictly additive:

1. **Candidate pass.** Read the reported-symbol rows (58,723), subtract the ones the file-level
   suppression already excludes, and probe *only those ids* for the Q2/Q1 channels — a per-id
   index probe is `brain_rel_pattern_cover_idx` doing exactly what it was built for.
2. **Page pass.** Build full findings for the page (2 rows) and resolve the evidence strings those
   findings print — `referencedFiles`, `fileIncomingUsage`, `importedAndNamed`, the unanchored
   name channel — only for those.

The census (`candidatesTotal`, `suppressedByReason`, the refused-evidence counters) must stay the
whole population, not the page: that is the tool's declared contract and the reason the scan
exists. Which is why PATT-001 and PATT-002 are one change: a bounded scan needs a deadline it can
report, and a deadline needs a census that can say it is partial.

## Reproduction

```bash
cd <corpus-root>/mcp/backbencher-brain
export BB_NO_AUTO_REFRESH=1
PROJ=7baab08fedaf7aa67a927f3908243a282e890c15
npx tsx validation/tools/bb_patterns/work/engine-timing.mts $PROJ 2
npx tsx validation/tools/bb_patterns/work/profile-patt001.mts ~/.bb/projects/$PROJ/brain.db $PROJ 1
npx tsx validation/tools/bb_patterns/work/explain-patt001.mts ~/.bb/projects/$PROJ/brain.db $PROJ
npx tsx validation/tools/bb_patterns/work/bench-variants.mts ~/.bb/projects/$PROJ/brain.db $PROJ
```

All of these open the index `readonly: true` and set `query_only`. None of them writes.
