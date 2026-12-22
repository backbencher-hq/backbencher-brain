# R — GAP DISPOSITION: whole population, every row attributed, zero resolver work

**Run 2026-12-15.** The question the campaign asks of every language: *is the gap a resolver defect or
a corpus boundary?* For R the answer is **corpus boundary**, by the decisive join, with a positive
control proving the join can say yes.

## 1. The decisive join — 0 of 2,406

```sql
-- every GAP row's leaf name, tested against the indexed symbol table
SELECT COUNT(*) FROM gap g JOIN brain_symbol m ON m.name = g.leaf;
```

| | rows |
|---|---:|
| GAP total (R scope) | **2,406** |
| leaf name **present** in `brain_symbol` | **0** |
| absent | 2,406 |

**Zero.** Not one GAP row names a declaration the index holds — under the bare spelling or the
namespace-stripped one.

### The join is not inert — positive control

The same join over **all 7,182 unresolved rows** (GAP plus claimed-external plus policy-bearing)
returns **1,988 present**. So the test demonstrably finds symbols when they are there; the zero over
GAP is a fact about the rows, not a broken query.

Spot-check of GAP leaves: `inherits`, `I`, `position`, `setNames`, `check_installed`, `mapproject`,
`projection`, `coord$is_linear` — base R and external package functions.

## 2. Whole-population disposition — every row has a named reason

| class | rows | what it is |
|---|---:|---|
| **A** namespaced `pkg::fn` | **359** | `cli::cli_abort`, `S7::props` — package code by construction |
| **B** names a top-level corpus declaration | **0** | **would be resolver work — there is none** |
| **C** proven package fn | **312** | written bare, but the corpus itself writes `pkg::name` elsewhere |
| **D** member access (`$`) | **171** | object field / list element, never a declaration |
| **E** absent from project | **1,564** | base R / unimported external package |
| **total** | **2,406** | |

By relationship type: A `calls` 359 · C `calls` 287 / `uses` 21 / `implements` 4 · D `calls` 171 ·
E `calls` 1,150 / `uses` 371 / `implements` 42 / `contains` 1.

**Nothing is unattributed.** R's gap is small enough to close completely, which is the standard java,
swift and elixir reached.

### Classifier validated in both directions

positive control — must find real top-level `R/` declarations:
`coord_munch` ✓ · `ggplot` ✓ · `fortify` ✓ · `coord_fixed` ✓

negative control — must reject nested/field names:
`alpha` ✓ · `x_aes` ✓ · `inherits` ✓ · `mapproject` ✓

(879 top-level declarations found in the corpus. The earlier unanchored-regex version of this test
reported phantom matches — `alpha` inside `scale_alpha` — which is why the control is run every time.)

## 3. Invariants and the `packageScope` question

| check | result |
|---|---|
| **bound-with-withdrawn** (`target IS NOT NULL AND policy LIKE 'withdrawn-%'`) | **0** — matches ruby/kotlin/go; typescript has 294,494 |
| dangling targets | **0** |
| contract closes | **11,289 = 4,107 + 2,739 + 2,037 + 2,406** |

**`packageScope`: R does not publish it.** R publishes **`languageNamespace`** (3,360 rows), and it
uses `packageScope` only as a *forward guard* — a check that a row does not already carry a claim
before writing one — never as a producer.

Of those 3,360 rows: 57 resolved, 2,789 claimed external, and **all 514 remaining carry a refusal
policy** (294 `refused-production-to-test-declaration`, 171 `refused-r1-bare-leaf-unscoped`,
49 `refused-non-code-target-language`).

> **Zero `languageNamespace` rows sit in GAP with no policy and no external claim.**

So there is **nothing unclaimed for the `ab697e09d` promotion to close in R** — unlike ruby's 1,653.
This is a verified negative, not an assumption: the query returns 0.

## 4. Coverage and accuracy

| metric | value |
|---|---|
| edges (R scope) | **11,289** = 4,107 resolved + 2,739 external + 2,037 by_design + 2,406 GAP |
| **NET coverage** | `resolved/(edges−external)` = 4,107/8,550 = **48.0%** |
| RAW coverage | `resolved/edges` = 4,107/11,289 = **36.4%** |
| wrong rate | **8 WRONG of 1,433 decided = 0.558%** over 4,157 examined |
| UNVERIFIABLE | 2,724 (65.53%) — a scope artifact: 2,612 file-level `contains` rows have no source symbol for the owner-link test |

Scope note: 102 file-level rows carry non-R paths (`icons/` 31, misc 71). Including them reproduces
the fleet's **11,391**.

## 5. Strict ten-criterion verdict

| # | criterion | verdict |
|---|---|---|
| 1 | no unknown | **PASS** — 2,406/2,406 attributed, 0 present in symbols |
| 2 | no unexplained | **PASS** — every GAP row carries one of three reason codes |
| 3 | no ambiguous | **FAIL** — 217 rows still `ambiguous-name-only` (111 resolved by `namespace-reach`) |
| 4 | no absent | **PASS** — 0 dangling |
| 5 | both directions | **PASS** — production→test 0; test→test 1,151 correctly bound |
| 6 | all kinds implemented | **PASS** — ggproto landed, `extends` 9 → 18 |
| 7 | resolved correctly | **PASS** — 0.558%, falsified checker, no known structural blind spot |
| 8 | no regex | **PASS** — 0 live regex in the R analyzer |
| 9 | perf | **PASS** — 809 files, 0 errors |
| 10 | coverage stated | **PASS** — both conventions recorded |

**9 of 10.** The single failure is **criterion 3**: 217 rows still rest on a name-uniqueness tiebreak
with no per-row basis. R's *gap* is closed and its *accuracy* is defensible; its *ambiguity* is not
yet resolved, and that is the one remaining piece of work.
