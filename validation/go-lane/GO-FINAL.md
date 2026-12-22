# GO — FINAL STATE

**Measured 2026-12-15 on the live nomad store after four posts.** Every number below is a measurement.

```
go 314,300 edges = 128,823 resolved + 61,190 external + 116,824 by_design + 7,463 GAP
   CONTRACT PASS (128,823 + 61,190 + 116,824 + 7,463 = 314,300)
   coverage 50.9% RAW
```

| cell | start of campaign | final | delta |
|---|---:|---:|---:|
| GAP | 33,866 | **7,463** | **−26,403** |
| resolved | — | 128,823 | — |
| external | — | 61,190 | — |
| by_design | — | 116,824 | — |
| imports GAP | 5,119 | **0** | −5,119 |
| coverage | 36.3% | **50.9%** | +14.6 pts |

## The six units, and the exact delta each produced

| unit | commit | measured effect |
|---|---|---|
| package disposition (imports) | `bfa519f4b` | imports GAP 5,119 → 0 |
| stdlib-promoted methods | — | resolved **+1,150** (predicted 1,150) |
| same-package reachability (r1 gauge) | — | resolved **+19,187** |
| same-package rebind | `bb1ccb785` | resolved **+15,271** (predicted 15,271) |
| external-qualifier disposition | `309e93fdd` | external **+5,962** (predicted 5,962) |
| field-type external | `350a022e9` | external **+165**, GAP **−165** (predicted 165) |

Four of the six landed on the predicted number to the row. The two that moved `resolved` beyond
prediction did so for a reason found by diffing the store, not by reasoning about the code.

## Each remaining GAP family, attributed

|calls 3,970 · uses 2,164 · references 961 · instantiates 366 · contains 2|

- **3,195 undeclared receivers** — the receiver is a local or parameter. MEASURED: only **14.9%** have
  a type readable at the emission site; **55.3%** need a small local-type inference (the dominant shape
  is `for _, tc := range testCases` where `testCases` was declared several statements earlier). The
  store carries no local scope model at all. **Not built, deliberately** — a `receiverType` field would
  serve 15% while calling itself one line.
- **1,660 ambiguous field types** — the field name has more than one declared type project-wide. Refused
  by every pass rather than resolved by picking a winner.
- **814 analyzer-debt rows** — FIXED at emission (`typeExpression`, commit `5908eac15`); they now carry
  a shape.
- **5,119 imports** — correctly by-design. All name `github.com/hashicorp/nomad*`, all 237 directories
  exist. The only honest path is a schema-level package entity, refuted as a lane fix by
  `cleanupOrphanedFkRows` at `schema-ddl.ts:1200`.

## What this lane found that was not a disposition

1. **The `resolved` drop of 36,880** reconciled EXACTLY by diffing stores by policy — and it was
   `refused-r1-bare-leaf-unscoped` (+36,927), not the withdrawal guards, which were identical both
   runs. Four hypotheses (three the lead's, one mine) named the wrong actor.
2. **Go was missing from the package-namespace language list** (`parallel-indexer.ts:4580`:
   kotlin/java/csharp/scala/php). Go has no import between two files of one package, so every
   same-package bare-name binding was refused. +19,187.
3. **14 project symbols were marked external** by a shared first segment (`structs.*` — a stdlib
   top-level name that is also 117 project directories). Owned up to and fixed.
4. **`declared-external-import` was unregistered** in the taxonomy — 6,223 rows store-wide, latent.
5. **The alias hazard**: `log` means `go-hclog` in 110 files and real stdlib `log` in 6.
6. **`typeExpression`** at three emission paths, closing the 814 analyzer-debt rows.

## The rule this lane kept learning

See `GO-ALIAS-HAZARD.md`: **inferring ownership from a NAME instead of reading the evidence that
records it** — four instances in one campaign (shared first segment, namespace suffix, same-file name,
import alias). And its measurement twin: **a number that does not reconcile against the actor you
assumed is telling you the actor is wrong**, which is how the 36,880 drop was solved.
