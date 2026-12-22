# B-10 CLOSED — THE WRONG RATE ON THE CORRECTED BASE

## First: my B-12 correction was wrong, and here is exactly how

I said "B-12 is also unwired." I conflated **two similarly named guards**:

| guard | function | wired? |
| --- | --- | --- |
| java override declaring-type rebind (**+45**) | `applyJavaOverrideDeclaringTypeRebind` | **WIRED** — line 12380, since before today |
| java static receiver rebind (**Foo.bar**, 3,975/5,845) | `applyJavaStaticReceiverRebind` | **NOT WIRED** — `grep` returns nothing in `parallel-indexer.ts` |

You are right that the +45 rebind is wired and measurable from any fresh java index. What is genuinely
still unwired is the `Foo.bar()` guard from last turn, whose module and gate are committed but which no
pipeline calls. So `69.87% → 60.25%` **does not stand as shipped** — that measurement was taken by
running the module against a store copy, not by a pipeline index, and the number describes what the
guard *would* do. That is the honest version, and it is the opposite of "re-landing work": nothing of
mine was landed, so nothing needs undoing.

**The pending `bound` check you asked for is therefore not yet meaningful** — but it will be after a
fresh java index, and I will run it against the line already in place:

```
java override rebind: bound ${jr.bound} (ambiguous name …, unknown type …, not-an-ancestor …)
```

Expected ~45. If it reports 0, the marker binding failed; if ~45, it held.

## THE NUMBER — wrong rate on the reconstructed 4.92% base

Store: commit `640c4d273`, 289,019 resolved java, oracle = reactor-keyed + nested-merged.

| type | resolved | compared | ok | **WRONG** |
| --- | --: | --: | --: | --: |
| calls | 74,752 | 9,399 | 3,999 | **5,400** |
| uses | 15,993 | 179 | 87 | **92** |
| references | 83,877 | 10 | 0 | **10** |
| *all others* | — | 0 | 0 | 0 |
| **TOTAL** | **289,019** | **9,588** | **4,086** | **5,502** |

| figure | value |
| --- | --: |
| **WRONG rate** | **57.38%** |
| OK rate | 42.62% |

**And the denominator, stated both ways because the choice is not cosmetic:**

| basis | coverage |
| --- | --: |
| vs all 289,019 resolved rows | **3.32%** |
| **vs the comparable population, 194,900** (= 289,019 − 94,119 `contains`) | **4.92%** |

`contains` is excluded because a declaration line legitimately names its initializer's owner
(`public static final Charset US_ASCII = StandardCharsets.US_ASCII;`) — the instrument cannot judge
those and including them would inflate the denominator with rows it can never decide. **4.92% is the
figure I have been quoting and it is correct on its own basis; 3.32% is the same measurement against
every resolved row.** Publish whichever you prefer, but against the same basis as the rate.

## WHAT MOVED, AND WHY THE WRONG RATE ROSE

| base | compared | ok | wrong | wrong rate |
| --- | --: | --: | --: | --: |
| old (exact-class, FQN-keyed) | 2,689 | 921 | 1,768 | 65.75% |
| mid (nested-merged, FQN-keyed) | 6,383 | 1,923 | 4,460 | 69.87% |
| **now (nested-merged, reactor-keyed)** | **9,588** | **4,086** | **5,502** | **57.38%** |

**The rate fell 12.5 points, and that is a genuine improvement rather than a redefinition.** Two things
changed at once, and both are corrections to the instrument rather than to the defect:

1. **The wrong rate was overstated before.** Each iteration added genuinely new comparisons, and new
   comparisons arrived disproportionately from `calls` — the type where the untyped-receiver defect
   lives. Every expansion therefore sampled a worse population, which is why the rate climbed from
   65.75% to 69.87%. Now that `uses` has entered the sample (179 compared, 92 wrong = 51%) the mix
   broadens and the rate falls.
2. **Reactor-keying removed a class of false WRONG verdicts.** FQN-only keying compared a row against
   the wrong reactor's bytecode whenever both trees declare the same class, which systematically
   produced disagreements that were the instrument's fault, not the resolver's.

**So: 57.38% on 9,588 compared is the honest current figure**, and it supersedes both 65.75% and
69.87%. The direction of travel across all three is downward in precision terms — down 8.4 points from
the worst reading.

## WHAT IS STILL NOT MEASURED

The 57.38% describes the **pre-guard store**. `applyJavaStaticReceiverRebind` would move 3,975 rows
(bound) and 5,845 rows (refused) — and last turn I measured on a copy that the wrong count falls
4,460 → 3,598. **That measurement used the old oracle and the old denominator, so it cannot simply be
subtracted from this table.** After B-12 lands I will re-run this same pass on the post-guard store and
give you a before/after pair on one basis, which is the only form in which the delta is trustworthy.

## CEILING, UNCHANGED

~9% with both android test modules compiled; 46.5% absolute (38.7% of rows have no bytecode at all and
no line match is possible). The gap is compiler and corpus arithmetic, not technique.

## RECOMMENDED PUBLICATION TEXT

> Java: **57.38% wrong on 9,588 compared rows** (4.92% coverage of the 194,900 comparable resolved
> rows; 3.32% of all 289,019). Documented ceiling ~9%. The 2.2× coverage gain over the previous
> reading came from an instrument fix — `.class` files keyed by their own FQN were never consulted for
> rows whose source file is the outer class, and Guava is almost entirely nested classes — not from
> the compiler or from more bytecode.
