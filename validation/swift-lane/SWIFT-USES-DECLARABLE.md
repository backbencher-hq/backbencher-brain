# SWIFT — the `uses` residue: what is declarable, what is not, and the matrix

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`.
Corpus: `.corpus3/swift-alamofire`. Scoped to Swift by SOURCE FILE LANGUAGE (19,339 edges).

**Store hazard checked first**: `brain_index_status.status = 'complete'`, `brain_relationship` =
110,268 rows, 19,339 Swift-source. No index was run; no `dist/` rebuild. Swift's store is clean.

## THE RECOMMENDATION, in one sentence

**The 93 are declarable and safe. The 20 are not, and the existing late pass's guard does NOT
separate them — it tests the MEMBER name, while the exposure is in the RECEIVER.**

## 1. The answer to "can the late pass reach the 93" — it cannot, and here is the exact reason

`declareAnalyzerAssertedExternals` was the right instinct, and its key-space guard (refuse any row
whose spelling the project declares under ANY kind) is exactly the guard the 20-row concern needs.
**But it cannot see these rows at all**, for a reason that is one line of code:

```ts
// parallel-indexer.ts — recordAnalyzerExternalAssertion
if (rel?.isExternal !== true) return rel?.metadata   // isExternal:false -> no marker
```

Every `uses` arm in `real-swift-analyzer.ts` pushes `isExternal: false` (`:2270`, `:2465`, `:3889`,
`:3933`). So `recordAnalyzerExternalAssertion` returns the metadata unchanged, **no
`analyzerAssertedExternal` marker is ever written for a `uses` row**, and the late pass's scan finds
zero of them. Verified on the store:

```
swift `uses` rows carrying analyzerAssertedExternal = 1 : 0
```

So the chain is: **the pass would be safe for the 93, but the 93 never enter its population.** The
fix is not a new guard — it is publishing the assertion in the analyzer, on the one arm that can
prove it.

## 2. What the 93 are, and why the proof is real

These are **receiver-less member reads** — a `.member` whose base is not an identifier. Measured
split of the 93 by what precedes the dot:

| base | rows | example |
|---|---:|---|
| string literal | 55 | `Data("Lorem ipsum.".utf8)` |
| call/paren result | 25 | `boundaryKey).utf8` |
| closure parameter (`$0.m`) | 6 | `$0.statusCode` |
| optional-chain tail (`x?.m`) | 4 | `response.response?.statusCode` |
| other (`window!.m`, key-path) | 3 | `window!.rootViewController` |
| **total** | **93** | |

The buckets are MUTUALLY EXCLUSIVE (a row is classified by the token immediately preceding the dot),
so they sum to the population.

**Distinct member names: 15.** The dominant one is `utf8` (70 of 93). The rest:
`uuidString` 7, `statusCode` 2, `taskInterval` 2, `key` 2, and one each of `currentRequest`,
`values`, `timeIntervalSinceReferenceDate`, `inserted`, `publisher`, `preferredMIMEType`,
`bigEndian`, `lowerBound`, `fileSize`, `user`.

**Declarations for all 15, measured project-wide and store-wide:**

```
utf8 0 · uuidString 0 · statusCode 0 · taskInterval 0 · key 0 · currentRequest 0 ·
values 0 · timeIntervalSinceReferenceDate 0 · inserted 0 · publisher 0 ·
preferredMIMEType 0 · bigEndian 0 · lowerBound 0 · fileSize 0 · user 0
```

**All 15 are declared nowhere — not as a type, not as an extension member, not under any owner.**
That matters because a member is a `brain_symbol` row with an `owner_symbol_id`; if no row carries
the name, the member cannot belong to a project type *by construction*. Swift's own extensions are
in the store (2,332 project type names, 3,782 owned members), so this is not a store that fails to
record extensions — it records them and none of the 15 appear.

Every sampled row is platform surface read through a non-identifier base:

```
Tests/RequestModifierTests.swift:81    Data("data".utf8)                     -> String.utf8
Tests/CacheTests.swift:66              UUID().uuidString                     -> UUID.uuidString
Tests/AuthenticationTests.swift:54     response.response?.statusCode         -> HTTPURLResponse.statusCode
Source/Core/Request.swift:1206         "\($0.statusCode)"                    -> URLResponse.statusCode
Source/Features/RequestCompression.swift:105  adler32Checksum(of: data).bigEndian -> UInt32.bigEndian
Tests/ValidationTests.swift:266        error?.acceptableContentTypes?.first  -> Array.first
```

**Verdict: these 93 are declarable and safe.** The proof is two facts the store holds — the base is
not an identifier, and the member name has no declaration anywhere — and neither can be produced by
a project that owns the member.

## 3. Why the 20 are NOT declarable — and why the existing guard misses them

The 20 rows where the receiver IS a project type, re-derived now that the multi-case enum fix has
landed:

| what binding would require | rows |
|---|---:|
| **REAL enum case — my enum repair makes these bindable** | **8** |
| synthesized `init` (memberwise/`map(Foo.init)`) | 6 |
| synthesized property-wrapper storage (`$isHeld`, `$current`, `$isRunning`) | 3 |
| synthesized `Optional.none` | 2 |
| synthesized `CaseIterable.allCases` | 1 |

**The 8 are `ValidationError.missingFile` ×4 and `.fileReadFailed` ×4**, all with the correct
`ValidationError` receiver. The multi-case enum fix contributes them: the case names now exist, so an
ONLY-LOGICAL-DECLARATION test binds them correctly.

**Caveat, and it is a real one:** that fix is a FRESH-INDEX change and this store predates it —
`missingFile` and `fileReadFailed` still have 0 symbol rows here (verified). So the 8 are bindable
*after the next Swift index*, not in the store as it stands. Until then they stay in the GAP, which
is correct: no declaration exists for them here, so nothing may bind or claim them.

**The other 12 cannot be bound and cannot be claimed.** Their targets are **synthesized** members —
`init`, `Optional.none`, `$isHeld`, `allCases` — which no symbol row will ever carry because the
compiler synthesizes them. Measured: `init` 0 declarations, `allCases` 0, `none` 0, `$isHeld` 0,
`$isRunning` 0, `$current` 0.

### THE CRITICAL MEASUREMENT: the existing guard would claim all 20

Because those 12 synthesized members have **0 declarations**, a pass that refuses only rows whose
*spelling* is declared would **claim every one of the 20** — including the 8 real project members
and the 12 synthesized project-type members. Evaluated over the 405:

| candidate guard | claims | **wrongly** |
|---|---:|---:|
| **G1** — the late pass as-is (member name undeclared) | 405 | **20** |
| **G2** — G1 + "receiver is not a project type" | 385 | **20** |
| **G3** — G2 + "row has NO identifier receiver" | **93** | **0** |

G2 does not help: the receiver test is applied to the *text*, and a synthesized member's receiver is
a project type, so those rows survive it. Only restricting to rows with **no identifier receiver at
all** separates 20 false claims from 93 true ones — and that is precisely the class the analyzer can
prove.

**So the guard that matters is not on the member name. It is on the BASE EXPRESSION BEING ABSENT.**

## 4. What the analyzer change is, and its exact scope

On `handleMemberUses` (the non-self member-read arm, `real-swift-analyzer.ts`), publish the external
assertion when the member read has **no identifier receiver**:

```
receiver-less member read (base is a literal / call result / optional chain / closure param)
  AND the member name is declared nowhere in the project
    -> isExternal: true   (which records analyzerAssertedExternal)
