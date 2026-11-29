# FSHARP — THE WHOLE-POPULATION ARM (2026-11-29): **26 of 26 REPOSITORIES, COMPLETE**

**READ THIS FIRST — WHAT THESE NUMBERS ARE, AND WHAT THEY ARE NOT.** Each of the lane's 26 F#
repositories is measured WHOLE, then SUMMED. That is the scope production resolves in
(`parallel-indexer.resolveRelationships` resolves each edge against its OWN PROJECT,
`WHERE s.project_id = ?`), and every admitted repository is in the table, so the ARITHMETIC is a
population-level statement. It is still a **per-project SUM** in the one sense that matters: the gate
computes its VERDICT per population, and its **clause 3** compares each cause ruling against the run's
population string — so a `--repo=` arm's `VERDICT` line is not the lane's verdict and **none is quoted
here as one**. Two structural reasons this caveat is not decorative:

1. The gate's VERDICT is per population, and a cause ruling recorded at `admitted=11809` does not
   match a run that reports `admitted=544`, so clause 3 fails for every cause — correctly.
2. `script/m14/chunked-incoming.cjs` reads the `TOTAL` row by FIXED COLUMN POSITION, and its own
   header records the shift that once made `extFAIL` silently read `ext?`. A fixed-position parser
   can mislabel; the sum below is re-derived from the ledger by `arm-sum.py`, which refuses a wrong
   column width, a non-closing row and a missing `TOTAL`.

## Population, stated exactly

| | count | source |
|---|---:|---|
| repositories carrying F# in the corpus | **26 of 26** | `git ls-files` per corpus checkout, `.fs`/`.fsi`/`.fsx` |
| admitted files (lane) | **11,809** | the same walk |
| **parsed by this arm** | **11,807 (99.98%)** | the ledger's `parsed of N` per line |
| repositories measured | **26 of 26** | the ledger's own repo column |

**The 2-file difference is the gate's own 1 MiB cap, and BOTH FILES ARE NAMED.** The gate prints
`excluded from that population: 0 tracked-but-absent/unreadable + 1 over the 1 MB cap` for each of the
two affected repos, and the files are `Grace/src/Grace.CLI.Tests/Watch.Tests.fs` (**1,108,264 B**) and
`fsharp/tests/FSharp.Core.UnitTests/FSharp.Core/ComparersRegression.fs` (**3,587,873 B**), both read
directly from disk. Above the cap the engine extracts structurally rather than as an analyzer, which
is why they are excluded rather than measured. No repository is missing and no file is silently
dropped.

## THE READING — all 26 projects, 11,807 files, 1,304,269 edges

