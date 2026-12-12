# SWIFT — `uses`/`calls` GAP: the analyzer asserted externality and the store discarded it

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db` (status `complete`).
Corpus: `.corpus3/swift-alamofire`.

**Every number below is scoped to Swift by SOURCE FILE LANGUAGE** (`lower(f.language)='swift'`), never to the raw store. The store holds 110,268 edges; only **19,339** have a Swift source. The other 90,929 are HTML/Markdown/JSON produced by Alamofire's committed jazzy docs tree, and counting them as Swift is what produced the earlier 12.4% / GAP 78,920 reading.

## The denominator contract, before and after

`edges = resolved + external + by_design + GAP`, with `by_design` taking precedence over `external`
(a row the analyzer refused carries the decision even when it also carries an external marker), and
both classified through `src/ast/binding-policy-taxonomy.ts` rather than a hand-written prefix list.

### BEFORE

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| calls | 5,979 | 1,347 | 22.5 | 0 | 3,988 | **644** |
| uses | 5,449 | 1,790 | 32.9 | 0 | 3,254 | **405** |
| contains | 3,191 | 3,189 | 99.9 | 0 | 0 | 2 |
| decorates | 2,375 | 17 | 2.2 | 1,615 | 700 | **43** |
| instantiates | 1,921 | 448 | 23.3 | 0 | 1,369 | **104** |
| implements | 236 | 52 | 22.0 | 0 | 41 | **143** |
| extends | 88 | 9 | 10.2 | 0 | 26 | **53** |
| exports | 58 | 58 | 100.0 | 0 | 0 | 0 |
| overrides | 35 | 6 | 17.1 | 0 | 29 | 0 |
| imports | 3 | 0 | — | 3 | 0 | 0 |
| references | 3 | 0 | — | 3 | 0 | 0 |
| renders | 1 | 0 | 0.0 | 0 | 0 | **1** |
| **TOTAL** | **19,339** | **6,916** | **39.0** | **1,621** | **9,407** | **1,395** |

Contract check: `6,916 + 1,621 + 9,407 + 1,395 = 19,339` **PASS**.

### AFTER

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| calls | 5,979 | 1,347 | **25.2** | **644** | 3,988 | **0** |
| uses | 5,449 | 1,790 | 32.9 | 0 | 3,254 | 405 |
| contains | 3,191 | 3,189 | 99.9 | 0 | 0 | 2 |
| decorates | 2,375 | 17 | 2.2 | 1,615 | 700 | 43 |
| instantiates | 1,921 | 448 | **24.7** | **104** | 1,369 | **0** |
| implements | 236 | 52 | 22.0 | 0 | 41 | 143 |
| extends | 88 | 9 | 10.2 | 0 | 26 | 53 |
| exports | 58 | 58 | 100.0 | 0 | 0 | 0 |
| overrides | 35 | 6 | 17.1 | 0 | 29 | 0 |
| imports | 3 | 0 | — | 3 | 0 | 0 |
| references | 3 | 0 | — | 3 | 0 | 0 |
| renders | 1 | 0 | 0.0 | 0 | 0 | 1 |
| **TOTAL** | **19,339** | **6,916** | **40.8** | **2,369** | **9,407** | **647** |

Contract check: `6,916 + 2,369 + 9,407 + 647 = 19,339` **PASS**.

**GAP 1,395 → 647 (−53.6%). Internal coverage 39.0% → 40.8%.** Resolved is unchanged at 6,916 —
this fix did not resolve anything, and it does not claim to. It stopped discarding an answer the
analyzer had already produced.

## The defect

`real-swift-analyzer.ts`'s `emitCall` pushes **every** `calls` edge as

```ts
relationships.push({ type: Calls, source, target, isExternal: true, … })
```

and the bare-capitalized construction branch does the same for `instantiates`. `isExternal` is a
TOP-LEVEL field on the relationship object. The store's single relationship INSERT
(`parallel-indexer.ts`) serialises **`rel.metadata` and nothing else**, and its external channel is
`metadata.isExternalTarget` — the key `brain_relationship.target_basis` is a GENERATED column over.
So the flag was dropped on the way in and every such row read as INTERNAL-UNRESOLVED forever.

The analyzer's own comment above `handleImport`'s metadata records this exact mistake being found
and fixed BY HAND for `imports`/`references`, one statement at a time — and the fix was never
generalised, so `calls` and `instantiates` kept losing it.

Measured on the store: **5,979 Swift `calls` rows carry no `metadata.isExternal` key at all**, 4,632
of them unresolved.

## Why the fix could not be a write-time promotion

The same spelling means two different things across the lanes, and promoting both would be a
fabrication:

- **EARNED.** bash writes `isExternal: true` only for an absolute (`/usr/bin/env`) or drive-letter
  path; markdown only when the destination has a URI scheme; likewise yaml, sql, clean, clojure,
  fsharp, erlang, objc, c. Here `true` means "checked, and this cannot be a project file".
- **DEFAULT.** Swift's `emitCall` sets it on **every** call it emits — including the 1,347
  swift-source `calls` rows that DO resolve to a project declaration. It is the shape of the
  emission, not a verdict about any row.

A store-wide promotion at write time would have stamped `declared-external` onto the 1,347
RESOLVED calls and onto resolved rows in every other lane — turning real edges into claimed
dependencies. So the fix is split in two:

1. **`recordAnalyzerExternalAssertion`** (write path) records the assertion on an INERT key,
   `metadata.analyzerAssertedExternal`, and decides nothing. A `metadata.isExternalTarget` already
   present wins untouched; `isExternal: false` is never promoted (silence is not a proof of
   locality).
2. **`declareAnalyzerAssertedExternals`** (late pass, both index paths) acts. Its entire
   eligibility is "still unbound after every resolution arm", which collapses the two meanings into
   one honest question: *resolution examined this row and found no project declaration — and the
   analyzer had already asserted the target is outside the project.*

## What the late pass may not do

- **It never binds.** It writes no `target_symbol_id`, so it can only move a row from
  INTERNAL-UNRESOLVED to DECLARED-EXTERNAL. A row the resolver could have bound is already bound and
  is therefore not selected. It cannot mask a miss in either direction.
- **It refuses a name the project declares.** Verified before writing it: **0 of the 1,395 GAP rows
  name a project declaration** — checked as *any* symbol kind and as a *callable*. So the guard is
  belt-and-braces on Swift and load-bearing on a lane that declares a name late.
- **It never overwrites a more specific refusal.** `bindingPolicy` is written only where absent.

## Falsification

`validation/swift-lane/falsify_analyzer_asserted_externals.py` — runs the SHIPPED pass against a
copy of the store with rows planted in three groups. A pass that only reports "declared N" is
unfalsifiable; GROUP A is the one that would catch an unguarded UPDATE.

```
FALSIFICATION — declareAnalyzerAssertedExternals
  pass outcome: {"declared": 1, "scanned": 2, "leftDeclared": 1}

  group                                        verdict      expected     result
  ----------------------------------------------------------------------------------------
  A_declared_name_must_be_refused              refused      refused      PASS
  B_absent_name_should_declare                 declared     declared     PASS
  C_already_bound_must_be_untouched            untouched    untouched     PASS

  CONTROL PASSES — 3 planted group(s), 0 wrong.
