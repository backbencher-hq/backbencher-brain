# dart — the three narrower repositories, whole population, index arm

Date: 2026-12-04. Instrument: `npx tsx script/m14/incoming-gate.ts dart dart 0 --repo=<r> --index`
with `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories`. Every log here reports
`parse failures: 0   degraded (regex fallback): 0`, so each is a measuring run.

## What this IS

A **complete** measurement of three of dart's six repositories — 1,633 of the 33,737 admitted files.
Each repository is measured as a WHOLE POPULATION (no slicing, `maxFiles=0`), so per-kind counts here
are not a chunk's and not a stride's.

## What this is NOT

It is **not** the lane's whole population. dart-sdk (25,727) and flutter-packages (4,028) and
sampleapp (2,349) — 32,104 files — are NOT in it. Per-kind counts summed across only these three
files must never be written into the declaration's `__byKind`, because clause 6's counts are checked
against a run over the DECLARED population and a partial sum would be refused by name.

## TABLE 1, per kind, per repository

    kind           dart-http    riverpod  nvim-treesitter       TOTAL
    calls               4872       12205                1       17078
    imports             1323        3665                0        4988
    extends              212        4631                0        4843
    implements           126         244                0         370
    uses                9544       25839                2       35385
    references          1538       15126                0       16664
    contains            2595       18208                5       20808
    instantiates        1054        7475                1        8530
    overrides            210        5506                0        5716
    exports              103          51                0         154
    decorates              0           0                0           0
    renders               10        1786                0        1796
    mixes_in              19        1154                0        1173
    part_of               14         550                0         564
    EDGES                                                     118069

## The one thing this measurement decides

**13 of 14 kinds are non-zero on a clean population run**, and `decorates` is the only zero. That
zero is not a language limit: the pinned grammar carries an `annotation` node (527 ids, 515 distinct,
measured by execution) and the analyzer publishes annotations as `references` — `grep -c Decorates
src/ast/real-dart-analyzer.ts` is 0. See `dart-kind-expressibility-probe-2026-12-04.json`.

## The remaining price

The other 32,104 files (dart-sdk 25,727 · flutter-packages 4,028 · sampleapp 2,349) need the HEAVY arm:
113 slices at width 300, ~22 s each, ~42 minutes of compute. That is the outstanding work, and no
count in the declaration may be written until it is done.
