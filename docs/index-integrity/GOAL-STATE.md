# GOAL STATE — what "done" means and where we are

Rewritten 2026-12-13 01:00. Supersedes the "CURRENT BASELINE" block in the goal text, which
carries pre-round numbers and a `csharp UNKNOWN` row that is no longer true.

## The objective, in one sentence

Make all fifteen languages meet the ten acceptance criteria **simultaneously**, so that every
relationship in every store is either resolved *correctly*, or carries a named, committed
disposition explaining why it is not.

## The ten criteria

1. **NO UNKNOWN** — GAP zero, or every remaining row carries a named disposition
2. **NO UNEXPLAINED** — every unresolved row carries a `bindingPolicy` with a committed module
3. **NO AMBIGUOUS** — ambiguous-only resolutions zero, or a recorded tie-break basis per row
4. **NO ABSENT** — no dangling `target_symbol_id` (currently 0; must stay 0)
5. **BOTH DIRECTIONS** — outbound and inbound per cell
6. **ALL KINDS** — every kind resolved, or ruled undecidable naming the rung (R1/R2/R3)
7. **RESOLVED CORRECTLY** — wrong_rate over DECIDED only, with plant-target/plant-text/control-open
8. **NO REGEX** — no analyzer resolving by text-matching
9. **BEST PERF** — latency recorded, no regression
10. **COVERAGE** — internal coverage stated with every claim

## The contract, which must close on every printed number

```
edges      = resolved + external + by_design + GAP
resolved   = ok + wrong + unverifiable
wrong_rate = wrong / (ok + wrong)          <- DECIDED only, never over resolved
coverage   = resolved / (edges - external) <- INTERNAL only
```

`GAP` is the only column that means "nobody has looked". `external` and `by_design` are RESULTS.

## What is now TRUE that the goal text still says otherwise

| goal text says | actually |
|---|---|
| `csharp UNKNOWN (no store)` | C# has a store: 108,258 edges, 32.4% coverage |
| Top-15 edges 3,124,225 | **4,071,918** after the file-level merge (below) |
| GAP 174,986 | **129,243** and falling |
| kotlin 75.3% | **82.8%** |
| go 33.4% | **36.3%** |
| java 54.5% | **56.7%** |

## The correction that changed every number

The instrument joined each language through `source_symbol_id`. Rows whose source is a **file**
rather than a declaration were silently excluded — **TypeScript by 54.9%, Ruby by 50.9%**, and
every other language by 0–6%. Fixed in `a485cc8a8`; measured in ledger §32. **Every percentage
published before that commit was over a population missing a slice of itself.**

## Where the work stands

**Proven and in stores:** Kotlin 9/10 (`d4922dbe2`), Java GAP 23,394→1,705, Go GAP
33,866→13,801 (live), TypeScript GAP 28,699→5,300 (guards landed, `8e7689d74`), C# root cause
found and probe-measured at 36.19%, Ruby's rate corrected 8.770%→0.931% (verifier defect).

**Not certifiable yet, by criterion:**
- **Kotlin** — crit 5: 5 `decorates` rows are a KIND error needing an analyzer kind mapping that
  is written but not yet in a store
- **R** — store wiped pending rebuild; crits 2, 3 are metadata passes that are written,
  mutation-proven (19/19), and waiting
- **Everyone else** — has not had the ten-criterion test run at all

## The single blocking fact

**Six of eight guards are proven on store copies and live in no store.** A guard that binds
correctly and is never reached is the defect this campaign keeps finding. Until each store
carries its guards, every "DONE" claim rests on rows the code already refuses.

## Order of work

1. **TypeScript re-post** — running now with a 12 GB heap (the 4.2 GB default OOM'd it three times)
2. **Re-post the rest**: Kotlin, Java, Swift, C#, C, R — serial, never concurrent, each verified
   against the contract afterwards
3. **Run the ten criteria per language** and record `criterionStatus` in the registry
4. **Push** — 470+ commits ahead of `origin/main`; this work has survived two machine incidents
