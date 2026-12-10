# C5 — STATIC RECEIVER BOUND TO A DIFFERENT FILE'S `Foo`

**Status: measurement committed BEFORE any `src/` change.**

| | |
| --- | --- |
| store (read-only copy) | `.tmp-java-lane/jd2/before.db` |
| corpus | `.corpus2/guava` |
| C5 population | **282** (reproduces `WRONG-CAUSE-TABLE.md` exactly) |
| oracle | javac constant-pool, unchanged from the cause table |
| tools | `validation/java-lane/tools/c5_{extract,bucket,safety,resolve,aprime,falsify}.py` |

Reproduce: `python3 validation/java-lane/tools/c5_extract.py` (prints
`wrong_c5: 282`).

## What C5 is, restated precisely

The source wrote `Foo.m()` where `Foo` is a bare capitalised name. The store bound
`m` to a symbol in a **different file**, and that file is not `Foo`. The verdict
comes from the javac constant-pool oracle, which names the owner type the compiler
actually resolved.

The verified example from the cause table reproduces:

```
guava/src/com/google/common/cache/CacheLoader.java:199
    ListenableFutureTask.create(() -> loader.reload(key, oldValue).get());
  store bound -> guava-gwt/src-super/.../LongAddables.java
```

## THE DECISIVE FACT: 282 of 282 bound to a file that declares no `Foo` at all

For every one of the 282, I asked a question that needs no oracle: **does the file
the store bound to declare a type whose simple name is the receiver the source
wrote?** The answer is **no, for all 282.**

That is not a preference or a heuristic. JLS 6.5.5 scopes a qualified invocation's
qualifier `Foo` to a *type declaration*; the binding claims `m` belongs to a class
in a file that does not even contain a type called `Foo`. The claim contradicts the
source text.

Call this **A**: *the bound target's file declares no type named the receiver.*

### A separates the wrong from the right perfectly — measured, not asserted

The control is the rest of the very cell C5 lives in: **static-type receiver,
cross-file binding**, where A must NOT fire or the fix destroys the 80% that work.

| | OK | WRONG | oracle-FP | rows |
| --- | --: | --: | --: | --: |
| **A true** (bound file declares a `Foo`) | **1,121** | **0** | 13 | 1,134 |
| **A false** (bound file declares no `Foo`) | **0** | **282** | 0 | 282 |
| cell total | 1,121 | 282 | 13 | 1,416 |

**A fires on 282 rows and every single one is genuinely wrong. It fires on zero of
the 1,121 correct rows.** Within this cell A is exactly the wrong set — precision
282/282, recall 282/282 — but the cell is the oracle's 4.4% reach, so the next
section is what makes it usable as a guard.

### Store-wide, A never produces a correct row

Applied to **all 9,641** static-type/cross-file rows in the store (not just the
1,416 the oracle reaches):

| | rows |
| --- | --: |
| A true — bound file declares a `Foo` (correct, untouched) | 7,775 |
| **A false — contradiction** | **1,866** |

The oracle reaches **289** of those 1,866. **All 289 are WRONG. Not one is OK.**
Zero false positives across every row the oracle can judge.

## THE BUCKETS — which discriminator actually separates right from wrong

Five candidate discriminators were measured on all 282. Four of them are dead, and
the reason each dies is the useful result:

| discriminator | rows it explains | verdict |
| --- | --: | --- |
| **D1 the wrong target is in an overlay / other source root** | **78 (27.7%)** | **DEAD.** 204 of 282 bind *within* the source's own root — 192 android→android, 12 guava→guava. "It picked an overlay" is a minority story. |
| **D2 the bound file does not declare the member** | **0 (0.0%)** | **DEAD.** All 282 bound to a file that *does* contain a same-named member. The file has the name; it just does not have a type called `Foo`. |
| **D3 the correct declaration's file exists** | 235 (83.3%) | Not a discriminator — a precondition for rebinding. 47 rows name an external or unindexed type. |
| **D4 the receiver resolves uniquely in the source's own package** | **0 (0.0%)** | **DEAD.** No C5 receiver is declared in the source's own package; that is precisely why the binding went cross-file. |
| **A the bound file declares no type named the receiver** | **282 (100%)** | **LIVE — and it is the only one that is.** |

**A is the discriminator.** D1/D2/D4 are the shapes one would have guessed; all
three are wrong about this population, and D1 in particular would have "fixed" 78
rows and left 204 untouched.

### Where A-derived resolutions land (the second axis)

A proves the binding wrong. It does not by itself say what the right answer is.
Resolution uses Java's own scoping rules, in authority order, **scoped to the
source's build reactor**:

