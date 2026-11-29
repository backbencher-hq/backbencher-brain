# JS + GO lane goal and JS baseline

## Goal

Close the **javascript** lane first, then **go**. Same bar the C and C++ lanes were held to: every
applicable relationship emitted and resolving, every non-resolved row attributed to a named owner,
every number produced by a re-runnable command, and no claim the project cannot check. Python is under
another agent's work and is NOT touched here.

## JS baseline — whole population, fresh (2026-11-29)

Command: `bun run script/m14/incoming-gate.ts --json javascript js,mjs,cjs,jsx 0`

Population: **12,394 files / 93 repos / 0 parse failures**.
Edges **1,651,433** · resolved **219,099 (13.3%)** · ambiguousByDecl 100,533 ·
unresolved 484,076 · externalVerified 103,871 · **bindingVerified 743,854**.

| type | edges | resolved | rate | ambiguous | unresolved | extOK | bindOK |
|---|---|---|---|---|---|---|---|
| uses | 787,386 | 57,009 | 7.2% | 23,635 | 162,867 | 30,713 | 513,162 |
| calls | 740,325 | 106,283 | 14.4% | 73,654 | 281,989 | 72,853 | 205,546 |
| imports | 43,812 | 6,716 | 15.3% | 2,632 | 34,464 | 0 | 0 |
| contains | 27,788 | 27,788 | 100.0% | 0 | 0 | 0 | 0 |
| instantiates | 17,543 | 4,546 | 25.9% | 210 | 3,687 | 0 | 9,100 |
| exports | 15,877 | 7,647 | 48.2% | 396 | 468 | 0 | 7,366 |
| overrides | 8,762 | 8,757 | 99.9% | 5 | 0 | 0 | 0 |
| decorates | 4,814 | 3 | 0.1% | 0 | 0 | 0 | 4,811 |
| extends | 1,806 | 114 | 6.3% | 0 | 40 | 83 | 1,569 |
| renders | 1,759 | 85 | 4.8% | 0 | 8 | 0 | 1,666 |
| references | 1,477 | 150 | 10.2% | 1 | 553 | 222 | 551 |
| mixes_in | 83 | 0 | 0.0% | 0 | 0 | 0 | 83 |
| implements | 1 | 1 | 100.0% | 0 | 0 | 0 | 0 |

## Three findings already measured

1. **The per-type buckets PARTITION exactly** (gap 0 on all 13 types). An earlier reading that called
   `decorates` unaccounted was wrong: its 4,814 rows are 3 resolved + **4,811 declared bindings**.
2. **The largest bucket is NOT unresolved — it is `bindingVerified` at 743,854 rows (45% of all edges).**
   The analyzer proves a lexical binding at the site and publishes `${source}\0${name}`;
   `verifyBindingClaim` accepts that SPELLING, and the fleet then counts it as non-resolved by rule.
   So javascript's mass is mostly rows whose binding IS known and whose target is not a published
   symbol — an ontology question (does a local variable get a symbol?), not a resolution bug.
3. **`imports` resolves 15.3%** (6,716 of 43,812; 34,464 unresolved) and is the largest genuinely
   unresolved class relative to its size. This is the cpp F2 shape — an include/import target needs a
   FILE claim, not a name binding. It is the first defect to measure in detail.
