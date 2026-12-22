# SWIFT — the `uses` residue, and the analyzer bug underneath it

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`.
Corpus: `.corpus3/swift-alamofire`. Scoped to Swift by SOURCE FILE LANGUAGE throughout (19,339 edges).

**Store hazard checked first**: `brain_index_status.status = 'complete'` (not `partial`),
`brain_relationship` = 110,268 rows, 19,339 Swift-source. No lane mid-reindex.

## 1. The contract at CURRENT HEAD, with the lead's taxonomy fix in it

The lead's `declaredExternalSql` was COALESCEd (`9499425bc`) because `NOT (NULL)` silently dropped
every row with no `bindingPolicy`. **Swift was not affected** — this lane's census has used POSITIVE
predicates only (`CASE WHEN pred THEN 1 ELSE 0`) since the first round, so the nullable-negation bug
could never have reached these numbers. Re-measured at HEAD to confirm:

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| calls | 5,979 | 1,347 | 22.5 | 0 | 3,988 | 644 |
| uses | 5,449 | 1,790 | 32.9 | 0 | 3,254 | 405 |
| contains | 3,191 | 3,189 | 99.9 | 0 | 0 | 2 |
| decorates | 2,375 | 17 | 2.2 | 1,615 | 700 | 43 |
| instantiates | 1,921 | 448 | 23.3 | 0 | 1,369 | 104 |
| implements | 236 | 52 | 22.0 | 0 | 41 | 143 |
| extends | 88 | 9 | 10.2 | 0 | 26 | 53 |
| exports | 58 | 58 | 100.0 | 0 | 0 | 0 |
| overrides | 35 | 6 | 17.1 | 0 | 29 | 0 |
| imports | 3 | 0 | — | 3 | 0 | 0 |
| references | 3 | 0 | — | 3 | 0 | 0 |
| renders | 1 | 0 | 0.0 | 0 | 0 | 1 |
| **TOTAL** | **19,339** | **6,916** | **39.0** | **1,621** | **9,407** | **1,395** |

Contract: `6,916 + 1,621 + 9,407 + 1,395 = 19,339` **PASS**. Unchanged from round 4, as expected —
this round changes the analyzer, not the store.

## 2. The 405 `uses` rows: why the module-scope pass never sees them

**A fact I had not stated in round 4, and it is the real blocker.** The 405 carry **no
`bindingPolicy` at all**:

| policy on the 1,790+2,263+405 unbound `uses` rows | rows |
|---|---:|
| `refused-r1-bare-leaf-unscoped` | 3,143 |
| **(no policy)** | **405** |
| `refused-field-access` | 87 |
| `refused-non-code-target-language` | 24 |

`applySwiftModuleScopeRestore` selects on `bindingPolicy = 'refused-r1-bare-leaf-unscoped'`
exactly, because that is the marker the r1 arm writes. The 405 were never withdrawn by that arm —
they are emitted unresolved by the analyzer and no pass has ever touched them. So the answer to
"are the 93 reachable by the module-scope pass" is **no, and not because of the uniqueness test:
they are not in its population.**

Widening the selector was measured before it was considered. Applying the uniqueness test to all
405 NULL-policy rows:

| | rows |
|---|---:|
| no declaration in the module | **405 of 405** |

So even inside the population, the uniqueness test binds **zero** of them — every one names
something the module does not declare. Widening would be a no-op plus a risk.

## 3. The 93 with no receiver — what they actually are

All 93 are **implicit-member syntax on a non-identifier base**, i.e. Swift's `.member` where the
base type is inferred from context:

| base shape | rows | example |
|---|---:|---|
| string literal (`"…".utf8`) | 55 | `Data("Lorem ipsum.".utf8)` |
| call result (`f().m`) | 25 | `stripped[..<(….lowerBound ?? …)]` |
| identifier (`$0.key`) | 6 | `dictionary.forEach { update(HTTPHeader(name: $0.key, …)) }` |
| other (`?.`, `\.`) | 7 | `result().setFailureType(…).flatMap(\.publisher)` |

**Distinct member names among the 93: 15. The dominant one is `utf8` (70 of 93).**

**Project declarations for `utf8`: 0.** Zero declarations, of any kind, anywhere in the store.

So the honest statement is: the 93 are NOT closable by resolution, because there is nothing to
resolve to. Binding them would require the analyzer to know that a string literal's type is
`String` and that `String.utf8` exists — i.e. **receiver type inference over a platform type**,
which is exactly what round 4 identified as out of scope for a store-side pass. They are correctly
unresolved and should stay in the GAP rather than be claimed external: `utf8` is platform surface,
but the store cannot PROVE it without the type.

## 4. What IS genuinely closable — and it exposed an analyzer bug

While checking whether the 20 "receiver has a real project declaration" rows could be bound, I
found why they cannot: **the declaration does not exist in the store.**

`Tests/ValidationTests.swift:730` writes:

```swift
private enum ValidationError: Error {
    case missingData, missingFile, fileReadFailed
}
```

The store holds `missingData` as an `enum_member` and **not** `missingFile` or `fileReadFailed`.
The cause is `real-swift-analyzer.ts`'s `enum_entry` handler: it walked the node's children and
`break`ed on the **first** identifier, so a multi-case declaration contributed exactly one symbol.

**Measured over the whole corpus:**

| | value |
|---|---:|
| multi-case `case a, b, c` declaration sites | 12 |
| case names those sites declare | 28 |
| case names the store holds | 12 |
| **case names missing** | **16** |
| sites where exactly ONE name was extracted | **12 of 12** |

Not one site extracted more than the first name — the failure is total, not partial, which is why
it went unnoticed: every site yielded a plausible single symbol.

The consequence is a class the fleet's name-level census misreads. A census asking "does the
project declare this name?" answers YES for `ValidationError.missingFile` (the *enum* is declared)
while the store has no symbol row for the *case*, so no pass can bind it. That is the mechanism
behind the 20-row class round 4 flagged as "must not be claimed external" — they are genuine
project members, and they were unbound because the analyzer never extracted them.

### The fix

`src/ast/real-swift-analyzer.ts` — collect **every** identifier child of the `enum_entry`, not the
first, and create one symbol per case. Payload (`case y(Int)`) and raw-value (`case z = 1`) forms
contribute their identifier as its own child, so the node list is the complete answer; `modifiers`
and `attribute` remain metadata.

Unit-tested against the five shapes the grammar produces:

```
PASS  case a, b, c               new=["a","b","c"] want=["a","b","c"]  (old="a")
PASS  case x (single)            new=["x"]         want=["x"]          (old="x")
PASS  case y(Int) payload        new=["y"]         want=["y"]          (old="y")
PASS  @available case z, w       new=["z","w"]     want=["z","w"]      (old="z")
PASS  case k = 1 raw             new=["k"]         want=["k"]          (old="k")
```

**Effect on this store, stated honestly: 7 new case names** (`missingFile`, `fileReadFailed`,
`encapsulated`, `final`, `gzip`, `https`, `unkeyed`). The other 9 of the 16 are names the store
already held under a DIFFERENT declaration, so they were not absent — they were extracted from
another site. Of those 7, **8 `uses` rows** become bindable
(`ValidationError.missingFile` ×4, `.fileReadFailed` ×4, all with the correct `ValidationError`
receiver). That is a small number.

It is worth shipping anyway for two reasons that are not the count: the fix is the difference
between the store agreeing with the source and disagreeing with it, and it is a prerequisite for
any pass that wants to bind an enum case by name. A census reading 12/28 and calling the other 16
"resolved by the enum" is the instrument-vs-store discrepancy this campaign keeps finding.

## 5. Self-edges — the lead's question, answered with a real population

`overrides` self-edges, Swift: **0 of 35** in the store. The class the Kotlin `arguments` repair
exposed does not occur here as an ID self-edge. The 29 `overrides` rows carrying
`refused-override-self-edge` are NOT ID self-edges either (measured: 0 of 29) — they name their own
spelling but were never bound, so the policy label describes the rule that would have applied rather
than a binding that was removed. Either way the answer to the lead's question is the same: Swift's
`overrides` column carries no self-edge population.

But Swift does have self-edges in other kinds — **129 rows where `target_symbol_id =
source_symbol_id`, all 129 currently COUNTED AS RESOLVED**:

| kind | self-edges | of which the row's own line calls a DIFFERENT receiver |
|---|---:|---:|
| calls | 80 | **13** |
| instantiates | 21 | 0 |
| exports | 18 | 0 |
| implements | 5 | **5** |
| uses | 5 | 0 |

The definite false-edge class is **18 rows**, identified by reading their own source line:

```
Example/Source/DetailViewController.swift:63   super.awakeFromNib()          -> bound to awakeFromNib (itself)
Example/Source/MasterViewController.swift:40   super.awakeFromNib()          -> bound to awakeFromNib (itself)
Source/Core/DataRequest.swift:74               super.reset()                 -> bound to reset (itself)
Tests/CacheTests.swift:153                     Self.startRequest(…)          -> bound to startRequest (itself)
Source/Core/ParameterEncoding.swift:247        enum Error: Swift.Error {    -> implements bound to Error (itself)
```

12 `super.X()` + 1 `Self.X()` + 5 `Swift.Error`. Each asserts "this member is that member" where
the source proves a DIFFERENT receiver — the override's ancestor, the type itself, or a module-
qualified platform type. `Swift.Error` is the clearest: `enum Error: Swift.Error` conforms to a
**platform** protocol, and the row is bound to the local `Error` enum that declares it.

**This is the same impossibility class the lead's `refused-override-self-edge` guard encodes for
`overrides`**, and the same rule extends: a `calls` row whose line dispatches through `super.`,
`Self.`, or a module qualifier cannot have its own enclosing declaration as the target. I have NOT
written that guard — `override-self-edge-refusal.ts` and `parallel-indexer.ts` are the lead's
files, and the guard's own header is explicit that it was deliberately not extended beyond
`overrides` without a measured population. **Swift is that population: 18 rows, enumerated above.**
Recommend extending the existing guard rather than adding a Swift-specific one.

The remaining 111 self-edges (67 `calls`, 21 `instantiates`, 18 `exports`, 5 `uses`) are NOT this
class: their lines genuinely name their own declaration (`Self.startRequest`-style type-level calls,
`public final class X` exporting itself, extension members re-exporting their own type). Refusing
them would delete real edges.

## 6. What is closable in `uses`, and what is not — the honest table

| class | rows | closable without type inference? |
|---|---:|---|
| no receiver, implicit-member on a literal/call base (`"x".utf8`) | 93 | **NO** — `utf8` has 0 project declarations; needs the base's type |
| lowercase LOCAL receiver (`response.statusCode`) | 234 | **NO** — the local's type is not in the store |
| capitalized receiver, project declares it only as extension/module | 18 | **NO** — an `extension Foo` does not declare `Foo` |
| capitalized receiver with a real project declaration | 20 | **8 of 20 YES, once the enum-extraction fix lands** (the other 12 need owner-link resolution) |
| provably external (`Thread.isMainThread`) | 40 | **YES, but not by a receiver-name test** — see below |

The 40 `Thread.isMainThread`-style rows are the only class that is genuinely external, and a
receiver-name claim is still unsafe: round 4 measured that 20 of the capitalized-receiver rows name
project code, so a "capitalized receiver ⇒ external" rule cannot be written without discriminating
those 20. The discriminating fact is whether the receiver is a **project type declaration** or only
an extension — which is a property of the store, not of the name, and it is the rule I would write
next if the lead wants this closed:

```
receiver is capitalized
AND the project declares that name ONLY as extension/module/type-alias (never as a type)
AND the file's own import list names a platform module
```

That covers 40 + 18 = 58 rows and touches none of the 20. It is NOT in this commit because it is a
new claim about externality and the lead asked for the narrowest provable version — I am reporting
the shape and its measured exposure rather than shipping a second externality claim unprompted.

## Files

- `src/ast/real-swift-analyzer.ts` — the multi-case `enum_entry` fix (this round's only source change).
- `validation/swift-lane/SWIFT-R1-MODULE-SCOPE.md` — round 4's r1 finding (9,193 rows, 39.0 → 69.1%).
