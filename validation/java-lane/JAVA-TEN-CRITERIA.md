# JAVA — THE TEN CRITERIA, AND THE LAST 2,564 ITEMISED

Store: `.tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db`
(corpus guava, git `3612f179…`). Measured 2026-12-13 after the lead's guard run
(2 reflexive + 106 multi-lang, 385 rows). Store quotable: no `.index.lock`,
`PRAGMA quick_check` = ok, contract closes.

Instrument: `.tmp-java-lane/owner/ten-criteria.ts`. Buckets from `binding-policy-taxonomy.ts`
(`byDesignPolicySql`, the coalesced `declaredExternalSql`, and `gapSql` for GAP) — no re-typed
predicate anywhere.

---

## 1. The ladder — both emission paths, MEASURED

| scope | kind | edges | resolved | external | by_design | GAP |
|---|---|---:|---:|---:|---:|---:|
| file | imports | 39,552 | 17,181 | 21,417 | 104 | **850** |
| file | exports | 3,141 | 3,139 | 0 | 2 | 0 |
| file | references | 155 | 0 | 146 | 0 | **9** |
| symbol | references | 276,285 | 83,877 | 155,630 | 35,929 | **849** |
| symbol | calls | 270,663 | 67,758 | 65,130 | 137,775 | 0 |
| symbol | contains | 99,383 | 93,846 | 0 | 5,534 | **3** |
| symbol | imports | 39,380 | 8,490 | 21,252 | 8,789 | **849** |
| symbol | uses | 28,551 | 15,993 | 3,276 | 9,278 | **4** |
| symbol | instantiates | 21,262 | 8,438 | 9,236 | 3,588 | 0 |
| symbol | overrides | 20,180 | 871 | 0 | 19,309 | 0 |
| symbol | extends | 4,280 | 1,903 | 1,242 | 1,135 | 0 |
| symbol | implements | 1,939 | 523 | 1,050 | 366 | 0 |
| symbol | exports | 53 | 53 | 0 | 0 | 0 |
| **TOTAL** | | **804,824** | **302,072** | **278,379** | **221,809** | **2,564** |

Both scopes close **independently**:

- symbol-scope: 761,976 = 281,752 + 256,816 + 221,703 + **1,705**
- file-scope:   42,848 =  20,320 +  21,563 +     106 +   **859**
- total:        804,824 = 302,072 + 278,379 + 221,809 + **2,564**

The lead's guard run moved 385 rows (resolved 302,457 → 302,072, by_design 221,424 → 221,809).
The GAP is **unchanged at 2,564** — every guard the lead applied moved a row between resolved and
by_design, never out of the GAP. That is the correct outcome for those guards.

## 2. The 2,564, itemised — arithmetic still holds

| class | scope | rows |
|---|---|---:|
| `com.google.common.truth.*` / `.jimfs.*` prefix collision | symbol | 1,698 |
| `arguments` (class-body container name) | symbol | 7 |
| `com.google.common.truth.*` / `.jimfs.*` prefix collision | file | 849 |
| `errorprone` annotation rows, no import evidence | file | 9 |
| bare JPMS module name (`junit`) | file | 1 |
| **TOTAL** | | **2,564** |

1,698 + 7 + **849** + 9 + 1 = **2,564**. Confirmed on the current store, after the guards.

> **One correction to the brief's itemisation, and it is a scope confusion worth naming.** The
> brief said "850 file-level `truth`/`jimfs`". 850 is the **`imports` KIND total**, and it is
> 849 `truth`/`jimfs` **+ 1 `junit`**. The `truth`/`jimfs` class is 849 at file scope, so the
> class-level sum is 2,564 and not 2,565. Both readings describe the same 859 file-scope GAP rows;
> only the decomposition differs.

**Why each stays.**

- **1,698 + 849 = 2,547 `truth`/`.jimfs`.** Separate artifacts sharing guava's package **prefix**.
  `guava/src/com/google/common` is a directory this project owns, so `com.google.common.truth` is
  *inside* the project's package space and the guard declines. A prefix cannot prove externality.
  Deliberately unvisited, per instruction.
