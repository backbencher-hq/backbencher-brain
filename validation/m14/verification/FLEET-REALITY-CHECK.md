# Fleet reality check — the 2025-11-13 artifact against fresh whole-population runs

Question: did the mass move while the C and C++ lanes were being closed?

**Bucket mapping used, and it decides the answer.** The fleet's five buckets are a coarsening of the arm's
eleven terms (`script/m14/arm-declaration.ts`): `ambiguous = ambiguousByDecl`, `otherUnresolved = unresolved
+ externalRefuted + binding{Verified,Refuted,Unverified} + cause{Declared,Refuted}`. A **declared binding is
a statement, not a resolution**, so it lands in non-resolved by rule. Comparing a raw `unresolved` count
against the artifact's `otherUnresolved` would report a 548k improvement in JavaScript that did not happen.

## python — `bun run script/m14/incoming-gate.ts --json python py,pyi,pyw 0`
Population: **11,489 files / 49 repos / 0 parse failures**.

| bucket | artifact | fresh | delta | ratio |
|---|---|---|---|---|
| edges | 1,332,030 | 1,328,464 | -3,566 | 0.997 |
| resolved | 579,258 | 578,304 | -954 | 0.998 |
| external | 162,180 | 160,323 | -1,857 | 0.989 |
| ambiguous | 368,213 | 368,245 | +32 | 1.000 |
| otherUnresolved | 222,379 | 221,592 | -787 | 0.996 |
| nonres | 590,592 | 589,837 | -755 | 0.999 |

Inside `otherUnresolved`: raw unresolved **208,546**, declared bindings **13,046**, external verified 131,499 / unverified 28,824.

**Unchanged.** 590,592 → 589,837 (−0.1%). Closing two lanes moved this one by 755 rows, so the mass is
the lane's own shape and not a by-product of anything fixed elsewhere.

| type | edges | resolved | rate | ambiguous | unresolved | verified external |
|---|---|---|---|---|---|---|
| calls | 535,420 | 190,448 | 35.6% | 161,969 | 99,056 | 54,412 |
| uses | 389,979 | 132,029 | 33.9% | 187,835 | 49,463 | 16,740 |
| contains | 135,658 | 135,658 | 100.0% | 0 | 0 | 0 |
| imports | 99,825 | 26,458 | 26.5% | 8,814 | 42,241 | 22,243 |
| references | 62,499 | 26,682 | 42.7% | 6,057 | 2,404 | 20,568 |
| overrides | 33,483 | 33,483 | 100.0% | 0 | 0 | 0 |
| decorates | 32,257 | 1,468 | 4.6% | 651 | 15,317 | 13,678 |
| extends | 22,803 | 15,984 | 70.1% | 2,640 | 49 | 3,817 |
| instantiates | 13,134 | 13,134 | 100.0% | 0 | 0 | 0 |
| exports | 3,043 | 2,751 | 90.4% | 279 | 13 | 0 |
| implements | 363 | 209 | 57.6% | 0 | 3 | 41 |

## javascript — `bun run script/m14/incoming-gate.ts --json javascript js,mjs,cjs,jsx 0`
Population: **12,394 files / 93 repos / 0 parse failures**.

| bucket | artifact | fresh | delta | ratio |
|---|---|---|---|---|
| edges | 1,468,022 | 1,651,433 | +183,411 | 1.125 |
| resolved | 134,456 | 219,099 | +84,643 | 1.630 |
| external | 124,234 | 103,871 | -20,363 | 0.836 |
| ambiguous | 176,626 | 100,533 | -76,093 | 0.569 |
| otherUnresolved | 1,032,706 | 1,227,930 | +195,224 | 1.189 |
| nonres | 1,209,332 | 1,328,463 | +119,131 | 1.099 |

Inside `otherUnresolved`: raw unresolved **484,076**, declared bindings **743,854**, external verified 103,871 / unverified 0.

**The bucket rose 9.9% while the gate's own unresolved HALVED (−548,630) and resolved rose 63%**
(134,456 → 219,099). The rise is entirely the 743,854 declared bindings the fleet rule counts as
non-resolved, plus 183k more edges emitted. Read as a resolution question the lane improved; read as the
fleet bucket it worsened. Both readings are the same run, and only one of them is about the analyzer.

| type | edges | resolved | rate | ambiguous | unresolved | verified external |
|---|---|---|---|---|---|---|
| uses | 787,386 | 57,009 | 7.2% | 23,635 | 162,867 | 30,713 |
| calls | 740,325 | 106,283 | 14.4% | 73,654 | 281,989 | 72,853 |
| imports | 43,812 | 6,716 | 15.3% | 2,632 | 34,464 | 0 |
| contains | 27,788 | 27,788 | 100.0% | 0 | 0 | 0 |
| instantiates | 17,543 | 4,546 | 25.9% | 210 | 3,687 | 0 |
| exports | 15,877 | 7,647 | 48.2% | 396 | 468 | 0 |
| overrides | 8,762 | 8,757 | 99.9% | 5 | 0 | 0 |
| decorates | 4,814 | 3 | 0.1% | 0 | 0 | 0 |
| extends | 1,806 | 114 | 6.3% | 0 | 40 | 83 |
| renders | 1,759 | 85 | 4.8% | 0 | 8 | 0 |
| references | 1,477 | 150 | 10.2% | 1 | 553 | 222 |
| mixes_in | 83 | 0 | 0.0% | 0 | 0 | 0 |
| implements | 1 | 1 | 100.0% | 0 | 0 | 0 |

## go — NOT MEASURED

The whole-population run was killed by its own 9,000-second ceiling (`exit=124`) and wrote no JSON. The
artifact's 2,211,956 non-resolved for go is therefore **unverified**, not confirmed: go must be re-run
before it can be a baseline. Its population is the largest of any lane, so it needs a longer ceiling and a
resumable slice runner rather than one process.