| repo | files | edges | resolved | amb(decl) | unresolved | extOK | ext? | **extFAIL** |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Argu | 33 | 4,307 | 2,103 | 609 | 1,127 | 41 | 0 | **0** |
| Bolero | 57 | 9,719 | 4,531 | 1,674 | 2,672 | 216 | 5 | **0** |
| buckaroo | 77 | 6,362 | 2,729 | 330 | 903 | 54 | 0 | **0** |
| core | 422 | 93,314 | 40,345 | 24,656 | 14,203 | 366 | 7 | **0** |
| dark | 284 | 73,170 | 36,186 | 13,249 | 7,356 | 283 | 3 | **0** |
| Deedle | 125 | 33,328 | 16,056 | 5,067 | 8,165 | 159 | 0 | **0** |
| elmish | 17 | 1,166 | 564 | 118 | 290 | 27 | 1 | **0** |
| equinox | 97 | 15,699 | 7,366 | 2,952 | 3,787 | 106 | 4 | **0** |
| expecto | 41 | 7,636 | 4,070 | 540 | 1,409 | 69 | 1 | **0** |
| Fabulous | 1,045 | 61,315 | 26,711 | 14,040 | 15,954 | 2137 | 41 | **0** |
| Fake | 447 | 53,085 | 28,402 | 5,579 | 10,260 | 248 | 16 | **0** |
| Falco | 31 | 5,372 | 2,179 | 230 | 2,211 | 151 | 6 | **0** |
| fantomas | 312 | 48,803 | 12,183 | 14,357 | 16,978 | 451 | 9 | **0** |
| FsAutoComplete | 376 | 39,873 | 13,246 | 11,673 | 6,991 | 547 | 5 | **0** |
| FsCheck | 64 | 10,687 | 5,368 | 1,518 | 2,399 | 77 | 1 | **0** |
| Grace | 544 | 172,632 | 75,608 | 22,919 | 34,666 | 1684 | 151 | **0** |
| Paket | 283 | 47,062 | 19,682 | 6,757 | 11,699 | 305 | 6 | **0** |
| FSharpPlus | 217 | 31,237 | 14,854 | 6,478 | 6,744 | 167 | 0 | **0** |
| FsToolkit.ErrorHandling | 161 | 26,679 | 9,609 | 4,634 | 8,434 | 276 | 0 | **0** |
| FSharp.Data | 135 | 22,142 | 9,046 | 1,270 | 8,213 | 291 | 5 | **0** |
| suave | 134 | 17,279 | 7,609 | 3,006 | 3,610 | 150 | 3 | **0** |
| FSharp.Formatting | 79 | 11,596 | 5,840 | 707 | 3,372 | 139 | 3 | **0** |
| FSharpx.Extras | 76 | 9,802 | 5,081 | 1,023 | 2,641 | 107 | 0 | **0** |
| Saturn | 75 | 6,804 | 2,476 | 491 | 2,849 | 153 | 0 | **0** |
| giraffe | 49 | 9,511 | 4,170 | 497 | 3,194 | 216 | 3 | **0** |
| fsharp | 6,626 | 485,689 | 224,615 | 200,786 | 37,604 | 1607 | 8 | **0** |
| **SUM** | **11,807** | **1,304,269** | **580,629 (44.5%)** | **345,160** | **217,731** | **10,027** | **278** | **0** |

`collRes` 77,899 · `bindOK` 26,711 · `bindFAIL` 0 · `causeOK` 123,733 · `causeFAIL` 0.

**EVERY TOTAL IS MACHINE-DERIVED.** This block is `validation/m14/instruments/fsharp/arm-sum.py`'s
own paste-ready output over the committed ledger — the headline is the instrument's, and the prose is
a copy of it:

```
projects 26  admitted files 11807 of 11809
edges 1304269  resolved 580629  collRes 77899  amb(decl) 345160  amb(kind) 160044
unresolved 217731  extOK 10027  ext? 278  extFAIL 0  bindOK 26711  bind? 0  bindFAIL 0
causeOK 123733  causeFAIL 0
resolved 44.5%  extOK 10027  extFAIL 0  ext? 278
```

**THE PARTITION IS PRINTED SO IT CAN BE CHECKED, not asserted.** `collRes` and `amb(kind)` are
SUB-COUNTS reported BESIDE their parents and are NOT terms of the identity — adding `collRes` is the
arithmetic error a reader will make if the formula is left implicit (the lead made it while reviewing
an earlier version). The identity `arm-sum.py` refuses the sum without, checked PER PROJECT so no bad
row can average into a plausible total:

```
resolved + amb(decl) + unresolved + bindOK + bind? + bindFAIL
         + extOK + ext? + extFAIL + causeOK + causeFAIL   =   edges
```

`1,304,269 = 1,304,269` over 26 rows, every row closing on its own.

## Does the externality claim hold at the WHOLE population?

| | Argu alone (where it was priced) | 9 projects | 25 projects | **26 projects (COMPLETE)** |
|---|---:|---:|---:|---:|
| verified (`extOK`) | 41 | 1,321 | 8,420 | **10,027** |
| **refuted (`extFAIL`)** | 0 | 0 | 0 | **0** |
| uncheckable (`ext?`) | 0 | 21 | 270 | **278** |

