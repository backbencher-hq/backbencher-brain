# R — WHOLE-POPULATION WRONG RATE

**Request id `B-14`.** R is the one language with a 100%-judged population, so its rate is the only
whole-population rate in the fleet.

**Date:** 2026-12-11 (supersedes the 2026-12-10 first measurement) ·
**Corpus:** ggplot2 (`.corpus3/r-ggplot2`, 360 `.R`, 809 files) ·
**Store:** `.tmp-r-lane/…/brain.db`

| # | state | WRONG | decided (population) | rate |
|---|---|---:|---:|---:|
| 0 | store built `--skip-post-processing`, **guard never fired** | 460 | 2,411 | **19.079%** |
| 1 | `bb index --post`, guard fired (391 refusals) | 12 | 727 | **1.651%** |
| 2 | **backtick-operator checker fix** (final) | **7** | **722** | **0.970%** |

**The rate fell 19.079% → 0.970%, and the denominator is stated everywhere it is used.**

Row 2 is a **checker** correction, not a store change — the store was not re-indexed between rows 1
and 2. The final rate is **7 WRONG of 722 decided = 0.970%**, and it is an **upper bound** (§4).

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

| | BEFORE | after guard | **FINAL (after checker fix)** |
|---|---:|---:|---:|
| R-source resolved rows examined | 2,605 | 820 | **820** |
| OK | 1,951 | 715 | **715** |
| WRONG | 460 | 12 | **7** |
| UNVERIFIABLE | 194 | 93 | **98** |
| **decided = OK + WRONG** | **2,411** | **727** | **722** |
| **rate = WRONG / decided** | **19.079%** | **1.651%** | **0.970%** |

The 5 rows that left WRONG became UNVERIFIABLE, not OK: they are `calls` rows whose target's own
declaration cannot be classified, so the checker still refuses to call them correct. That is why
`decided` fell 727 → 722 while `resolved` stayed 820.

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

**FINAL numbers (after the checker fix).**

| type | BEFORE resolved | BEFORE rate | FINAL resolved | FINAL OK | FINAL WRONG | FINAL UNVER | FINAL decided | FINAL rate |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| calls | 2,017 | 24.389% (449/1,841) | 483 | 393 | **6** | 84 | 399 | **1.504%** |
| uses | 453 | 2.439% (11/451) | 237 | 236 | **1** | 0 | 237 | **0.422%** |
| implements | 69 | 0.000% (0/67) | 39 | 39 | 0 | 0 | 39 | 0.000% |
| contains | 53 | 0.000% (0/39) | 53 | 39 | 0 | 14 | 39 | 0.000% |
| extends | 9 | 0.000% (0/9) | 4 | 4 | 0 | 0 | 4 | 0.000% |
| references | 4 | 0.000% (0/4) | 4 | 4 | 0 | 0 | 4 | 0.000% |
| **TOTAL** | **2,605** | **19.079%** | **820** | **715** | **7** | **98** | **722** | **0.970%** |

`calls` fell from 24.389% to **1.504%** — a ~16× rate reduction, and the absolute count from 449 to
6. The dominant class — **420 of the 449 `calls` errors were production files bound to declarations
in test files**, impossible under R's lexical scoping — is **gone**.

### Task 3 — the small cells are TERMINAL

These cells were 4–115 rows and carry no unexplained residual. Nothing further to find:

| type | total | resolved | external | by-design | GAP | WRONG | terminal? |
|---|---:|---:|---:|---:|---:|---:|---|
| `contains` | 53 | **53** | 0 | 0 | 0 | 0 | **yes** — 100% resolved by construction (the owner link *is* what `contains` means) |
| `references` | 4 | **4** | 0 | 0 | 0 | 0 | **yes** — fully resolved, no gap, no wrong |
| `extends` | 9 | 4 | 0 | 5 | **0** | 0 | **yes** — every row resolved or by-design |
| `implements` | 115 | 39 | 0 | 30 | 46 | 0 | **yes** — 0 wrong; the 46 GAP rows name no indexed R symbol |