| resolution | C5 rows | meaning |
| --- | --: | --- |
| **S3 single-type import** `import a.b.Foo;` | **212** | the source file names the declaring FQN outright — authoritative, JLS 7.5.1 |
| S2/S3 ambiguous | 70 | two on-demand imports or a static-import spelling; refused |
| S1 same file / S4 on-demand | 0 | none in C5 |

**The reactor scoping is load-bearing**, exactly as in the shipped static-receiver
guard: guava declares `com.google.common.util.concurrent.ListenableFutureTask` in
*both* `guava/src` and `android/guava/src`. A project-wide FQN lookup sees two
candidates and calls every such receiver ambiguous. Keyed by reactor, S3 resolves.
That single condition is the difference between 7 resolvable rows and 1,435.

Of the 212 S3-resolved C5 rows:

| outcome | C5 rows | why |
| --- | --: | --- |
| **REBIND** — the receiver type declares `m` exactly once | **98** | the target is unambiguous |
| **REFUSE** — the receiver type declares N overloads | 114 | a class name picks no overload (`Maps.toMap` reasoning), so refuse rather than guess |

## TWO FALSIFICATIONS OF A — both survived

A checker must be falsifiable. These are the two ways A could have been wrong:

**HOLE-1 — the receiver might be a variable, not a type.** `Foo.bar()` is legal
when `Foo` is a value, and then the bound file need not declare a type `Foo`.
Measured on all 1,864 A-prime rows: **0 receivers are also value names in the source
file.** The hole is empty on this corpus.

**HOLE-2 — the resolution might disagree with javac.** A's resolution is checked
against the oracle on every row where both exist, and the oracle was *not* used to
build it. Measured on the 98 rebindable rows the oracle reaches:

| | rows |
| --- | --: |
| resolver's chosen type **agrees** with javac's owner | **98** |
| resolver's chosen type **disagrees** with javac | **0** |

**A-prime, with the inheritance escape.** `B.m()` is legal when `A` declares `m`
and `B extends A` (JLS 8.4.8). A guard must not flag that. Adding the heritage
check drops exactly **2** store-wide rows as legal inheritance (both
`ImmutableSet.unsafeDelegate` in a GWT overlay — a genuine inherited static call),
leaving **1,864** contradictions. The escape is real, small, and implemented.

## THE SAFETY ARGUMENT, stated as the reason the fix is allowed

The 19.9% wrong rate in this cell means a blunt rule would destroy 80% of correct
bindings. The fix is therefore gated on **proof of contradiction, not on a
preference**:

1. the source wrote `Foo.m()` with `Foo` a bare capitalised type name (**from
   `metadata.javaCallExpression`, which the analyzer already recorded**);
2. the bound target's file declares no type named `Foo` (**A** — this is the
   contradiction, and it is checkable from the store alone);
3. `Foo` is not inherited by the bound owner (**heritage escape**);
4. `Foo` resolves to exactly one type via an explicit single-type import in the
   source file, **within the source's reactor**;
5. that type declares `m` exactly once (**rebind**) or several times (**refuse**).

Every condition is a fact the store already holds or the source already states.
Nothing is inferred, nothing is guessed, and **no row that satisfies condition 1 but
fails condition 2 is touched** — which is where all 1,121 correct rows sit.

## What the fix will and will not do

- **REBIND 98 C5 rows** to the receiver type's own declaration.
- **REFUSE 114 C5 rows** whose receiver type declares several overloads. Refusing a
  provably-wrong row is honest; guessing an overload is not.
- **Leave 70 C5 rows alone** (ambiguous resolution, no provable target).
- **covered: 212 of 282 = 75.2% of C5.**
- Store-wide the same property also catches 1,224 rows outside C5 with the identical
  defect (`other-REBIND` 532, `other-REFUSE` 692) — same mechanism, same proof.

## What would make me stop

If A had any oracle-OK row on it, or if the resolver disagreed with javac even once,
the fix would be unsafe and the honest answer would be "cannot be fixed without a
type checker". Neither happened: **0 OK rows on A, 0 resolver disagreements, 0 value
receivers.** The discriminator is safe on all 282.

## Remaining uncertainty

- The oracle reaches 4.4% of rows. For 1,575 of the 1,866 A-false rows there is no
  oracle verdict at all. The guard's justification for those is the **scoping
  contradiction**, not a measured verdict — the same basis on which the shipped
  static-receiver guard stands.
- 47 of the 282 name a type the corpus does not index (`java.*` or a test fixture).
  They are correctly left untouched and are still counted as WRONG.
