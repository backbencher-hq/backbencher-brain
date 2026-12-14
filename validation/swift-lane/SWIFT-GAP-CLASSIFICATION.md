# SWIFT — the 1,399 GAP, classified: the Go answer, not the C# answer

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`.
Corpus: `.corpus3/swift-alamofire`. Every figure is Swift-source scoped (symbol-sourced rows by the
symbol's file; file-level rows by the path encoded in the row id).

**Safety checks before touching the store**: `.fleet-index.lock` HELD by `s2-scala5` — no index was
run. The Swift store has **no WAL file** and its `brain.db` mtime is 2026-12-13 07:21 (over a day
old), so read-only queries cannot starve a checkpoint. No `dist/` build.
`BB_EMBEDDING_DISABLED=1` was not needed — nothing was indexed.

## THE JOIN RESULT FIRST, as requested

The decisive test — does the named leaf exist anywhere in the store?

| kind | GAP rows | leaf PRESENT | leaf ABSENT |
|---|---:|---:|---:|
| calls | 645 | **0** | **645** |
| uses | 405 | **0** | **405** |
| implements | 143 | **0** | **143** |
| instantiates | 107 | **0** | **107** |
| extends | 53 | **0** | **53** |
| decorates | 43 | **0** | **43** |
| contains | 2 | **0** | **2** |
| renders | 1 | **0** | **1** |
| **TOTAL** | **1,399** | **0** | **1,399** |

**Swift is the Go answer: 0 of 1,399 present, 1,399 absent.** Not one GAP row names anything this
project holds. No type, no import graph and no resolver can bind them, because there is nothing to
bind to. Every proposal of the shape "add a resolver arm" is dead on this measurement alone.

For completeness: all 1,399 also carry **no `bindingPolicy` at all**. They were never refused —
they are the rows no pass has ever decided.

### By name shape (tells you what a resolver would need, not whether there is anything to find)

| kind | n | capitalized | lowercase | `$`-closure | XCT* |
|---|---:|---:|---:|---:|---:|
| calls | 645 | 9 | 629 | 7 | 0 |
| uses | 405 | 1 | 401 | 3 | 0 |
| implements | 143 | **143** | 0 | 0 | 0 |
| instantiates | 107 | **107** | 0 | 0 | 0 |
| extends | 53 | **53** | 0 | 0 | 0 |
| decorates | 43 | 6 | 37 | 0 | 0 |

`implements`/`instantiates`/`extends` are entirely capitalized type names (`Sendable` 67,
`Equatable`, `Hashable`, `CodingKey`, `Publisher`, `UITableViewController`) = platform protocols and
classes. `calls`/`uses` are overwhelmingly lowercase member names on locals and platform values.

## 1. Is there another over-withdrawal? Yes — 4,587 rows, and it IS the same class

This is the finding that matters, and it is the pattern the lead predicted.

**4,587 Swift rows carry `refused-r1-bare-leaf-unscoped`, and 4,587 of 4,587 name a symbol the
project declares** (4,461 of them a real declaration, not a docs page). The by_design table:

| policy on Swift unbound rows | n | leaf present | leaf is a real decl |
|---|---:|---:|---:|
| **refused-r1-bare-leaf-unscoped** | **4,587** | **4,587** | **4,461** |
| refused-field-access | 87 | 87 | 87 |
| refused-cross-language-leaf | 70 | 70 | 70 |
| refused-non-code-target-language | 36 | 36 | 36 |
| refused-production-to-test-declaration | 30 | 30 | 30 |
| refused-override-self-edge | 29 | 29 | 29 |
| refused-reflexive-edge | 5 | 5 | 5 |

So **4,587 of the 4,844 by_design rows are one policy** (the seven listed sum to exactly
4,844), and that policy's premise is a JS/Python premise applied to Swift. The r1 arm withdraws a row when the source file has no `import` that
reaches the target file. Swift intra-module files import nothing — measured in round 4: the complete
import vocabulary of all 102 corpus files is platform modules plus the module's own name, and **not
one names a sibling file**. This is the fifth language to find it (Dart, Swift, Kotlin, Go, and now
this round's confirmation), and Swift's own round-4 `applySwiftModuleScopeRestore` already repairs
4,651 of these rows.

### But the remaining 4,542 are NOT provable, and the lead's rule is why

The lead's constraint is exact: for `calls`/`uses`/`instantiates`/`references`, import reachability
proves which FILE a name came from, never which OBJECT a member-access is on, so **same-file is the
only provable case**. Applied to the 4,542 rows still withdrawn:

| test | rows |
|---|---:|
| rows examined | 4,542 |
| leaf declared in the **same file** as the source | **0** |
| leaf declared somewhere (any file) | 4,542 |
| declaring files for the leaf = 1 | 1,297 |
| declaring files = 0 | **0** |

**Zero same-file declarations.** By the lead's rule that nil-bound, no row is provable as written.

### The strongest remaining candidate, and why it is a trap

The 1,297 single-declaring-file rows are the tempting set. Narrowing to rows whose sole declaration
is **module-scoped** (owner NULL — a `func`/`struct`/`enum`/`class` at module level, which Swift
resolves unqualified with no import) gives 755, of which **698 are `decorates` attributes** (must be
excluded) and **57 are the remainder**.

Those 57 look like the answer and are not:

```
[instantiates] Tests/CacheTests.swift:66          UUID()            -> extension UUID   (Tests/RequestInterceptorTests.swift)
[instantiates] Tests/Completion.swift:47          NSLock()          -> extension NSLock (Source/Core/Protected.swift)
[instantiates] Source/Core/DataRequest.swift:448  JSONDecoder()     -> extension JSONDecoder (Source/Features/ResponseSerialization.swift)
[uses]         Example/Source/DetailViewController.swift:133  String.Encoding.utf8 -> extension Encoding
```

**Every single one is an `extension`.** The project *extends* Foundation types; it does not declare
them. Binding `UUID()` to `extension UUID` would assert that a Foundation call constructs a project
type — the L-1 defect class, and the same trap this lane already refuses in `applySwiftModuleScopeRestore`
(which excludes `decorates` by kind for exactly this reason).

**Falsified, as instructed.** Planting the binding and reading it back:

```
row: [instantiates] Tests/CacheTests.swift:66 leaf=UUID
declarations of 'UUID' in the project: 1
   extension owner=NULL in Tests/RequestInterceptorTests.swift
