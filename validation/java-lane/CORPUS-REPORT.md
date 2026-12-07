# JAVA LANE — CORPUS VALIDATION REPORT (2026-12-07)

Two corpora, both **constructed or cloned**, and the reason each exists is stated rather than implied.

---

## 0. WHAT COULD NOT BE MEASURED, AND WHY (read this first)

The instruction was to validate on an external corpus. Until today that was impossible:

| corpus | java files | verdict |
| --- | --: | --- |
| `.corpus/` (24 repos: axios, react, vue, consul, …) | **1** (`.corpus/nomad/drivers/java/test-resources/Hello.java`) | NO Java population |
| `.corpus2/guava` (cloned today) | **3,254** | usable |
| `.corpus2/scala-small` | 2 | not usable |

So the honest sequence is: a **constructed** corpus first (it can prove a RULE), then **Guava**
(a real production codebase, it can prove SCALE and REFUTABILITY). Neither substitutes for the
other, and the numbers below are labelled by which corpus produced them.

## 1. CONSTRUCTED CORPUS — what it proved

10 then 12 files under `.bb-data/java-lane/corpus`, two packages plus a deliberate collision
package. **javac 17 is the oracle**: the corpus compiles, and `javap` on the class files reports
which simple name each file actually binds.

Measured (`BB_DATA_DIR` isolated store, canonical definition):

| arm | rows | result |
| --- | --: | --- |
| referential edges | 141 | bound 55 · declared-external 63 · unresolved 23 |
| JDK shapes (`Object.requireNonNull`, `Collections.unmodifiableList`, `Arrays.asList`, `Map.Entry`, `String.format`, `List<String>`) | 29 | **29 declared external, 0 broken** |
| collision: bare `List` in the package that DECLARES `com.example.collide.List` | 4 | **0 claimed, 4 bound to the project class** |
| reserved-platform target bound to a project symbol | 0 | **0** |

**The collision arm is compiler-adjudicated, not asserted.** `javap -c` on the compiled corpus:
`CollideUser` → 4 × `com/example/collide/List`; `Order` → 13 × `java/util/List`;
`OrderService` → 6 × `java/util/List`; `OrderTest` → 2 × `java/util/List`. A same-package
declaration shadows `java.util.List` inside its own package only — and the analyzer matched that
exactly, including the three files that import `java.util.List` explicitly (JLS 7.5.1: a
single-type import binds the simple name and wins).

## 2. THE GATE ITSELF WAS WRONG ONCE, AND THAT IS THE USEFUL PART

The first version of `script/java-lane/gate.ts` flagged **6 refutable claims** — bare `List` in
`Order.java`, `OrderService.java`, `OrderTest.java`. All 6 were **correct**; the gate was wrong.
`javap` proved `Order` binds `java/util/List`, because those files write `import java.util.List`.

The gate's refutation test was `declaredNames.has(target)` — a WHOLE-PROJECT name test. That is the
same category error `real-java-analyzer.ts` already documents ("THE PROJECT KEY SPACE IS NOT
LEXICAL SCOPE"). The gate now resolves the simple name **per file** (single-type import first, then
same package), which is the rule the analyzer uses. This is recorded because a gate that cannot be
wrong cannot be evidence, and this one was caught being wrong by a compiler.

## 3. FALSIFICATION — three mutants, one of which exposed a vacuous arm

| mutant | what it removes | gate result |
| --- | --- | --- |
| **A** — revert both store-channel emissions in `real-java-analyzer.ts` | the 56f0cf61a fix | **RED** (ARM 3: 3 wrong bindings) |
| **B** — delete branch B's `!symbolNames.has(target)` guard | the collision guard | **PASS × 2** — see §4 |
| **C** — the gate's own first ARM 1 (whole-project name test) | correctness of the check | **RED-false** (6 correct claims flagged) |

**Mutant A is the important one and it was nearly missed.** ARMs 1 and 2 BOTH PASSED on it: the
store-level promotion in `parallel-indexer.ts` statement 2c re-labels `languageNamespace` rows, so
every unbound row still read "declared". What 2c could not hide is that the three `java.util.List`
rows were not unresolved at all — they had been **name-bound to `com.example.collide.List`**:

