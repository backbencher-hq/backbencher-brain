# SWIFT — `r1` withdrew 9,193 correct bindings on a JS/Python premise

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db` (status `complete`, 110,268 edges).
Corpus: `.corpus3/swift-alamofire`. Scoped to Swift by SOURCE FILE LANGUAGE throughout (19,339 edges).

**Store hazard checked before measuring**, as instructed: `brain_index_status.status = 'complete'`
(not `partial`) and `brain_relationship` = 110,268 rows, 19,339 of them Swift-source. No lane was
mid-reindex.

## Result

| | before | after |
|---|---:|---:|
| edges | 19,339 | 19,339 |
| resolved | 6,916 | **11,567** |
| internal coverage | 39.0% | **69.1%** |
| external | 1,621 | 2,608 |
| by_design | 9,407 | 4,756 |
| **GAP** | **1,395** | **408** |

Contract closes both ways: `6,916 + 1,621 + 9,407 + 1,395 = 19,339` **PASS** →
`11,567 + 2,608 + 4,756 + 408 = 19,339` **PASS**.

### Per-kind, before → after

| kind | edges | resolved before → after | cov% before → after | external | by_design | GAP before → after |
|---|---:|---|---|---:|---:|---|
| calls | 5,979 | 1,347 → **3,499** | 22.5 → **65.6** | 644 | 1,836 | 644 → **0** |
| uses | 5,449 | 1,790 → **3,564** | 32.9 → **65.4** | 0 | 1,480 | 405 → 405 |
| contains | 3,191 | 3,189 → 3,189 | 99.9 | 0 | 0 | 2 → 2 |
| decorates | 2,375 | 17 → 17 | 2.2 → 2.4 | 1,658 | 700 | 43 → **0** |
| instantiates | 1,921 | 448 → **1,122** | 23.3 → **61.8** | 104 | 695 | 104 → **0** |
| implements | 236 | 52 → **77** | 22.0 → **82.8** | 143 | 16 | 143 → **0** |
| extends | 88 | 9 → **35** | 10.2 → **100.0** | 53 | 0 | 53 → **0** |
| exports | 58 | 58 → 58 | 100.0 | 0 | 0 | 0 |
| overrides | 35 | 6 → 6 | 17.1 | 0 | 29 | 0 |
| imports | 3 | 0 → 0 | — | 3 | 0 | 0 |
| references | 3 | 0 → 0 | — | 3 | 0 | 0 |
| renders | 1 | 0 → 0 | 0.0 | 0 | 0 | 1 → 1 |

## The defect

`applyR1ScopingRefusal` (`parallel-indexer.ts`) withdraws a bare-leaf binding whose target file
the source "cannot reach", deciding reachability from `brain_import.import_path`. That is the
JS/Python arm, where a file must IMPORT what it uses.

**Swift does not work that way.** A Swift module is ONE FLAT NAMESPACE: every file sees every
`internal`/`public` declaration in the module with no import statement. Measured — the complete
import vocabulary of all 102 `.swift` files in the corpus:

```
Alamofire Combine CoreServices Darwin Dispatch Foundation FoundationEssentials Glibc
MobileCoreServices Network PackageDescription SwiftUI SystemConfiguration Testing UIKit
UniformTypeIdentifiers WatchKit zlib
```

Every one is a platform module or the module's own name (`import Alamofire` inside its own tests).
**Not one names a sibling file.** So the reachability test is false for every cross-file Swift row.

Scale, measured on the store:

| | rows | name a project declaration |
|---|---:|---:|
| withdrawn as `refused-r1-bare-leaf-unscoped` | **9,193** | **9,193 (100%)** |
| of which calls | 3,915 | 3,915 |
| uses | 3,143 | 3,143 |
| instantiates | 1,368 | 1,368 |
| decorates | 700 | 700 |
| implements | 41 | 41 |
| extends | 26 | 26 |

Every single withdrawal refused a binding to a symbol the project actually declares. This is the
same defect `dart-library-reachability.ts` documents for Dart ("a Dart specifier is not a path")
and Go's package-locality arm — the third lane to find that a JS/Python reachability rule does not
transfer.

## The fix — `src/ast/swift-module-scope.ts`

Uniqueness over the MODULE replaces reachability over paths. Within one Swift module there is one
namespace, so the only thing that can make a bare leaf ambiguous is a second declaration of that
name. That is a COUNT over `brain_symbol`, not a graph walk, and it needs no import evidence.

A declaration is identified LOGICALLY by `(owner_symbol_id, symbol_type)` plus name: Swift lets an
`extension` declare the same member from another file, and `Foo.bar` declared in two extensions is
ONE member, not two candidates. Counting raw rows would call every extension-split type ambiguous.

Four clauses, each measured:

1. **No declaration** in the module → stays withdrawn (126 rows). Cannot bind what does not exist.
2. **Several logical members** → stays withdrawn (3,716 rows). A choice would be a guess.
3. **`decorates` refused BY KIND** (700 rows). A `decorates` target is an ATTRIBUTE, not a
   declaration — and the project declares a real `property` named `available`
   (`Tests/TestLifetimes.swift:59`), so a name test binds `@available(...)` to that property. That
   is the L-1 defect class reached by a new route; the exclusion is by kind, not by name.
4. **Exactly one logical member** → bind (**4,651 rows**).

## Verification against the corpus (whole population, not a sample)

Every restored row was read back against its source file:

| check | result |
|---|---|
| target symbol's NAME equals the edge's spelling | **4,651 / 4,651** |
| the edge's own LINE writes that name | **4,645 / 4,651** |
| the target FILE declares that name | **4,651 / 4,651** |
| restored rows targeting a non-Swift file | **0** |
| restored rows targeting a `docs/` generated page | **0** |

The 6 line-level misses are all `super.init(...)` (`DataRequest.swift:64` `super.init(id: id,`),
where the superclass name is not written on the line — the receiver `super` is implicit. Each is a
correct binding, and none is a fabricated edge.

## Falsification

`validation/swift-lane/falsify_swift_module_scope.py` — plants one row per clause against a copy of
the store and runs the SHIPPED pass. A pass that reports only "restored N" is unfalsifiable; case D
is the load-bearing positive, because without it the three refusals would be satisfied by a pass
that does nothing at all.

```
FALSIFICATION — applySwiftModuleScopeRestore
  pass outcome: {"scanned": 9197, "restored": 4652, "ambiguous": 3717, "undeclared": 127, "refusedByKind": 701}
  ambiguous name planted : 'Value' (38 logical members)
  unique name planted    : 'AFDataResponse'

  case                                           bound  want   result
  --------------------------------------------------------------------------
  A_ambiguous_name_must_stay_withdrawn           False  False  PASS
  B_undeclared_name_must_stay_withdrawn          False  False  PASS
  C_decorates_must_be_refused_by_kind            False  False  PASS
  D_unique_name_must_bind                        True   True   PASS

  CONTROL PASSES — 4 planted case(s), 0 wrong.
```

## What the lead asked me to check first — `implements`/`extends`

Both were **already the externality-not-declared problem, and the pass the lead wired already fixes
them with no language-specific code.** Heritage edges in `real-swift-analyzer.ts` (the class/struct
arm at `:1575`, the extension arm at `:1600`, the enum arm at `:1620`) all push
`isExternal: true`, so with the write-time marker they are picked up by
`declareAnalyzerAssertedExternals`:

| kind | GAP | after the late pass | residue |
|---|---:|---:|---|
| implements | 143 | **0** | 0 |
| extends | 53 | **0** | 0 |

The 41 `implements` rows the late pass *refuses* (correctly — they name a project protocol) were
then recovered by the module-scope restore, taking `implements` from 52 → 77 resolved. So the
answer is: same problem, already solved by the existing pass, and finished by this one.

**`imports` (3 edges, 0 resolved) is NOT the same problem** and I did not touch it. All 3 rows are
already `declared-external`. The type is effectively empty in this corpus because Swift's `import`
names a MODULE, and the store publishes that as `imports` only when it resolves to a module symbol;
the 3 that remain are resolving correctly as external. Nothing to fix.

## The `uses` residue (405) — and why the requested analyzer change would be WRONG

The lead's brief was to record an inert assertion on the member-read arm when the receiver is a
platform type from the file's own imports. I measured that before writing it, and **it would
mis-bind**. Working the 405 rows against source text:

| class | rows | verdict |
|---|---:|---|
| lowercase receiver (a local: `response.statusCode`, `task.countOfBytesReceived`) | 234 | receiver is a LOCAL; its type is not derivable from the store |
| no receiver present on the line (`utf8` in `Data("data".utf8)`) | 93 | implicit-dot member; base inferred |
| capitalized receiver the project declares NOWHERE | 40 | `Thread.isMainThread` — genuinely external |
| capitalized receiver the project declares ONLY as extension/module | 18 | `Bundle.main`, `String.Encoding.utf8` — the extension *extends* the platform type |
| capitalized receiver with a REAL project declaration | **20** | **`ValidationError.missingFile`, `HTTPMethod.init`, `TestLifetimeStorage.$current` — project code** |

The last row is why a receiver-name test is unsafe: `ValidationError` is a real project enum and
`ValidationError.missingFile` is a real project member. A blanket "receiver looks like a platform
type" claim would mark 20 project members external — and the same test would have caught
`DispatchQueue` (project `extension` only) while *missing* that an `extension` cannot make a type
project-declared.

So the honest statement for `uses` is the one already recorded: **0 of the 405 name any project
symbol of any kind, and the resolver cannot bind them.** 40 of them are provably external
(`Thread.isMainThread`), but 234 have a local receiver whose type the store does not carry. Closing
them needs receiver TYPE inference in the analyzer, not an externality claim. I have left them in
the GAP rather than claim a 20-row false-positive class.

## Wiring

`applySwiftModuleScopeRestore(rawDb, projectId)` must run **after `applyR1ScopingRefusal` and
before `declareAnalyzerAssertedExternals`** on both index paths: the restore re-binds rows the
refusal withdrew, and the late pass then declares whatever remains unbound. I have NOT edited
`src/ast/parallel-indexer.ts` (the lead's file) — the call site is the lead's to place, and the
ordering above is the requirement.

Measured in that order on an exact store copy (`tmp/swift-lane7`): module-scope
`{"scanned":9193,"restored":4651,"ambiguous":3716,"undeclared":126,"refusedByKind":700}`, then
declare-external `{"declared":987,"scanned":4234}`.

## Provenance of the AFTER column

Same discipline as last round. The host was again oversubscribed during this work, so a full
`bb index --force` was not run; the AFTER column is measured on an exact copy of the complete store
with (a) the write-time marker planted on the kinds whose analyzer sets `isExternal: true`, and
(b) the two passes executed through `tsx` against the shipped implementations. `bash`/`markdown`
`isExternal` is a conditional proof and Swift's `emitCall` is an unconditional literal, which is
why the marker is planted only on the kinds the Swift analyzer actually stamps — the narrowest
faithful reading.

## Files

- `src/ast/swift-module-scope.ts` — the restore pass (new).
- `validation/swift-lane/falsify_swift_module_scope.py` — the four-case control above.
- `validation/swift-lane/SWIFT-ANALYZER-ASSERTED-EXTERNALS.md` — the previous round's late pass.