=> binding UUID() to that row would assert the call constructs the project's
   `extension UUID` of the Foundation type. That is a fabrication: an extension
   ADDS members to a platform type, it does not DECLARE the type.
```

So the honest decomposition of the 4,542:

| disposition | rows |
|---|---:|
| already restored by round 4's module-scope fix | 4,651 (separate, done) |
| still withdrawn, leaf declared nowhere | **0** |
| still withdrawn, leaf declared, **no same-file declaration** | 4,542 |
| …of which the sole declaration is an `extension` (fabrication risk) | **57** |
| …of which eligible for a same-file rule | **0** |

## 2. The externality ratio (task 3) — the by_design class is NOT a mis-declared externality

Swift declares 2,009 external (10.2%) against 4,844 by_design, which the lead flagged as unusual. The
test for "mis-declared externality" is whether a refused row names something the project holds outside
its own file. Measured over the entire r1 class: **4,542 of 4,542 are declared elsewhere, 0 in the same
file** — so they are not external, they are *unresolved internal* rows that a JS-premised guard
withdrew. That is a **correct by_design classification of a wrong withdrawal**: the label is honest
(the arm did decide), the decision is not.

There is one genuine externality class left unclaimed: the 43 `decorates` GAP rows.

| attribute | rows | project declarations | `isSwiftAttribute` |
|---|---:|---:|---:|
| `unchecked` (`@unchecked Sendable`) | 35 | **0** | 1 |
| `TaskLocal` | 6 | **0** | 1 |
| `main` (`@main`) | 1 | **0** | 1 |
| `dynamicMemberLookup` | 1 | **0** | 1 |
| **total** | **43** | **0** | |

All four are real Swift attributes, all declared **nowhere**, all flagged `isSwiftAttribute` by the
analyzer, and `SWIFT_ATTRIBUTE_RESERVED` already implements the `strict-absent` citation that would
claim them safely. They are excluded only because the original **five-repository** census found
`unchecked` (1 declaration) and `main` (6) declared somewhere else.

**This is the one bounded, provable, ship-able item in the whole 1,399.** 43 rows, and the safety
argument does not depend on my census: `strict-absent` is honoured by the arbiter only where the run
declares nothing for the target, so a project that ships its own `@main` still binds to its own
declaration and the claim falls through.

I did **not** ship it this round: widening a deliberately-evidenced exclusion from a single-corpus
count is the exact error that set's comment warns about, and the lead's standing rule is to classify
before coding. It is the recommendation, with the five-repo re-census named as the gate.

## 3. Corrected contract, and the two smaller corrections

Current HEAD, Swift-source scoped:

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| calls | 5,980 | 3,492 | 58.4 | 0 | 1,843 | 645 |
| uses | 5,452 | 3,541 | 64.9 | 0 | 1,506 | 405 |
| contains | 3,191 | 3,189 | 99.9 | 0 | 0 | 2 |
| decorates | 2,375 | 17 † | 2.2 † | 1,615 | 700 | 43 |
| instantiates | 1,924 | 1,122 | 58.3 | 0 | 695 | 107 |
| implements | 236 | 72 | 30.5 | 0 | 21 | 143 |
| references | 201 | 0 | 0.0 | 197 | 4 | 0 |
| imports | 200 | 0 | 0.0 | 196 | 4 | 0 |
| exports | 101 | 58 | 58.0 | 1 | 42 | 0 |
| extends | 88 | 35 | 39.8 | 0 | 0 | 53 |
| overrides | 35 | 6 | 17.1 | 0 | 29 | 0 |
| renders | 1 | 0 | 0.0 | 0 | 0 | 1 |
| **TOTAL** | **19,784** | **11,532** | **64.9 net** | **2,009** | **4,844** | **1,399** |

`11,532 + 2,009 + 4,844 + 1,399 = 19,784` **PASS**. RAW 58.3% / NET 64.9% — reproduces the lead's
figures exactly.

**† The `decorates` 17 remain false bindings** (`@available(...)` bound to `private var available: Int`,
`Tests/TestLifetimes.swift:59`), reported in round 7 and still standing. True `decorates` resolution is
**0**. Removing them gives resolved 11,515 and GAP 1,416 (the 17 land in the GAP), contract still
closed.

`implements` moved 52 → 72 and `extends` 9 → 35 since round 5 — the shipped reflexive guard plus the
late-externality pass, as measured then.

## 4. What this means, stated plainly

**Swift's GAP is not a resolution shortfall. It is 1,399 references to things this project does not
contain** — Swift stdlib and platform protocols (`Sendable`, `Equatable`, `CodingKey`), UIKit/Foundation
members (`UITableViewController`, `reloadData`), XCTest surface, and 43 compiler attributes.

The real remaining work in this lane is **not** the 1,399. It is the **4,542 rows a JS-premised guard
still withdraws**, and those are not recoverable by any rule I can defend: no same-file declaration
exists for any of them, and the only single-declaration candidates are `extension` symbols that would
fabricate platform-to-project edges.

The one thing worth shipping is **43 attribute rows**, and it is gated on a five-repository re-census,
not on more analysis.

## Files

- This document only. No source change, no index, no `dist/`.
- `validation/swift-lane/SWIFT-FOREIGN-ATTRIBUTION.md` — round 7 (scope correction, 445 file-level rows).
- `validation/swift-lane/SWIFT-USES-DECLARABLE.md` — round 6 (the 93 declarable / 20 not).
- `validation/swift-lane/SWIFT-R1-MODULE-SCOPE.md` — round 4 (the 4,651-row restore).
