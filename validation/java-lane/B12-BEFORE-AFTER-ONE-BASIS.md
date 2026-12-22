# B-12 BEFORE/AFTER ON ONE BASIS — AND A BLOCKER YOU NEED TO KNOW ABOUT FIRST

## BLOCKER: `dist` is stale and does NOT contain the guard you just wired

I cannot produce the pipeline numbers you asked for, because the compiled artifact predates `7a88e9932`:

```
dist/index.js                    2026-12-09 08:31
src/ast/parallel-indexer.ts      2026-12-09 18:05      <- your wiring, 9.5 h newer

grep bound-java-static-receiver-type dist/     -> MISSING (in no chunk)
grep refused-java-static-receiver-overloads dist/ -> MISSING
grep refused-override-self-edge dist/          -> PRESENT  (older guards are in)
```

`applyJavaStaticReceiverRebind` appears **only** in `src/ast/parallel-indexer.ts` (lines 8 and 12411)
and in no `dist` chunk. **A `bb index` run right now would produce a store with
`bound-java-static-receiver-type = 0` and would look exactly like a corpus fact rather than a stale
build.** That is the same failure class you just named — a proven module's absence being
indistinguishable from a clean store — except this time the absence is in the *build*, not the wiring.

I did not rebuild `dist` (you told me not to, and two of my earlier runs died to exactly that race).
**Say the word and I will rebuild it, or you rebuild it and I run the fresh index.** Until then:

- `grep "java static-receiver rebind: bound"` on a fresh index **will report 0** — it is the stale
  build, not the guard.
- `grep "java override rebind: bound"` should still report ~45, because that guard IS in `dist`.

**The distinction matters: one of your two checks is currently meaningless and the other is not.**

## What I measured instead, on a store copy

I applied the real exported function to a **copy** of the pre-guard store and ran the corrected oracle
(reactor-keyed + nested-merged) on both sides, so the pair is on ONE basis.

**The guard reproduces your pipeline numbers exactly:**

```
bound 3975 · refusedOverloads 5845 · scanned 32472 · receiverNotAType 2494 · ambiguous 479 · alreadyCorrect 3750
resolved java 289,019 -> 283,174
```

## THE PAIR

| | resolved | comparable | compared | ok | **WRONG** | **wrong %** | cov % |
| --- | --: | --: | --: | --: | --: | --: | --: |
| **BEFORE** | 289,019 | 194,900 | 9,588 | 4,086 | **5,502** | **57.38%** | 4.92% |
| **AFTER** | 283,174 | 189,055 | 9,043 | 4,663 | **4,380** | **48.44%** | 4.78% |

**Wrong rate 57.38% → 48.44%, an 8.94-point improvement.** Ok rows 4,086 → 4,663 (+577).

Coverage dips 4.92% → 4.78% because the guard strictly removes rows from the comparable population —
5,845 refusals leave, 3,975 binds stay decided. **That dip is the cost of the refusals, not a loss of
instrument reach**, and it is stated here so the coverage number is not silently presented as
unchanged.

## THE PAIRED TEST — because a rate falling can be composition, not correction

Restricting to rows decided in **both** stores (same relationship id, still resolved): **9,043 rows.**

| movement | rows |
| --- | --: |
| **WRONG → OK** (the guard fixed it) | **609** |
| **OK → WRONG** (the guard broke it) | **0** |
| WRONG → WRONG | 4,380 |
| OK → OK | 4,054 |

**609 corrected, 0 broken.** The improvement is real and cannot be sample composition, because the
same row identities were judged on both sides.

### The guard's cost, stated honestly

Of the 545 rows that left the decided sample (refused on overload ambiguity), **513 were wrong before
and 32 were correct before.** So the refusals cost 32 correct bindings to remove 513 wrong ones — a
16:1 ratio. That is the price of refusing rather than guessing at an overload, and it is the same
trade the campaign has made consistently: unresolved is acceptable, wrongly bound is not. I would not
change it, but the 32 should be visible.

## WHERE THE 609 CAME FROM

The fixed rows are the `Foo.bar()` cases where the source wrote a type name as the receiver. Verified
examples from the bound set: `RemovalNotification.create`, `Strings.lenientFormat`,
`RegularImmutableMap.fromEntries`, `Range.closed`, `Iterators.clear` — each a case where the resolver
had bound a same-named member of a *different* class while the source said which class it meant.

## SUMMARY FOR THE REGISTRY

| figure | value |
| --- | --: |
| java wrong rate, pre-guard (one basis) | **57.38%** |
| **java wrong rate, post-guard (one basis)** | **48.44%** |
| paired: corrected / broken | **609 / 0** |
| refusals: wrong removed / correct cost | 513 / 32 |
| coverage (post-guard) | 4.78% of 189,055 comparable |
| coverage (pre-guard) | 4.92% of 194,900 comparable |

The two corrections that moved java are both the oracle's fault, as you said: the `Outer$Inner` keying
and the reactor keying. **This 8.94-point move is not the oracle — it is the resolver, and the paired
test is what proves the difference.**
