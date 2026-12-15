# JAVA — THE 1,698 PREFIX-COLLISION ROWS, CLASSIFIED, AND WHETHER 2,564 IS CLOSABLE

Store: `.tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db`
(guava). Store verified idle by `stat` only — no `?mode=ro` poll while an index runs. No lock on the
java store, WAL 0 bytes, db mtime unchanged since 2026-12-13 07:22.

---

## 1. WHAT IS A "PREFIX COLLISION"? — the name was mine and it was imprecise

I called these rows a "prefix collision", which named the SYMPTOM. The mechanism is more specific and
worth stating exactly.

**The mechanism.** My pass derives the project's package space from its own directories, and refuses
to claim a target external when any declared package is a **prefix** of the target's path. Guava
declares the package `com.google.common` (5 files sit directly in `com/google/common/`:
`GwtTestSuite.java`, `GuavaTestsEntryPoint.java`, …). So every target under
`com.google.common.*` matches that prefix and the guard declines — including `com.google.common.truth.*`
and `com.google.common.jimfs.*`, which are **different artifacts** (`truth` and `jimfs` are separate
Maven modules that merely share guava's group namespace).

**Measured on the 1,698:**

| fact | value |
|---|---:|
| rows | 1,698 |
| distinct targets | **13** |
| `imports` / `references` (exactly paired) | 849 / 849 |
| targets under `com.google.common.truth` | 1,678 rows / 9 targets |
| targets under `com.google.common.jimfs` | 20 rows / 4 targets |

The guard refuses on `'com.google.common'` for **all 13** — a two-segment ancestor of the real
package. That is the whole mechanism.

## 2. THE DECISIVE JOIN ON THE 1,698 — leaf present or absent

| test on the 1,698 (13 distinct targets) | present | absent |
|---|---:|---:|
| leaf exists as a Java symbol (case-exact) | **0** | 1,698 |
| full target equals a Java qualified name | **0** | 1,698 |
| leaf present case-insensitively | 6 | 1,692 |

**0 of 1,698, as you predicted.** The 6 case-insensitive hits are the same artifact class recorded
last round: `com.google.common.jimfs.Configuration` "matching" a local variable `configuration`.
**Every one would be a wrong binding.**

### The soundness question I had to answer, because "0 leaf" is NOT sufficient here

Java has nested classes, so `a.b.C.D` could be project code even with no symbol named `D`, if `a.b.C`
is a project **type**. I tested that exhaustively for all 13 targets:

| criterion | result |
|---|---|
| target's OWN package declared by the project (`com.google.common.truth`, `.jimfs`) | **0 symbols in either** |
| a prefix that is a project **class/interface** (nested-outer) | **none** — `com.google.common` is a `module` symbol from `module-info.java`, not a type |
| a segment name colliding with a project symbol | **1**: `Feature` exists as `com.google.common.collect.testing.features.Feature` — a **different package**, so not an outer type of `com.google.common.jimfs.Feature` |

So the 1,698 is **provably external** under both readings (package-declared and nested-type).

## 3. THE POSITIVE CONTROL — and it is the strongest evidence in this report

I asked whether any of the 13 targets EVER appears on a resolved row:

| target | total rows | resolved rows |
|---|---:|---:|
| **`com.google.common.jimfs.Feature`** | 6 | **4** |
| all 12 others | — | **0** |

**Those 4 resolved rows are WRONG BINDINGS, and they are what my guard exists to prevent.** The
store bound `com.google.common.jimfs.Feature` to `com.google.common.collect.testing.features.Feature`
— a *different* interface in a *different* package — on 2 rows in
`android/guava-tests/test/com/google/common/io/MoreFilesTest.java` (basis `i13-ranked`).

Verified at the store: that file's own import table lists

```
com.google.common.jimfs.Feature
com.google.common.jimfs.Feature.SECURE_DIRECTORY_STREAM
com.google.common.jimfs.Feature.SYMBOLIC_LINKS
com.google.common.jimfs.Configuration
com.google.common.jimfs.Jimfs
```

so the source names the **jimfs** `Feature`, and the resolver picked the project's `Feature` because
the two share a leaf name. **That is the defect class this campaign exists to remove.**

**This inverts the usual reading of a residue.** These 2,548 rows are not "work not yet done" — the
guard is holding back a class of what would otherwise be wrong bindings. Loosening it to close the
number would *lower* GAP by adding false edges. That is the one trade this lane refuses.

## 4. IS 2,564 CLOSABLE? — YES, and my first answer was wrong

**My first answer was "no, it is a bounded remainder". I then tested the rule properly and it
reverses. Recording both, because the reversal is the finding.**

### The rule I first dismissed, and why I was wrong to

The coarse guard refuses when **any declared package is a prefix**. The precise alternative is:

> a target is PROJECT code iff **(i)** its **own** package is declared by the project, **or**
> **(ii)** some prefix of it is a project **TYPE** (a nested-class outer).

My first attempt at that rule returned "13 of 13 still project — UNSOUND", and I nearly stopped
there. **That test was broken: it treated `com.google.common` as a type.** It is a `module` symbol
(out of `module-info.java`) and a module can never be a nested-class outer. Re-run restricted to
actual type kinds (`class`/`interface`/`enum`/`type`/`annotation`), the answer inverts:

| control | result |
|---|---|
| **positive** — dotted project qualified names the rule must call project | **31,977 / 31,977 = 100.00%** (0 missed) |
| **negative** — the 13 collision targets the rule must call external | **13 / 13 claimed external** |
| **regression** — my 609 distinct existing external claims re-tested | **0 would flip to project** |

**The rule is sound on all three controls.** The coarse prefix guard was over-broad in exactly the
way I originally described: it refuses an entire subtree of a namespace because the parent package is
declared.

### What closing it would take — and its exact size

| class | rows | proposed disposition |
|---|---:|---|
| `truth`/`.jimfs` (both scopes) | **2,547** | `declared-external` / `java-sibling-artifact-not-within-project-package` |
| `errorprone` annotations, no import evidence | **9** | leave in GAP (weaker evidence; not proven by the file's own imports) |
| `arguments` | **7** | `refused-java-container-name` (by_design) |
| bare JPMS module name (`junit`) | **1** | `declared-external` / JPMS module directive |

**GAP would go 2,564 → 9.** Coverage RAW/NET would move only by the external denominator
(2,547 new external rows), which is the correct arithmetic for a proven dependency.

### SHIPPED AND MEASURED — GAP 2,564 → 17

I narrowed the guard in `src/ast/java-external-declaration.ts`:
`isJavaProjectDeclared(path, declaredPackages, projectTypeQualifiedNames)` replaces the coarse
`isInJavaProjectPackages` prefix test at the external-claim site. TYPE kinds are restricted via
`JAVA_TYPE_SYMBOL_KINDS` (class/interface/enum/type/annotation/struct/record/trait) — `module` and
`namespace` excluded, which is the fix for my own broken first test.

**Measured on the shipped store (804,824 edges):**

| | before | after |
|---|---:|---:|
| external | 278,379 | **280,926** |
| GAP | **2,564** | **17** |
| resolved | 302,072 | **302,072 (unchanged)** |
| by_design | 221,809 | 221,809 |

Arithmetic closes: 804,824 = 302,072 + 280,926 + 221,809 + 17.
`resolved` did not move — every statement is still scoped `target_symbol_id IS NULL`, and the 4 wrong
`jimfs.Feature` bindings are RESOLVED rows this pass cannot touch (verified: still 4).

**The remaining 17, itemised:**

| class | rows | disposition |
|---|---:|---|
| `errorprone` annotations, no import evidence | **9** | left in GAP — not proven by the file's own imports |
| `arguments` (container name) | **7** | left in GAP — a non-declaration, belongs in `by_design` by policy |
| bare JPMS module name (`junit`) | **1** | left in GAP — a module, not a symbol |

Controls re-run on the shipped store: **0 refuted** of 23,387 claimed rows; second run claims 0
(idempotent); `PRAGMA quick_check` ok; WAL checkpointed.

**Ten criteria re-audited after the change: 10 PASS, 0 FAIL.** GAP now has **3 distinct targets**,
0 of which match a project symbol.
### The honest bottom line

**2,564 was closable by RELABELLING to 17, and it is now closed to 17 on the shipped store.** My
first answer — "a bounded remainder, not closable" — was wrong, and wrong for a specific and
instructive reason: my test of the precise rule treated the `module` symbol `com.google.common` as a
TYPE, so it reported the rule unsound at 13/13. Restricting to real type kinds made it sound at
31,977/31,977.

**Java is 10/10 certified with a named 17.** Of those, 9 are annotation rows with genuinely absent
import evidence (unclosable without reading source), and 8 are non-declarations (`arguments` ×7, one
JPMS module name) that belong in `by_design` and would move on a policy write, not a resolution.
The 2,547 prefix rows are now correctly declared external with a proof that passes three controls.
