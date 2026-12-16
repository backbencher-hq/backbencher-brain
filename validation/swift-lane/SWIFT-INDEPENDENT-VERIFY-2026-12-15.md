# Swift lane — independent verification of the round-12 narrow module-scope pass

Author: `swift-owner` (delegated verification; owner of this file only). Date: 2026-12-15.
English only; every number below is measured on the copies named here, not copied from another page.
No live-store write, no `bb index`/`--post`, no `git checkout`, no source edit outside this file.

## 0. What was verified, on what

| item | value |
|---|---|
| live store (read-only reference) | `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db` |
| live store size / sha256 | 371,142,656 B · `69465986eaa629affe3403cdd1c89f2fa7e94b03e507413cc6efb1934932322d` (WAL 0, mtime 2026-12-15 06:20:51 −0500 — unchanged during this verification) |
| private BEFORE copy | `tmp/swift-lane17/before.db` (sha256 of the live store at copy time; 371,142,656 B) |
| private AFTER copy | `tmp/swift-lane17/copy.db` (371,146,752 B) — row-for-row evidence below is from this copy |
| fresh re-run copy | `tmp/swift-lane17/recheck.db` — `before.db` copied again and the r12 driver run twice; final sha256 `e89b8263ccabc025f372bb7a37569495e40a36e7c14a48c30516932dc6127d64` = `copy.db` byte-for-byte |
| corpus | `.corpus3/swift-alamofire` (102 `.swift`; `https://github.com/Alamofire/Alamofire.git`; fp `e2b7fd322870326a017e5612c99d66862e4256d2`) |
| r12 source | `src/ast/swift-module-scope-r12.ts`, sha256 `76e0aa8f453f2854a9a5b163d36b7c22b8eb225d53db27c3014349050ff19433` |
| r12 driver / falsifier | `validation/swift-lane/run_swift_round12.ts` (sha256 `f3027a41d9651cc88ef776d7e619bfb71b6e7690df0d798fcc3a33577e9cb273`), `falsify_swift_round12.ts` (sha256 `3cfc3d68f9560fce06af61fc7aa60f55b1a3b71bc81b0781374d12267c3b8d82`) |
| commits anchored | r12 code+page `4bc6923b9`; page update `560661f87`; registry `e80f679bf` |
| store/project id | `89ff532a1af9dc06b45ce3a65de978b2530cc3b1` |
| artifacts read (not edited) | `validation/swift-lane/SWIFT-CERTIFICATION-RECONCILIATION.md` (page), `docs/index-integrity/axis-b-registry.json`, `tmp/swift-lane16/{narrow_store.json,candidates_all.json,wrong75.json,brain-r12.db}` (sibling artifacts owned by `swift-recon`) |

No index run, no `dist/` rebuild, no write to any `.tmp-un*` path, no edit to `src/`, `script/`,
`docs/`, or any sibling file. The falsifier was run against its own temp copy under `/tmp` and removed
its temp dir (`ALL ARMS PASS`, exit 0).

## 1. Re-run is deterministic, idempotent, and the falsifier passes 14/14

`npx tsx validation/swift-lane/run_swift_round12.ts <copy>` on a fresh `before.db` copy:

```
RUN1 {"scannedBound":4621,"keptBound":1120,"withdrawnBound":3501,"scannedUnbound":4542,
      "bound":578,"disposedDecorates":700,"leftUnbound":3264,
      "reasonCounts":{"withdraw:nested-target":3456,"withdraw:module-visibility-invalid":30,
      "withdraw:leaf-not-on-row-line":15,"unbound:decorates-disposed-by-kind":700,
      "unbound:no-visible-top-level":2901,"unbound:member-access-mixed":42,
      "unbound:member-access-all-qual":318,"unbound:leaf-not-on-row-line":3}}
RUN2 {"scannedBound":1120,"keptBound":1120,"withdrawnBound":0,"scannedUnbound":3264,
      "bound":0,"disposedDecorates":0,"leftUnbound":3264,
      "reasonCounts":{"unbound:no-visible-top-level":2901,"unbound:member-access-mixed":42,
      "unbound:member-access-all-qual":318,"unbound:leaf-not-on-row-line":3}}
```

- **Idempotent**: RUN2 keeps 1,120, withdraws 0, binds 0, re-disposes 0, leaves 3,264.
- **Deterministic**: `copy.db` and the fresh `recheck.db` are byte-identical (sha256
  `e89b8263ccabc025f372bb7a37569495e40a36e7c14a48c30516932dc6127d64`), so the pass is a pure
  function of the store facts.
