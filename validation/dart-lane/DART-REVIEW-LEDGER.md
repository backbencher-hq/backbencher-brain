# Dart analyzer review ledger — 2026-12-26

**Lane:** Dart (`src/ast/real-dart-analyzer.ts`, `src/ast/dart-library-reachability.ts`, dart cross-language layer, dart security spec, dart validation/docs/scripts).
**Branch:** `dart-review-2026-12-26` (own branch; commit only Dart-lane work).
**Phase 1 (this document):** REVIEW — issue id, description, fixed/no, issue evidence.
**Status legend:** `OPEN` (found, not fixed) · `FIXED` (fixed on this branch, committed) · `FIXED-UNCOMMITTED` · `REJECTED` (not a real defect, with reason) · `DUPLICATE` (of another id).

Finding files (written by the four parallel review lanes during round 1):
- `validation/dart-lane/review-2026-12-26/lane-A-symbols.md` — symbols/declarations/scopes/imports/annotations
- `validation/dart-lane/review-2026-12-26/lane-B-relations.md` — heritage/overrides/containment/renders/import-export/part_of
- `validation/dart-lane/review-2026-12-26/lane-C-expressions.md` — calls/uses/instantiates/receivers/patterns
- `validation/dart-lane/review-2026-12-26/lane-D-xlang.md` — cross-language layer, shared pipeline, spec/validation

## Ledger

| ID | Area | Issue | Evidence | Fixed? |
|---|---|---|---|---|

## Verified state (baseline)

- `bun run script/m14/run-fixtures.ts --lang dart` → `{"dart":{"pass":69,"fail":0}}` (2026-12-26).
- Whole-corpus baseline (round 8, `.tmp-dart/flutter`, 12,082 files): internal coverage 63.9%, GAP 23,432 of 884,002 edges.
  Source: `validation/dart-lane/ROUND8-FINAL.md`. Not re-measured yet in this review.

## Fix log (appended as fixes land)

_Empty — review phase in progress._
