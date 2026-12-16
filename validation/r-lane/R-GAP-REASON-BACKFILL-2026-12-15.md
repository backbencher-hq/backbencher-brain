# R — GAP reasonCode backfill: the 77-row criterion-2 residual is CLOSED (2026-12-15)

Two predicate defects in `applyRGapReasonCodes` (`src/ast/r-binding-metadata-passes.ts`) left 77 of
2,406 R GAP rows without a `reasonCode`; both are fixed and the backfill was applied to the live
store after a `.backup`.

## The two defects (from R-CERTIFICATION-RECONCILIATION.md §4)

1. **Empty-string `reasonCode` is invisible.** The pass selected `json_extract(r.metadata,'$.reasonCode') IS NULL`.
   The 17 S7-member rows (`real-r-analyzer.ts` s7_method path) carry `reasonCode: ""`, which is not
   NULL, so the pass skipped them. Fix: treat NULL and `''` as the same unanswered state in both the
   SELECT and the UPDATE guard.
2. **File-level rows are structurally dropped.** The SELECT joined
   `JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id`.
   A file-level row has `source_symbol_id IS NULL`, so the inner join removes it no matter what the
   predicate says. Measured: 60 file-level R GAP rows (59 under `R/`, 1 under `tests/`). Fix: a
   file-level branch selecting `source_symbol_id IS NULL` R/tests rows and classifying them with the
   same three bands (namespaced → `target-names-a-package-function`; proven tail →
   `target-proven-package-by-qualified-usage`; else `target-names-no-project-declaration`).

## Applied (live store, backup `.tmp-r-lane/pre-gapfix-backup.db`)

```
npx tsx src/ast/r-binding-metadata-passes.ts <db> <projectId>            # dry run
npx tsx src/ast/r-binding-metadata-passes.ts <db> <projectId> --apply    # write
```

Dry run and apply: `gap codes: scanned 77, namespaced 8, proven 2, undeclared 67, written 77`.

Before → after on the store (read-only re-measure):

| check | before | after |
|---|---:|---:|
| R GAP rows lacking a reasonCode (symbol 2,344 + file-level 60) | **77** (17 empty-string + 60 file-level) | **0** |
| R GAP total | 2,406 | 2,406 |
| rows / resolved | 25,090 / 17,511 | 25,090 / 17,511 (unchanged — metadata only, no target touched) |

All 2,406 R GAP rows now carry a reasonCode from the named vocabulary:
`target-names-no-project-declaration` 1,847 · `target-names-a-package-function` 342 ·
`call appears inside an anonymous function expression; attributed to the nearest enclosing named symbol` 112 ·
`target-proven-package-by-qualified-usage` 59 · `s3_dotted_name_convention` 46 (sum 2,406).
No `bindingPolicy` was written (a GAP row must never be laundered into by_design).

## Criterion 2 now

Strict per-row `reasonCode`: **2,406 / 2,406**. Literal criterion 2 ("every unresolved row carries a
bindingPolicy") still fails fleet-wide because 0 GAP rows carry `bindingPolicy` in ANY store (the
open criterion-2 wording decision); under the campaign's class-level reading the 77-row residual no
longer exists. Decision state remains **NOT-DONE** on the store being `partial` (12 phase errors;
`--post` cannot promote) — the reason residual is closed.
