# IS "RESOLVED" TRUE? — JAVA LANE, 2026-12-07

Store: `.tmp-java-lane/bb-data-guava/projects/4b7814a7…/brain.db` (3,254 java files, 807,197 rows).
Corpus root: `.corpus2/guava`. Nothing here modifies the store; every query is read-only.

## 0. THE ANSWER IN ONE LINE

**37,205 of 413,304 resolved java rows (9.00%) are PROVABLY WRONG**, and a compiler-oracle sample
puts the wrong-binding rate at **55.25%** among rows it can decide. "Resolved" was never a
correctness claim, and it is not one now.

## 1. THE POPULATION, WITH RECEIPTS (rule 1)

Every number below is accounted for; nothing is dropped silently.

| step | rows | note |
| --- | --: | --- |
| relationships in store | 807,197 | |
| `source_symbol_id IS NULL` | −42,872 | **excluded, counted here** — no source file to read |
| `source_symbol_id` dangling | 0 | verified: no row points at a missing symbol |
| reached via a java source file | **761,976** | the verifiable universe |
| of those, `target_symbol_id IS NOT NULL` | **413,304** | the population this pass examines |

Per type, the resolved population and the two instruments' verdicts:

| type | resolved | OK (javac) | WRONG (build-tree) | WRONG (javac) | unverifiable |
| --- | --: | --: | --: | --: | --: |
| calls | 135,559 | 162 | 16,814 | 200 | 0 |
| uses | 16,182 | 0 | 22 | 0 | 0 |
| references | 113,935 | 0 | 13,663 | 0 | 0 |
| instantiates | 11,330 | 0 | 711 | 0 | 0 |
| imports | 17,279 | 0 | 4,252 | 0 | 0 |
| contains | 95,064 | 0 | 787 | 0 (excluded, §4) | 0 |
| extends | 2,848 | 0 | 705 | 0 | 0 |
| implements | 874 | 0 | 251 | 0 | 0 |
| overrides | 20,180 | 0 | 0 | 0 | 0 |
| decorates | 0 | 0 | 0 | 0 | 0 |
| exports | 53 | 0 | 0 | 0 | 0 |
| **TOTAL** | **413,304** | **162** | **37,205** | **200** | **0** |

The two WRONG columns are **disjoint by construction** — a row already proven wrong by instrument 1
is skipped by instrument 2, so they may be read side by side but never added.

## 2. WHY THERE ARE TWO INSTRUMENTS, AND WHY THE FIRST ONE I WROTE WAS USELESS

My first pass compared the store's target name against the source text near the row's line. It
reported **413,304 verified, 0 wrong** — and that was a **vacuous arm**, for a reason that generalises:
**the resolver binds largely BY NAME**, so "does this name appear near this line" is guaranteed to
pass for exactly the rows being tested. A check whose passing condition is the resolver's own method
cannot disagree with the resolver. I proved the check could fire at all (a seeded nonsense name was
absent 100% of the time) and still threw the result away, because *can fail* is not *does decide*.

So the two instruments below were chosen because their ground truth is **not** the name:

**Instrument 1 — build-tree consistency (population-complete).**
Guava ships two alternative builds of one library: `guava/src` (JRE) and `android/guava/src`
(Android). **3,476 of 3,748 qualified type names exist in both.** A file in `guava/src` is compiled
with `guava/src` on its source path; its `android/` twin is not visible to it. A binding from one
build to the other therefore cannot be what the source meant — decided by repository layout, with no
compiler and no name heuristic, over **every** row.

**Instrument 2 — the javac constant-pool oracle (independent decision-maker).**
`javac` compiles the package; `javap -c -l` reports, per **source line**, the **owner class javac
resolved** for each member reference. javac decided the owner knowing only the source; our resolver
decided the binding knowing only the AST. Neither was told the other's answer, so agreement is
evidence and disagreement is a defect.

## 3. WHAT THE ORACLE FOUND

Coverage is **362 of 413,304 rows (0.09%)** — a *sample*, and it is labelled one everywhere. It is
small because `javac` must accept the file: Guava's modules need `com.google.errorprone.annotations`,
`org.jspecify.annotations`, `com.google.j2objc.annotations` and `com.google.common.util.concurrent.internal`
on the path. I stubbed those (9 annotation types, 2 classes) and compiled
`com/google/common/base` — **173 class files, 146 with line tables, 1,752 line-anchored references**.

**162 rows agree, 200 rows disagree (55.25% of compared).** Samples, each hand-checked against source:

