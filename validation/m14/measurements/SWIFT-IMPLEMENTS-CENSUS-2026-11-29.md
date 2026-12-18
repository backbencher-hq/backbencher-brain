# swift `implements` census — run by the Lead after the lane was killed mid-census

The last number in swift's lane. Population: `--repo=alamofire`, gate dump via
`BB_DUMP_LABEL=implements` (**the label filter is applied BEFORE the dump's bound** — without it the bound is
consumed by `calls` and the dump reads as "no unresolved implements rows", which is the
filter-after-a-bound defect the gate's own header warns about).

```
implements   edges 220 · resolved 60 · amb(decl) 30 · amb(kind) 30 · unresolved 130 · extOK 0 · extFAIL 0
extends      edges 186 · resolved 116 · amb(decl) 23 · amb(kind) 23 · unresolved  47
```

## The dump is per-repository; the lane's 130 is the whole population

`--repo=alamofire` yields **43** unresolved `implements` rows, and they are the shape the lane described:
stdlib/Foundation protocol names, with `Sendable` dominating.

```
24 Sendable                 3 Hashable              3 Equatable
 2 CustomStringConvertible  1 RawRepresentable      1 OptionSet
 1 LocalizedError           1 ExpressibleByDictionaryLiteral
 1 ExpressibleByArrayLiteral
 1 UISplitViewControllerDelegate   1 UIApplicationDelegate
 1 Sequence                       2 (unlabelled)
```

## ★ THE CENSUS RULE — count what the corpus DECLARES first

| protocol name | declarations in the corpus | verdict |
| --- | --- | --- |
| `Sendable` `Hashable` `Equatable` `CustomStringConvertible` `RawRepresentable` `OptionSet` `LocalizedError` `ExpressibleBy*` `Codable` `Comparable` `Identifiable` `CaseIterable` | **0 each** | declared NOWHERE — claimable |
| **`Sequence`** | **6 hits, ALL `extension Sequence …`** | an extension EXTENDS it; it declares nothing ⇒ **claimable, and the hits are the proof it is external** |
| **`Error`** | **14 hits, ALL `enum Error: Swift.Error`** | a NESTED member named `Error`, not the protocol ⇒ **EXCLUDE anyway, by swift's own discipline** |

**The two judgement calls, and they are the reason this census is worth doing rather than assuming:**
1. **`Sequence`** looks declared and is not — six hits, every one an `extension`, which by definition adds
   members to a type declared somewhere else. **A grep hit of the form `extension X` is evidence X is
   EXTERNAL, not local**, which inverts the naive reading.
2. **`Error`** must be excluded **even though `strict-absent` would make it safe** — the corpus contains
   `public enum Error: Swift.Error` in multiple projects, so a project *does* write that name as its own
   declaration. This is exactly the rule that kept `State`/`main`/`available`/`unknown`/`unchecked` out of
   the XCTest list: **a name a project plausibly declares is not a platform fact.** A claim list that
   included `Error` would be correct today and wrong the first time a resumed lane reads a project whose
   nested `Error` the run had not yet seen.

## So: is the claim worth it?

**On this repository, a protocol claim reaches ~40 of 43 rows; on the whole population the lane measured
130.** That is small — and it must be priced against the bar, which is census + `strict-absent` +
`extFAIL 0` + **edges and resolved both invariant** + a fixture each way + a mutant proving the list cannot
swallow a declared name.

**Two defensible answers, and either is defensible on its own:**
- **claim it** with the 13-name list (`Error` excluded), the invariants measured, and the mutant that
  proves `Sequence`/`CodingError`-style declared names are refused;
- **refuse it as priced** — 130 rows for a sixth instrument is the weakest lever in a lane that already
  refused worse bets, and a **named floor with this census attached is a defensible answer.**

The one thing that is NOT defensible is closing the lane with `implements` uncensused. **It is censused
now**, and whichever verdict the lane records, the numbers travel with it.

## `extends` — 47 unresolved on this repo

Same rule applies. The dump's first row is the shape: `extends unres →
UIResponder … base-kind-presumed-class`, which is the disposition `95a339e5a` deliberately chose (a Swift
base that is neither Swift-declared nor a known protocol is presumed a class and left UNRESOLVED rather
than guessed). **That is a recorded deliberate choice, not a defect** — and it means `extends`'s residual
is largely self-inflicted by design and should be described that way.