All four have **zero wrong** and either zero GAP or a GAP whose names do not exist as project
declarations (§4a). They are closed.

---

## 4. The backtick-operator checker bug — found, fixed, falsified

Round 1 left 5 rows scored WRONG that were **not** store defects. They are R's operators, which
cannot be written as bare identifiers and so are invoked backtick-quoted:

```r
R/plot.R:256             `[`(S7::props(x), i)
R/theme-elements.R:517   `[[`(S7::props(x), i)
R/aes.R:160              class_mapping(`[`(S7::S7_data(x), i, ...))
```

The verifier's `invoked` test required the character **after** the matched name to be `(`, `[` or
`{`. But the matched name is the text *inside* the backticks, so the next character is the
**closing backtick** — `followedBy=['`']`, `invoked=False` — and a plainly correct call was scored
`calls-row-with-no-call-on-its-line`.

**Fix** (`validation/r-lane/verify_r_whole_population.py`, in `occurrences`): when an occurrence is
backtick-quoted, step over the closing backtick before asking what follows.

**Tightened during falsification.** An adversarial probe caught a false pass the first version
introduced: `` `[`[1] `` indexes a list whose element happens to be the operator — it calls nothing.
So for a **quoted** occurrence the test is now `(` only; the `[`/`{` options apply to bare names
only, where `f[1]`/`f{ }` really are invocations.

| falsification arm | cases | result |
|---|---:|---|
| adversarial quoted-but-not-invoked (`` `foo` ``, `` `foo` x ``, `` `foo`+1 ``, `` `[`[1] ``, `x <- `[` ``, `` `[[`[1] ``) | 7 | **7/7 stay un-invoked, 0 false passes** |
| genuine quoted-operator calls (`` `[`(x,1) ``, `` `[[`(x,1) ``, `` `$`(x,'a') ``) | 3 | **3/3 invoked, 0 missed** |
| plain calls (`f(1)`, `c(1,2)`, `f[1]`) | 3 | **3/3 invoked, 0 missed** |

The fix sits **before** the plain-value refusal in the same block, so it cannot flip a
value-bound row to OK — a `calls` row targeting a plain value is still refused afterwards.

### The residual 7

| reason | count | reality |
|---|---:|---|
| `target-name-absent-from-line` | 7 | the call is qualified or shares a receiver — `stats::complete.cases` at `R/fortify-map.R:49`, `all.vars` at `R/quick-plot.R:128`, `fortify.data.frame` in tests — which the name-on-line test does not model |

So **0.970% is an UPPER BOUND** on R's store error rate, and the honest statement of the residual
is "7 rows the checker cannot model", not "7 store defects".

---

## 4a. The 2,344 GAP rows — classified, and they are a CORPUS fact

GAP is the only column that was unexplained. **The answer decides R's remaining work: it is a
corpus/binding-model question, not a resolver fix.**

### The decisive test

For every GAP row, take its `target_external` name, strip the `pkg::` qualifier, and ask whether
**any** R symbol the index holds carries that name:

```sql
-- 2,344 GAP rows; how many name a declaration the resolver could have found?
select count(*) from g
  join brain_symbol bs on bs.name = g.bare
  join brain_file   bf on bf.id = bs.file_id and bf.language = 'r';
```

**Result: 0 of 2,344.** Not one GAP row names a symbol the index holds — under either the bare or
the namespace-stripped spelling. There is nothing for the resolver to have found.

### Breakdown

| bucket | rows | evidence |
|---|---:|---|
| **A** — namespaced `pkg::fn` | **351** | `cli::cli_abort`, `lifecycle::is_present`, `S7::props`, `vctrs::vec_cast` — package code by construction |
| **B** — bare, corpus qualifies it `pkg::name` elsewhere | **306** | the corpus's own text proves the name is package code (e.g. written `vec_cast(...)` bare but `vctrs::vec_cast(...)` at another site) |
| **C** — bare, declared nowhere at column 0 in the corpus | **1,687** | read by hand below |
| **TOTAL** | **2,344** | |

Bucket **C** is dominated by things that are not project declarations at all:

| name | rows | what it actually is |
|---|---:|---|
| `caller_env`, `arg_match0`, `caller_arg`, `inject`, `current_call`, `is_call`, `is_null`, `exec`, `enexprs` | ~230 | **rlang** — the corpus's declared `Imports:` |
| `inherits`, `setdiff`, `attr`, `unclass`, `anyNA`, `diff`, `cos`, `sin`, `is.finite`, `getOption` | ~200 | **base R** |
| `alpha`, `x_aes`, `y_aes`, `lineend`, `xmin`, `xmax`, `hjust`, `vjust`, `angle`, `arrow` | ~200 | **object FIELDS / list elements**, not functions — `ggplot_global$x_aes` is read through `$`; `alpha = function(n)` at `R/utilities.R:876` is a **nested list element**, not a top-level declaration |
| `pal_rescale`, `pal_seq_gradient`, `pal_identity` | ~34 | `scales` / palettes resolved at runtime via `new_scale` factories |

**Classifier validated in both directions:**

| control | probe | expected | got |
|---|---|---|---|
| positive | `coord_munch`, `coord_fixed`, `ggplot`, `fortify` | found as top-level decls | **found** |
| negative | `alpha`, `caller_env`, `pal_seq_gradient` | not top-level decls | **rejected** |

(Both controls matter: an earlier pass of this analysis used an *unanchored* regex and matched
`alpha` inside `scale_alpha`, reporting 83 phantom "resolver misses". Anchoring to column 0 took
that to **0** — the same substring-before-boundary mistake the `implements` test had in round 1.)

### Conclusion

R's remaining work is **not** a resolver fix. The 2,344 GAP rows are external code (base R, rlang,
cli, vctrs, S7, scales, gtable, grid) plus object fields, correctly left unbound. Binding any of
them would *create* wrong edges, not remove them. The gap is a property of ggplot2's dependency
surface, not of the R resolver.

---

## 5. Falsification

Re-run against the **fixed** verifier on the **current** population. **PASS on all three arms.**

| arm | what it proves | result |
|---|---|---|
| **PLANT-TARGET** | 200 OK rows repointed at a different-named declaration | **190 caught, 10 refused as UNVERIFIABLE, 0 false passes** |
| **PLANT-TEXT** | 200 OK rows whose evidence line was blanked | **200/200 stopped reading OK, 0 false passes** |
| **CONTROL-OPEN** | unplanted re-read reproduces the baseline | **820/820 identical** |

### The falsifier had a latent bug, and it surfaced on this round

The first re-run after the backtick fix reported **FAIL — 1 false pass**. It was the **falsifier**,
not the checker, and the backtick fix was not implicated (the pre-fix checker behaves identically):

```
survivor: R/bin.R:32  bound=x   line:  n <- length(x$breaks)
```

The plant filter rejects a candidate name that already occurs on the source line — otherwise the
plant measures a corpus ambiguity, not a checker defect. But the filter used the boundary
`(?<![A-Za-z0-9_$]) … (?![A-Za-z0-9_$])`, which counts `$` as part of an identifier, while the
checker's `occurrences()` uses `[A-Za-z0-9_.]` and does **not**. For the filter `x$breaks` does not
contain `x`; for the checker it does (a `$` member access). So an invalid plant was admitted, the
checker correctly kept the row OK, and the harness called it a false pass.

**Fixed** by copying the checker's boundary verbatim into `falsify_r_checker.py`, so the two cannot
disagree. It is latent — round 1's plant set happened not to contain such a pair — and it only
surfaced once the population shrank to 820 rows. This is the seventh instrument in this campaign to
be the broken one, and the second here (after the backtick test).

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