| row | store bound to | javac resolved | hand check |
| --- | --- | --- | --- |
| `Verify.java:125` `lenientFormat` | `Platform.lenientFormat` | `Strings.lenientFormat` | file has `import static com.google.common.base.Strings.lenientFormat` (line 17) — **store is wrong** |
| `CaseFormat.java:154` `toString` | `CaseFormat.toString` | `java.lang.StringBuilder` | line is `...append(...).toString()`; `CaseFormat.toString()` is at line 203 — **store is wrong** |
| `Converter.java:491` `equals` | `Converter.equals` | `java.lang.Object` | receiver is an arbitrary object — **store is wrong** |
| `CharMatcher.java:778` `toString` | `CharMatcher.toString` | `java.lang.CharSequence` | interface receiver — **store is wrong** |
| `Absent.java:78` `absent` | `SetFeature.absent` (testlib) | `com.google.common.base.Optional` | line is `Optional.absent()` — **store is wrong** |

The dominant shape is a **same-name collision on a receiver the resolver did not type**: `toString`,
`equals`, `append`, `length`, `size`, `get` — the most-multiply-declared method names in Java. The
resolver picks some project declaration of that name; the compiler knows the receiver's static type.

## 4. FALSE POSITIVES I FOUND IN MY OWN CHECKER, AND REMOVED

A verifier that inflates the defect is as useless as one that hides it. Three were found and fixed;
each is recorded because the *fix* is the evidence that the check means something.

1. **`guava-gwt/src-super/…/base/super/com/google/common/base/Platform.java`** has a doubled path. A
   naive "everything after `com/google/`" FQN rule turned it into nonsense that disagreed with
   every row. `fqnOf` now takes package + stem from the path **tail**. This alone moved the reported
   wrong rate from a meaningless 65% to 37% of compared rows before the other fixes.
2. **`contains` cannot be decided by an owner comparison at all.** A `contains` row is a member
   *declaration*, and a declaration line legitimately names other owners in its initializer:
   `public static final Charset US_ASCII = StandardCharsets.US_ASCII;` (`Charsets.java:44`). javac
   records owner `StandardCharsets` on that line, so the comparison called **all 12** `contains`
   rows in the compiled set wrong. `contains` is now **excluded from instrument 2** and verified by
   instrument 1 only. Cost of not excluding it: 12/12 false WRONG.
3. **The name-proximity check** described in §2 — vacuous, discarded entirely.

## 5. FALSIFICATION (rule 2)

A slim synthetic store (0.04 MB — disk is at 7 GB, a 3 GB copy would not fit) with a hand-known
ground truth and **nothing else in it**, so the checker's output has nowhere to hide:

| store | GOLD | checker said | verdict |
| --- | --- | --- | --- |
| 7 rows `guava/src`→`android/guava/src` + 7 rows `guava/src`→`guava/src` | 7 WRONG / 7 consistent | **7 WRONG / 7 consistent** | **RED as required** |
| mutant: all 7 cross-tree rows retargeted into one tree | 0 WRONG | **0 WRONG / 7 consistent** | **GREEN, not stuck red** |

Both directions pass, so the 37,205 is a measurement and not a constant.

## 6. WHAT THIS DOES *NOT* SAY

- **`overrides` (20,180 rows) is entirely unexamined.** No oracle row reached it and its build-tree
  count is 0. It should not be read as verified.
- **`376,099 "consistent"` rows are not verified.** They are only *not provably wrong by layout*.
  A same-tree wrong binding (the `Verify.java:125` shape) is invisible to instrument 1 — and that
  shape is the majority of what instrument 2 caught, which is why the 55% sample rate matters more
  than the 9% population rate.
- **The 55.25% is a sample of one package of one library**, selected by what `javac` would accept.
  It is not a fleet number and is not extrapolated here.
- **Nothing was fixed.** Per the mission, this pass measures only.
- Guava is a duplicated-tree corpus, so instrument 1's 9% is inflated *for Guava specifically* —
  a single-tree repository has no cross-build defect to find. The generalisable finding is
  instrument 2's shape (same-name method collision on an untyped receiver), not the 9%.

## 7. FILES

- `script/java-lane/verify-resolved.ts` — both instruments, receipts, falsifiable.
- `validation/java-lane/RESOLVED-VERIFICATION.md` — this report.
- `.tmp-java-lane/verify/` — oracle JSON, synthetic stores, sample output (gitignored).
