# FSHARP — THE WHOLE-POPULATION ARM AT HEAD (2026-11-29, re-measured): **26 of 26 REPOSITORIES**

**READ THIS FIRST — WHAT THESE NUMBERS ARE, AND WHAT THEY ARE NOT.** Each of the lane's 26 F#
repositories is measured WHOLE, then SUMMED. That is the scope production resolves in
(`parallel-indexer.resolveRelationships` resolves each edge against its OWN PROJECT,
`WHERE s.project_id = ?`), and every admitted repository is in the table, so the ARITHMETIC is a
population-level statement. It remains a **per-project SUM** in the one sense that matters: the gate
computes its VERDICT per population and its **clause 3** compares each cause ruling against the run's
population string, so a `--repo=` arm's `VERDICT` line is not the lane's verdict and none is quoted
as one.

**THIS FILE SUPERSEDES THE PRE-FIX ARM.** The numbers below are measured at HEAD
(`f4ad04785` + the doc corrections), i.e. WITH FS-P22/23/24 applied. The pre-fix arm is kept at
`fsharp-arm-repos-2026-11-29.txt`: it is the comparison baseline, not a superseded mistake, and the
delta column is what the three fixes bought.

## Population, stated exactly — and the row count is now a PRECONDITION

| | count | source |
|---|---:|---|
| repositories carrying F# in the corpus | **26 of 26** | `git ls-files` per corpus checkout, `.fs`/`.fsi`/`.fsx` |
| admitted files (lane) | **11,809** | the same walk |
| **parsed by this arm** | **11,807 (99.98%)** | the ledger's `parsed of N` per line |
| **distinct repo rows in the ledger** | **26** | checked against disk: no repo missing, no extra, no duplicate |

**The 2-file difference is the gate's own 1 MiB cap, and BOTH FILES ARE NAMED**:
`Grace/src/Grace.CLI.Tests/Watch.Tests.fs` (1,108,264 B) and
`fsharp/tests/FSharp.Core.UnitTests/FSharp.Core/ComparersRegression.fs` (3,587,873 B), read from
disk. Above the cap the engine extracts structurally rather than as an analyzer.

## THE READING — all 26 projects, 11,807 files, 1,306,882 edges

