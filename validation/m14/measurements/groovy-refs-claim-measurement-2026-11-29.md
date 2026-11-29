# THE `references` RESERVED-ROOT CLAIM — before/after on the census slice

Date: 2026-11-29 · Lane: groovy · Pre-registered falsifier: **`extFAIL` must stay 0.**

## Result: the claim moved exactly the class it was built for, and nothing else

Same 300-file slice as the census, same command shape, before = the previous 300-file probe.

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  bun script/m14/incoming-gate.ts groovy groovy,gvy,gradle 300
→ validation/m14/measurements/groovy-after-refs-claim-300.txt
```

| type | edges | resolved | unresolved | extOK | extFAIL |
| --- | --- | --- | --- | --- | --- |
| references (before) | 3,310 | 71 | 3,231 | **0** | 0 |
| references (**after**) | 3,310 | 71 | **3,160** | **71** | **0** |
| imports (before) | 2,946 | 0 | 132 | 2,810 | 0 |
| imports (**after**) | 2,946 | 0 | 132 | 2,810 | 0 |
| **TOTAL (before)** | 18,936 | 3,952 | 10,718 | 3,296 | 0 |
| **TOTAL (after)** | 18,936 | 3,952 | **10,647** | **3,367** | **0** |

## What the numbers establish

1. **THE PREDICTION WAS EXACT: 71 rows.** The census measured 71 dotted `references` rows naming
   `java` (53) / `jakarta` (15) / `javax` (3), and the claim certified **71**. Nothing else moved — the
   `imports` row is byte-identical, every other type is identical. A claim that moved more than its
   census would be a claim reaching rows it did not measure.
2. **`extFAIL` 0 — the pre-registered falsifier did not fire.** No row was refuted. Clause 4 stays green.
3. **RESOLVED IS UNCHANGED (71 → 71), which is the safety property, not an absence of effect.** This
   claim can only ever replace an UNRESOLVED row with a verified external one — it cannot displace a
   resolution, because every candidate was already unresolved. That is the measured difference from an
   owner channel (swift's turned 1,583 resolved rows into unresolved); this one has no such direction.
4. **Edges invariant (3,310 → 3,310; TOTAL 18,936 → 18,936)** — the claim adds no edge and removes none.
5. Clause 1 still FAILS on the slice (11,613 ambiguous/unresolved), which is correct and expected: 71
   rows of a 302,251-row residual does not make a lane pass. This is a named, counted, safe reduction,
   not a claim of victory.

## Population projection

The slice is 300 of 8,102 files (3.7%). At that density the claim covers **≈1,900 rows at population
scale** — consistent with the lead's figure. This is a projection from a slice and is labelled as one;
Step 3's arm is what would replace it with a measured number if the budget allows.
