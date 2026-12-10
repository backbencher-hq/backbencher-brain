# JAVA WRONG-CAUSE TABLE — all 3,639 wrong rows, bucketed by mechanism

**Status: measurement committed before any `src/` change.**

| | |
| --- | --- |
| store | `.tmp-java-lane/bb-ship/projects/4b7814a7…/brain.db` (analyzed on a copy, `.tmp-java-lane/jd2/before.db`) |
| corpus | `.corpus2/guava` |
| compared | **8,266** |
| OK | 4,627 |
| WRONG as shipped | **3,639 (44.02%)** |
| **WRONG after removing oracle false positives** | **3,133 (37.90%)** |
| tools | `validation/java-lane/tools/{cause_table,receiver_extract}.py` |

Reproduce: `python3 validation/java-lane/tools/cause_table.py`

## The oracle is the corpus, not the store

Every verdict below comes from the **javac constant-pool oracle** (`cp_all.json` +
`cp_linesA.json`, derived by compiling `.corpus2/guava/gauva/src` and reading `javap`
line-anchored references). `brain_symbol` supplies the *claim* — what the store bound — and
never the *verdict*. The store's owner chain is used in exactly one place (below, to locate
whether a claim sits inside a named nested class); it never decides right from wrong.

## FIRST RESULT: 506 of the 3,639 are an instrument defect, not a store defect

The shipped oracle compares the **target file's FQN** against the **javac owner FQN**. A
member declared in a nested class has owner `Outer$Nested`, and **no file FQN can ever equal
that**. So every call into a nested class is scored WRONG no matter where the store bound it.

Example — `guava/src/com/google/common/base/Throwables.java:384`:

```java
        ? JlaHolder.jlaStackTrace(throwable)          // line 384
  private static final class JlaHolder {               // line 418
    static List<StackTraceElement> jlaStackTrace(Throwable t) {   // line 439
```

javac owner = `com.google.common.base.Throwables$JlaHolder`; target file FQN =
`com.google.common.base.Throwables`. The comparison fails, but the store bound to a symbol
whose owner chain **is** `Throwables → JlaHolder`. That binding is **correct**.

Split of the 680 rows where the javac owner is a nested class of the bound type:

| | rows |
| --- | --: |
| claim really is inside the nested class → **oracle false positive** | **506** |
| claim is not inside it → genuinely wrong | 174 |

**The 44.02% is therefore 37.90% at most.** I am not claiming 37.90% is the number to
publish — the nested-class rows are still scored wrong by the shipped instrument and I have
not rewired the oracle. I am recording that 506 rows are provably mis-scored, and correcting
the cause table so the fix targets real defects.

## THE CAUSE TABLE

Shares are of the **3,133 genuine wrong**. "of bucket" is the wrong rate *within* that
mechanism × binding-placement cell, which is what makes a fix safe or unsafe.

| id | cause | WRONG | share | of bucket |
| --- | --- | --: | --: | --: |
| **C1** | untyped method-call / fluent receiver → bound to a same-file namesake | **1,749** | **55.8%** | **94.4%** |
| C3 | untyped local / param / field receiver → same-file namesake | 292 | 9.3% | 66.1% |
| C5 | static receiver `Foo.m()`: bound to a **different file's** `Foo` | 282 | 9.0% | 19.9% |
| C4 | static receiver `Foo.m()`: member is **not owned by `Foo`**, bound in-file | 271 | 8.6% | 69.3% |
| C6 | unnamed / expression receiver (cast, `new`, index, literal) → defaulted binding | 270 | 8.6% | 52.0% |
| C2 | untyped dotted receiver `a.b.m()` → same-file namesake | 170 | 5.4% | 27.5% |
| C9 | unqualified `m()` → bound to a namesake in the same file | 69 | 2.2% | 2.3% |
| C7 | `this.m()`: inherited member bound to the in-file declaration | 25 | 0.8% | 100% |
| C8 | `super.m()`: residual after the shipped super guard | 5 | 0.2% | 83.3% |
| | **total** | **3,133** | 100% | |

