# SWIFT — both Java hypotheses tested, and the 1,399 finally has a disposition

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`.
Corpus: `.corpus3/swift-alamofire`.

**Safety**: the fleet lock was held by `ts-guards` (stale — no `bb index` process running since
22:27), so **no index was run**. The store's own `.index.lock` — the authoritative signal — is
**absent**, the WAL is **size 0** (mtime 16:25), the `brain.db` mtime is **2026-12-13 07:21**, and
**0 indexers** were running. Both changes are pure `UPDATE`s on that idle store; a full backup was
taken first (`tmp/swift-lane13/brain.db.pre-disposition`, 350 MB). No `dist/` build.

---

## 1. HYPOTHESIS 2 — `qualified_name` is bare in Swift: CONFIRMED, and it is INERT here

**Measured**: 4,234 of 4,234 Swift symbols have a `qualified_name` with **no dot** — every value
equals its own `name`. Sample: `pendingWork → pendingWork`, `DispatchQueue → DispatchQueue`,
`AFInfo → AFInfo`. So the lead's four-language finding holds for Swift too.

**But it cannot bite Swift, and the reason is structural rather than lucky.** The bare-name lookup
only matters for a target that *needs* qualification. Measured:

| test | result |
|---|---:|
| Swift relationships with a DOTTED `target_external` | **0** |
| Swift relationships with a bare `target_external` | **19,339** |
| Swift symbols whose `name` contains a dot | **0** |

Every Swift target is a bare leaf, so a `qualified_name`-keyed ownership lookup has **nothing to
fail to match**. The "empty set refuses nothing" tell does not apply: the set is empty because the
population is, not because the key is wrong.

**Which readers could reach Swift at all**: 42 files under `src/ast/` read `qualified_name`. Of
those, exactly **one** references Swift — `parallel-indexer.ts` (the lead's file). The three Swift
modules this lane owns (`swift-module-scope.ts`, `swift-store-dispositions.ts`,
`file-claim-resolution.ts`) read it **zero** times. Confirmed by grep:

```
src/ast/swift-module-scope.ts:        0
src/ast/swift-store-dispositions.ts:  0
src/ast/file-claim-resolution.ts:     0
```

**Verdict: real defect class, no Swift exposure.** No change made.

## 2. HYPOTHESIS 1 — the prefix-as-ownership defect: NOT APPLICABLE to Swift

Java's guard refused when a declared package was a PREFIX of the target, so sibling artifacts under
a shared group namespace were all refused. The analogous Swift question is whether any external
claim rests on a prefix or a shared name rather than the target's own module.

**Measured — the test is whether a namespace separator exists at all to be prefix-matched:**

| shape of the 2,009 Swift external `target_external` values | rows |
|---|---:|
| contains `.` (dotted / namespace-qualified) | **0** |
| contains `/` | **0** |
| contains `:` | **0** |
| **bare** | **2,009** |

**All 2,009 are bare.** There is no dotted or slashed spelling in the population, so a
prefix-matching rule cannot fire on Swift external claims — there is nothing for a prefix to be a
prefix *of*. And the mechanism that produces all 2,009 is not prefix-shaped: every one carries
`externalReason = 'claimed-key-promoted'`, which is the store-side promotion of an analyzer's own
`metadata.isExternal` / `languageNamespace` / `external` claim (`parallel-indexer.ts:5450-5465`). It
reads a key, never a prefix.

**Verdict: not applicable.** Nothing to report as a defect and nothing to change. The split the lead
asked for is: **2,009 bare / 0 prefixed**.

**Both hypotheses share the same answer here, and it is worth stating why:** Java's two defects are
about *namespaces* — dotted packages and fully-qualified names. Swift has neither in this store. Its
module system is flat and its stored names are leaves.

---

## 3. THE 1,399 — disposition APPLIED, count 1,399

Written on the live store this pass:

```ts
export const TARGET_NOT_IN_CORPUS_POLICY = "declined-target-not-in-corpus"
```

| | count |
|---|---:|
| rows tagged | **1,399** |
| rows left because the project declares the name | **0** |
| second run | 0 (idempotent) |

`declined-target-not-in-corpus` is a **`by_design` prefix** in `binding-policy-taxonomy.ts`
(`BY_DESIGN_POLICY_PREFIXES` contains `declined-`), so these rows now land in the by_design column
as a named result rather than sitting in the GAP as an absence.

**Why not `declared-external`** — and Java's lane reached the same conclusion independently: external
claims a dependency the project lists in a manifest. `Sendable`, `Equatable`, `CodingKey`,
`UITableView` are the Swift standard library and the platform SDK. No Swift project declares them and
no `Package.swift` lists them. Writing `declared-external` would have manufactured a dependency
edge — a fabricated proof, which is exactly what Java refused to do for its 17.

## 4. THE 17 FALSE `decorates` BINDINGS — withdrawn on the live store

```ts
export const ATTRIBUTE_IS_NOT_A_DECLARATION_POLICY = "refused-attribute-is-not-a-declaration"
```

| | count |
|---|---:|
| bound `decorates` rows carrying `isSwiftAttribute` | **17** |
| withdrawn | **17** |

The withdrawal is **by kind, not by name**: an attribute is not a declaration whatever it is called,
so the spelling is never consulted. `decoratedDeclaration` preserved; `bindingBasis` dropped.

---

## 5. The 4,542 r1 rows — recorded, NOT recovered

| policy | rows |
|---|---:|
| `refused-r1-bare-leaf-unscoped` | **4,542** |
| `declared-external` | 1,621 |
| `declined-target-not-in-corpus` | 1,399 |
| `refused-field-access` | 87 |
| `refused-cross-language-leaf` | 70 |
| `refused-production-to-test-declaration` | 30 |
| `refused-override-self-edge` | 29 |
| `refused-non-code-target-language` | 28 |
| `refused-attribute-is-not-a-declaration` | **17** (new) |
| `refused-reflexive-edge` | 5 |

**Swift's `by_design` column contains work that is not by design at all. Under criterion 1 that is
not a pass — it is a mislabelled gap.**

The 4,542 are **unresolved internal rows a JS-premised guard withdrew, correctly labelled as decided
but wrongly decided**. They are declared **elsewhere** in the project and **0 in the same file**, so
they are neither external nor absent: they are internal references this lane failed to resolve,
filed under a policy that claims a decision was made. The label is honest about the *act* and false
about the *epistemic status*.

**Not recovered, deliberately.** Round 8 measured why: same-file is the only provable
member-access case, and **0 of 4,542** have a same-file declaration. The 57 single-declaration
candidates were all `extension` symbols of Foundation types, and planting `UUID()` against
`extension UUID` and reading it back proved the binding fabricates an edge. No rule I can defend
recovers them, and inventing one would be the mistake this lane has now refused four rounds running.

---

## 6. Final measured state of the Swift lane

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| calls | 5,980 | 3,492 | 58.4 | 0 | 2,488 | **0** |
| uses | 5,452 | 3,541 | 64.9 | 0 | 1,911 | **0** |
| contains | 3,191 | 3,189 | 99.9 | 0 | 2 | **0** |
| decorates | 2,375 | **0** | 0.0 | 1,615 | 760 | **0** |
| instantiates | 1,924 | 1,122 | 58.3 | 0 | 802 | **0** |
| implements | 236 | 72 | 30.5 | 0 | 164 | **0** |
| references | 201 | 0 | — | 197 | 4 | 0 |
| imports | 200 | 0 | — | 196 | 4 | 0 |
| exports | 101 | 58 | 58.0 | 1 | 42 | 0 |
| extends | 88 | 35 | 39.8 | 0 | 53 | 0 |
| overrides | 35 | 6 | 17.1 | 0 | 29 | 0 |
| renders | 1 | 0 | 0.0 | 0 | 1 | 0 |
| **TOTAL** | **19,784** | **11,515** | **64.8 net** | **2,009** | **6,260** | **0** |

`11,515 + 2,009 + 6,260 + 0 = 19,784` **PASS**. RAW 58.2% / **NET 64.8%**.

NET moves 64.9% → 64.8% because 17 false bindings were removed. **That is the correct direction** —
the 64.9% contained rows asserting a compiler attribute was a stored property.

**The remainder is fully attributed, not clean-by-emptiness:**

| class | rows | status |
|---|---:|---|
| resolved | 11,515 | bound to a declaration |
| external | 2,009 | analyzer-claimed, promoted, bare targets |
| **declined — target absent from this corpus** | **1,399** | **measured, named, not a gap** |
| refused — attribute is not a declaration | 17 | measured, named |
| **refused-r1 — mislabelled gap** | **4,542** | **recorded as the lane's open defect** |

GAP is 0 and that is **not** a claim of perfection: 4,542 rows are filed in a decided column while
carrying no decision, and that number is the honest measure of what remains.

## 7. Falsification (3/3 on the live post-state)

Run against a copy of the **post-disposition** store so the live store never received planted rows:

```
OUTCOME: {"decoratesBoundScanned":0,"decoratesWithdrawn":0,"gapScanned":1401,"gapDeclined":1400,"gapDeclaredInProject":1}
  PASS  A: legit decorates binding (no attribute marker) NOT withdrawn
  PASS  B: GAP row the project DECLARES is NOT declined
  PASS  C: GAP row with ABSENT spelling IS declined
CONTROL PASSES 3/3
```

**A is load-bearing**: it proves the withdrawal tests the `isSwiftAttribute` marker rather than the
spelling, so a future `decorates` edge naming a real declaration survives. **B** proves the key-space
guard is not a constant. **C** proves the pass is not inert.

## Files

- `src/ast/swift-store-dispositions.ts` — the pass (committed `1da221abd`, now **applied to the live
  store**). Still not wired into `parallel-indexer.ts` (the lead's file); when wired it must run
  **last in the relationships phase**, since its eligibility is "still unbound after everything else".
- `validation/swift-lane/SWIFT-DISPOSITIONS-AND-CENSUS.md` — round 9.
- `validation/swift-lane/census_swift_attributes.py` — the re-runnable five-repo census.