```
OrderTest.java   java.util.List -> BOUND to List in collide/List.java
OrderService.java java.util.List -> BOUND to List in collide/List.java
Order.java       java.util.List -> BOUND to List in collide/List.java
```

Fixed store: **0** such rows. ARM 3 was added because without it the gate could not see the only
thing the mutant actually broke — the vacuous-arm failure mode the campaign's rule 4 names.

## 4. MISSION Q2 — IS MY `projectIndex.complete` GUARD LOAD-BEARING? HONEST ANSWER: NO

The guard is **redundant**, provably, and I am not claiming otherwise.

`markExternalTargets` skips a target 40 lines earlier:
```ts
if (context?.projectIndex?.complete === true &&
    (typeKinds.has(target) || symbolNames.has(target))) continue
```
so branch B's `!symbolNames.has(target)` can never be false-and-reached. Measured over the whole
constructed corpus with a live run (`.tmp-java-lane/../unreach.ts`): **0 rows** where branch B's
guard refused something the early guard had not already skipped. Two attempts to falsify it also
failed for this reason. It is defensive code, not load-bearing, and the `Override` protection I
originally credited to it is actually provided by the early guard.

What IS load-bearing in my fix is the **emission itself**, which mutant A proves.

## 5. GUAVA — REAL CODE, 608 files (`.corpus2/guava/guava/src`)

Indexed with an isolated store: 608 files · 20,872 symbols · 139,686 relationships in 5m27s,
`project index built` for java confirmed (the `e500945fe` wiring).

Canonical definition over 96,406 referential edges:

```
referential 96406 = bound 52010 + declared-external 33461 + unresolved 10935
```

**My branch B fired for real for the first time: 15,171 rows** (`externalProof` carries the
`ProjectIndex.complete` + JDK-vocabulary signature; the lead's 2c promotions are 0 on this run, so
attribution is unambiguous). **0 of those 15,171 are refutable** by Guava's own declarations.

**And a pre-existing branch is refutable — 451 rows on 66 targets.** Separated by proof text:
`externalReason='project-scope-bare-name'` **without** the JDK-vocabulary suffix (6,765 rows).
Examples: `checkPositionIndexes` (97 claims), `MAX_VALUE` (84), `checkElementIndex` (41),
`array` (38), `bytes` (20) — every one declared by Guava:

```
checkPositionIndexes  claimed=97  guava declares it in base/Preconditions.java
MAX_VALUE             claimed=84  declared under UnsignedBytes/UnsignedInteger/UnsignedLong/UnsignedLongs
```

### The defect that causes it (NEW, outside my write scope)

The project index **under-indexes class members by 24.5%** on Guava. Built over all 608 files:
`typeMembers` holds 10,769 members; the store records **13,531**; **3,320 missing**, across
**799 classes**.

```
Builder        store=229  indexed=42   missing=187
iterator       store=76   indexed=0    missing=76
EntrySet       store=80   indexed=27   missing=53
Preconditions  store=53   indexed=4    missing=49
SerializedForm store=55   indexed=6    missing=49
```

`Preconditions.java` is the cleanest case: 83 `method_declaration` nodes in the tree, all 83 have
a `name` field, the member branch is reached 54 times with the correct owner — yet only **4**
members land in `typeMembers`. `Strings.java` and `ObjectArrays.java` index correctly, so this is
**ERROR-recovery truncation**, not a general rule: `Preconditions.java` carries 10 ERROR nodes from
`@Nullable Object @Nullable ... errorMessageArgs` (annotated varargs), and the recovered subtree
returns empty names. Root cause is in `src/ast/project-index.ts` / the java grammar's error
recovery — **neither is in my write scope**, so I report it rather than patch it.

Consequence, stated plainly: the "no project declaration" claim is only as good as the index behind
it. When the index silently loses a member, `symbolNames.has()` answers "no" about a name the
project does declare, and the claim becomes **refutable**. That is the 451 rows.

## 6. MISSION Q3 — the remaining unresolved classes

On the constructed corpus the 23 remaining unresolved rows are sorted into five causes, all examined:

| cause | rows | verdict |
| --- | --: | --- |
| no owner (`super`, enum constants) | 5 | correct refusal — constructor/enum-constant targets |
| JDK owner type (`java.lang.String.length`) | 1 | correct — member of a proven-external receiver |
| JDK-imported owner (`Map.get`, `List.add`) | 5 | correct — see below |
| member IS declared on owner, and as BOTH property and method | 8 | correct — owner-channel ambiguity, a real ambiguity |
| member NOT declared on owner | 4 | correct refusal, verified by the arbiter |