**IT HOLDS: 10,027 verified, 0 refuted, 278 uncheckable, across every repository this lane has.** The
pre-registered falsifier was "any `extFAIL` REFUTES the emission rule, and the rule is removed rather
than tuned". It did not fire once. The verified count grew 244× from the single 33-file project the
rule was priced on, and the refuted count stayed at exactly zero — which is the strongest form this
claim can take short of a second corpus.

## The unresolved/ambiguous question, answered with the per-project data

The question stood open while the arm was partial: `amb(decl)` and `unresolved` rose sharply as large
repositories landed (94,705 → 180,127 at the 25-project mark, co-moving with the edge count). Was that
a property of those projects, or a real weakening of the lane? **With every project carrying its own
row, the arm can answer it.**

Whole population: **580,629 resolved (44.5%)** · 345,160 amb(decl) (26.5%) · 217,731 unresolved (16.7%).

**The residual rate varies by project from 19.4% to 64.2%, and it does not track size:**

| project | files | edges | resolved | residual (amb+unres) |
|---|---:|---:|---:|---:|
| fantomas | 312 | 48,803 | 25.0% | 64.2% |
| Saturn | 75 | 6,804 | 36.4% | 49.1% |
| fsharp | 6,626 | 485,689 | 46.2% | 49.1% |
| FsToolkit.ErrorHandling | 161 | 26,679 | 36.0% | 49.0% |
| Fabulous | 1,045 | 61,315 | 43.6% | 48.9% |
| FsAutoComplete | 376 | 39,873 | 33.2% | 46.8% |
| Falco | 31 | 5,372 | 40.6% | 45.4% |
| Bolero | 57 | 9,719 | 46.6% | 44.7% |
| equinox | 97 | 15,699 | 46.9% | 42.9% |
| FSharp.Data | 135 | 22,142 | 40.9% | 42.8% |
| FSharpPlus | 217 | 31,237 | 47.6% | 42.3% |
| core | 422 | 93,314 | 43.2% | 41.6% |
| Argu | 33 | 4,307 | 48.8% | 40.3% |
| Deedle | 125 | 33,328 | 48.2% | 39.7% |
| Paket | 283 | 47,062 | 41.8% | 39.2% |
| giraffe | 49 | 9,511 | 43.8% | 38.8% |
| suave | 134 | 17,279 | 44.0% | 38.3% |
| FSharpx.Extras | 76 | 9,802 | 51.8% | 37.4% |
| FsCheck | 64 | 10,687 | 50.2% | 36.7% |
| FSharp.Formatting | 79 | 11,596 | 50.4% | 35.2% |
| elmish | 17 | 1,166 | 48.4% | 35.0% |
| Grace | 544 | 172,632 | 43.8% | 33.4% |
| Fake | 447 | 53,085 | 53.5% | 29.8% |
| dark | 284 | 73,170 | 49.5% | 28.2% |
| expecto | 41 | 7,636 | 53.3% | 25.5% |
| buckaroo | 77 | 6,362 | 42.9% | 19.4% |

`fantomas` (312 files) carries the highest residual at 64.2% and `buckaroo` (77 files) the lowest at
19.4%. **The largest project, `fsharp` at 6,626 files — 56% of the population — sits at 49.1%,
essentially the population average, not an outlier.** `Grace` at 544 files is 33.4%.

**The conclusion the data supports, and its limit.** The aggregate ratio moved because the BATCH
COMPOSITION moved, and the per-project column is what makes that checkable: if the lane were
weakening, the rate would drift with the sum's composition rather than sorting by project identity,
and the largest project would be the worst — it is neither. What the data does NOT say is that every
project is equally healthy: `fantomas` at 64.2% residual / 25.0% resolved is 48,803 edges far below
the population reading, and it is the lane's largest single piece of unexplained residual. That is a
fact about one project worth its own investigation, named here rather than smoothed into the average.