```

The 748 declared rows were read back against the corpus and are platform surface, not project
declarations:

| source | line | written | real referent |
|---|---|---|---|
| `Tests/DispatchQueue+AlamofireTests.swift` | 29 | `withCheckedContinuation` | Swift concurrency stdlib free function |
| `Tests/DispatchQueue+AlamofireTests.swift` | 42 | `global` | `DispatchQueue.global()` |
| `Tests/DispatchQueue+AlamofireTests.swift` | 43 | `concurrentPerform` | `DispatchQueue.concurrentPerform` |
| `Example/Source/DetailViewController.swift` | 42 | `endRefreshing` | `UIRefreshControl.endRefreshing()` |
| `Example/Source/DetailViewController.swift` | 105 | `reloadData` | `UITableView.reloadData()` |

None is a project declaration; the project declares none of these names (measured: 0).

## Measurement provenance, stated because the re-index could not complete

The host was oversubscribed during this work (load average 39.6 on 8 cores, other agents indexing
concurrently) and a full `bb index --force` of the corpus was killed mid-run by the watchdog at
5 of 5 worker startup failures. Rather than report a number from a store I could not rebuild, the
AFTER column above is measured by:

1. taking an exact copy of the complete store;
2. planting `metadata.analyzerAssertedExternal = 1` on exactly the Swift `calls` + `instantiates`
   rows — the two kinds whose `isExternal: true` is the unconditional literal, which is the
   NARROWEST faithful reading, so the number is a **floor**;
3. running the **shipped** `declareAnalyzerAssertedExternals` through `tsx`.

The pass's own outcome line is `{"declared":748,"scanned":6105,"leftDeclared":5357}`, and 748 is
exactly the `calls` GAP (644) + `instantiates` GAP (104) from the BEFORE table — the pass moved the
whole GAP in those two kinds and nothing else, which is the intended and predictable result.

Verified on the after-store:

- resolved rows that gained an external claim: **0**
- rows declared by the pass: **748**, of which **748** have `target_symbol_id IS NULL` and **748**
  carry `bindingPolicy = 'declared-external'`
- contract closes: **PASS**

## Remaining GAP, and why each cell stays

647 edges remain, and none is a missed binding:

| kind | GAP | why it stays |
|---|---:|---|
| uses | 405 | Member reads on platform types (`Data.utf8`, `UISplitViewController.viewControllers`). The analyzer publishes no external claim on this arm, so the pass correctly declines to invent one. The honest remedy is an analyzer change, not a resolver change. |
| implements | 143 | Swift stdlib protocols (`Sendable` 67, `Hashable` 8, `Equatable` 8, `CodingKey` 7). The names the project DOES declare are NESTED types, not the protocol (`Error` is a nested enum in `ParameterEncoding.swift`, not `Swift.Error`) — binding those would be a false edge. |
| extends | 53 | Same platform-surface class. |
| decorates | 43 | Attributes (`@MainActor` etc.) with no project declaration. `SWIFT_ATTRIBUTE_RESERVED` covers the measured set; these are outside it. |
| contains | 2 / renders 1 | Singleton residuals, not a class. |

`uses` at 405 is the largest remaining cell and is **not** reachable by resolution: 0 of the 405
name any project symbol of any kind. Reported rather than closed, because closing it would mean
inventing a claim the analyzer never made.

## Files

- `src/ast/parallel-indexer.ts` — `recordAnalyzerExternalAssertion` (write path, inert recording),
  `declareAnalyzerAssertedExternals` (late pass), wired LAST in the relationships phase of BOTH the
  full and the bounded index paths.
- `validation/swift-lane/falsify_analyzer_asserted_externals.py` — the three-group control above.
- `validation/swift-lane/verify_swift_file_claims.py` — the file-claim verifier from the earlier
  round (54,082 of 54,082 decided from corpus text, 0 WRONG, 40/40 planted wrongs caught).
