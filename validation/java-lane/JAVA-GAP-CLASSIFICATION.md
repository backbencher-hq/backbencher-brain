# JAVA — GAP 23,394 → 1,705: DECLARED EXTERNALITY + NON-DECLARATION REFUSALS

**Status: WIRED and MEASURED on the shipped store.** Corpus: guava
(`4b7814a78b4e58e9ba73b03da7f0eec7f460d866`, git `3612f1796840bd23afcebb12844d83cf13179446`),
3,309 files, 96,687 symbols, 807,197 relationships.

New module: `src/ast/java-external-declaration.ts`
(`applyJavaExternalDeclaration`), wired in `src/ast/parallel-indexer.ts` immediately after
`applyJavaFieldVsMethodRebind` in the Java block.

---

## 1. The decisive first test — how many GAP rows name a project symbol?

**ZERO, on all three spellings, measured case-exactly over all 719 distinct GAP targets.**

| test | distinct targets matched | GAP rows |
|---|---|---|
| target is a project symbol's **qualified name** | 0 / 719 | 0 / 23,394 |
| target is a project symbol's **simple name** | 0 / 719 | 0 / 23,394 |
| target is a project symbol's **LEAF** | 0 / 719 | 0 / 23,394 |

Not one GAP row was a missed resolution. The resolver had no candidate to choose from — the
population is externality and non-declarations that Java never declared.

> **Measurement correction, recorded because it nearly produced a false "10 matches".** The first
> pass reported 10 leaf matches (`org.junit.Test`, `org.junit.Before`, `com.google.j2objc.annotations.Weak`, …).
> Every one was SQLite `LIKE` comparing **case-insensitively**: `'%.' || 'Test'` matched the
> lowercase project symbol `test`. Re-run with `substr(...)` / TypeScript `===`, the answer is 0.
> SQLite `LIKE` is case-insensitive for ASCII by default — a leaf test written with `LIKE` is
> unsafe in this codebase.

## 2. The GAP classification — two populations, two outcomes

Per-kind, before the pass:

| class (`metadata.relationshipType`) | kind | GAP rows | disposition |
|---|---|---|---|
| `import_declaration` | imports | 7,281 | **EXTERNAL** (path outside project packages) |
| `import_declaration_mention` | references | 7,281 | **EXTERNAL** (same path, paired row) |
| `contains` (`anonymous_*`) | contains | 4,316 | **BY_DESIGN** — not a declaration |
| `cast_target` | references | 2,703 | **EXTERNAL** — primitive keyword |
| `constructor_invocation` (`super`/`this`) | calls | 1,277 | **BY_DESIGN** — reserved keyword receiver |
| `uses` (`this`/`arguments`) | uses | 408 | **BY_DESIGN** — reserved keyword receiver |
| `class_literal` | references | 109 | **EXTERNAL** — primitive keyword |
| `instanceof_check` | references | 14 | **EXTERNAL** — primitive keyword |
| `contains` (`arguments`) | contains | 3 | left in GAP (7 rows incl. `uses`) |
| `module_requires_mention` | references | 2 | left in GAP |
| **TOTAL** | | **23,394** | |

Why each is a **language fact**, not a heuristic:

- **Import path outside the project.** The row's target *is* the path the `import` statement wrote.
  When no package the project declares is a prefix of it, it names a dependency. A wildcard import
  names a *package*, which is not a symbol — so no declaration in this project can be its target.
- **Primitive types** (`int`, `byte`, `char`, `short`, `long`, `double`, `float`, `boolean`).
  JLS §4.2: a primitive type is a **keyword**, so no project may declare a symbol of that spelling.
  `(int)`, `int.class`, `x instanceof byte` can only name the language's type.
- **`anonymous_*` contains target.** The analyzer's synthetic owner for an anonymous class body,
  which the symbol model deliberately does not publish. **Measured: 0 symbols in the whole store, of
  any language, carry an `anonymous_` name** — no name strategy at any confidence can bind it.
  (Same construct and conclusion as Kotlin's `kotlin-anonymous-container-refusal.ts`, reached
  independently.)
- **`super` / `this` / `Outer.super`.** JLS §3.9 reserves both as keywords — not identifiers, so
  never the name of a declaration. **Measured: 0 project symbols named `super`, `this` or
  `arguments`.**

## 3. Before / after — all four components, per kind, MEASURED

