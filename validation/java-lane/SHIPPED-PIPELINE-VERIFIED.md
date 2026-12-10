# SHIPPED PIPELINE RUN — ALL SIX GUARDS FIRED, BEFORE/AFTER ON ONE BASIS

## Receipt

| | |
| --- | --- |
| store | `.tmp-java-lane/bb-ship/projects/4b7814a7…/brain.db` |
| commit | **`08816e43622ce770d2c73d053b0ecfddf3d5b105`** |
| `dist` | 18:22, sha256 `7967ef12…60738` **identical before and after the run** — nothing rebuilt mid-index |
| files / symbols / relationships | 3,309 · 96,687 · 807,197 |
| `BB_EMBEDDING_DISABLED=1` | yes, clean `rm -rf` first, full derive |
| wall clock | **1 h 16 m 18 s** (parse 22m 50s, derive 52m 56s) |
| errors / timeouts | **0 / 0** |
| status | `partial` — 4 post-phases failed on missing `dist` chunks, the same packaging defect as before. **Relationships, all guards and all six markers completed.** |

## YOUR TWO CHECKS — BOTH PASS

```
grep "java override rebind: bound"        -> 45      (expected ~45)      ✓ marker intact
grep "java static-receiver rebind: bound" -> 3,997   (expected ~3,975)   ✓ guard live
```

Neither is 0, so there is no ordering or marker failure.

### The `applied` vs `alreadyCorrect` split you asked for

```
bound           3,997    <- RE-ATTRIBUTED (a target existed, owned by another class)
refusedOverloads 5,845
scanned          32,472
receiverNotAType  2,494
receiverAmbiguous   479
alreadyCorrect    3,750    <- ALREADY owned by the receiver type, untouched
```

**3,997 applied against 3,750 already correct is a 52%/48% split — so this is roughly HALF
re-attribution and half repair.** Stated plainly as you asked: of the rows whose receiver names a
type, just under half were already bound to that type's member; the guard re-attributed the other
half and left the correct ones alone. It is not a pure repair pass.

### Why 3,997 here and 3,975 on my copy — and it is not a regression

The shipped store runs commit `08816e43`; my copy store runs `72cb62492`. Between them, **other
lanes' guards landed that my copy store did not have**:

```
refused-java-super-self-binding            1,165   <- present in shipped, absent in my copy
refused-r1-bare-leaf-unscoped             20,129
refused-field-access                       6,112
withdrawn-owner-without-provable-member   71,710
```

Those upstream refusals changed which rows still carry a binding by the time B-12 runs, so 22 extra
rows became candidates. **22 of 3,975 = 0.55%**, in the direction the upstream guards predict. The
guard is not behaving differently; its input did.

## THE ORACLE ON THE SHIPPED STORE

| type | resolved | compared | ok | **WRONG** |
| --- | --: | --: | --: | --: |
| calls | 67,764 | 8,077 | 4,540 | **3,537** |
| uses | 15,993 | 179 | 87 | **92** |
| references | 83,877 | 10 | 0 | **10** |
| *all others* | — | 0 | 0 | 0 |
| **TOTAL** | **282,031** | **8,266** | **4,627** | **3,639** |

| figure | value |
| --- | --: |
| **WRONG rate** | **44.02%** |
| coverage vs comparable (187,912) | **4.40%** |
| coverage vs all resolved | 2.93% |

## BEFORE / AFTER, ONE BASIS

| | resolved | comparable | compared | ok | WRONG | **rate** | cov |
| --- | --: | --: | --: | --: | --: | --: | --: |
| **BEFORE** (pre-guard, corrected oracle) | 289,019 | 194,900 | 9,588 | 4,086 | 5,502 | **57.38%** | 4.92% |
| **AFTER** (shipped pipeline) | 282,031 | 187,912 | 8,266 | 4,627 | 3,639 | **44.02%** | 4.40% |

**57.38% → 44.02%, a 13.36-point improvement.**

## THE PAIRED TEST THROUGH THE REAL PIPELINE

Same relationship ids, decided in both stores: **8,251 rows.**

| movement | rows |
| --- | --: |
| **WRONG → OK** | **609** |
| **OK → WRONG** | **0** |
| WRONG → WRONG | 3,639 |
| OK → OK | 4,003 |

**609 corrected, 0 broken — identical to the store-copy experiment.** The pipeline reproduces the
copy exactly on the paired set, which is the strongest evidence available that neither number is an
artefact of how I ran it.

## HOW THE 13.36 POINTS DIVIDE — AND IT IS NOT ALL B12

The shipped store is **not** a controlled B-12-only delta: it also contains guards other lanes landed
between my copy store and this commit. So the drop decomposes as:

| source | effect |
| --- | --- |
| B-12 re-attribution, proven by the paired test | **609 rows WRONG→OK, 0 broken** |
| upstream guards (super-self 1,165, r1-bare-leaf 20,129, field-access 6,112, …) | removed rows the oracle also judged wrong, shrinking the sample from 9,588 to 8,266 |
| refusals by B-12 (5,845) | left the comparable population, coverage 4.92% → 4.40% |

**Attribution rule I would put in the registry:** the 609/0 paired result is B-12's own contribution
and is independently reproducible. The move from 48.44% (B-12 alone, on a copy) to **44.02%** (full
shipped pipeline) is **that plus the other lanes' guards**, and should not be credited to one guard.

## SUMMARY FOR THE REGISTRY

| figure | value |
| --- | --: |
| java wrong rate, pre-guard | **57.38%** |
| **java wrong rate, shipped pipeline** | **44.02%** |
| B-12 paired: corrected / broken | **609 / 0** |
| B-12 applied / already correct | 3,997 / 3,750 (52% / 48%) |
| coverage, shipped | 4.40% of 187,912 comparable |
| documented ceiling | ~9% |
