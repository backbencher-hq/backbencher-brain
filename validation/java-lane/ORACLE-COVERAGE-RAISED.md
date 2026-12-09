# UNIT 2 — ORACLE COVERAGE RAISED: 0.93% → 2.21%, AND THE UNTYPED-RECEIVER SHAPE MEASURED

## Store receipt (unchanged — no re-index was needed)

| | |
| --- | --- |
| store | `.tmp-java-lane/bb-head/projects/4b7814a7…/brain.db` |
| store-building commit | **`72cb62492a5eacb5689b0eccf911de49acb73100`** |
| files / symbols / relationships | 3,309 · 96,687 · 807,197 |
| resolved java rows | **289,019** |
| all four guard markers present | cross-reactor 79,157 · static-import 4,563 · override-self 19,309 · rebind 45 |

The store was **not** re-indexed for this unit. Only the ORACLE's coverage changed, so the
denominator and every guard number above are identical to my last report — the comparison is clean.

I did **not** duplicate `java-super-self-binding-refusal.ts`. The store predates commit `9e41dc69f`,
so those 1,165 withdrawals are not in it; this unit measures the sample, not the pipeline, and its
numbers are stated against the store as built.

## What I compiled, and why it was possible

Coverage was limited by modules with no bytecode. I compiled the two test modules against the real
`guava/src` classes plus locally available JUnit/Hamcrest and hand-written stubs:

| module | files | classes | how |
| --- | --: | --: | --- |
| `guava/src` (already had) | 606 | 1,960 | 34 stub types |
| **`guava-testlib/src`** | 297 | **600** | JUnit 4.13.2 + Hamcrest 1.3 from the local Gradle cache |
| **`guava-tests`** | **276 of 669** | **917** | the above + Truth, Mockito, Caliper, jimfs, testparameterinjector stubs |

`guava-tests` needed `-Xmaxerrs 100000` and four exclusion passes to converge: 100 errors at a time
made the exclusion loop stall at 344 classes, because each pass only revealed the next 100. 276 files
compile cleanly; the excluded ones need a real Truth/Mockito implementation or JDK-internal APIs
(`java.lang.classfile`, `sun.security.jca`) that a stub cannot honestly provide.

**I excluded rather than faked.** A stub Truth that makes assertions compile is fine for bytecode —
the constant pool still records the OWNER javac resolved — but a stubbed `@Override` hierarchy would
invent owners, so files whose errors were structural were dropped, not papered over.

## THE RESULT

| | before | after |
| --- | --: | --: |
| oracle classes | 1,783 | **3,224** |
| line-anchored refs | 27,672 | **47,783** |
| **rows compared** | 2,689 | **6,383** |
| **coverage** | 0.93% | **2.21%** |
| rows agreed | 921 | 1,923 |
| **rows WRONG** | 1,768 | **4,460** |
| **wrong rate** | 65.75% | **69.87%** |

| type | resolved | compared | ok | WRONG |
| --- | --: | --: | --: | --: |
| calls | 74,752 | 6,353 | 1,923 | **4,430** |
| uses | 15,993 | 22 | 0 | **22** |
| references | 83,877 | 8 | 0 | **8** |
| *all others* | — | 0 | 0 | 0 |
| **TOTAL** | **289,019** | **6,383** | **1,923** | **4,460** |

**Coverage 2.21% — still a SAMPLE, never a population.** The wrong rate ROSE from 65.75% to 69.87%
on the larger denominator; the larger sample did not rescue the number, it made it slightly worse.
Both controls re-run on the enlarged population and both hold: a seeded nonsense owner matches
**0/300**, and the 1,923 agreements read genuinely correct against source
(`Preconditions.java:143 stringValueOf -> Platform.java`, `Splitter.java:246 compilePattern ->
Platform.java`).

## THE UNTYPED-RECEIVER SHAPE — measured, no guard written

You asked me not to guard these, only to measure them. Population of the 4,460 wrong rows:

| shape | rows | share |
| --- | --: | --: |
| **bound to a declaration in the CALLING FILE** (untyped receiver) | **1,877** | 42.1% |
| javac says another project class | 1,931 | 43.3% |
| javac says a JDK owner | 652 | 14.6% |

And the decisive check — is the call site a QUALIFIED call or a plain unqualified one?

| form at the source line | rows |
| --- | --: |
| **`x.foo(…)` — explicit receiver** | **4,229** |
| `foo(…)` — unqualified | 231 |

**4,229 of 4,460 (94.8%) are qualified calls on a receiver the resolver never typed.** That is the
defect precisely: `inverse.delegate.put(…)`, `((List<?>) parts).size()`, and
`Strings.lenientFormat(…)` are all `expr.member(…)`, and a resolver without the receiver's type falls
back to a same-named declaration in scope. The 231 unqualified rows are a different (and largely
CORRECT) class — `foo()` inside a method really does mean `this.foo()` — which is why a name-based
guard would be wrong on 5% of them immediately.

**Store-wide scale of the same shape, which needs no oracle:** 59,647 of 289,019 resolved rows
(20.64%) have a target owned by the source class itself. By type: `uses` 91.10%, `calls` 39.92%,
`overrides` 38.23%, `instantiates` 35.98%, `implements` 27.15%, `extends` 18.81%, `references`
12.87%, `contains` 0.61%. That is an UPPER BOUND, not a defect count — most `uses` self-edges and
every unqualified `calls` row in it are legitimate. The oracle says 4,229 of them are wrong.

**This is a resolver change, not a guard.** The fix is receiver typing at resolution time: when a
call's receiver expression has a known declared type, resolve the member on THAT type and nowhere
else. A post-hoc guard would have to re-parse each line to recover a receiver the resolver already
discarded — redoing the work in the wrong place, with the same information it already failed to use.

## WHAT THIS MEANS FOR THE NUMBER

Java must still not be published as 0.00% or as the fleet's best result. The defensible statement is
now:

> 37,198 rows proven wrong and removed by four guards; remaining wrong rate **69.87% of the 2.21%**
> of resolved rows a javac oracle can decide; 94.8% of those are qualified calls on untyped
> receivers, which is a resolver defect rather than a binding-policy one.

The binding constraint is still coverage. Compiling `android/` and the remaining 393 test files needs
a real Truth/Mockito implementation; that is the only thing that moves 2.21% toward a publishable
fraction.