```

The store-side half already exists and is already wired — `declareAnalyzerAssertedExternals` runs
last on both index paths and refuses any spelling the project declares. Its guard then does the
confirming, which is exactly the layering the lead built.

**Why the second clause belongs in the ANALYZER and not only in the late pass:** it keeps the claim
narrow at the point of emission, so a store that later gains a declaration still gets the row refused
by the existing pass, and a store that never index-resolves the row still carries the honest
assertion. Belt and braces, each checkable on its own.

### Measured exposure, stated as exposure rather than a number

| | rows | what it costs if wrong |
|---|---:|---|
| rows this would declare | **93** of 5,449 `uses` (1.7% of the kind) | each wrongly-declared row removes a real dependency from the graph |
| rows it must NOT touch | **20** | 8 are real project enum members; 12 are synthesized members of project types |
| measured false-positive count | **0** | the 15 names have 0 declarations store-wide |

It would move `uses` GAP **405 → 312** and `uses` coverage **32.9% → 33.4%**. That is small; the
value is that it is a *provable* claim rather than a receiver-name heuristic, and that it closes the
class the lead asked about correctly instead of by a rule that would have been wrong 20 times.

## 5. The same-line self-edge matrix — complete for Swift

**Cross-file `contains`: 0 of 3,191.** Confirmed independently; every `contains` row is same-file
(`is_cross_file = 1` count is 0, and `source.file_id <> target.file_id` is 0). Swift's containment
is purely structural, which is what the grammar produces.

Remaining self-edges in this store (which PREDATES the shipped `reflexive-edge-refusal.ts`, so the
guard's effect is not yet applied to it):

| kind | self-edges | refused by the shipped guard? |
|---|---:|---|
| calls | 80 | no — guard does not cover `calls`; valid Swift dispatch |
| instantiates | 21 | **no, and the guard deliberately excludes it** (`REFUSED_REFLEXIVE_KINDS` = contains/implements/extends); a factory may construct its own type |
| exports | 18 | no — guard does not cover `exports`; a class exporting itself is a real edge |
| uses | 5 | no — guard does not cover `uses` |
| implements | **5** | **YES** — all are `enum Error: Swift.Error`, named in the guard |
| extends | 0 | n/a — but in scope of the guard |
| contains | 0 | n/a — but in scope of the guard |

So after the shipped guard runs: **5 `implements` self-edges are withdrawn, and the other 124 are
kept because they are real edges.** That matches the guard's stated design exactly — enclosure and
conformance are irreflexive, construction and dispatch are not. Both files agree on the same
partition, measured from different ends.

## 6. What I would NOT do

- **I would not ship G1 or G2.** Both claim 20 rows that are real project members. That is the L-1
  defect class, and this lane has refused it three rounds running.
- **I would not write the receiver-name externality rule** floated at the end of round 5 ("declared
  only as extension/module ⇒ external"). It covers 58 rows but its discriminating fact is still the
  receiver's spelling, and this measurement shows a synthesized member of a project type has, by
  construction, a receiver that IS a project type — so the rule would still need the base-absence
  test to be safe. Simpler to start from base-absence, which is provable.
- **I would not claim the 12 synthesized members.** They are correctly unresolved: no symbol row can
  ever carry `init`/`none`/`$isHeld`/`allCases` under a project owner, so there is nothing to bind
  and no evidence that the *enclosing expression* is external.

## Files

- This document only. No source change this round: the analyzer edit is `real-swift-analyzer.ts`
  (`handleMemberUses`), and the store-side half is the lead's already-wired late pass. I have stated
  the exact clause and its measured exposure so the lead can decide placement.
- `validation/swift-lane/SWIFT-USES-RESIDUE-AND-ENUM-CASES.md` — round 5's umbrella fix.
