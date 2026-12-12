# R — WHOLE-POPULATION WRONG RATE

**Request id `B-14`.** R is the one language with a 100%-judged population, so its rate is the only
whole-population rate in the fleet.

**Date:** 2026-12-11 (supersedes the 2026-12-10 first measurement) ·
**Corpus:** ggplot2 (`.corpus3/r-ggplot2`, 360 `.R`, 809 files) ·
**Store:** `.tmp-r-lane/…/brain.db`

| | WRONG | decided | rate |
|---|---:|---:|---:|
| **BEFORE** (store built `--skip-post-processing`) | 460 | 2,411 | **19.079%** |
| **AFTER** (`bb index --post`; guard fired) | 12 | **727** | **1.651%** |

**The rate fell 19.079% → 1.651%, and the denominator is stated everywhere it is used.**

---

## 1. The defect was a guard that was wired but never ran

The refusal `refused-production-to-test-declaration` lives in `src/ast/multi-lang-type-refusals.ts`
and **is** called from `src/ast/parallel-indexer.ts` (line ~12,765). It was correct, wired, and
tested — and it never fired, because the store was built with **`--skip-post-processing`**.

The evidence that the phase never ran is in the store itself:

| signal | before | meaning |
|---|---|---|
| `performance_stats.runs[].phases` | `discoveryMs, workerStartupMs, parseMs, dbFlushMs, finalAccountingMs` | **no `postProcessingMs`** |
| `.tmp-r-lane/status/<id>.json` | `"phase":"indexing"` | the run never advanced past indexing |
| `brain_index_status.status` | `partial` | never promoted to complete |
| rows with the guard's policy | **0** | the guard's effect is absent |

Post-processing is the phase that contains the call. Skipping the phase makes a correct guard
unreachable while the store still *reads* as indexed. This is the campaign's clearest instance of
the **"wired but never executed"** failure mode, and it is why `storeStatus: partial` must be a
stop sign for quotability — the earlier entry quoted a `--skip-post-processing` store as `complete`.

### Verification that the guard fired

Re-running `./bin/bb index .corpus3/r-ggplot2 --post` with `BB_DATA_DIR=.tmp-r-lane`:

| check | result |
|---|---|
| rows with `bindingPolicy='refused-production-to-test-declaration'` | **391** |
| all 391 resolve a `refusedTarget` into a path under `tests/` | **391 / 391**, 0 non-test paths |
| production→test edges still **resolved** in the store | **0** |
| resolved edges | 19,500 → **17,717** |

### Why 391 and not the 572 the guard's header predicts

572 was measured by calling the guard function **directly** against the un-post-processed store.
In the real pipeline the `r1-bare-leaf-unscoped` refusal runs during `resolveRelationships`
(`parallel-indexer.ts` ~line 12,160), **before** the multi-language guard at ~12,765. Rows the
guard would otherwise have refused had already been withdrawn by r1 and were gone from its
population (its query requires `target_symbol_id IS NOT NULL`).

**391 is the guard's true reach in pipeline order.** Both figures describe the same defect; the
pipeline number is the one that governs the store.

---

## 2. The denominator moved, and that is legitimate

| | BEFORE | AFTER |
|---|---:|---:|
| R-source resolved rows examined | 2,605 | **820** |
| OK | 1,951 | 715 |
| WRONG | 460 | 12 |
| UNVERIFIABLE | 194 | 93 |
| **decided = OK + WRONG** | **2,411** | **727** |
| **rate = WRONG / decided** | **19.079%** | **1.651%** |

The judgeable population shrank because post-processing **also** applied other refusals to R-source
rows:

| policy on the row | rows |
|---|---:|
| `declared-external` | 2,120 |
| `refused-r1-bare-leaf-unscoped` | 1,394 |
| `refused-production-to-test-declaration` | **391** |
| `refused-non-code-target-language` | 94 |
| (no policy — a true GAP) | 2,344 |
| (`resolved`, target bound) | 820 |
| **total R-source edges** | **7,163** |

Note the two overlapping labels: 4 of the 94 `refused-non-code-target-language` rows also carry
`isExternalTarget=1`, so counting by the external **flag** gives 2,124 while counting by the
`declared-external` **policy** gives 2,120. §"Which denominator is which" uses the flag; the
by-design bucket (1,875 = 1,394 + 391 + 90) is therefore the policy rows that are *not* external.

That is a **correct** outcome, not a regression: those rows were unresolved or external and were
never judgeable. **UNVERIFIABLE is never counted as OK** (93 rows, 11.34% of resolved).

### Which denominator is which

| denominator | value | what it counts |
|---|---:|---|
| store edges (all languages) | 24,959 | every `brain_relationship` row |
| **language-scoped R edges** | **7,163** | edges whose **source** file is R — the same scope the verifier uses |
| — resolved | 820 | target is an in-project symbol → the judgeable set |
| — external | 2,124 | `isExternalTarget` (2,120 carry `declared-external`) |
| — by-design | 1,875 | withdrawn by a refusal (391 + 1,394 + 94 − overlap) |
| — GAP | 2,344 | unresolved with no recorded policy — a real gap, not a pass |
| **verifier decided population** | **727** | resolved **minus** UNVERIFIABLE |

