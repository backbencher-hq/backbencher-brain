# JAVA — a `calls` row bound to a FIELD when a METHOD of that name exists

Guard: `src/ast/java-field-vs-method-rebind.ts` (`applyJavaFieldVsMethodRebind`)
Wired: `src/ast/parallel-indexer.ts`, after the untyped-receiver refusal
Store: `.tmp-jverify/data/projects/4b7814a7…/brain.db` (`complete`, 3,309 files)
Corpus: `.corpus2/guava`

## The defect

Java lets a method and a field share a name, and the resolver picked the field for a call:

```java
private transient Map<K, V> delegate;      AbstractBiMap.java:61   <- FIELD
protected Map<K, V> delegate() { ... }     AbstractBiMap.java:78   <- METHOD

V oldValue = delegate().setValue(value);   AbstractBiMap.java:331  <- the CALL
```

A bare `foo()` resolves to the method. A field is invoked only through a functional interface and then
as `field.apply(...)` — never as bare `field(...)`.

```
java `calls` rows bound to a property                 1,690
  ... target file ALSO declares a method of that name 1,597   <- this guard
  ... a method exists only in another file               87
  ... no callable of that name anywhere                   6
```

## Two tiers, and the second tier was added after measuring

| tier | rule | rows |
|---|---|---:|
| 1 | exactly ONE same-file method of that name | 499 |
| 2 | several exist, but exactly ONE shares the field's **owner** | **984** |
| — | refused: same-owner overloads (no argument count in the store) | 114 |
| — | refused: the method vanished on re-check | 93 |

**The first version matched by NAME ALONE and refused 1,098 rows as "overloaded".** Measuring the
candidates' owners showed **1,096 of those 1,098 spanned MULTIPLE OWNERS** — only **2** were genuine
same-owner overloads. The guard was refusing 1,096 resolvable rows on a discriminator that had never
looked at the one field that settles them: a call written inside a type resolves against that type's own
members first, so the **field's owner** identifies the method.

Rebinds went 499 → **1,483**, refusals 1,098 → **114**.

## Result

```
RESULT scanned=1597 rebound=1483 refusedOverload=114 noMethod=93
RESOLVED 300,997 -> 300,883 (delta -114)
REMAINING calls->property 93
IDEMPOTENT 2nd run rebound=0 refused=0
```

**Source verification:** 400 of the 1,483 rebinds sampled, and **0** have a declaration line that is not
a method of that name — every rebound target reads `name(...)` in its own source line.

## Falsification — both arms

```
CORRECT : rebound=1483 refused=114 untouched=93
REVERTED: rebound=0 refused=0 untouched=1690
RED   (must rebind): caught
GREEN (must keep)  : kept
LOAD-BEARING       : yes
PASS
```

## What the javac oracle does and does not show

| store | compared | OK | WRONG | rate |
|---|---:|---:|---:|---:|
| before | 6,240 | 4,601 | 1,639 | 26.27% |
| after (name-only tier) | 6,118 | 4,589 | 1,529 | 24.99% |
| after (owner tier) | 6,238 | 4,601 | 1,637 | **26.24%** |

The oracle barely moves on the owner tier, and **that is not evidence the tier is wrong — it is evidence
the oracle is blind to this defect.** The oracle compares the target *file's* FQN against the javac
*symbol* FQN. Every one of these 1,483 rebinds moves the target from a field to a method **inside the
same file**, so the file FQN is unchanged and the oracle cannot distinguish the two bindings.

This is the same structural blind spot already recorded for nested classes (owner `Outer$Nested` can
never equal a file FQN, which made 506 rows look wrong). **A file-FQN comparison cannot see a
within-file member-kind error.** The source reading above is the evidence for these rows, and the oracle
is the evidence for the `calls` reach it *can* see. The two instruments answer different questions and
are not averaged.

## What remains

93 `calls` rows still target a property with no callable of that name in the file. They are left bound
rather than withdrawn: there is no correct target to move them to and no evidence they are wrong — the
callable may be inherited from a superclass outside the corpus.