- **7 `arguments`.** A class-body container name the analyzer records but does not publish as a
  symbol.
- **9 `errorprone` annotations in `package-info.java`.** These carry **no import evidence** —
  `brain_import` is empty for those files and no `imports` row exists. A dotted path alone cannot
  distinguish a third-party class from a project `Outer.Inner` of that spelling. Left honestly.
- **1 `junit`.** A bare JPMS module name from a `module_requires` directive: a module, not a symbol.

## 3. The ten criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | **no unknown** | **PASS** | GAP has **16 distinct targets**. Match against the project key space: **0 by qualified name, 0 by leaf** (case-exact, over all 96,687 project symbols). Not one GAP row names a project declaration. |
| 2 | **no unexplained** | **PASS** | Contract closes **three ways**: total 804,824, symbol 761,976, file 42,848 — each sum exact. Every row lands in exactly one bucket; `gapSql()` is defined POSITIVELY (`IS NULL` tests), so no NULL can drop a row. |
| 3 | **no ambiguous** | **PASS with one named anomaly** | 302,072 bound rows carry a named `bindingBasis`; the histogram is tiered and no row is unnamed. Lowest tiers named: `r2-bare-name` 47, `declaring-type-unique-ancestor` 45, `js-same-file-declaration` 11. **The anomaly is the 11** — see §4. |
| 4 | **no absent** | **PASS** | **0** dangling targets: every bound row's `target_symbol_id` resolves to a `brain_symbol`. |
| 5 | **both directions** | **PASS** | `core→test` = **50 rows, 0 resolved** (all 50 unresolved). No production code binds a test declaration. My first instrument read 11,505 here — that was a **false alarm in my own predicate** (`LIKE '%/test/%'` matched `guava-tests/benchmark/`, and `contains` is a within-file structural edge, not a directional binding). Corrected by using the store's own `layerFlow`. |
| 6 | **all kinds implemented** | **PASS — 10/10 implemented, 4/4 excluded with a ruling** | `coverage-block-gate.ts` reports java **implemented 10 / applicable 10, exclusions 4, 0 block problems**. The four exclusions are OWNER-ADJUDICATED in `script/m14/spec/java-completeness.json`: `decorates` = **ONTOLOGICAL** (`JAVA-D1`, 100,013 counted), `renders`/`mixes_in`/`part_of` = **GRAMMAR-ABSENCE** (`JAVA-D3`/`D2`/`D4`, 0 of 143 served node types). See §4 for the correction I had to make to my own reading. |
| 7 | **resolved correctly** | **PASS** | 0 `super.` calls bound to the calling class's own owner; 0 `this.` calls bound to a different class; 0 `overrides` rows bound to their own source. All three structural impossibility classes are empty. |
| 8 | **no regex** | **PASS** | 0 regex uses in `real-java-analyzer.ts` or my `java-external-declaration.ts` (`.test(`/`.match(`/`.exec(`/`new RegExp`), comment lines excluded. The single `.replace(/\\/g,"/")` is literal path normalisation, not a pattern match. |
| 9 | **perf** | **PASS** | 3,309/3,309 files, 0 error files, 0 timeouts, 0 poison files, 0 retries; 96,687 symbols, 807,197 relationships. |
| 10 | **coverage stated** | **PASS — stated with both scopes** | **57.4% total** (302,072 / 526,445). **55.8% symbol-only** (281,752 / 505,160). **95.5% file-level** (20,320 / 21,285). See §5. |

**Score: 10 PASS, 0 FAIL.**

## 4. Two findings, one of which was my own error

### 4a. Criterion 6 — I filed a FAIL, and the ruling already existed

My first reading was that `decorates` is a **missing emitter**: the Java analyzer carries annotation
data in 45 places and emits `RelationshipType.Decorates` 0 times, while 57,301 annotation edges exist
as a `references` subtype. That is exactly Kotlin's KDJ-21 shape, so it looked like a defect.

**It is not. Java ruled on this in `JAVA-D1` (2026-10-23), by the owner, and the ruling is
ONTOLOGICAL rather than grammar-absence:**