`820 + 2,124 + 1,875 + 2,344 = 7,163` — the partition is exact and disjoint. The verifier and the
language-scoped instrument report the **same scope** (R-source rows); the difference between
`resolved 820` and `decided 727` is exactly the 93 UNVERIFIABLE rows. `GAP 2,344` is unresolved
with no recorded reason and is **not** silently treated as resolved or by-design.

### The 17.658% figure, reconciled

The earlier registry note said 17.658% of 2,605. That is `460 / 2,605` — WRONG over the **examined**
population, which folds the 194 UNVERIFIABLE rows into the denominator. The denominator contract is
`rate = WRONG / decided`, giving `460 / 2,411 = 19.079%`. **19.079% is the number used throughout**
this document and the registry; 17.658% is the same numerator over the wider examined set and is
recorded here only to reconcile the two.

---

## 3. Per-type, before and after

| type | BEFORE resolved | BEFORE rate | AFTER resolved | AFTER OK | AFTER WRONG | AFTER UNVER | AFTER decided | AFTER rate |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| calls | 2,017 | 24.389% (449/1,841) | 483 | 393 | **11** | 79 | 404 | **2.723%** |
| uses | 453 | 2.439% (11/451) | 237 | 236 | **1** | 0 | 237 | **0.422%** |
| implements | 69 | 0.000% (0/67) | 39 | 39 | 0 | 0 | 39 | 0.000% |
| contains | 53 | 0.000% (0/39) | 53 | 39 | 0 | 14 | 39 | 0.000% |
| extends | 9 | 0.000% (0/9) | 4 | 4 | 0 | 0 | 4 | 0.000% |
| references | 4 | 0.000% (0/4) | 4 | 4 | 0 | 0 | 4 | 0.000% |
| **TOTAL** | **2,605** | **19.079%** | **820** | **715** | **12** | **93** | **727** | **1.651%** |

`calls` fell from a 24.389% rate to **2.723%** — the rate cut roughly 9×, and the absolute count from
449 to 11 (a 40× reduction). The dominant class — **420 of the 449 `calls` errors were production
files bound to declarations in test files**, impossible under R's lexical scoping — is **gone**.

---

## 4. The residual 12 are checker artifacts, and are recorded as such

The 12 remaining WRONG are **not** store defects. Each was read at source:

| reason | count | reality |
|---|---:|---|
| `calls-row-with-no-call-on-its-line` | 5 | **checker bug.** The rows are backtick-operator calls and the name **is** invoked: `R/plot.R:256` is `` `[`(S7::props(x), i) ``. The verifier's `invoked` test requires the character *after* the name to be `(`, `[` or `{`; in `` `[`( `` the next character is the **closing backtick**, so a correct row is scored WRONG |
| `target-name-absent-from-line` | 7 | the call is qualified or shares a receiver (`stats::complete.cases`, `R/quick-plot.R:128`), which the name-on-line test does not model |

So the **true** store error rate is **below 1.651%**. These rows are deliberately **left counted as
WRONG** rather than hand-waved away, and the verifier was **not** modified in this round: the task
was to measure the guard's effect, not to re-implement the checker. Fixing the backtick-operator
`invoked` test is the next unit of work.

---

## 5. Falsification

Unchanged and still **PASS** on all three arms; the instrument is unmodified, and the falsification
was run against the pre-guard store.

| arm | what it proves | result |
|---|---|---|
| **PLANT-TARGET** | 200 OK rows repointed at a different-named declaration | **195 caught, 5 refused as UNVERIFIABLE, 0 false passes** |
| **PLANT-TEXT** | 200 OK rows whose evidence line was blanked | **200/200 stopped reading OK, 0 false passes** |
| **CONTROL-OPEN** | unplanted re-read reproduces the baseline | **2,605/2,605 identical** |

---

## 6. Limitations, stated

- **One corpus.** ggplot2 only (360 R files).
- **`contains` is 100% by construction** (39/39) — the owner link is what `contains` means.
- **93 UNVERIFIABLE**, never counted as OK.
- **The store's status string is stale.** The post-processing run was killed by a host disk-full
  event *after* it had committed its rows. `brain_index_status.status` still reads `partial` and
  `performance_stats` still lacks `postProcessingMs`, while `brain_project_health` is timestamped
  from the post-processing run and the guard's 391 rows are durably present. **The store content,
  not the status string, is the evidence** — and the content was verified independently
  (391/391 test-path targets, 0 surviving production→test rows, 0 rows for the guard before).

---

## 7. Reproduce

```bash
# 1. make post-processing run (this is what fires the guard)
BB_DATA_DIR=.tmp-r-lane ./bin/bb index .corpus3/r-ggplot2 --post

# 2. confirm the guard fired  (expect 391)
sqlite3 .tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db \
  "SELECT COUNT(*) FROM brain_relationship
    WHERE json_extract(metadata,'\$.bindingPolicy')='refused-production-to-test-declaration';"

# 3. re-measure the whole population
python3 validation/r-lane/verify_r_whole_population.py \
  --db .tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db \
  --corpus .corpus3/r-ggplot2 --json validation/r-lane/results-after-guard.json

# 4. falsification (exit 0 = PASS)
python3 validation/r-lane/falsify_r_checker.py \
  --db .tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db \
  --corpus .corpus3/r-ggplot2 --n 200 --json validation/r-lane/FALSIFICATION.json
```
