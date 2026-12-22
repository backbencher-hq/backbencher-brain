# THE JAVAC ORACLE AT HEAD — AND IT DISAGREES WITH 0.00%

## Store receipt

| | |
| --- | --- |
| store | `.tmp-java-lane/bb-head/projects/4b7814a7…/brain.db` |
| **store-building commit** | **`640c4d2734d8daf24796e03e05efdd6449200b30`** |
| files / symbols / relationships | 3,309 · 96,687 · 807,197 |
| resolved java rows | **289,019** |
| `BB_EMBEDDING_DISABLED=1` | yes, clean `rm -rf` first |
| **all four guard markers present** | cross-reactor **79,157** · static-import **4,563** · override-self **19,309** · rebind **45** |

The markers match your live run to the row, so this store is the post-guard state, not a stale one.

Two runs were lost to the hazard you named: another agent rebuilt `dist` mid-index (I checksummed
`dist` before starting precisely because of it — `DIST_AFTER` differed from `DIST_SUM`), which killed
4 post-processing phases both times. **Relationships and all four guards completed** in every run;
what failed is enrichment/health/integrity/contentFts, which nothing below reads. The store is
therefore `partial` for those four phases only.

## THE ORACLE DISAGREES — 65.75% of what it can decide

I rebuilt the javac oracle properly this time: **all of `guava/src` compiles clean (0 errors)** with
34 stub annotation/class types, producing **1,960 class files** and — with a 16-way parallel `javap`
pass — **27,672 line-anchored constant-pool references across 1,783 classes** (previous run: 173
classes / 1,752 refs).

| type | resolved | compared | ok | **WRONG** | name-not-at-line | no-bytecode |
| --- | --: | --: | --: | --: | --: | --: |
| calls | 74,752 | 2,669 | 921 | **1,748** | 3,167 | 54,278 |
| uses | 15,993 | 12 | 0 | **12** | 1,222 | 9,113 |
| references | 83,877 | 8 | 0 | **8** | 2,996 | 35,189 |
| contains | 94,119 | — | — | — | — | — |
| *others* | 20,278 | 0 | 0 | 0 | — | — |
| **TOTAL** | **289,019** | **2,689** | **921** | **1,768** | 8,789 | 111,216 |

**Coverage 2,689 / 289,019 = 0.93% — a sample, never a population. WRONG rate 65.75% of compared.**

### The instrument is sound, and I checked before believing it

- **Can it fail?** A seeded nonsense owner (`com.google.common.NOPE.DoesNotExist`) was rejected
  **200/200 times**. It is not stuck green.
- **Is it inverted?** The 921 agreements were read against source and are genuinely correct:
  `CharEscaper.java:105 charBufferFromThreadLocal -> Platform.java`, `Preconditions.java:143
  stringValueOf -> Platform.java`, `CommonPattern.java:40 compilePattern -> Platform.java`.
- **Are the disagreements real?** Hand-checked against source, all genuine:

| row | store bound to | javac resolved | source at that line |
| --- | --- | --- | --- |
| `AbstractBiMap.java:170` `put` | `AbstractBiMap.put` | `java.util.Map` | `inverse.delegate.put(newValue, key)` |
| `Joiner.java:208` `size` | `Joiner.size` | `java.util.List` | `((List<?>) parts).size()` |
| `Platform.java:83` `lenientFormat` | `Platform.lenientFormat` | `Strings` | `return Strings.lenientFormat(template, args)` |
| `CaseFormat.java:154` `toString` | `CaseFormat.toString` | `java.lang.StringBuilder` | `...append(...).toString()` |

### Shape of the 1,768

| shape | rows |
| --- | --: |
| bound to a declaration in the **calling file** (untyped receiver) | **1,252** |
| javac says another project class | 414 |
| javac says a JDK owner | 102 |

The dominant shape is the one I named in the earlier report and did **not** fix: a same-named method
on a receiver the resolver never typed — `put`, `size`, `toString`, `get`, `contains`. `guard 1` does
not touch these (it needs a static import naming the same member), which is exactly the caveat I said
would matter.

## SO: 0.00% IS WRONG, AND THE HONEST NUMBER IS "NOT KNOWN, AND NOT SMALL"

The build-tree instrument's 7 rows remain true **for what it measures** (layout consistency), and the
four guards genuinely removed 37,198 provably-wrong rows. But the compiler oracle says that on the
0.93% of rows it can decide, **two out of three bindings are wrong**. I am reporting the disagreement
rather than adjusting the instrument to match, as instructed — and I did not touch the guards to make
the number look better.

**Do not publish Java as 0.00% or as the fleet's best result on this evidence.** The defensible
statements are: (a) 9.00% → 0.00% *by build-tree consistency*; (b) the guards removed 37,198 rows
proven wrong; (c) on a 2,689-row compiler-oracle sample, 65.75% of remaining bindings are wrong, and
the dominant shape is untyped-receiver same-name collision.

The load-bearing caveat is coverage: 0.93%. The oracle reaches only rows whose source class compiled
*and* whose line appears in a line-number table — 111,216 rows are in classes with no bytecode
(testlib/tests/gwt-super, not on the `guava/src` source path). This is a sample of one module.

## THE 45 REBINDS: CLEAN

The oracle cannot reach them (they are `overrides` declarations, not call sites), so I verified at
source. They are textbook overrides — here `ImmutableMapEntry.java:109` carries a literal
`@Override` above the method, and the parent declaration is at line 77:

```java
109:  @Override
110:  final @Nullable ImmutableMapEntry<K, V> getNextInKeyBucket() {   // child
 77:  @Nullable ImmutableMapEntry<K, V> getNextInKeyBucket() {        // parent
```

Same for `EmptySetBuilderImpl.add` (612) → `SetBuilderImpl.add` (567), `RegularSetBuilderImpl.copy`
(729) → `copy` (586). **45/45 correct, 0 false bindings.** Guard 4 stands.

## WHAT I RECOMMEND

1. **Retract the 0.00%.** Replace with: "37,198 provably-wrong rows removed; remaining wrong rate
   unknown, compiler sample says 65.75% of the 0.93% it can decide."
2. **Raise oracle coverage before drawing any fleet conclusion.** The 111,216 no-bytecode rows are
   mostly `guava-testlib`/`guava-tests`, which need `guava-tests` on the source path and JUnit/Truth/
   Mockito stubs. That is the single highest-value next step for this lane — a bigger sample is the
   only thing that turns 0.93% into a number worth publishing.
3. **The untyped-receiver collision (1,252 of 1,768) is the real remaining defect.** It needs receiver
   typing at resolution time — a resolver change, not a guard. It is the same class as `Maps.toMap`
   but without the static import to prove it.