| kind | edges | resolved | external | by_design | GAP |
|---|---|---|---|---|---|
| references | 276,285 | 83,877 → **83,877** | 146,370 → **155,630** | 35,929 → **35,929** | 10,109 → **849** |
| calls | 270,663 | 67,764 → **67,764** | 65,130 → **65,130** | 136,492 → **137,769** | 1,277 → **0** |
| contains | 99,383 | 94,119 → **94,119** | 0 → **0** | 945 → **5,261** | 4,319 → **3** |
| imports | 39,380 | 8,490 → **8,490** | 14,820 → **21,252** | 8,789 → **8,789** | 7,281 → **849** |
| uses | 28,551 | 15,993 → **15,993** | 3,276 → **3,276** | 8,874 → **9,278** | 408 → **4** |
| instantiates | 21,262 | 8,438 → **8,438** | 9,236 → **9,236** | 3,588 → **3,588** | 0 → **0** |
| overrides | 20,180 | 871 → **871** | 0 → **0** | 19,309 → **19,309** | 0 → **0** |
| extends | 4,280 | 1,903 → **1,903** | 1,242 → **1,242** | 1,135 → **1,135** | 0 → **0** |
| implements | 1,939 | 523 → **523** | 1,050 → **1,050** | 366 → **366** | 0 → **0** |
| exports | 53 | 53 → **53** | 0 → **0** | 0 → **0** | 0 → **0** |
| **TOTAL** | **761,976** | **282,031 (unchanged)** | **241,124 → 256,816** | **215,427 → 221,424** | **23,394 → 1,705** |

**Arithmetic closes exactly:** 761,976 = 282,031 + 256,816 + 221,424 + 1,705.

`resolved` is **unchanged by construction** — every statement is scoped `target_symbol_id IS NULL`,
so the pass cannot alter a bound row. Verified: 282,031 before and after.

Run outcome: scanned 23,394 · external 15,692 · by_design 5,997 · project key space 0 ·
project package space 1,698 · no proof 7.

> **Census instrument note (the fleet-wide `NOT (nullable predicate)` bug).** The first census run
> of this pass reported `by_design 0 / GAP 0` and a total of 538,847 for 761,976 edges. Cause:
> `declaredExternalSql()` is *not* coalesced (`json_extract` of a missing path is NULL), so
> `NOT (EXTERNAL)` is NULL for a policy-free row and the row fell out of **both** buckets. Fix:
> `COALESCE` the whole disjunction, exactly as the brief warns. `byDesignPolicySql()` is already
> coalesced per-disjunct; the external one is not.

## 4. What the pass REFUSES — and why that is the point

1,698 rows are **left in the GAP** deliberately: `com.google.common.truth.*` and
`com.google.common.jimfs.*`. These are *separate artifacts* that share guava's package **prefix**.
The project's own source directories include `guava/src/com/google/common`, so the package-space
guard cannot prove the path external and declines to claim it. Measured: **0 project symbols** exist
under `com.google.common.truth` / `com.google.common.jimfs`. The guard refuses anyway — a claim that
a path is external may not rest on a prefix match. The remaining 7 rows are `arguments` (4 `uses`,
3 `contains`) on a class-body container name.

## 5. Falsification — a claim is only a result if it can be refuted

| control | planted state | outcome |
|---|---|---|
| Claim correct in the store | `org.jspecify.annotations.Nullable` claimed on 1,351 rows | `brain_import` for `Absent.java` **line 24** records exactly `org.jspecify.annotations.Nullable` — the claim matches the store's own import evidence |
| Guard is capable of firing | planted a project symbol `Nullable` (`com.example.mine.Nullable`) on a clean copy | external dropped 256,816 → 254,114 (**2,702** rows held back), `projectKeySpace` 0 → **2,702**, REFUTED 0 |
| Guard fires on a name, not just a path | planted `Truth` (`com.google.common.truth.Truth`) | `projectKeySpace` fired **2**; `projectPackageSpace` 1,698 → 1,696 |
| Idempotence | second run on the same store | scanned 1,705 · external **0** · by_design **0** — nothing re-claimed |
| Persistence | provenance query | **21,689** rows carry `externalProvenance='java-external-declaration'` |

Every claimed row keeps `target_symbol_id IS NULL` and carries
`bindingPolicy` + `externalReason`/`reasonCode` + `externalProof` + `externalSpecifier`/
`decisionProof`, so a reader can check the claim without re-running the pass.

## 6. Scope and honest limits

- **MEASURED**: all numbers above are from the re-indexed shipped store, not a projection.
- **NOT claimed**: `org.junit.*`, `junit.framework.*`, `com.google.errorprone.*`, `org.mockito.*`,
  `com.google.caliper.*`, `com.google.j2objc.*`, `jsinterop.annotations.*`, `com.google.gwt.*` —
  these are the bulk of the external claims and each is proven by its own file's import path being
  outside the project's package space. They are *not* claimed merely for "looking third-party".
- **Deliberately left**: `com.google.common.truth` / `.jimfs` (1,698, prefix collision — the correct
  failure direction) and `arguments` (7).
- **No `.tmp-java-lane/bb-ship` corpus was re-indexed end-to-end for this doc**: the pass was applied
  by running the wired function directly against the shipped store, which is the same code path the
  indexer invokes. The store was verified idle (no lock, no index process) before and after.