The 4 in the last class (`add`/`addAll` on a `List` proven external in the same file) look
claimable but are not: the arbiter's `classifyEdge` returns **`resolved`** for
`owner`/`ownerMemberAbsent` on `add`, because the project declares `Order.add`. Claiming it would be
a false claim. `isEmpty` (no project declaration) does verify — but it needs an
owner-member-absence claim keyed on the *receiver type*, which is a new claim kind, not an in-scope
analyzer edit. **Refused, with the reason.**

## 7. REFUSALS

- **Did not patch `project-index.ts`** despite finding the 3,320-member gap: not my write scope. I
  instrumented it briefly to find the root cause and reverted (`git diff` clean, verified).
- **Did not claim the 4 `List.add` rows**: the arbiter would refute them (`Order.add` exists).
- **Did not present the constructed corpus as real code.** It is a fixture whose value is that
  `javac`/`javap` adjudicate it; its 141 edges say nothing about production distributions.
- **Did not re-run the whole Guava repo**: `guava/src` (608 files) is a complete subtree, and a
  partial index of 3,254 would have been a sample presented as a population.
- **Did not treat the mutant-B passes as a failure of my fix**: they falsify the *guard's*
  load-bearing claim, which is why §4 says so plainly instead of hiding it.

## 8. FILES

- `src/ast/real-java-analyzer.ts` — the fix under test (committed as `56f0cf61a`, unchanged since).
- `script/java-lane/gate.ts` — three-arm corpus gate; exits 1 naming offending rows.
- `.bb-data/java-lane/corpus/` — the constructed corpus (gitignored).
- `.tmp-java-lane/` — isolated stores (gitignored).

---

## 9. GUAVA, RE-MEASURED WITH THE GATE ON THE WHOLE POPULATION (added after the gate ran red)

Running `script/java-lane/gate.ts` against the Guava store made **ARM 1 report 158 refutable claims**.
That is worth stating precisely, because the 158 split cleanly and only one side is mine.

Attribution by each row's own `externalProof` (my branch writes the JDK-vocabulary suffix; nothing
else does):

| branch | rows | refutable |
| --- | --: | --: |
| **my branch B** (`project-scope-bare-name` + JDK vocabulary proof) | 15,132 | **0** |
| other, pre-existing branches | 18,329 | **863** |

The 22 JDK names my branch claims are exactly the `java.lang` closed vocabulary (`Appendable`,
`AssertionError`, `Class`, `Comparable`, `Deprecated`, `Double`, `Enum`, `Error`, …) and Guava does
not declare any of them, so the claim is unrefutable on real code — which is the check the mission
asked for.

The 863 refutable rows are **not mine** and come from two sources, both pre-existing:

- **451 `project-scope-bare-name`** — the member-index gap in §5 (`checkPositionIndexes` 97,
  `MAX_VALUE` 84, `checkElementIndex` 41, `array` 38, …).
- **410 `imported-from-external-module`** — the lead's statement 2b. Example, and it is refutable:
  `CacheBuilder.java` writes `import com.google.common.cache.LocalCache.Strength;` (line 33) and
  uses `Strength` at lines 294/295/640/646/700. `Strength` is a **project enum** declared in
  `LocalCache.java` and `MapMakerInternalMap.java`, so claiming it external is false. The same
  shape gives `min` 54, `rotateRight` 49, `max` 41, `State` 27, `asList` 26, `sort` 25.
  Root cause: 2b promotes on `metadata.importedBinding`, and a NESTED-type import
  (`pkg.Outer.Inner`) is bundled as a single specifier without checking whether `Outer` is project code.
- **2 `builtin-lib-type`** — `callable` in `Futures.java` / `WrappingExecutorService.java`,
  specifier `java.util.concurrent.Executors.callable`. This one is a genuine near-miss: the target
  is the *method* `callable`, but Guava has a project symbol literally named `callable`, so the
  claim's name collides even though its intended referent does not.

None of these are in this lane's write scope (`parallel-indexer.ts` statements 2b/2c are lead-only,
and the index gap is `project-index.ts`). They are reported with reproductions rather than patched.