### The one structural fact that explains 76% of the wrong population

Cross-tabulating **every compared row** (OK *and* WRONG) by receiver mechanism × binding
placement gives the safety map. Same-file binding is where the defect lives:

| placement | compared | OK | WRONG | wrong% |
| --- | --: | --: | --: | --: |
| **same-file binding** | 4,718 | 1,930 | **2,788** | **59.1%** |
| cross-file binding | 3,548 | 2,697 | 851 | 24.0% |

Three cells are near-total failures and are the actionable target:

| mechanism | placement | compared | OK | WRONG | wrong% |
| --- | --- | --: | --: | --: | --: |
| method-call-chain | same-file | 1,257 | 10 | 1,247 | **99.2%** |
| fluent-chain | same-file | 160 | 6 | 154 | **96.2%** |
| simple-local | same-file | 295 | 24 | 271 | **91.9%** |
| static-type | same-file | 391 | 53 | 338 | **86.4%** |
| — *contrast:* unqualified | same-file | 1,604 | 1,460 | 144 | 9.0% |
| — *contrast:* static-type | cross-file | 1,416 | 1,121 | 295 | 20.8% |

The shape is consistent and easy to state: **when the receiver is a call expression
(`x.y().m()`), the analyzer does not know its type, and rather than refusing it binds `m` to
a same-named declaration in the calling file.** On the 1,257 such rows it is wrong 99.2% of
the time. A refusal on that cell alone is nearly information-free — it would remove 1,247
wrong rows and cost at most 10 right ones.

## Verified examples — one per cause, read at source

**C1 — method-call receiver, bound in-file, javac says JDK.**
`guava/src/com/google/common/base/CaseFormat.java:154`
```java
        : requireNonNull(out).append(format.normalizeWord(s.substring(i))).toString();
```
Store bound `toString` → `CaseFormat` (same file). javac owner: `java.lang.StringBuilder`.
The receiver is the *result* of `append(...)`; the analyzer never typed it and fell back to
the file's own `toString`.

**C1 (second, showing it is not StringBuilder-specific).**
`guava/src/com/google/common/base/CharMatcher.java:778`
```java
    return sequence.subSequence(first, last + 1).toString();
```
Store → `CharMatcher`. javac owner: `java.lang.CharSequence`.

**C3 — local/field receiver.**
`guava/src/com/google/common/collect/AbstractMapBasedMultimap.java:633`
```java
        int newSize = delegate.size();
```
Store → `AbstractMapBasedMultimap.size`. javac owner: `java.util.Collection`.
`delegate` is declared `transient Map<K, Collection<V>> delegate` — a field whose type the
resolver never applied.

**C5 — static receiver naming a type whose real declaration is elsewhere.**
`guava/src/com/google/common/cache/CacheLoader.java:199`
```java
            ListenableFutureTask.create(() -> loader.reload(key, oldValue).get());
```
Store → `guava-gwt/src-super/…/LongAddables.java` (a **GWT overlay file**).
javac owner: `com.google.common.util.concurrent.ListenableFutureTask`, whose real
declaration is `guava/src/com/google/common/util/concurrent/ListenableFutureTask.java:56`
```java
  public static <V extends @Nullable Object> ListenableFutureTask<V> create(Callable<V> callable) {
```
The target type exists and declares the method; the store chose an unrelated overlay file.

**C4 — static receiver, member not owned by that type.**
`guava/src/com/google/common/base/FinalizableReferenceQueue.java:423`
```java
      Finalizer.startFinalizer(finalizableReferenceClass, queue, frqRef);
```
Store → `FinalizableReferenceQueue.java` (the *calling* file). javac owner:
`com.google.common.base.internal.Finalizer`, declared at
`…/base/internal/Finalizer.java:61`: `public static void startFinalizer(`.
Note the local name collision: the calling file also has an inner `ReflectiveStarter` whose
method is called `startFinalizer` (lines 408/419), so a name-scoped fallback finds a
same-named member and stops.