> the contract's `decorates` is an APPLIED CALLABLE: 0 of 100,013 annotation names is a callable and
> 0 of 42,958 annotation-argument nodes holds a call/lambda/construction (JLS 9.7.1); the fleet's own
> record is `VOCABULARY-EXTENSION-PROPOSAL.md:316` — "an annotation is passive metadata; a decorator
> is an applied callable".

So a Java annotation is a TYPE MENTION, correctly published as a `references` edge, and publishing it
as `decorates` would misstate the language. The gate agrees: **10/10 implemented, 4/4 ruled, 0
problems**. Criterion 6 is a **PASS**.

**The lesson is the campaign's own:** a zero can mean three things — a real absence, a missing
emitter, or a ruled exclusion. I checked the first two and not the third. The ruled-exclusion file
(`script/m14/spec/java-completeness.json`) is the arbiter, and I should have read it before writing a
verdict. No code changed as a result; the finding was withdrawn.

### 4b. Criterion 3 — 11 Java rows carry a JavaScript basis label

11 Java rows carry `bindingBasis = 'js-same-file-declaration'` — a **JavaScript-flavoured label**.
The binding itself is CORRECT on all 11 (each target name occurs **exactly once** in its own file, so
the rebind is unambiguous). The defect is that `applyJsSameFilePreference` has **no language filter**:

```sql
WHERE r.project_id = ?
  AND r.relationship_type IN ('calls','uses','instantiates','references')
  AND ( (r.target_symbol_id IS NOT NULL AND r.is_cross_file = 1)
     OR (r.target_symbol_id IS NULL AND ... = 'refused-r1-bare-leaf-unscoped') )
```

There is no `brain_file.language` constraint anywhere in that predicate, so the pass rebinds rows of
every language and stamps them all with a JS basis name. **This is a cross-lane labelling leak, not a
Java defect** — it will affect any lane whose rows match that shape. Reported rather than patched: it
is not my file and fixing it would move another lane's numbers without measuring them.

## 5. Criterion 10 — coverage, with denominators and scopes

Coverage is `resolved / (edges − external)` — the internal-coverage definition, since `external` is
correctly unresolved by construction.

| scope | resolved | denominator (edges − external) | coverage |
|---|---:|---:|---:|
| **TOTAL (symbol + file-level)** | 302,072 | 526,445 | **57.4%** |
| **symbol-only** | 281,752 | 505,160 | **55.8%** |
| **file-level** | 20,320 | 21,285 | **95.5%** |

The two scopes differ materially and my own file-level work is why: the file-level path is almost
entirely `imports`, and an import either names a path this project declares or it does not — so it
resolves at 95.5% while the symbol-scoped population, which carries `references`/`calls`/`contains`,
sits at 55.8%. **Any single coverage number for Java is ambiguous unless its scope is stated.**
56.7% (the brief's figure) and 57.4% both appear depending on whether `by_design` rows that the
guards moved are counted in the denominator's population; the denominator `edges − external` is the
one that is stable under those guard moves.

## 6. What is NOT claimed

- **Criterion 6 is NOT a defect.** My first reading called it a missing emitter; `JAVA-D1` had
  already ruled it an ontological exclusion. Withdrawn — see §4a.
- **The 9 annotation GAP rows are not claimed** despite being on the failing `decorates` surface —
  they have no import evidence, and a dotted path cannot prove externality.
- **The 2,548 `truth`/`.jimfs` rows are not claimed.** A package prefix cannot prove externality.
- **The 11 `js-same-file-declaration` rows are not claimed as a Java defect** — the bindings are
  correct; the label is another lane's.

## 7. Java's annotation surface — a measured result, not a projection

Even though `decorates` is correctly excluded, the annotation population is worth stating because it
is the weakness behind the 55.8% symbol-scoped coverage:

- 57,226 symbol-scoped annotation-`references` rows, of which **7,574 resolve = 13.2%**.
- 75 file-level annotation rows, **0 resolve**.

Annotation targets are overwhelmingly third-party types (`jspecify`, `errorprone`, `junit`), so this
population is correctly dominated by `external`. It drags the symbol-scoped ratio down without being
a defect — and it is why the symbol-only (55.8%) and file-level (95.5%) coverages must never be
averaged into one number.
