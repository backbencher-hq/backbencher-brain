# swift: the `implements` and `extends` residuals — two priced verdicts, no sixth instrument

**BOOM-round census, 2026-11-29.** These are the last two residual classes in the lane. Both
are recorded as measured floors rather than claimed, and the pricing is below.

---

## 1. `implements` — 130 unresolved rows / 32 distinct names: **REFUSED as priced**

### The census

`--repo=alamofire`, gate `--dump` with **`BB_DUMP_LABEL=implements`**: 130 unresolved rows over
32 distinct targets, every one a standard-library or platform protocol the project ADOPTS but
cannot declare:

```
Sendable 61 · Equatable 8 · Hashable 7 · CodingKey 7 · Encodable 6 · Decodable 6
CustomStringConvertible 5 · Publisher 3 · OptionSet 2 · CustomDebugStringConvertible 2
URLSessionDataDelegate 2 · and 20 singletons: UIApplicationDelegate,
UISplitViewControllerDelegate, LocalizedError, ExpressibleByDictionaryLiteral,
ExpressibleByArrayLiteral, Sequence, RawRepresentable, URLSessionDelegate,
URLSessionTaskDelegate, URLSessionWebSocketDelegate, URLSessionDownloadDelegate,
AsyncIteratorProtocol, Codable, Encoder, KeyedEncodingContainerProtocol,
SingleValueEncodingContainer, UnkeyedEncodingContainer, CaseIterable, View,
PreviewProvider, WKExtensionDelegate
```

### Why the claim is refused

**A claim here has to name protocols, and protocol names are the MOST collision-prone
vocabulary in the language.** That is not a hunch — my own first two drafts of the list were
wrong, and the corpus caught both:

**Draft one included `Encoder`. It is DECLARED.** `struct Encoder: MessageToByteEncoder` in
`swift-nio/Tests/NIOPosixTests/CodecTest.swift:1950`. Citing it would certify a project's own
type as external — the exact failure mode this lane's discipline exists to prevent.

**Draft one also included `Error`. The Lead's independent census found
`public enum Error: Swift.Error` in multiple projects.** Same failure, one project later.

**And the near-miss that inverts the naive rule: `Sequence` (6 corpus hits) and `View` (5) are
NOT declared.** Every occurrence is an `extension` — `extension Sequence where Element == UInt8`,
`extension View`. An extension ADDS MEMBERS to a type declared elsewhere, so **a grep hit of the
form `extension X` is evidence that X is EXTERNAL, not local.** A census that counted hits
instead of their SHAPE would have wrongly narrowed this vocabulary by two of its largest names.

### The pricing, stated plainly

| | |
|---|---|
| rows recoverable | **130** of the 1,507-file arm's `implements` residual (2,435) |
| instrument cost | a sixth reserved vocabulary + fixture each way + a list-blind mutant |
| failure mode | **certifying a project's own conforming type as external** |
| track record | this lane's strongest results are refusals with numbers |

130 rows against an instrument whose failure mode is a false external claim is the weakest lever
remaining, and the strategy that has held all round is *a name a project plausibly declares is not
a platform fact*. **Refused, and the census travels with the refusal so a reopened lane can take
it in one edit if the bar ever changes.**

**What would change the verdict:** a corpus in which the protocol names are measurably never
declared (the five admitted repos are not that corpus — they contain `Encoder` and `Error`), or a
`strict-absent` mechanism that could be shown to be immune to a *nested* same-named declaration.

---

## 2. `extends` — the residual is **self-inflicted BY DESIGN**, not an unexplored gap

The `extends` residual (1,270 on the arm, 47 unresolved on `--repo=alamofire`) is largely the
disposition this lane **deliberately chose** in `95a339e5a`. The dump's first row is typical:

```
extends  unresolved  UIResponder  …  reasonCode=base-kind-presumed-class
```

A Swift base neither declared in the corpus nor known to be a protocol is **presumed a class and
left unresolved**, rather than guessed — because 452 of 1,336 `extends` edges (33.8%) were
measured to name a type the corpus declares as a PROTOCOL, i.e. an adoption wearing the superclass
label. The fix was **honesty, not a guess in the other direction**: the label stays whatever the
deterministic Swift rule says (the language requires SOME answer), but the edge now SAYS it is a
presumption (`confidence 0.6`, `reasonCode: "base-kind-presumed-class"`, tier `inferred`).

So a large share of `extends`'s unresolved residual is **the disclosure working as designed**: a
consumer that thresholds at 0.7 does not act on a coin flip, and the 452 rows are countable from
the stored graph. **It is a stated floor, not a gap.** Resolving it would require a project index
(D11 — no `swift` entry in `INDEX_SPECS`, deferred because production does not carry `.swift`),
i.e. an instrument, not a fix.

---

## 3. The gate mechanic a future reader will hit

**`BB_DUMP_LABEL` must be set, and this is not a convenience.** The label filter is applied
**BEFORE** the dump's bound: without it the bound is consumed by `calls`, so
`--dump | grep implements` returns nothing and reads as *"no unresolved implements rows"* — a
silent false negative. That is the filter-after-a-bound defect the gate's own header warns about.
Every census in this lane that produced a number used the label filter.