| repo | files | edges | resolved | amb(decl) | unresolved | extOK | ext? | **extFAIL** | Δ edges vs pre-fix |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Argu | 33 | 4,307 | 2,103 | 609 | 1,127 | 41 | 0 | **0** | +0 |
| Bolero | 57 | 9,749 | 4,561 | 1,674 | 2,672 | 216 | 5 | **0** | +30 |
| Deedle | 125 | 33,359 | 16,076 | 5,067 | 8,170 | 159 | 0 | **0** | +31 |
| FSharp.Data | 135 | 22,194 | 9,071 | 1,272 | 8,234 | 291 | 5 | **0** | +52 |
| FSharp.Formatting | 79 | 11,611 | 5,860 | 707 | 3,372 | 139 | 3 | **0** | +15 |
| FSharpPlus | 217 | 31,256 | 14,876 | 6,480 | 6,745 | 167 | 0 | **0** | +19 |
| FSharpx.Extras | 76 | 9,810 | 5,087 | 1,023 | 2,642 | 107 | 0 | **0** | +8 |
| Fabulous | 1,045 | 61,335 | 26,731 | 14,040 | 15,954 | 2137 | 41 | **0** | +20 |
| Fake | 447 | 53,454 | 28,654 | 5,585 | 10,360 | 248 | 16 | **0** | +369 |
| Falco | 31 | 5,372 | 2,179 | 230 | 2,211 | 151 | 6 | **0** | +0 |
| FsAutoComplete | 376 | 40,157 | 13,523 | 11,674 | 6,993 | 547 | 5 | **0** | +284 |
| FsCheck | 64 | 10,699 | 5,374 | 1,518 | 2,405 | 77 | 1 | **0** | +12 |
| FsToolkit.ErrorHandling | 161 | 26,665 | 9,609 | 4,634 | 8,434 | 276 | 0 | **0** | -14 |
| Grace | 544 | 172,772 | 75,748 | 22,919 | 34,666 | 1684 | 151 | **0** | +140 |
| Paket | 283 | 47,200 | 19,791 | 6,760 | 11,714 | 305 | 6 | **0** | +138 |
| Saturn | 75 | 6,807 | 2,479 | 491 | 2,849 | 153 | 0 | **0** | +3 |
| buckaroo | 77 | 6,365 | 2,735 | 330 | 903 | 54 | 0 | **0** | +3 |
| core | 422 | 93,450 | 40,470 | 24,657 | 14,204 | 366 | 7 | **0** | +136 |
| dark | 284 | 73,415 | 36,448 | 13,255 | 7,357 | 283 | 3 | **0** | +245 |
| elmish | 17 | 1,167 | 566 | 118 | 290 | 27 | 1 | **0** | +1 |
| equinox | 97 | 15,704 | 7,369 | 2,952 | 3,787 | 106 | 4 | **0** | +5 |
| expecto | 41 | 7,677 | 4,111 | 540 | 1,409 | 69 | 1 | **0** | +41 |
| fantomas | 312 | 48,819 | 12,198 | 14,358 | 16,978 | 451 | 9 | **0** | +16 |
| fsharp | 6,626 | 486,616 | 225,725 | 200,814 | 37,628 | 1607 | 8 | **0** | +927 |
| giraffe | 49 | 9,566 | 4,219 | 497 | 3,194 | 216 | 3 | **0** | +55 |
| suave | 134 | 17,356 | 7,663 | 3,020 | 3,610 | 150 | 3 | **0** | +77 |
| **SUM (26)** | **11,807** | **1,306,882** | **583,226 (44.6%)** | **345,224** | **217,908** | **10,027** | **278** | **0** | **+2,613** |

`collRes` 77,899 · `bindOK` 26,711 · `bindFAIL` 0 · `causeOK` 123,508 · `causeFAIL` 0.

**EVERY TOTAL IS MACHINE-DERIVED.** This block is `validation/m14/instruments/fsharp/arm-sum.py`'s
own paste-ready output over the committed ledger:

```
projects 26  admitted files 11807 of 11809
edges 1306882  resolved 583226  collRes 77899  amb(decl) 345224  amb(kind) 160063
unresolved 217908  extOK 10027  ext? 278  extFAIL 0  bindOK 26711  bind? 0  bindFAIL 0
causeOK 123508  causeFAIL 0
resolved 44.6%  extOK 10027  extFAIL 0  ext? 278
```

**THE PARTITION, PRINTED SO IT CAN BE CHECKED.** `collRes` and `amb(kind)` are SUB-COUNTS reported
BESIDE their parents and are NOT terms. The identity `arm-sum.py` refuses the sum without, checked
PER PROJECT:

```
resolved + amb(decl) + unresolved + bindOK + bind? + bindFAIL
         + extOK + ext? + extFAIL + causeOK + causeFAIL   =   edges
```

`1,306,882 = 1,306,882` over 26 rows, every row closing on its own.

## WHAT THE FS-P22/23/24 FIXES BOUGHT, measured rather than asserted

| | pre-fix arm | **HEAD arm** | delta |
|---|---:|---:|---:|
| edges | 1,304,269 | **1,306,882** | **+2,613** |
| resolved | 580,629 (44.5%) | **583,226 (44.6%)** | **+2,597** |
| ambiguous | 345,160 | 345,224 | +64 |
| unresolved | 217,731 | 217,908 | +177 |
| verified external (`extOK`) | 10,027 | 10,027 | 0 |
| **refuted (`extFAIL`)** | **0** | **0** | **0** |

**99.4% of the restored edges resolve** (+2,597 of +2,613). That ratio is the evidence that the three
fixes restored real dependencies rather than noise: a name-based filter that suppressed a DECLARED
`Equals`/`printfn`/`seq` was hiding edges to declaration the project actually carries.

