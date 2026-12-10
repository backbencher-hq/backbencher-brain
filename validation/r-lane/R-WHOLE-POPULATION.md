# R — WHOLE-POPULATION WRONG RATE

**Request id `B-14`.** The third of three languages the owner named that §21 declared complete while
holding **no wrong-rate at all**. Scala and solidity were measured earlier today; this closes the set.

**Date:** 2026-12-10 · **Corpus:** ggplot2 (`.corpus3/r-ggplot2`, 360 `.R`) ·
**Store:** `.tmp-r-lane/…/brain.db` — 24,959 edges, 19,500 resolved, 2,605 R-source rows examined.

**Result: 460 WRONG of 2,411 decided = 19.079%.** UNVERIFIABLE 194 (7.45%), never counted as OK.

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| calls | 2,017 | 1,392 | **449** | 176 | 1,841 | **24.389%** |
| uses | 453 | 440 | **11** | 2 | 451 | **2.439%** |
| implements | 69 | 67 | 0 | 2 | 67 | 0.000% |
| contains | 53 | 39 | 0 | 14 | 39 | 0.000% |
| extends | 9 | 9 | 0 | 0 | 9 | 0.000% |
| references | 4 | 4 | 0 | 0 | 4 | 0.000% |
| **TOTAL** | **2,605** | **1,951** | **460** | **194** | **2,411** | **19.079%** |

**R is the worst wrong-rate in the fleet.** The next worst is ruby at 8.77%.

---

## 1. The defect is one class, and it is not a subtlety

**420 of the 449 `calls` errors are a PRODUCTION file bound to a declaration in a TEST file.**

```
R/coord-munch.R:43       nrow(data)
  bound to  tests/testthat/test-legend-draw.R   nrow <- ceiling(n / 5)
```

R resolves free names lexically: enclosing environment → package namespace → search path. A local
variable declared inside `tests/testthat/test-facet-grid-.R` **cannot** be the callee of `c()` inside
`R/coord-munch.R`. The two files share no environment. The package's tests load the namespace; the
namespace does not load the tests.

Measured on this store: **437 production→test bindings across 32 distinct names** — `c` 256 times,
`all` 43, `nrow` 35, `match` 18, `range` 13. Every one is wrong regardless of what the target's
declaration looks like, and no name-presence test can see it, because the name is right there.

This is the same class as solidity's `Time.timestamp()` binding to `BlockHeaderMock`.

### The checker was wrong twice before the store was

| # | defect | rows mis-scored | fix |
|---|---|---:|---|
| 1 | treated any assignment as non-callable | 589 | `x <- someFactory(...)` may well return a closure — `geom_errorbar <- make_constructor(...)` does, and `make_constructor` ends in `new_function(...)`. Those are now UNVERIFIABLE, not WRONG |
| 2 | `implements` matched the generic as a SUBSTRING | 9 | planting the name `r` matched `constructor.Stat <- function(...)`. An S3 implementation is `generic.class <- function(...)`, so the test is on the **leading dotted segment** only |

Before the fixes this checker reported **25.4%**. After: **19.079%**.

---

## 2. Falsification — PASS on all three arms

| arm | what it proves | result |
|---|---|---|
| **PLANT-TARGET** | 200 OK rows repointed at a different-named declaration | **195 caught as WRONG, 5 refused as UNVERIFIABLE, 0 false passes** |
| **PLANT-TEXT** | 200 OK rows whose cited evidence line was blanked in a corpus copy | **200/200 stopped reading OK, 0 false passes** |
| **CONTROL-OPEN** | unplanted re-read must reproduce the baseline | **2,605/2,605 verdicts identical** |

```
FALSIFICATION: PASS  (target=PASS, text=PASS, control=PASS)
```

### The control was wrong three times, and each is recorded

1. **Same-name plant.** It repointed rows at a same-named declaration in another file. But 5,100 of
   9,166 `uses` rows have their target name declared more than once, and for those types the checker's
   whole contract is name presence — a same-name plant preserves the only evidence the test reads.
   129 phantom false passes.
2. **`contains` and `overrides` included in the text plant.** Neither reads the row's line: `contains`
   is the owner link in the store, `overrides` is the contract header. 110 phantom false passes.
3. **`implements` included in the text plant.** Its verdict comes from the source symbol's own name in
   `brain_symbol`, not the row's line. 9 phantom false passes.

Each of the three was the control being wrong, not the checker. That is now **five instruments in this
campaign that were themselves the broken instrument.**

### A defect falsification found that the numbers never would have

The `implements` substring bug survived the baseline run completely — it reported 0.000% and looked
perfect. Only the plant of a one-character generic (`r`, `y`) exposed it. A checker that has only ever
printed 0% has not been shown to be able to print anything else.

---

## 3. Limitations, stated

- **`contains` is 100% by construction** (39/39) — the owner link is what `contains` means, not a
  correctness claim.
- **176 `calls` rows are UNVERIFIABLE** — the target's declaration is a factory call or an unclassified
  expression, so callability cannot be decided from that line. Not counted as OK.
- **`uses` at 2.439% is probably an undercount** — the same production→test defect will be present in
  `uses` rows, and the checker applies the scoping rule only to `calls`.
- **One corpus.** ggplot2 is 360 R files. A second corpus has not been measured.

---

## 4. The fix this implies (not done here)

The guard belongs in the resolver, not the checker: **a free name resolved across a namespace boundary
that R's scoping cannot cross must be refused.** Production→test is the measured case; the same rule
covers test→production unless the package is attached at test time.

Expected effect if wired: **420 of the 449 `calls` errors are this class**, so the R `calls` rate would
fall from 24.389% toward the residual, and `uses` would move too.

---

## 5. Reproduce

```bash
python3 validation/r-lane/verify_r_whole_population.py \
  --db .tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db \
  --corpus .corpus3/r-ggplot2 --json validation/r-lane/results.json

python3 validation/r-lane/falsify_r_checker.py \
  --db .tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db \
  --corpus .corpus3/r-ggplot2 --n 200 \
  --json validation/r-lane/FALSIFICATION.json    # exit 0 = PASS
```
