# PATT-001 — measured floor after the committed work

Reference index: SampleApp `7baab08f` (5,711 files / 262,865 symbols / 980,916 relationships),
opened byte read-only (`{ readonly: true }`), `BB_NO_AUTO_REFRESH=1`. Warm, same process.

## The committed baseline

| | wall | census |
|---|---|---|
| session start (pre-fix) | **126.4 s** | 5,784 |
| at 00:03 (Lead-measured) | 21.0 s | 5,784 |
| in-process, warm ×3 | **8.8 / 9.5 / 18.6 s** | 5,784 |

Budget: 5,000 ms. So the row is still OPEN.

## Phase floor (engine's own `summary.budget.phaseMs`, warm run 2)

| phase | ms |
|---|---|
| referencedFiles | 1,155 |
| refusalCounters | 2,217 |
| usageChannels | 1,659 |
| fileCoverage | 854 |
| nameChannel | 556 |
| **phase total** | **6,441** |
| unaccounted (import resolution + candidate loops) | ~3,000 |
| **wall** | **9,480** |

## Leads tested and REFUTED

**"Drop the `brain_symbol s` join from `referencedFiles` by using `r.is_cross_file = 1`."**

Measured on the reference index (`work/verify-crossfile.mts`):

```
A (s-join, current)     : 1702 rows, 1702 files,  2,283 ms
B (is_cross_file = 1)   : 2458 rows, 2458 files, 16,079 ms
only in A: 0    only in B: 756
```

Two independent reasons it loses:

1. **Not semantically equivalent.** B returns 756 files A does not. Those are rows whose
   `source_symbol_id` is NULL or dangling: `is_cross_file = 1` on a row with no source is
   not evidence that a DIFFERENT file used the symbol. The `s` join's `s.file_id IS NOT NULL`
   is what expresses "a source file exists", so dropping the join does not drop a lookup,
   it drops a precondition — and it would ADD 756 files to `referencedFiles`, which is the
   defect-adding direction (it would clear candidates that currently are exempt).
2. **Slower.** `is_cross_file` is not in the covering index, so the predicate reads the
   relationship heap: 16,079 ms against 2,283 ms.

For rows where both endpoints resolve, the two predicates do agree
(`cross-file-by-join but is_cross_file<>1: 0`, `same-file-by-join but is_cross_file=1: 0`),
which is exactly what makes the superset look correct if you only test that direction.

## Leads already rejected by the previous owner lane

- **Per-candidate probing** for the refusal counters: 24.8 s for 20,626 ids, worse than the
  whole-table aggregate it would replace.
- **`ANALYZE`** on the byte-identical copy: made the covering-index plans *worse*
  (externals 0.39 s → 2.90 s).

## Update 2026-12-09 00:25 — the fused refusal/used pass

Folding `refusalCounters` into the `used` scan (they read the same rows under the same
predicate) removed one full 133k-row aggregation. Interleaved medians of the two shapes,
four rounds with round 0 discarded as warmup: **6,172 ms -> 3,172 ms**.

End-to-end, `limit:2`, complete census, this host at load average 17.9:

| | wall |
|---|---|
| session start (pre-fix) | 126.4 s |
| committed before this session's merge | 21.0 s (Lead), 8.8-9.5 s in-process warm |
| after the fused pass | **13.9 s default budget / 14.4 s no budget / 16.1 s limit:20** |
| cold / warm x3, no budget | 14.4 s cold, then 13.9 / 15.8 / 12.8 s |

Census 5,784 and all findings byte-identical to pre-fix (`a5efe619…`) after every step.

**The cost of a ceiling set too low.** A 20,000 ms default produced
`[scan: 0 orphan candidate(s) AT LEAST (partial scan)]` on ordinary calls to this index,
because the honest cost (12.8-18.2 s) crosses it. That is worse than a slow answer: it
converts a complete census into a stated sample. The default is now 60,000 ms -- a safety
net under the 90 s client timeout, never a performance target.

## What 5 s would require

The scan is now five index-streaming aggregates over the same ~619k usage rows plus a JS
pass over 58,723 reported symbols, and the floor is ~8.8 s warm / ~15 s cold. Closing the
remaining 3.8 s needs one of two things, both of which change the answer or the contract:

1. **A single pass** over the usage rows accumulating all five channels at once. Blocked on
   `brain_symbol.file_id`: `fileCoverage` and `referencedFiles` need each target's FILE, which
   is not a column of `brain_relationship`, so every candidate single-pass shape still needs a
   symbol→file lookup per row. Loading that map for all 262,865 symbols was measured at
   **7.1 s** and deliberately removed earlier in this file's history for that reason.
2. **A narrower index.** `(project_id, relationship_type, target_symbol_id, source_symbol_id,
   confidence, evidence_class, target_external)` already carries everything the aggregate
   reads, so the remaining cost is row COUNT, not heap access. Fewer rows means not reading
   rows that cannot matter — i.e. filtering by project at a coarser granularity, which the
   schema does not offer.

This is a schema/single-pass decision, not a rewrite in this lane. It is stated here with the
measurement rather than claimed as fixed.