- **Falsifier** `falsify_swift_round12.ts`: **14/14 PASS** — A (sound bound row stays), B (unsound bound
  row withdrawn), C (provable unbound row bound with `bindingBasis='swift-module-scope-r12'`, r1 policy
  removed), D (member-access unbound row stays unbound), E (`decorates` stays unbound, re-disposed),
  independence, F1–F4 idempotence, F5 contract closes (19,339 = 8,592+1,621+5,625+3,501),
  F6 GAP == withdrawnBound (3,501), F7 0 dangling.
- **Contract (Swift-scoped, 19,784 rows, symbol + file-level `*.swift`)** closes before and after:

| bucket | before | after |
|---|---:|---:|
| resolved | 11,515 | **8,592** |
| declared-external | 2,009 | 2,009 |
| by_design | 6,260 | **5,682** |
| GAP | **0** | **3,501** |
| total | 19,784 | 19,784 |
| RAW / NET | 58.20% / 64.78% | **43.43% / 48.34%** |

Delivered by the pass: −3,501 bound (`swift-module-scope` 4,621→1,120), +578 bound
(`swift-module-scope-r12` 0→578), r1 4,587→3,309, attribute 17→717, decorates external 1,615,
declined 1,395. Symbol-sourced contract after (19,339 rows; the falsifier's own scope): 19,339 =
8,592+1,621+5,625+3,501. Per-kind deltas after: GAP 3,501 = calls 1,707 + uses 1,751 + instantiates 30
+ implements 13.

## 2. The 578 newly bound rows (r12)

`bindingBasis='swift-module-scope-r12'`: **578** (all Swift, all `is_cross_file=1`), `bindingPolicy`
NULL on all 578 (a bound row carries no refused policy). By relationship type: **instantiates 411 ·
calls 167**. By target leaf: **Completion 395 · wait 148 · url 19 · Interceptor 16** = 578
(**Endpoint = 0** — the only `Endpoint` declaration is `Tests/TestHelpers.swift:37`, already bound
by the kept restore; nothing in r12 binds to it).

Module pairs: same-module internal **562** (AmTests→AmTests), same-module open **5**
(Alamofire→Alamofire), cross-module open+imported+@testable **11** (AmTests→Alamofire, all 11
`Interceptor` from `Tests/AuthenticationInterceptorTests.swift`, target `open`, source has
`@testable import Alamofire`). **0 cross-module internal** rows were bound (store rule refuses
internal targets; all 11 cross-module rows are `open` and the corpus is `@testable`-valid).

Corpus verification of the 578 (independent `verify578.py` over the 4,542 r1 candidates):
- 578/578 bare occurrence on the row's own corpus line;
- 578/578 target top-level in the store and corpus, target file declares the name;
- 578/578 pass the module/visibility rule under the store facts and under the corpus `@testable`
  rule; 0 rows whose source file declares the leaf (no shadowing); 0 same-file targets.

**`url` 19/20** — `.corpus3/swift-alamofire` candidate set `candidates_all.json` has 20 `calls url`
candidates, all targeting `Tests/Bundle+AlamofireTests.swift:45` (`func`, internal). r12 binds 19.
The one miss is `calls url Tests/ResponseSerializationTests.swift:843`; its enclosing symbol
`DownloadResponseSerializationTestCase` has `source_text` truncated to 46 chars spanning only line
838, so `lineFor` returns null (`r12` leaves it unbound with `unbound:leaf-not-on-row-line` 3
rows; the corpus line is `private var jsonEmptyDataFileURL: URL { url(forResource: "empty_data", …) }`
inside a computed property). The unbound `calls url` row is only line 843 (1 of the 20 candidates;
the other 19 are bound). All 119 symbol-sourced `uses url` rows remain unbound: **73 all-qualified +
46 mixed** (e.g. `Tests/DownloadTests.swift:83` `directory.url`, `Tests/RequestModifierTests.swift:127`
`let url = Endpoint.delay(10).url` — one bare and one qualified occurrence on the same line),
refused by the member-access rule. Two further `uses url` rows are file-level
`docs/js/jazzy.search.js` rows (`refused-field-access`, non-Swift sources) and are outside the
Swift-scoped population.

## 3. The 1,120 kept rows (old `swift-module-scope` basis)

- **0 invalid kept** under the robust corpus rule (and the 1,120 are exactly the corpus-valid kept
  set; see §5).
- **0 duplicate top-level declarations** across the kept rows (`kept_unique.py`: 0 of 1,120).
- **0 shadowed** by a declaration in the source file; **0** cross-module internal kept
  (cross-module kept are `public` 307 + `open` 140 = **447**, all from `Tests/` → `Source/` with a
  store import; same-module kept 673 = internal 601 + public 69 + open 3).
- All 1,120 still carry the old `why` reasonCode
  `a-swift-module-is-one-flat-namespace-so-a-bare-leaf-needs-no-import-the-name-has-exactly-one-logical-declaration-in-the-module`
  — stale for the keep/drop wording but still true of the kept rows (unique declaration in the
  module). By kind: calls 438, instantiates 644, extends 26, implements 12.
- Corpus-line shape: **1,114 bare + 6 none**. The 6 no-occurrence rows are all `instantiates` via
  `super.init`: `Source/Core/DataRequest.swift:64→Request`, `DataStreamRequest.swift:137→Request`,
  `DownloadRequest.swift:161→Request`, `UploadRequest.swift:80→DataRequest`,
  `WebSocketRequest.swift:162→Request`, `Tests/RetryPolicyTests.swift:52→DataRequest` (corpus lines
  are `super.init(id: id,` ×5 and `super.init(convertible: request,`). Kept store-line shape:
  1,120 = 1,095 bare (class 513 + function 438 + struct 114 + interface 30) + 25 none (class 20 +
  struct 5). The 25 store-line-none are the 6 `super.init` whose corpus line also has none, plus 14
  rows bare on the corpus line but `lineFor`-null in the store, plus 5 `struct` instantiations. Under
  the corpus-line reading the shape is the clean **1,114 + 6**.

## 4. The 4,621-row pre-r12 composition (every row accounted for)

`bindingBasis='swift-module-scope'` bound before = **4,621**; + 30 unbound (the
`refused-production-to-test-declaration` rows, basis `swift-module-scope`) = 4,651 total basis rows.

| class | rows | evidence |
|---|---:|---|
| target top-level (column 0) | **1,165** | 1,158 bare + 6 none (`super.init`) + 1 all-qual (`implements` `EmptyResponse` at `Tests/ResponseSerializationTests.swift:615`: `extension Swift.Bool: Alamofire.EmptyResponse`) |
| target nested | **3,456** | all-qual 3,283 (uses 1,688 + calls 1,595); mixed 82 (uses 63 + calls 19); bare 91 |

91 nested-bare leaves: `completion` 68, `appendResponseSerializer` 6, `map` 2, `message` 2, then 13
singletons (`read`, `body`, `resume`, `post`, `encoding`, `perform`, `retryOrFinish`,
`onURLRequestCreation`, `onURLSessionTaskCreation`, `cURLDescription`, `onFinish`, `event`,
`streamMessageEvents`).

## 5. Robust store/corpus audit of the 4,621 — 768 → 759 → 721

A "correct" bound row requires: target top-level (column 0 in `source_text`), target visible from the
source module under the module/visibility rule, kind-compatible, and the row's line not only
qualified/mixed. Four readings of the import/`@testable` facts (A and D/B share the store-import
facts; B and D additionally read corpus `@testable`; A is the naive single-line reading):

| reading | not-imported | crossmod-internal | crossmod-private | same-mod-private | invalid total | valid |
|---|---:|---:|---:|---:|---:|---:|
| A naive corpus (`@testable` same-line only, no `@_spi`) | 67 | 675 | 2 | 24 | **768** (top 2, nested 766) | 3,853 |
| B robust corpus (`@testable` same-line, multi-line, previous-line, `@_spi`) | 28 | 667 | 2 | 24 | **721** (top 0, nested 721) | **3,900** |
| C store imports only, no `@testable` at all | 28 | 1,043 | 2 | 24 | 1,097 (top 30, nested 1,067) | 3,524 |
| D store imports + corpus `@testable` | 28 | 667 | 2 | 24 | **721** | 3,900 |

- **A→B: 48 rows change class; the invalid count drops 47 (768 → 721)** — the intermediate step
  **768 → 759**: multi-line `@testable`\n`import Alamofire` at `Tests/ProtectedTests.swift:25–26`
  removes 9 `crossmodule-internal` rows; then **759 → 721**: `@_spi(WebSocket) import Alamofire` at
  `Tests/WebSocketTests.swift:11` (an attributed import not matched by the naive single-line regex)
  removes 38 `not-imported` rows. The 48th differing row moves from not-imported to
  crossmodule-internal (still invalid: target internal from another module), so it does not change
  the invalid total (9 + 38 = 47; 768 − 47 = 721).
- **C→D: 30 top-level rows** are the ones r12 withdrew as `module-visibility-invalid`; under the
  robust corpus rule they are **valid** (all 30 targets internal, all 30 sources `@testable`).
  Of the 667 crossmodule-internal rows, **666 are invalid under every reading**; the 1 remaining row
  (`Tests/WebSocketTests.swift` `@_spi` import) is `not-imported` under the naive reading and
  `crossmodule-internal` under the other three — invalid either way.

Rows invalid under ALL FOUR readings = **721**, composed of 666 crossmodule-internal + 28
not-imported + 2 crossmodule-private + 24 same-module-private + 1 WebSocketTests row
(not-imported→crossmodule-internal). So the 721 count is robust to the import-reading choice.
- Robust not-imported 28 by source: `Completion` 13, `TestLifetimes` 12, `DispatchQueue+AlamofireTests`
  2, `LeaksTests` 1 — all five files import only platform modules; a cross-module reference from
  them is genuinely unimported.
- 45 of the 102 corpus Swift files import `Alamofire`; 17 of those 45 write `@testable`. Seven
  test files do not import it: `LeaksTests`, `Result+AlamofireTests`, `FileManager+AlamofireTests`,
  `DispatchQueue+AlamofireTests`, `Bundle+AlamofireTests`, `TestLifetimes`, `Completion` (a test
  file in the same module needs no import; only the 28 rows reaching into `Alamofire` from those
  files are invalid). All 721 invalid rows were withdrawn by r12 under the `nested-target` class
  (r12 checks top-level first; the 30 top-level invalid rows went under `module-visibility-invalid`).

Composition of the 721 invalid: **667 crossmodule-internal** + **28 not-imported** +
**2 crossmodule-private** + **24 same-module-private**. All 721 are nested-target (target indented),
which is why the r12 outcome is class-consistent: 3,456 nested-target withdrawals = 721 invalid nested
+ 2,735 valid nested.

## 6. Withdrawal reconciliation — 3,501 withdrawn

3,501 = 721 invalid nested (withdrawn correctly) + 2,735 valid nested (withdrawn under
`nested-target`) + 30 top-level `module-visibility-invalid` (valid under `@testable`) + 15
`leaf-not-on-row-line` (14 valid under the corpus line, 1 all-qual).

- **Over-withdrawal = 44** (valid under the robust corpus rule but withdrawn): **30
  `module-visibility-invalid` + 14 `leaf-not-on-row-line`**. Measured by `overwithdraw.py`: 1,120
  corpus-valid kept, 44 corpus-valid withdrawn, **0 corpus-invalid kept (over-bound)**.
- The 30 module-visibility over-withdrawals: all targets top-level, bare on row line, internal,
  `@testable` in the source: **`Protected` 20** (`Source/Core/Protected.swift:84` class),
  **`Instant` 3** (`Source/Core/Instant.swift:34` struct), **`PathMonitor` 7**
  (`Source/Features/OfflineRetrier.swift:247` struct). These are the documented store-only
  conservatism (no `@testable` flag in `brain_import`) — the pass under-binds, never over-binds.
- The 14 leaf over-withdrawals: `implements AlamofireExtended` ×8 (`URLSessionConfiguration`,
  `Bundle`, `SecTrust`, `SecPolicy`, `Array`, `SecCertificate`, `OSStatus`, `SecTrustResultType`),
  `implements RequestDelegate` (`Session.swift:1334`), `implements SessionStateProvider`
  (`Session.swift:1385`), `implements UploadConvertible` (`MultipartUpload.swift:85`),
  `implements URLConvertible` (`TestHelpers.swift:321`), `calls stored` `RequestTests.swift:1033` and
  `RetryPolicyTests.swift:68` (target `Tests/TestLifetimes.swift:257`). The 15th leaf row
  (`EmptyResponse` at `Tests/ResponseSerializationTests.swift:615`) is the exception: the corpus line
  is `extension Swift.Bool: Alamofire.EmptyResponse` — all-qualified, so withdrawing it is correct.
  Its `source_text` is truncated (the enclosing symbol `DownloadResponseSerializationTestCase` at
  838 covers 46 chars), which is why the pass saw no row line.
- **15 leaf rows**: 14 valid, 1 all-qual; **30 module-vis**: all 30 valid; so the pass's
  `module-visibility-invalid` + `leaf-not-on-row-line` classes are over-withdrawing by 44 in total
  (the only over-withdrawal in the whole pass).
- **Shadowing**: none of the 44 (and none of the 578 bound) is shadowed by a declaration in its
  source file.

## 7. Stale metadata on the bound 578 (and on the r1 remainder)

- All **578** bound rows still carry `premiseMismatch='r1-import-reachability'` and
  `premiseMismatchProof` (578/578) — the r1 guard's premisal text, which is now false of a bound
  row. `bindingPolicy` is NULL on all 578. This is a metadata-hygiene residue of the r1 guard, not
  a binding error; the rows are bound and scored. It should be cleared/rewritten when the r12 pass
  is wired (or by a follow-up metadata cleanup), and the note flags it so nobody reads the
  `premiseMismatch` as a current state.
- All **4,587** original r1 rows still carry `premiseMismatch` after the pass (4,587 total):
  578 bound (no policy) + 700 `refused-attribute-is-not-a-declaration` + 3,264
  `refused-r1-bare-leaf-unscoped` + 45 file-level (`refused-r1-bare-leaf-unscoped`).
- **Withdrawn 3,501**: 0 stale `bindingPolicy`, 0 stale `bindingBasis`, 0 `isExternalTarget`/
  `externalReason`; `r12Withdrawn:true`, `r12WithdrawClass`, reasonCode
  `r12-withdrawn-module-scope-binding-unsound`; target NULL, is_cross_file 0.
- **717 attribute rows**: all 717 are `decorates`; 700 re-disposed + 17 pre-existing.
- **File-level r1 rows**: store-wide 48 (42 exports + 3 uses + 3 `references`), each carrying
  `premiseMismatch='r1-import-reachability'`. Of those, **45 are Swift-file-level** (42 exports +
  3 uses, all `Source/` or `Tests/` `*.swift`), so the Swift-scoped r1 total after the pass is
  **3,309 = 3,264 symbol-sourced + 45 file-level** — matching the page's arithmetic. The other 3
  file-level rows are `Documentation/AdvancedUsage.md` `references` (non-Swift source path, outside
  the Swift-scoped contract); store-wide r1 policy rows are 4,590 before (4,542 symbol + 48
  file-level) and 3,312 after (3,264 symbol + 48 file-level).

## 8. The 75 WRONG rows (verifier population)

Measured on the AFTER copy with `verify_swift_population.py` (contains excluded, Swift targets only):

| | live store | AFTER copy |
|---|---:|---:|
| edges / resolved | 110,268 / 17,732 | — / 14,809 |
| contains excluded | 22,139 | 22,139 |
| checkable | 8,403 | **5,480** |
| OK / WRONG / UNVERIFIABLE / NOT-SWIFT | 8,251 / **75** / 0 / 77 | 5,328 / **75** / 0 / 77 |
| decided | 8,326 | **5,403** |
| wrong rate | **75/8,326 = 0.901%** | **75/5,403 = 1.388%** |

Same 75 rows, all in the `structural-declared-both-ends` family (none in the module-scope family —
the verifier's callability rule and the r12 restart never touch those rows). The denominator drops
because the verifier inspects only bound rows and the 3,501 withdrawn rows (plus GAP) drop out; the
rate rises from 0.901% to 1.388% on the AFTER copy purely from the honest denominator reduction.
The verifier is blind to member-access mis-binds (its own caveat), so it cannot see the 3,501
unsound binds that were withdrawn — those are measured by §5–§6, not by this instrument.

Split: **property 63 · class 11 · struct 1**; all `/structural-declared-both-ends/`. Groups by leaf:
`request` 38 (ResponseTests 23 → `ResponseTests.swift:737`; Request.swift 12 → `:227`;
DataStreamRequest 3 → `:60`), `_URLEncodedFormEncoder` 5, `description` 4, `response` 4,
`performDefaultValidation` 4, `SingleValueContainer` 3, `UnkeyedContainer` 3, `acceptableContentTypes`
3, `method` 3, `adaptHandler` 2, `string` 2, `Pong` 1, `retryHandler` 1, `isDroppedConnection` 1,
`upload` 1.

**12 constructor false-WRONGS** (all verified): the verifier flags `Target(...)` calls against a
`class`/`struct`'s own declaration line as "non-callable property". `_URLEncodedFormEncoder` 5
(`URLEncodedFormEncoder.swift:481`), `UnkeyedContainer` 3 (`:958`), `SingleValueContainer` 3
(`:814`), `Pong` 1 (`WebSocketRequest.swift:119` struct; call `:297`) — the page itself lists
`_URLEncodedFormEncoder`, `SingleValueContainer`, `Pong` as examples and "11 class + 1 struct".

**3 closure-typed-property false-WRONGS** (verified against the corpus):
- `adaptHandler` 2 (`RequestInterceptor.swift:164, :169` → target `:151 private let adaptHandler:
  AdaptHandler`); `retryHandler` 1 (`:203` → `:188`). The typealiases at `:137`/`:142`
  (`public typealias AdaptHandler = @Sendable (...) -> Void`, `RetryHandler` likewise) make the
  properties function-typed closures, and **calling a stored closure property is legal Swift** —
  the bindings are to the right property. The verifier's "non-callable property" rule is wrong for
  function-typed properties: it tests only `func `/`->`/`()`/`case ` in the declaration text, and a
  bare `private let adaptHandler: AdaptHandler` contains none (a typealias hides the arrow).
- `isDroppedConnection` 1 (`TLSEvaluationTests.swift:565` → property `:260`
  `let isDroppedConnection = error.value.map(...) ?? false`; the real `static func
  isDroppedConnection` is `:574`). Corpus line 565 is `Self.isDroppedConnection(error)` inside
  `DroppedConnectionRetrier.retry`, so the row's referent is the static func; the binding names the
  unrelated Bool local. That is a **genuine name-collision mis-bind**, and the verifier's WRONG
  verdict is correct (though for the shallow reason that the targeted property is non-callable).
- Confirmed-false verdicts total **15** = 12 constructor + 3 closure-typed properties; genuine
  WRONG rows = **60** = 38 `request` + 4 `description` + 4 `response` + 4 `performDefaultValidation`
  + 3 `acceptableContentTypes` + 3 `method` + 2 `string` + 1 `upload` + 1 `isDroppedConnection`.

**Remaining 60 genuine-WRONG groups** — per-row classification is by leaf/group, not exhaustive per
row; each group's example verified:
`request` 38 (target `let/var request: URLRequest?` at `Request.swift:227` / `DataStreamRequest.swift:60`
/ `ResponseTests.swift:737`; calls are `eventMonitor?.request(self, …)` to the `EventMonitor`
protocol's `func request`); `performDefaultValidation` 4 (target `ServerTrustEvaluation.swift:155
private let performDefaultValidation: Bool`; real `public func performDefaultValidation(forHost:)` at
`:620`); `response` 4 (target `Concurrency.swift:121 public var response`; calls at 536/557/326/346
are `response(queue: …, responseSerializer: …)` to `DataRequest.response(queue:responseSerializer:…)`
at `DataRequest.swift:322/339`); `description` 4 (target `Response.swift:278`; calls at
101/288/400/414 are `DebugDescription.description(~)` to `static func description` at
398/410/418/428); `acceptableContentTypes` 3 (target `Validation.swift:71 fileprivate var`; calls at
177/227/288 invoke the `validate(contentType acceptableContentTypes: @escaping @Sendable @autoclosure
() -> S)` closure parameter of that name); `method` 3 (target `SessionTests.swift:37`; calls are
`Endpoint.method(.post)` at 886/920/954 to `TestHelpers.swift:207 static func method`); `string` 2
(target `WebSocketTests.swift:724 var string: String?`; calls are
`URLSessionWebSocketTask.Message.string("Echo")` — an enum-case constructor of a Foundation type);
`upload` 1 (target `TestHelpers.swift:248 static let upload`; call at :480 is `upload(data, to:)` to
the `func upload` at :473); `isDroppedConnection` 1 (above).

## 9. Wiring gaps (r12 pass not wired)

Measured by grep over `src/` and `script/`:
- `script/apply-guards.ts` imports and calls only `applySwiftModuleScopeRestore` (`:33`, `:145`). No
  r12 import or call.
- `src/ast/parallel-indexer.ts` imports `applySwiftStoreDispositions` (`:15`) and
  `applySwiftModuleScopeRestore` (`:46`, called `:13119`) and calls `applySwiftStoreDispositions` at
  `:14083`; no `swift-module-scope-r12` import and no `applySwiftRound12Scope` call.
- No file in `src/` or `script/` references `swift-module-scope-r12`, `applySwiftRound12Scope`, or
  `Round12` other than the r12 module itself.

So the pass exists, is falsified, and is measured only on a copy; it is **NOT** in the index
pipeline or the apply-guards script. Any wiring must run after `applySwiftModuleScopeRestore`
(before the late externality pass), and the live store still shows the 4,621 unsound binds.

## 10. Direction / hygiene facts checked

- **Production→test resolved = 0**: resolved `layerFlow` on the AFTER copy = test→test 3,348,
  core→core 3,546, test→unresolved 1,596, core→unresolved 102; `core→test` = 0; `Example/`→`Tests/`
  resolved = 0. (Direction remains one-way; not changed by the pass.)
- **Source-text truncation**: 129 of 4,542 r1 rows have the enclosing symbol `source_text` not
  covering the row line (40 are bare on the corpus line); the `url` miss above is one such provable
  case.
- **Row-id stability**: relation ids include the trailing line number; matches `r.line_number` for
  all 4,542 (`stable_id.py`: 0 mismatches).
- **Live store untouched**: sha256 identical before and after; no WAL growth; no `.tmp-un*` write.

## 11. Discrepancies against the page (do not edit; record only)

All page numbers are from
`validation/swift-lane/SWIFT-CERTIFICATION-RECONCILIATION.md` (commit `560661f87`). Measured
differences:

1. **Withdrawn count**: page §5.1/criteria says "3,493 of the current 4,621 … fail the soundness
   rule" (and "4,651 … 4,621 bound, 30 unbound"). Measured withdrawn = **3,501**; 4,651 basis rows =
   4,621 bound + 30 unbound is right. The page's own after-table §5.2 uses 3,501 correctly, so 3,493
   is a stale figure in one sentence.
2. **Endpoint 8**: page §5.2 "by target: `Completion` 395, `wait` 148, `Interceptor` 16,
   `Endpoint` 8, others 11" (= 578). Measured: **Endpoint 0**, **url 19**, others 0 (16+19+148+395+0
   = 578). The only `Endpoint` declaration (`Tests/TestHelpers.swift:37`) is already bound in the
   kept restore; r12 binds no row to it. The `Endpoint 8` figure should read `url 19` (or fold url
   into others).
3. **"corpus line DOES contain the leaf for all 15"**: the 15th `leaf-not-on-row-line` row
   (`EmptyResponse`, `Tests/ResponseSerializationTests.swift:615`) writes `Alamofire.EmptyResponse`
   (all-qualified), not bare; the other 14 are bare. So 14 of 15 are corpus-line-provable, and
   the page's own §5.2 "14 of the 15 would be kept under a corpus-line check" is the right reading;
   the sentence "for all 15" is wrong for that row.
4. **`3,309 = 3,264 + 45 file-level`**: confirmed for the Swift-scoped population — the 45
   Swift-file-level r1 rows are 42 `exports` + 3 `uses`. Store-wide there are 48 file-level r1
   rows (42 exports + 3 uses + 3 `references` from `Documentation/AdvancedUsage.md`, non-Swift);
   store-wide r1 policy total is 4,590 before / 3,312 after, Swift-scoped 4,587 before / 3,309
   after. No discrepancy here — a scope note only.
5. **Sibling `narrow_store.json` withdraw length 3,520 vs 3,501 actual**: 19 rows the sibling
   candidate script classifies `WITHDRAW: no-source-line` are kept by r12 (all `instantiates`:
   `TemporaryDirectory` 4 · `Protected` 6 · `Endpoint` 3 · `Networking` 2 · `AlamofireNotifications`
   1 · `RequestTaskMap` 1 · `MultipartFormData` 1 · `ContentView` 1; all with top-level targets and
   a bare corpus line — the sibling's candidate scan withdrew rows whose enclosing symbol
   `source_text` does not span the row line, while r12 keeps them because the target is a
   `class`/`struct` and `occShape == "none"` is allowed for those). The page's after-table uses
   3,501 (the actual). Do not edit the sibling artifact; note the 19-row delta.
6. **§4 criterion-7 caveat**: page §4 rows/§6 read 75/8,326 = 0.901% (live store). My AFTER-copy
   measurement is 75/5,403 = 1.388%; the page does not show 1.388% in the read passages — it states
   0.901% live. Both are correct for their store; the 1.388% is the AFTER-copy denominator.
7. **"579 name/line-verified rows" (page §4 criterion-7 / "what remains") vs measured 578 bound**:
   the verifier's r12 driver binds exactly **578** (`bound: 578`), and the page's own §5.2 uses
   578 throughout (578 bound, 578/578 corpus-verified, 4,621+578=1,120 kept...). The 579 in the
   closing "what remains" sentence is a one-off arithmetic slip (578 bound + 1 unbound `url` miss
   would be 579 only if the unbound row were counted as verified; it is not verified — the pass
   leaves it unbound). Recorded as a page-number discrepancy: should read 578.

## 12. Verification status / what remains

Verified independently on fresh copies:
- pass determinism, idempotence, falsifier 14/14, contract closes, GAP 0→3,501, per-kind edges;
- 578 bound (by kind 411/167; target 395/148/19/16; module pairs 562/5/11; 0 Endpoint; url 19/20
  with the truncated-span miss);
- 1,120 kept (0 invalid, 0 duplicate top-level, 0 shadow, 0 cross-module internal, stale reasonCode,
  1,114 bare + 6 `super.init`);
- 4,621 composition (1,165 top + 3,456 nested; 3,283/82/91);
- robust audit 768→759→721 (invalid 721 = 667+28+2+24; valid 3,900; `@testable` 45 files / 17
  files; ProtectedTests multi-line 9; WebSocketTests 38 + 1 move; 7 test files do not import
  Alamofire);
- withdrawal 3,501 = 721 invalid + 2,735 valid nested + 30 module-vis + 15 leaf; over-withdrawal 44
  (30 + 14), `EmptyResponse` all-qual exception, 30 by target (Protected 20, Instant 3, PathMonitor
  7);
- stale metadata: 578 bound carry `premiseMismatch`+proof; 4,587 Swift-scoped total unchanged;
  withdrawn clean; 717 attribute rows; file-level r1 45 Swift-scoped (42 exports + 3 uses) / 48
  store-wide (+3 non-Swift references); Swift-scoped r1 4,587→3,309, store-wide 4,590→3,312;
- 75 WRONG split (63 property + 12 class/struct), 15 confirmed-false verdicts (12 constructor +
  3 closure-typed-property: `adaptHandler` 2, `retryHandler` 1), 1 genuine-misbind-but-verifier-
  wrong-reason (`isDroppedConnection`), remaining 60 genuine rows grouped by leaf (not per-row
  exhaustive);
- wiring gaps (`apply-guards.ts`, `parallel-indexer.ts`), prod→test 0, source-text truncation 129,
  row-id stability, live store hash unchanged.

Not done / not claimed:
- The 60 genuine WRONG rows are classified by leaf group (9 groups), not audited row-by-row beyond
  the examples given; no per-row verdict table is asserted here.
- The verifier is blind to member-access mis-binds (it scores name-presence/callability), so §8's
  75 is not a soundness measure of the module-scope family; §5–§6 are.
- No fix was applied: this note changes no source and no store. The r12 pass is not wired; the live
  store still has 4,621 `swift-module-scope` bound rows (of which 3,501 are unsound) and 0 GAP.
- Scratch measurements lived in `tmp/swift-lane17/` and are deleted by the committing turn; the
  numbers are reproducible from the store facts and the commands in this note (`run_swift_round12.ts
  <copy>`, `falsify_swift_round12.ts`, `verify_swift_population.py <copy> <corpus>`), all with
  `file:…?mode=ro` reads and no writes to `.tmp-un*`, `src/`, `script/`, `docs/`, or the live store.

## 13. Bottom line

The round-12 pass is **sound on what it keeps and binds**: 1,120 kept rows all pass the robust rule
(0 invalid, 0 duplicate top-level, 0 shadow, 0 cross-module internal), 578 bound rows all pass under
both the store rule and the corpus `@testable` rule (url 19/20; Endpoint 0), the pass is
deterministic and idempotent (byte-identical copies, RUN2 withdraws 0), and the falsifier passes
14/14. Its **only over-withdrawal is 44 rows** (30 store-only `@testable` conservatism + 14
trusted `source_text` truncation), both documented classes; the trailing 15th `leaf` row is
all-qualified and correctly withdrawn. Residual issues: (a) **578 bound rows still carry the stale
`premiseMismatch`**, (b) r12 is **not wired** into `apply-guards.ts`/`parallel-indexer.ts`, (c) the
75-WRONG AFTER-copy rate is 1.388% (same 75 rows, smaller denominator; live 0.901%), with 15
confirmed-false verdicts (12 constructor + 3 closure-typed-property) and 1 name-collision
(`isDroppedConnection`) whose verdict is right but whose targeted declaration is the wrong local.
Page discrepancies in §11 are recorded for the page owner; none changes the soundness verdict
above.
