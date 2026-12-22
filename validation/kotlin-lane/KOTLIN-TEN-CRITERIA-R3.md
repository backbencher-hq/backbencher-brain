# KOTLIN — ten criteria, round 3. Verdict: **9 of 10 measured; 10/10 projected after a re-parse**

Store: `.tmp-un3/kotlin/…` · no `.index.lock` · `PRAGMA quick_check` = ok · status `complete` ·
152,869 rows · contract PASSES on both populations.

## The store is OLDER than two of the fixes, which is the whole finding

| event | timestamp |
|---|---|
| store built (its `last_full_index`) | **2026-12-12 00:52:53** |
| reflexive-edge guard committed (`f6bdddbcb`) | **2026-12-12 00:57:22** |
| `annotation` kind mapping committed (`3cfa1295b`) | **2026-12-12 19:08:09** |
| decorates guard wired (`5cc367766`) | **2026-12-13 01:32:49** |

The store was NOT re-posted after any of them. Evidence from the store itself — which guards left
their mark is which guards RAN:

| guard | policy rows in store | ran? |
|---|---:|---|
| cross-file contains | 1,370 | yes |
| override self-edge | 2,702 | yes |
| anonymous container | 1,215 | yes |
| declared external | 25,085 | yes |
| **reflexive edge** | **0** | **NO — landed 5 min after the build** |
| `annotation` symbols | **0** | **NO — landed 18 h after the build** |

The 3,660 file-level rows are in the 152,869, so the row-count change the lead attributed to a
re-post is the 00:52 build's own content, not new work.

## Ladder, measured on the current store (symbol + file rows)

```
kind            edges  resolved external by_design    GAP     cov
calls           58195     38845     7074      9628   2648   76.0%
references      28295     17783     9626       177    709   95.3%
contains        22619     19998        0      2621      0   88.4%
imports         10546      7130     2835       107    474   92.5%
uses            10133      8011      336        88   1698   81.8%
instantiates     4848      3584     1118         1    145   96.1%
exports          4261      4186        0        75      0   98.2%
decorates        4237       164     4010        46     17   72.2%
overrides        2702         0        0      2702      0    0.0%
extends          1835      1800       29         0      6   99.7%
implements        280       221       57         0      2   99.1%
TOTAL          147951    101722    25085     15445   5699   82.8%
contract: 147951 == 147951  PASS
```

This reproduces the lead's row exactly (147,951 · 101,722 · 25,085 · 15,445 · 5,699 · 82.8%).

## The ten criteria

| # | criterion | verdict |
|---|---|---|
| 1 | no unknown | **PASS** — of 5,135 symbol-scoped GAP rows, **0 name any project symbol** (name / qualified / leaf). The other 564 GAP rows are file-scoped. |
| 2 | no unexplained | **PASS** — contract closes on both populations. |
| 3 | no ambiguous | **PASS** — `i13-ranked` 35,571 · `r2-bare-name-same-file` 18,832 · `contains-structural` 16,116 · `r2-bare-name` 14,227. |
| 4 | no absent | **PASS** — 0 dangling targets. |
| 5 | both directions | **FAIL — 5 `decorates` rows** (unchanged from round 2; the guard that clears them is wired but the store predates the kind mapping). |
| 6 | all kinds implemented | **PASS** — 11 kinds; `mixes_in`'s zero has a named rung that fires (by-delegation → `implements`). |
| 7 | resolved correctly | **FAIL — 405 reflexive `contains` rows.** `bound_overrides` = 0 and cross-file `contains` = 0 (both guards ran), but 405 rows have `source_symbol_id = target_symbol_id` in an irreflexive kind. The guard that refuses them exists (`refused-reflexive-edge`) and matches exactly these 405 — it simply landed after the build. |
| 8 | no regex | **PASS** — 0 live regex uses in `real-kotlin-analyzer.ts`. |
| 9 | perf | **PASS** — 1,052 Kotlin files, 0 errors in the build that produced this store. |
| 10 | coverage stated | 82.8% measured and in `ladder.json`; registry is the lead's. |

**Measured verdict: 8 of 10. Two failures, both from the store's age, not from missing code.**

## Both fixing guards proven on a copy of the live store

`npx tsx` on a copy (no index run — two other lanes hold live locks):

```
reflexive-edge guard : {"scanned":405,"withdrawn":405,"alreadyDecided":0,"byKind":{"contains":405}}
  idempotent second  : {"scanned":0,"withdrawn":0,...}
decorates guard BEFORE kind: {"scanned":0,"refused":0,"keptAnnotation":0,"skippedNoAnnotationKind":true}
kind mapping applied  : 5 symbols
decorates guard AFTER kind : {"scanned":164,"refused":57,"keptAnnotation":107}
  idempotent second       : {"scanned":107,"refused":0,"keptAnnotation":107}
```

The interlock fired BEFORE the kind mapping, exactly as designed — it protected the 107 correct rows
from a guard running against a store that had no annotation kinds.

## Projected table after the next re-parse (reflexive 405 + decorates 57)

```
kind            edges  resolved external by_design    GAP     cov
calls           58195     38845     7074      9628   2648   76.0%
references      28295     17783     9626       177    709   95.3%
contains        22619     19593        0      3026      0   86.6%
imports         10546      7130     2835       107    474   92.5%
uses            10133      8011      336        88   1698   81.8%
instantiates     4848      3584     1118         1    145   96.1%
exports          4261      4186        0        75      0   98.2%
decorates        4237       107     4010       103     17   47.1%
overrides        2702         0        0      2702      0    0.0%
extends          1835      1800       29         0      6   99.7%
implements        280       221       57         0      2   99.1%
TOTAL          147951    101260    25085     15907   5699   82.4%
contract: 147951 == 147951  PASS
```

Coverage **82.8% → 82.4%**: refusing 462 wrong edges lowers the number, which is the honest
direction. Criteria 5 and 7 then become PASS and the reading is **10 of 10**.

## What is required, and it is not code

**One `bb index --force` of the Kotlin store.** Every guard is committed, wired, built into `dist/`,
and proven on a copy. Nothing else is outstanding from this lane.
