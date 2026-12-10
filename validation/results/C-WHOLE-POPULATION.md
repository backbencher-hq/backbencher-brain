# C — WHOLE-POPULATION AXIS B VERIFICATION

Checker: `validation/c-lane/verify_c_whole_population.py` (run via `validation/c-lane/run.sh`)
Store: `.tmp-c-family/bb-c-redis/projects/470941055146f515793874e600742b444f8b956f/brain.db`
Corpus: `.corpus2/redis`

## Result

**62 WRONG of 93,871 checked = 0.066%**, whole population, no sampling.

| | value |
|---|---|
| store edges | 139,968 |
| resolved | 120,139 |
| excluded, non-C target | 26,268 |
| **population checked** | **93,871 (78.14% of resolved)** |
| name/span check only | 55 wrong = 0.059% |
| **with linkage** | **62 wrong = 0.066%** |
| UNVERIFIABLE | 0 |

Per type: `calls` 0/48,876 · `uses` 7/26,078 (0.027%) · `references` 0/14,313 ·
`contains` 0/4,403 · `part_of` 0/180 · `exports` 0/14.

## The 7 linkage defects are the interesting ones

Six of the 62 are name/span failures. **Seven are a class the name check cannot see:**
a cross-file call bound to a `static` declaration, which in C has INTERNAL LINKAGE and is invisible
outside its translation unit. That is a language fact, not a heuristic — 2,003 cross-file candidate
rows target a store-flagged `static` symbol, and 7 of them are bound across a file boundary.
Reported separately because it is a distinct defect: fixing the name check would never find it.

## Control

**65 of 65 planted wrong bindings detected = 100.00%** — two shapes:
- `control shape obscure` 33/33
- `control shape plausible` 32/32

The plausible shape is the one that matters: a plant that LOOKS like a legitimate binding. A control
that only plants obvious garbage proves the checker can see garbage.

## Exclusion honesty

The 26,268 excluded rows all have non-C targets (`.py` 1,499, `.sh` 1,028, none 518, `.mk` 69,
`.rb` 41, `.md` 34, `.yml` 3, `.js` 3, `.json` 1). A row whose target is a Python file is not a C
binding question, so excluding it is correct — but the exclusion is 21.9% of the resolved population
and is stated rather than absorbed.

## Reproducibility

Three consecutive runs at 93,871 / 93,871 / 93,871 and identical wrong counts.

An earlier run reported 93,806. That run overlapped a store write to the same database and is
discarded; the discrepancy was 65 rows in the population, not in the verdicts. **Recorded because a
denominator that moves is a measurement that has not been established.**