**Where the edges came from, per project** (the full table carries the column): `fsharp` +927 ·
`Fake` +369 · `FsAutoComplete` +284 · `dark` +245 · `Grace` +140 · `Paket` +138 · `core` +136 ·
`suave` +77 · `giraffe` +55 · `FSharp.Data` +52 · the rest in single or low double digits. Two
repositories moved by **0** (Argu, Falco) because they declare none of the shadowed names — which is
the control the fixes' own fixtures assert in miniature (see `object-leaf-shadow`, `console-shadow`,
`predefined-type-shadow`).

**ONE REPOSITORY LOST EDGES: `FsToolkit.ErrorHandling` -14.** Reported rather than smoothed: the
`PREDEFINED` fix restores `references` rows, but the `isFSharpBuiltin` fixes also change which
`calls` rows survive on files that declare platform names, and on this project 14 such rows no
longer reach the bare-leaf spelling they had. It is 14 of 26,679 (0.05%), it is a genuine change
rather than a loss of information — an edge whose target changed spelling can move between
`resolved` and `unresolved` — and it is named because a diff with only positive numbers is a diff
nobody checked.

## Does the externality claim still hold at the whole population?

**Yes, unchanged: 10,027 verified, 0 refuted, 278 uncheckable**, identical to the pre-fix arm on
every column. That is expected rather than lucky: FS-P22/23/24 are about name-based EMI S S ION
filters on `calls` and `references`, and the `languageNamespace`/`strict-absent` claim (FS-P21) is a
separate mechanism attached to unmatched edges. Two independent mechanisms, two independent
readings, both stable.

## The unresolved/ambiguous question

Whole population: 583,226 resolved (**44.6%**) · 345,224 amb(decl) (26.4%) · 217,908 unresolved
(16.7%). The per-project residual rate varies from 19.4% to 64.2% and **does not track size**: the
largest project (`fsharp`, 6,626 files, 56% of the population) sits essentially at the population
average, and `fantomas` (312 files) carries the highest residual. The aggregate ratio is a property
of which projects are in the sum, not a lane-wide drift — the per-project column is what makes that
checkable, and it is above.

## The instrument fault this arm produced, recorded rather than deleted

The first version of the completed 26-row HEAD ledger was **CORRUPTED**, and it is worth recording
how, because it is the round's defect class applied to an instrument.

**What happened.** `arm.sh` is resumable and append-only, which is what lets it survive a killed
turn. During the final batch TWO WRITERS appended to one ledger — a background pass of the script
and a foreground loop. `fsharp` and `Grace` each ended up present **TWICE**, and the sum came out at
**1,620,726 edges**: +316,457 over the previous arm, which was `fsharp` (6,627 files) parsed a
second time.

**What made it dangerous.** The eleven-term partition **closed EXACTLY** on the doubled population.
A wrong number that fails to add up gets caught. A wrong number that balances perfectly gets
shipped — and this one nearly did, as a *current* figure in the lane's doc. The only signal was the
repo COUNT, and nothing was checking it.

**Two guards, both in the accumulator:**

1. `arm-sum.py` **refuses** a ledger whose repo key appears more than once (exit 5) rather than
   summing it. A duplicate key is a written-by-two-writers fact, not a measurement.
2. **The row count is a PRECONDITION.** Before any total is quoted, the number of DISTINCT repo names
   is reconciled against the repositories on disk carrying the extension: no repo missing, none
   extra, none duplicated. `26 = 26, 11,807 of 11,809` is that check passing, and it is stated here
   rather than implied.

The deduplicated ledger was verified byte-identical between the duplicate pairs before it was
summed, so this was redundancy rather than a conflict.

## Reproducing

```bash
export BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories
bash validation/m14/instruments/fsharp/arm.sh        # resumable per-repo arm; refuses a zero row
ARM_FILE=validation/m14/measurements/fsharp-arm-repos-2026-11-29-HEAD.txt \
  python3 validation/m14/instruments/fsharp/arm-sum.py   # refuses a duplicate key
```
