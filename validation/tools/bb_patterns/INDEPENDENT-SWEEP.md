# Independent sweep — every parameter exercised, 2026-12-09

Run by the lane owner against the current tree, after PATT-010/013/015/016/007 landed.
Two corpora: the generated `work/allscope` fixture (small, exact) and the live SampleApp
index (5,711 files, the census under discussion). Commands are reproducible verbatim.

## Parameter matrix

| parameter | values exercised | observed | verdict |
|---|---|---|---|
| `scope` | `orphaned`, `all` | orphaned → 13 candidates; all → 15 findings (adds `god-class`, `long-parameter-list`) | correct |
| `limit` | **0**, 3, **500** | `0` → census 13, page 0, "raise `limit` to see more"; `500` → all 13 shown; census IDENTICAL at all three | correct — `limit` bounds the page, never the census |
| `includeOrphaned` | `false` (all scope) | 15 → 13 orphans + 2 anti-patterns → `false` gives **2** (the anti-patterns only) | correct |
| `includeAntiPatterns` | `false` (all scope) | 15 → **13**, exactly the 2 anti-patterns removed | correct |
| `includeFramework` | `true` / `false` | allscope: **no change** — that fixture has zero framework findings, which is honest, not ignored; SampleApp: 7,861 → **7,825**, exactly `framework-detected=36` removed | correct |
| `confidenceThreshold` | 0, **0.6** | 13 → **12**, and the removed one is the 0.5-confidence `orphaned_file` (file findings score 0.3–0.5, symbol findings 0.4–0.7) | correct |
| `timeBudgetMs` | **1**, **0**, default | `1` → **UNSCANNED**, "NO candidate set was produced", `[scan-budget: PARTIAL]`, `Did NOT run: usageChannels, nameChannel, fileCoverage, callResolution, referencedFiles, importResolution`; `0` → complete, no clock bound; default 60000 → complete | correct — and note `callResolution` appears in the skip list, so PATT-016's phase is honestly declared when it does not run |
| `history` | `true` | returns a `runs[]` envelope with id/projectId/kind/status/engineVersion | correct |
| `recordRun` | (gated separately) | asserted by `script/m20/verify-patterns-pagination-history.ts` | correct |

## What the sweep found that the gates did not

Nothing broken. Two things worth stating:

1. **A small fixture cannot distinguish `includeFramework:false` from a no-op.** The
   allscope fixture has no framework findings, so the flag "did nothing" and "worked
   perfectly" are the same observation. That is why the check was repeated on SampleApp,
   where 36 findings exist and the count moves by exactly 36. Any future gate for this
   flag must use a corpus WITH framework findings.
2. **`NONE MEASURED` fires exactly as designed.** On the small fixture the
   `[call-resolution:]` line reads
   `NONE MEASURED — no language produced 100+ named usage edges, so how much of this graph
   the census rests on is UNESTABLISHED` rather than printing a 100% rate from four rows
   and implying confidence. That is the PATT-016 threshold doing its job.

## Gates green on this tree

```
script/m13/verify-patterns-orphans.ts        P3: VERIFIED (22/22 passed, 5 negatives)
script/m13/verify-patterns-scale.ts          P4: VERIFIED (20/20 passed, 9 negatives)
script/m64/verify-patterns-evidence-gate.ts  M64.P1: PASS (45/45)
script/m20/verify-patterns-parameter-scan.ts PATTERNS P1: PASS
```

Each of the four checks this lane added this session was shown RED on a planted mutant
before it was accepted: P4i (cascade), P4m (import fallback), P4o/P4p (call-resolution
line), P4l (importResolution named in the skip list).
