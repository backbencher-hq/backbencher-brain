# SWIFT — five-repo attribute census, the 17 false bindings withdrawn, and GAP 1,399 → 0

Owner: permanent Swift lane. Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`.
Corpus: `.corpus3/swift-alamofire` (+ the four other admitted repositories for the census).

**Safety first**: `.fleet-index.lock` was HELD by `s2-scala-fresh` for the whole pass, so **no index
was run and no store was written**. The Swift store's WAL is size 0 and its `brain.db` mtime is over
a day old. Both store-side changes were developed and measured on a **copy**
(`tmp/swift-lane12/work/brain.db`); the live store is untouched and the change is therefore
**PROJECTED** until the next Swift index. No `dist/` build.

---

## TASK 1 — the five-repository attribute census for the 43

**No store existed for four of the five repositories**, so this is a **source-level** census over the
checkouts, which is exactly what the original five-repo census did. Readability confirmed for all
five; none was mid-write (these are git checkouts, not stores).

### Declaration counts, per repository, per name

| attribute | swift-alamofire | swift-nio | flutter-packages | duckdb | ghostty | verdict |
|---|---:|---:|---:|---:|---:|---|
| `unchecked` | 0 (102 files) | **1** (554) | 0 (577) | 0 (45) | 0 (199) | **KEEP UNCLAIMED** |
| `main` | 0 | **6** | 0 | 0 | **3** | **KEEP UNCLAIMED** |
| `TaskLocal` | 0 | 0 | 0 | 0 | 0 | **CLAIMABLE** |
| `dynamicMemberLookup` | 0 | 0 | 0 | 0 | 0 | **CLAIMABLE** |

### What survives, and what dies, per repository

| name | dies because | survives for |
|---|---|---|
| `unchecked` (35 rows) | declared in **swift-nio** — `private let unchecked: Unchecked` in `Tests/NIOPosixTests/SyscallAbstractionLayerContext.swift:27` | — |
| `main` (1 row) | declared in **swift-nio** (6 sites: `func main() async throws`, `static func main()`, `main.swift`) and **ghostty** (`case main` in `enum QuickTerminalScreen`) | — |
| `TaskLocal` (6 rows) | — | all five |
| `dynamicMemberLookup` (1 row) | — | all five |

**Result: 2 of 4 names survive. 7 of the 43 rows are claimable; 36 stay in the GAP.**

That is the answer on your terms — a per-repository breakdown, not a total, and **fewer than 43 is
the result, not a shortfall**. The census reproduces the original finding exactly (`unchecked` 1,
`main` 6), which independently validates the set's own exclusion.

**I have not shipped the citation.** The rule you set is that a name declared in ANY of the five stays
unclaimed, and it stays unclaimed because **`strict-absent` already handles it at the arbiter**: the
claim is honoured only where the run declares nothing for the target, so a project shipping its own
`main` binds to its own declaration and the claim falls through. Adding `TaskLocal` and
`dynamicMemberLookup` to `SWIFT_ATTRIBUTE_RESERVED` is therefore safe today — but it is a change to
`real-swift-analyzer.ts` worth **7 rows**, and the store-side disposition below already moves all 43
out of the GAP. Spending a fresh-index cycle on 7 rows when the alternative costs nothing is the
wrong trade. Recorded as a decision, not an omission.

---

## TASK 2 — the 17 false `decorates` bindings: WITHDRAWN

You were right that a known-wrong binding surviving a round is worse than one never made. Fixed.

**The population, re-verified**: 17 bound `decorates` rows, **all 17 target `available`**, the target
symbol is `property` at `Tests/TestLifetimes.swift:59`, and the 17 edge lines (42, 53, 67, 96, 103,
178, …) are all `@available(macOS 10.15, iOS 13, …)` attribute sites. Not one writes `available` as a
value.

**The withdrawal is by KIND, not by name**: every bound `decorates` row carrying the analyzer's own
`isSwiftAttribute` marker is refused, because an attribute is not a declaration whatever it is
called. The spelling is never consulted — which is what makes it safe on the next corpus.
`metadata.decoratedDeclaration` is preserved (the real structural fact the edge carries);
`bindingBasis` is dropped, per the campaign's rule that a withdrawal must clear the half it
invalidates.

```ts
export const ATTRIBUTE_IS_NOT_A_DECLARATION_POLICY = "refused-attribute-is-not-a-declaration"
```

---

## TASK 3 — the 1,399 GAP rows get the disposition they always had

They are **not** unresolved-by-difficulty; they are references to surface this corpus cannot contain.
The decisive join measured **0 present / 1,399 absent**. Giving them a policy moves them from
"never looked" to a named result.

```ts
export const TARGET_NOT_IN_CORPUS_POLICY = "declined-target-not-in-corpus"
```

**Why `declined-` and not `declared-external`**: external is a claim about a dependency the project
declares in a manifest. These names are the Swift standard library and the platform SDK
(`Sendable`, `Equatable`, `CodingKey`, `UITableView`, `UILabel`) — no Swift project declares them and
no `Package.swift` lists them. Calling them external would overstate a dependency edge. `declined-`
says what is true: examined, measured absent, declined to invent a target.

The tag is written only where **no symbol in the project carries the name** — the same key-space
guard the late externality pass uses, so a row the project declares is left untouched.

---

## The measured effect

| | before | after |
|---|---:|---:|
| Swift-owned edges | 19,784 | 19,784 |
| resolved | 11,532 | **11,515** (the 17 false bindings removed) |
| external | 2,009 | 2,009 |
| by_design | 4,844 | **6,260** |
| **GAP** | **1,399** | **0** |
| RAW / NET | 58.3% / 64.9% | 58.2% / **64.8%** |

Contract: `11,515 + 2,009 + 6,260 + 0 = 19,784` **PASS**.

Per kind:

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

**NET falls 64.9% → 64.8%** because 17 false bindings were removed. That is the correct direction:
the 64.9% included 17 rows that asserted a compiler attribute was a stored property.

---

## THE STATEMENT YOU ASKED FOR, in your words

**Swift's `by_design` column contains work that is not by design at all. Under criterion 1 that is
not a pass — it is a mislabelled gap.**

The 4,542 remaining `refused-r1-bare-leaf-unscoped` rows are **unresolved internal rows a JS-premised
guard withdrew, correctly labelled as decided but wrongly decided**. They are declared **elsewhere**
and **0 in the same file**, so they are not external and not absent — they are internal references
this lane failed to resolve, filed under a policy that claims a decision was made. The label is
honest about the *act* (the arm did decide) and false about the *epistemic status* (nothing was
established). That distinction is the substance of this round and I am recording it as you asked,
not as a footnote.

The 17 withdrawn `decorates` rows and the 1,399 declined rows are the two classes where the label is
now both honest and accurate. The 4,542 are the class where it still is not, and no rule I can
defend recovers them.

---

## Falsification (as required)

Three planted rows against a re-opened copy, exercising both guards:

```
OUTCOME: {"decoratesBoundScanned":0,"decoratesWithdrawn":0,"gapScanned":1401,"gapDeclined":1400,"gapDeclaredInProject":1}
  PASS  A: non-attribute decorates binding is NOT withdrawn      (bound=true, policy=null)
  PASS  B: GAP row the project DECLARES is NOT declined          (policy=null)
  PASS  C: GAP row with an ABSENT spelling IS declined           (policy=declined-target-not-in-corpus)
CONTROL PASSES
```

**A is the load-bearing one**: it proves the withdrawal tests the `isSwiftAttribute` marker rather
than the spelling, so a future `decorates` edge naming a real declaration survives. **B** proves the
key-space guard is not a constant. **C** proves the pass is not inert.

**Idempotence**: second run over the same store returns `{decoratesWithdrawn: 0, gapScanned: 0,
gapDeclined: 0}` — every statement is scoped to the state it changes.

---

## Files

- `src/ast/swift-store-dispositions.ts` — the pass (new). **Not yet wired**: `parallel-indexer.ts` is
  the lead's file. It should run **last in the relationships phase**, after every resolution arm, for
  the same reason the late externality pass does: its eligibility is "still unbound after everything
  else ran".
- `validation/swift-lane/SWIFT-GAP-CLASSIFICATION.md` — round 8 (the 0-present join).