**C6 — cast-expression receiver.**
`guava/src/com/google/common/base/Joiner.java:208`
```java
      int size = ((List<?>) parts).size();
```
Store → `Joiner.size`. javac owner: `java.util.List`. The cast states the receiver type
explicitly in the source and is still discarded.

**C2 — dotted receiver.**
`guava/src/com/google/common/collect/AbstractBiMap.java:170`
```java
    inverse.delegate.put(newValue, key);
```
Store → `AbstractBiMap.put`. javac owner: `java.util.Map`.

**C9 — unqualified call.**
`guava/src/com/google/common/collect/AbstractMapBasedMultimap.java:915`
```java
        addToMap();
```
Store → `AbstractMapBasedMultimap`. javac owner:
`AbstractMapBasedMultimap$WrappedList` (an enclosing nested class).

**C7 — `this.` on an inherited member.**
`guava/src/com/google/common/collect/AbstractMapEntry.java:57`
```java
    return Objects.equals(this.getKey(), that.getKey())
```
Store → `AbstractMapEntry.getKey`. javac owner: `java.util.Map$Entry`.

**C8 — `super.` residual.**
`android/guava/src/com/google/common/collect/ObjectCountLinkedHashMap.java:98`
```java
    super.init(expectedSize, loadFactor);
```
Store → same file. javac owner: `com.google.common.collect.ObjectCountHashMap`. The shipped
super guard (1,171 of 1,237 refused) does not cover this shape, where `init` resolves to an
in-file binding rather than to the source's own method name.

## What the table says to fix, and what it says not to

**C1 (1,749 rows, 55.8%) is the largest cause** — but the action available is a *refusal*,
not a re-binding. On the method-call-chain/same-file cell the store is wrong 99.2% of the
time; there is no type information available to bind correctly, so the honest
move is to stop emitting a binding the analyzer cannot justify. `RECEIVER-TYPING-FEASIBILITY.md`
already established the ceiling here: method-call chains need the *return type* of another
call, i.e. a type checker.

**C5 (282 rows) is the most attractive genuine re-binding**: the receiver is a capitalised
type name, the type is resolvable, and its declaration provably owns the member — yet the
store picked an overlay file with no relation to the call. It is the same class of defect the
shipped static-receiver guard fixed (3,975 rows) but with a *wrong-target* outcome rather than
a *no-target* outcome, so the existing guard's `alreadyCorrect`/`bound` split never sees it.

**Do not touch C9** (69 wrong of 1,604 in its cell, 2.3%): unqualified same-file resolution is
working and a guard there would destroy far more than it fixes.

## Method notes and the two bugs I fixed in my own instrument

1. **`line.find(name)` matched declarations.** The prior extractor located the call by first
   substring occurrence, so `int size = ((List<?>) parts).size();` matched `size` in the
   *declaration* and classified a qualified call as "unqualified". A call site must be
   `name` followed by `(`; see `receiver_extract.py`.
2. **Prefix-taking destroyed the receiver.** Taking the whole left-hand side put `return …`
   and ternary branches into the receiver. Receivers are now the maximal trailing **postfix**
   expression, balanced over `()`/`[]`, with statement keywords (`return`, `throw`, …) treated
   as terminators.
3. Both fixes were unit-tested on 10 hand-chosen source lines before the table was recorded,
   and the per-cell totals still reconcile exactly to 3,639 compared / 8,266.

## Remaining uncertainty

- The 506 nested-class rows are scored WRONG by the shipped oracle. They are provably
  mis-scored *given the claim*, but the claim's owner chain is store data. I did not
  re-compile with a nested-aware comparison; that is the correct next instrument fix.
- Coverage is still 4.40% of 187,912 comparable rows. Every share above is a share of the
  wrong rows *in the oracle's reach*, not of all Java bindings.
