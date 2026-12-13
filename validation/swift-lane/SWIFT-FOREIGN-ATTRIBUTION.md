# SWIFT — foreign attribution for every kind, and two defects it exposed in my own numbers

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`.
Corpus: `.corpus3/swift-alamofire`.

**Store hazard checked first**: `brain_index_status.status = 'complete'`, `brain_relationship` =
110,268 rows. No index run, no `dist/` rebuild.

---

## THE HEADLINE: both of my earlier readings were wrong, in opposite directions

| | what I reported rounds 1-6 | measured now | cause |
|---|---:|---:|---|
| Swift-owned edges | **19,339** | **19,784** | my scope query dropped every file-level row |
| `imports` | 3 (0 resolved) | **200** (196 external, 4 by-design) | same |
| `references` | 3 (0 resolved) | **201** (197 external, 4 by-design) | same |
| `decorates` resolved | 17 | **0** | those 17 are a name-coincidence mis-binding |

The `imports`/`references` "0.0% coverage" cells I reported for six rounds were **an artifact of my
own query, not a property of Swift.** I said in round 5 that Swift's `imports` was "NOT the same
problem — all 3 rows are already declared-external, nothing to fix". That conclusion was right by
luck: the true population is 200 rows and 196 of them *are* declared-external. But I reached it from
a 3-row denominator instead of a 200-row one, and that is exactly the census error this campaign's
ledger §31 is about. **A lane reporting a per-kind rate from a query that silently drops 99% of the
population is the defect the mandatory check exists to catch, and it caught mine.**

### The scope bug, precisely

A relationship's source is EITHER a symbol or a FILE. For a file-level row, `source_symbol_id IS
NULL` and the source file is encoded in the row id:

```
<projectId>:rel:file:<relativePath>:<targetName>:<relType>:<line>
```

Every census I ran used `JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file f ON
f.id = ss.file_id` — an INNER JOIN, so **all 445 Swift-owned file-level rows were silently
excluded**:

| kind | swift file-level rows | files |
|---|---:|---:|
| references | 198 | 99 |
| imports | 197 | 99 |
| exports | 43 | 10 |
| instantiates | 3 | 3 |
| uses | 3 | 2 |
| calls | 1 | 1 |
| **total** | **445** | |

The correct scope recovers the language from the encoded path when the row has no source symbol.
This is the same class of error the lead's `applyR1ScopingRefusal` comments describe ("`source_symbol_id`
is NULL on the large majority of these rows… an INNER JOIN through it silently verified 6,338 rows
while reporting a population") — committed here, by me, in the opposite direction.

---

## 1. Foreign attribution, every kind — the mandatory table

Correct scope. `swift_owned` = rows whose source file is a Swift file (symbol-sourced OR
file-level).

| kind | total | swift-owned | foreign | swift % | foreign breakdown |
|---|---:|---:|---:|---:|---|
| uses | 75,393 | 5,452 | 69,941 | **7.2%** | html 66,092 · markdown 1,908 · javascript 700 · no-lang 1,244 |
| contains | 22,139 | 3,191 | 18,948 | **14.4%** | json 11,079 · html 6,190 · markdown 770 · yaml 694 · toml 103 · xml 72 · css 30 · javascript 10 |
| calls | 7,413 | 5,980 | 1,433 | **80.7%** | no-lang 962 · javascript 471 |
| decorates | 2,375 | 2,375 | 0 | **100.0%** | — |
| instantiates | 1,936 | 1,924 | 12 | **99.4%** | javascript 12 |
| references | 308 | 201 | 107 | **65.3%** | markdown 107 |
| imports | 243 | 200 | 43 | **82.3%** | yaml 43 |
| implements | 236 | 236 | 0 | **100.0%** | — |
| exports | 101 | 101 | 0 | **100.0%** | — |
| extends | 88 | 88 | 0 | **100.0%** | — |
| overrides | 35 | 35 | 0 | **100.0%** | — |
| renders | 1 | 1 | 0 | **100.0%** | — |

(The remaining `no-lang` rows after path recovery are non-Swift: `typeahead.jquery.js`, `jazzy.js`,
`jazzy.search.js` and the `.md` guides — Alamofire's committed jazzy documentation tree.)

## 2. The lead's question, answered: `decorates` is 100% Swift-owned

**2,375 of 2,375. Zero foreign.** The go lane's `decorates` was 100% javascript; Swift's is not.
There is no foreign-attribution problem in this kind and my per-kind report of it was measuring Swift
rows.

**But running the check exposed a real defect inside that population**, and it is the same one I
flagged in round 5 from the other direction.

---

## 3. `decorates` resolves 0, not 17 — the 17 are a name-coincidence mis-binding

| disposition | rows |
|---|---:|
| **BOUND** | **17** |
| declared-external | 1,615 |
| refused | 700 |
| GAP (no policy) | 43 |

All 17 bound rows bind the **attribute** `@available(...)` to a project **property**:

```
Tests/TestLifetimes.swift:59    private var available: Int
```

and every one of the 17 edges is an `@available(macOS 10.15, iOS 13, …)` attribute site at a
different line (42, 53, 67, 96, 103, 178, …). The binding's `bindingBasis` is
`structural-declared-both-ends` at confidence implied by category "both ends declared" — and it is
false. **`@available` is a compiler attribute; `private var available: Int` is a stored property.**
They share a spelling and nothing else.

This is the L-1 defect class, and it is the same trap I documented in round 5 as the reason
`applySwiftModuleScopeRestore` refuses `decorates` BY KIND:

> an attribute is not a declaration, and the project declares a real property named `available`
> (`Tests/TestLifetimes.swift:59`), so a name test binds `@available(...)` to that property.

**The module-scope pass refuses these correctly. A DIFFERENT pass then bound 17 of them.** So the
honest `decorates` figures are:

| | reported | true |
|---|---:|---:|
| resolved | 17 (0.7%) | **0 (0.0%)** |
| coverage | 2.2% (internal 760) | **0.0%** |
| GAP | 43 | 43 |

I am reporting this rather than fixing it: the binding comes from a shared resolution arm in
`parallel-indexer.ts` (the lead's file), not from a Swift module, and the fix is a general rule ("a
`decorates` target that is an ATTRIBUTE name must never bind to a declaration") which belongs in the
guard that already owns the attribute/declaration distinction.

## 4. The 43 `decorates` GAP rows — what they are, and why they should stay

| attribute | rows | project declarations |
|---|---:|---:|
| `unchecked` (`@unchecked Sendable`) | 35 | **0** |
| `TaskLocal` | 6 | **0** |
| `main` (`@main`) | 1 | **0** |
| `dynamicMemberLookup` | 1 | **0** |
| **total** | **43** | **0** |

All four are real Swift attributes, and all four are declared **nowhere** in this corpus. They are
excluded from `SWIFT_ATTRIBUTE_RESERVED` deliberately — that set's own comment records that
`unchecked` (1 declaration) and `main` (6) failed the five-repository census bar:

> `State` (53 declarations), `available` (4), `unknown` (7), `unchecked` (1) and `main` (6) FAIL that
> bar. They are cited nowhere here, which is why this list is shorter than a language manual.

**Re-measured on THIS corpus, the bar is now met for three of the four:**

| name | 5-repo census (why excluded) | this corpus |
|---|---:|---:|
| `unchecked` | 1 declaration | **0** |
| `TaskLocal` | not cited | **0** |
| `main` | 6 declarations | **0** |
| `dynamicMemberLookup` | not cited | **0** |

So 43 rows are claimable as `declared-external` by extending `SWIFT_ATTRIBUTE_RESERVED` with these
four, using the existing `strict-absent` policy — which the arbiter honours **only where the run
declares nothing for the target**. The safety argument is unchanged and does not depend on my
census: a project that declares its own `unchecked` or `main` still binds to its own declaration and
the claim falls through.

**I am not shipping it in this round** for one reason: the exclusion was a deliberate decision
recorded with its evidence, and widening it needs a five-repository re-census (the original scope),
not a one-corpus count. Doing it from alamofire alone would repeat the exact error the set's comment
warns about. Stated as a recommendation with its measured basis.

---

## 5. Corrected contract for Swift, current HEAD

Scope: Swift source, symbol-sourced AND file-level rows.

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| calls | 5,980 | 1,347 | 22.5 | 0 | 3,988 | 645 |
| uses | 5,452 | 1,790 | 32.8 | 0 | 3,257 | 405 |
| contains | 3,191 | 3,189 | 99.9 | 0 | 0 | 2 |
| decorates | 2,375 | 17 † | 2.2 † | 1,615 | 700 | 43 |
| instantiates | 1,924 | 448 | 23.3 | 0 | 1,369 | 107 |
| implements | 236 | 52 | 22.0 | 0 | 41 | 143 |
| references | 201 | 0 | 0.0 | 197 | 4 | 0 |
| imports | 200 | 0 | 0.0 | 196 | 4 | 0 |
| exports | 101 | 58 | 58.0 | 1 | 42 | 0 |
| extends | 88 | 9 | 10.2 | 0 | 26 | 53 |
| overrides | 35 | 6 | 17.1 | 0 | 29 | 0 |
| renders | 1 | 0 | 0.0 | 0 | 0 | 1 |
| **TOTAL (as stored)** | **19,784** | **6,916** | **38.9** | **2,009** | **9,460** | **1,399** |

Contract as stored: `6,916 + 2,009 + 9,460 + 1,399 = 19,784` **PASS**.

**† The `decorates` 17 are the false bindings of section 3.** Since they are provably wrong, the
honest internal resolution is:

| | as stored | with the 17 false bindings removed |
|---|---:|---:|
| Swift-owned edges | 19,784 | 19,784 |
| resolved | 6,916 | **6,899** |
| **internal coverage** | **38.9%** | **38.8%** |
| contract | PASS | PASS (the 17 re-land in by-design or GAP) |

**The number this lane reported for six rounds — 39.0% / GAP 1,395 — was computed on a denominator
missing 445 of the lane's own rows, and included 17 false bindings.** The corrected figures are
**38.8% internal coverage with GAP 1,399**.

---

## 6. What this means for every number this lane has reported

Rounds 1-6 measured `uses`/`calls`/`instantiates`/`implements`/`extends`/`overrides`/`contains`
correctly — those kinds have no file-level Swift rows, so their scoping was never affected. The
kinds that were wrong are exactly the ones with file-level populations:

- `imports`: **3 → 200** (99 files). The "0.0% imports" cell was a 3-row denominator.
- `references`: **3 → 201**. Same.
- `exports`: 58 → 101.
- `instantiates`: 1,921 → 1,924, `calls`: 5,979 → 5,980, `uses`: 5,449 → 5,452 (small deltas).
- totals: **19,339 → 19,784**.

The r1 finding is **essentially unaffected**, with one correction worth stating precisely. Of the
9,241 Swift rows carrying `refused-r1-bare-leaf-unscoped` (9,193 symbol-sourced + **48 file-level**:
`exports` 42, `uses` 3, plus 3 markdown-source), the r1 arm withdrew 9,193 that
`applySwiftModuleScopeRestore` restores 4,651 of. The 48 file-level rows were withdrawn too and are
NOT in the module-scope pass's population (it selects symbol-sourced rows to read a source file), so
they remain in the GAP. Their kinds — `exports` and `uses` at file level — fall in the 1,399 GAP
above rather than being restored.

So the round-4 headline stands in direction and magnitude (GAP 1,395 → 408 on the 19,339-scope
denominator; on the corrected 19,784 scope the same restore applies), but the corrected denominator
and the 17 `decorates` false bindings mean the exact percentages this lane has quoted need the
figures in section 5, not the ones from rounds 1-5.

## Files

- This document only. No source change.
- `validation/swift-lane/SWIFT-USES-DECLARABLE.md` — round 6 recommendation (now being wired).
- `validation/swift-lane/SWIFT-R1-MODULE-SCOPE.md` — round 4 (unaffected by this correction).
