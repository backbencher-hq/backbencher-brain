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

## Update 2026-12-09 04:00 — RE-MEASUREMENT BLOCKED, not re-measured

The reference index this row is priced against can no longer be read by this build:

```
SchemaIncompatibleError: … was written by an older bb build … Missing from the index:
brain_relationship.binding_quality. Read tools cannot migrate a read-only index.
```

`binding_quality` was added by another lane (`639d6b2cb` EN-4) after the SampleApp index
was built. **A read tool cannot migrate it** and `~/.bb` is read-only for this lane, so
PATT-001's 13.9 s figure cannot be re-verified against the corpus it was measured on
until the index is rebuilt or migrated at integration.

What this means for the row, stated rather than hidden:

- The 13.9 s measurement in the table above stands as the last verified figure on that
  index. **It has not improved, and this lane has no new number for it.**
- The 5,000 ms budget remains unmet and the floor analysis above (single pass over the
  usage rows, blocked on `brain_symbol.file_id` not being a relationship column) is
  unchanged. That is still a schema/single-pass decision for the Lead, exactly as the
  "What 5 s would require" section says.
- The PATT-007 work in this session **does** remove one unbudgeted cost: the
  import-resolution walk is now a declared phase with a per-row deadline check, and on
  the fresh 200-module fixture it measures **9–11 ms** of the scan rather than running
  outside the budget entirely. That is a correctness and bound-ability fix, not a 3×
  speedup, and it is not claimed as one.

To re-measure once the index is migrated:

```bash
bb index <corpus-root>/SampleApp            # migrates binding_quality in place
npx tsx validation/tools/bb_patterns/work/engine-timing.mts <newProjectId> 2
```

A deliberately small fallback fixture (`work/pat001-fixture`, 201 files / 2,400 symbols)
is checked in and indexable by this build; it measures **111–138 ms** per scan, which is
too small to be evidence about the 5 s target and is recorded only so the engine's phase
breakdown is reproducible without the corpus.

## Update 2026-12-09 04:07 — RE-MEASURED on the restored index

The schema blocker above was cleared by another lane (`7efa12ded`). The SampleApp index
reads again and the row is measurable:

| run | wall (limit:2, default budget) | census |
|---|---|---|
| 1 | **15.85 s** | 5,600 |
| 2 | **14.27 s** | 5,600 |
| 3 | **18.16 s** | 5,600 |
| 4 | **14.10 s** | 5,600 |

**Median ≈ 15.1 s against a 5,000 ms budget — the row stays OPEN.** This is unchanged
from the 13.9 s the predecessor recorded, and it is ~3× the target, so the PATT-007 work in
this session did not close it (as that row says, it bounded the work, it did not make the
scan faster).

The census moved 5,727 → **5,600** for a reason that is a CORRECTNESS FIX, not a
regression: the owner cascade (PATT-013) clears 127 classes whose members are used by a
consumer outside their own family. The 5,600 number is the one this row must carry.

**What 5 s still requires is unchanged** and is still a schema decision, not a lane
rewrite: one pass over the ~619k usage rows accumulating all five channels at once, which
is blocked on `brain_symbol.file_id` not being a relationship column (loading the
262,865-row symbol→file map measured 7.1 s, which is why it was removed earlier). That
decision is the Lead's to make.
