# SWIFT CERTIFICATION RECONCILIATION

Status: COMPLETE (measured 2026-12-15, read-only on the live store; r12 pass run on a COPY).
Author: swift-recon (delegated lane worker). Scope: `validation/swift-lane/` and swift-only modules under `src/ast/`.
Commits: `3b5441c8c` (first pass), `df281568d`, `91d832452`, `3c8827781` (§3 OK-decomposition to
3,630 structural + 4,621 module-scope = 8,251), and the correction commit for this pass's
independent-verification addenda (swift-owner, `e38ae7a98`). Files: this page,
`falsify_swift_round12.ts`, `run_swift_round12.ts`, `measure_swift_round12.py`,
`measure_swift_narrow_candidates.py`, `src/ast/swift-module-scope-r12.ts`.
No live-store write, no `bb index`/`--post`, no `git checkout`; live store db mtime 06:20Z, WAL 0.
Corpus on disk: `.corpus3/swift-alamofire` (102 `.swift`; the store indexes 489 files of all
languages = 102 swift + docs/JSON/HTML/JS/CSS/XML/TOML).

Store under test (read-only): `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`
(371,142,656 B; codebase_git Alamofire.git@e2b7fd...; 489 files indexed, 102 `.swift`; the old
"157 files" wording in `SWIFT-NONCALLABLE-PROPERTY.md` is not this store's count).

## 1. The 4,587 mislabelled rows (reproduced from the current store)

Store opened read-only, 2026-12-15: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db`
(371,142,656 B; `brain_index_status.status='complete'`, 489/489 files, 110,268 rows, 0 errors,
`brain.db` mtime 06:20Z, WAL 0, no `.index.lock`).

Predicate: Swift-source file (`lower(f.language)='swift'`, **including file-level rows** whose
`source_symbol_id IS NULL` and whose path is parsed from `id` after `:rel:file:`),
`target_symbol_id IS NULL`, `json_extract(metadata,'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`.

| split | rows | by kind |
|---|---:|---|
| symbol-sourced | **4,542** | calls 1,763 · uses 1,369 · decorates 700 · instantiates 694 · implements 16 |
| file-level (`<projectId>:rel:file:<path>:<leaf>:<kind>:<line>`) | **45** | exports 42 · uses 3 |
| **total** | **4,587** | matches the registry exactly |

By `bindingBasis` / `evidenceClass` (all 4,587 carry `bindingBasis='r1-qualified-name'` and
`metadata.premiseMismatch='r1-import-reachability'`): symbol-sourced usage_contextual 3,832 · symbol-sourced
structural 710 · file-level structural 42 · file-level usage_contextual 3.

**Still 4,542 / 45 today: CONFIRMED.** Store-wide the policy string occurs on 4,590 rows: the 4,587
Swift-source rows above plus 3 non-Swift-source rows (`Documentation/AdvancedUsage.md` file-level
`references`, 3 rows; source path is markdown, not Swift). `target_symbol_id IS NOT NULL` with this
policy = 0. Every one of the 4,587 names a symbol the project declares (`target_external` matches a
`brain_symbol.name` in 4,587/4,587). Mechanism confirmed: `applyR1ScopingRefusal` is exported at
`src/ast/parallel-indexer.ts:4530` (the call is at `:12880`; `:4528` is inside its doc comment block
just above the function). Its premise — the source file must import what it reaches — is false for
Swift (one flat module namespace; the complete import vocabulary of the 102 Swift files is platform
modules plus `Alamofire`). The registry's `mislabelledGap` block is **confirmed** on all counts.
The 4,587 rows are by_design-labelled, NOT by_design work and NOT GAP: under criterion 1 they remain
4,587 unexplained-in-substance (4,542 symbol-sourced + 45 file-level).

## 2. Corpus label

Two different things are named:
- `docs/index-integrity/axis-b-registry.json` -> `languages.swift.corpus` says
  `"swift (Foundation/apple-platform)"` — **wrong label**. `script/m14/axis-b-type-coverage.ts`
  `STORES.swift` points at `.tmp-un8/swift/.../brain.db`, whose `brain_index_status` carries
  `codebase_git = https://github.com/Alamofire/Alamofire.git|e2b7fd322870326a017e5612c99d66862e4256d2`
  and whose corpus on disk is `.corpus3/swift-alamofire` (102 `.swift` files; the working tree has
  602 files total, the store indexed 489 files of all languages: 102 swift + docs/JSON/HTML/etc.).
  The store is the **Alamofire** store. `Foundation/apple-platform` is not a corpus on disk and is
  not what any rate was measured over; it conflates the *domain* of the imports (Foundation/platform
  modules) with the *codebase*. The right label is `Alamofire`.
- Both the 75/3,727 rate and today's re-measured rate are over that same `.tmp-un8` store, so the
  *rate* was always over Alamofire; only the label is wrong. (`GOAL-STATE.md` already flags this
  under "Corpus-identity mismatches".) There is also a second Swift store on disk
  (`.tmp-un3/swift/...`, status `partial`, 105,161 rows, older) which is NOT the registry store and
  must not be substituted.

## 3. Current wrong rate — the 75/3,652 = 2.01% is STALE

`SWIFT-NONCALLABLE-PROPERTY.md` (mtime 2026-12-10 06:12 EST) measured 75 WRONG / 3,727 decided =
2.01% (OK 3,652; examined 3,804 = 3,727 decided + 77 non-Swift targets) on the store **before** the
12-14/12-15 writes (`7b3a9b2b5`: 17 false `decorates` bindings withdrawn; `aaa3093d4`: 1,399
`declined-target-not-in-corpus` dispositions applied). At that time resolved was 13,133.

**Re-measured on the CURRENT store**, same instrument logic (`verify_swift_population.py`, full
population, no sampling):

| | 2026-12-10 page | 2026-12-15 current |
|---|---:|---:|
| resolved rows (whole store, all languages) | 13,133 | **17,732** |
| resolved, Swift source | — | **11,515** |
| checkable resolved rows (non-`contains`, Swift-source target) | 3,804 | **8,326** |
| excluded (non-Swift target) | 77 | **0** |
| decided (OK+WRONG) | 3,727 | **8,326** |
| OK | 3,652 | **8,251** |
| WRONG | 75 | **75** |
| **wrong rate** | 2.01% | **75/8,326 = 0.901%** |

Scope detail: the 8,326 = 8,326 Swift-source symbol-sourced rows with a Swift-file target after
excluding `contains`; all 8,326 targets are Swift files (0 non-Swift targets; the 77 non-target rows
are now in file-level/non-Swift source rows and do not enter the language-scoped denominator). Of
the 8,326, exactly **4,621 are `bindingBasis='swift-module-scope'` + 3,705
`structural-declared-both-ends'`** (4,621 + 3,705 = 8,326). The 8,251 OK = 3,630 structural (3,705
− 75) + 4,621 module-scope; **all 75 WRONG are in the `structural-declared-both-ends` family**:
63 property rows (of which 3 are closure-typed properties called legally — see NOTE below) + 12
class/struct constructor calls (a Swift `Type(...)` on a class/struct is legitimate; 11 class +
1 struct). Contract on current store
(status `complete`, whole store): `17,732 resolved + external 7,948 + by_design 84,588 = 110,268`
(closes); Swift-scoped: `19,784 = 11,515 resolved + 2,009 external + 6,260 by_design + 0 GAP` (closes;
RAW 58.2%, NET 64.8%). The 2.01% does **not** hold: the same 75 wrong rows now sit over a 2.23x
larger decided population (3,727 → 8,326). The 4,621 module-scope bind rows are ALL scored OK by
this name-presence/callability oracle (4,621 of the 8,251 OK), and that score carries a soundness
caveat: the oracle does not catch member-access mis-binds, so it cannot see the 3,501 unsound
module-scope binds measured in §5 — the true decided-OK count is lower and §5's round-12 pass
(1,120 kept + 578 newly bound = 1,698) is the sounder reading of that family.
NOTE on the 75 (re-verified against the corpus, `SWIFT-INDEPENDENT-VERIFY-2026-12-15.md` §9–§10):
the callability rule flags **all 75 in the `structural-declared-both-ends` family** (split 63
property + 11 class + 1 struct). Of those, **15 verdicts are instrument false-WRONGs**: 12
class/struct "constructor calls" (`_URLEncodedFormEncoder(...)`, `SingleValueContainer(...)`,
`UnkeyedContainer(...)`, `Pong(...)`) and 3 closure-typed properties (`adaptHandler` x2,
`retryHandler` x1 — `AdaptHandler`/`RetryHandler` typealiases at
`Source/Features/RequestInterceptor.swift:137/142`; calling a stored closure property is legal
Swift). One more `isDroppedConnection` is a genuine name-collision mis-bind whose verdict is right
but whose target is the wrong local (`Tests/TLSEvaluationTests.swift:565`
`Self.isDroppedConnection(error)` should be the static func at `:574`, not the `Bool` local at
`:260`). The remaining **60 genuine** rows group by leaf: request 38 · description 4 · response 4 ·
performDefaultValidation 4 · acceptableContentTypes 3 · method 3 · string 2 · upload 1.
Corrected reading: **60 genuine / 8,326 = 0.721%** if the 15 confirmed-false rows are reclassified
OK (or 61 if the wrong-target `isDroppedConnection` is also counted). The recorded instrument
number stays **75/8,326 = 0.901%**; both are stated.

## 4. Ten-criteria table (current store, read-only, 2026-12-15)

Swift-source scope throughout (`lower(f.language)='swift'` including file-level rows).
Swift-scoped contract: 19,784 = 11,515 resolved + 2,009 declared-external + 6,260 by_design + 0 GAP;
unresolved Swift rows 8,269 = 4,587 refused-r1-bare-leaf-unscoped · 2,009 declared-external ·
1,399 declined-target-not-in-corpus · 87 refused-field-access · 70 refused-cross-language-leaf ·
36 refused-non-code-target-language · 30 refused-production-to-test-declaration ·
29 refused-override-self-edge · 17 refused-attribute-is-not-a-declaration · 5 refused-reflexive-edge.
by_design (6,260) = 4,587 + 1,399 + 87 + 70 + 36 + 30 + 29 + 17 + 5 = 6,260 (the declared-external 2,009
are their own bucket, not by_design). Contract closes: 11,515+2,009+6,260+0 = 19,784 PASS.

| # | criterion | verdict on current store | measured |
|---|---|---|---|
| 1 | **NO UNKNOWN** | **FAIL** | GAP bucket = 0 by the definitional predicate, but 4,587 by_design-labelled rows are NOT by-design work: 4,542 symbol-sourced + 45 file-level carrying `refused-r1-bare-leaf-unscoped` with `target_symbol_id IS NULL` (`applyR1ScopingRefusal`, parallel-indexer.ts:4530) — an import-reachability premise false for Swift. Under the honest reading criterion 1 fails on **4,587** (4,542 symbol-sourced + 45 file-level). |
| 2 | **NO UNEXPLAINED** | **PASS class-level / FAIL strict per-row** | 0 GAP rows (GAP=0); the class-level predicate "every unresolved row carries a bindingPolicy" is met: **8,269/8,269** unresolved Swift rows carry `bindingPolicy` and none carry neither policy nor reasonCode. Strict per-row `reasonCode`: **4,682/8,269**, the 3,587 without it are 2,009 declared-external (carry `externalReason`+`isExternalTarget`) + 1,368 declined-target-not-in-corpus + 87 refused-field-access + 70 refused-cross-language-leaf + 36 refused-non-code-target-language + 17 refused-attribute-is-not-a-declaration. Substantively the 4,587 are the same suspect rows as criterion 1. |
| 3 | **NO AMBIGUOUS** | **PASS (store) / NOT PROVEN** | 0 rows carry `bindingBasis`/`reasonCode` matching ambiguous; the module-scope pass refuses 3,716 ambiguous-name rows (left withdrawn). But narrow round-12 measurement found 3,501 of the current 4,621 bound module-scope rows fail the soundness rule (nested-target member access etc.), which is a wrongness class, not an ambiguity flag. |
| 4 | **NO ABSENT** | **PASS** | 0 dangling `target_symbol_id` (join `target_symbol_id -> brain_symbol.id` = 0 missing) and 0 dangling sources, whole store and Swift scope. |
| 5 | **BOTH DIRECTIONS** | **FAIL** | Resolved production→test = **0**; test→production = 2,823. Production→test rows exist (e.g. `refused-production-to-test-declaration` 30 rows; `Example`→`Tests` 1 resolved row) but resolved outbound production→test is zero. Direction is one-way (tests→prod only). |
| 6 | **ALL KINDS** | **PASS with residue** | kinds present: calls 5,980 (resolved 3,492) · uses 5,452 (3,541) · contains 3,191 (3,189) · decorates 2,375 (0; ext 1,615) · instantiates 1,924 (1,122) · implements 236 (72) · references 201 (0; ext 197) · imports 200 (0; ext 196) · exports 101 (58) · extends 88 (35) · overrides 35 (6) · renders 1 (0). Every kind resolved or carries a named reasonCode/policy; `decorates`, `imports`, `references`, `renders` resolved 0 — by kind/attribute rule. No kind left unnamed. |
| 7 | **RESOLVED CORRECTLY** | **FAIL on current rate (0.90%) / arms not re-run** | Current re-measured rate over the whole decided population: 75/8,326 = **0.901%** (OK 8,251); all 75 sit in `structural-declared-both-ends` (split 63 property + 11 class + 1 struct). Re-verified split: **15 instrument false-WRONGs** (12 class/struct constructor calls + 3 closure-typed properties `adaptHandler` x2, `retryHandler` x1) and 1 wrong-target name collision (`isDroppedConnection`), leaving **60 genuine** rows (corrected 60/8,326 = **0.721%**). 2.01% recorded on 12-10 is stale (denominator 3,727 vs 8,326 now). The instrument is **blind to member-access mis-binds** — all 4,621 module-scope binds score OK here while §5 finds 3,501 unsound — so criterion 7 fails both on the 0.901% current rate and on soundness. Falsifier arms (plant-target / plant-text / control-open) from SWIFT-NONCALLABLE-PROPERTY.md: 60 replants caught 60 (2.01% page), 40/40 earlier; not re-run in this pass on the current 8,326 population — the arms remain the recorded 60/60 and 40/40. AFTER-copy denominator is 5,403 decided (75/5,403 = 1.388%; same 75 rows, smaller denominator). |
| 8 | **NO REGEX** | **PASS** | 0 regex literals / `new RegExp` / `.match(`/`.test(`/`.exec(` / `.split(/` / `.replace(/` in `src/ast/real-swift-analyzer.ts` (4,022 lines; the only `split(".")`/`split("(")` calls are plain string splits). M12 census `validation/m12/results/regex-census.json` (generated 2026-12-15 23:44Z, 50 analyzers, 5 usages) names only `real-ruby-analyzer.ts` (4) and `real-r-analyzer.ts` (1); `real-swift-analyzer.ts` is NOT named — confirm: re-running the M12 scan yields 5 total usages, 0 in swift. (The census by itself being silent on swift is not enough — the direct scan is 0.) |
| 9 | **BEST PERF** | **PASS (recorded)** | 489 files (102 Swift) indexed, status complete, 0 errors, 0 timeouts, 7 workers, store `brain_index_status`; no Swift performance regression evidence on record; no index run performed here. |
| 10 | **COVERAGE** | **QUALIFIED PASS / FAIL on criterion 1 substance** | Swift-scoped RAW **11,515/19,784 = 58.2%**; NET **11,515/(19,784−2,009)=11,515/17,775 = 64.8%** (independent of by_design/GAP split). Whole store: 17,732 resolved / 110,268 = 16.1% (not swift-scoped; includes docs/HTML/JSON). NET is unaffected by the 4,587 split, RAW is not (would drop to 11,515/(19,784−... ) if moved to GAP: by_design 6,260→1,673, GAP 0→4,587, NET unchanged 64.8%). |

**Honest verdict: Swift is NOT certifiable on the current store.** Criteria 1 fails honestly on the
4,587 mislabelled rows (4,542 symbol-sourced + 45 file-level) that are still `refused-r1-bare-leaf-unscoped`
under a JS-premised guard; criterion 5 fails (0 resolved production→test); criterion 7 fails on the
current rate (0.901% measured; 60 genuine + 15 instrument false-WRONGs + 1 wrong-target) and the
recorded 2.01% is stale; criterion 2 passes only vacuously. Criteria 3/4/6/8/9/10 are met (4 and 8
cleanly). What remains:
(1) re-dispose the 4,587 rows with a true Swift policy or restore soundly (round-12 narrow pass
addresses the provable subset: 578 name/line-verified rows + soundness repair of the 4,621 already
bound); (2) fix the instrument's 15 false-WRONGs (12 constructor + 3 closure-typed property) and its
wrong `isDroppedConnection` target; (3) re-run the plant/control arms over the current 8,326 decided
population; (4) correct the registry corpus label to Alamofire and refresh the wrong-rate
denominator.

## 5. Soundness of the existing `swift-module-scope` restore and the round-12 pass

### 5.1 The shipped restore (round 11) is unsound on a large class

`applySwiftModuleScopeRestore` (`src/ast/swift-module-scope.ts`, wired at
`parallel-indexer.ts:13119`) binds an unbound r1 row to the ONE logical member with that name in
the Swift module. Measured on the current store: **4,651 rows carry
`bindingBasis='swift-module-scope'`; 4,621 are bound (`target_symbol_id IS NOT NULL`), 30 are
unbound** (`bindingPolicy='refused-production-to-test-declaration'`). Name uniqueness over a flat
namespace is necessary, not sufficient: a bare leaf with exactly one declaration somewhere in the
module can still be a **member access** (`receiver.leaf`) whose receiver is a local, an
expression, or an imported type.

Corpus-verified audit of the 4,621 bound rows (reconstructed line + module/visibility audit):

| class | rows | evidence |
|---|---:|---|
| target is a **nested** declaration (indented `source_text`) AND the row's line writes the leaf only qualified (`x.leaf`) | **3,283** | 1,688 `uses` + 1,595 `calls`; e.g. `Tests/DispatchQueue+AlamofireTests.swift:31` `continuation.resume()` bound to `Source/Core/Request.swift:799` `func resume()` |
| target nested AND line writes bare + qualified (mixed) | 82 | e.g. `eventMonitor?.request(...)` (63 uses + 19 calls) |
| target nested AND line writes bare | 91 | nested function `concurrentlyPerform` inside a test type |
| target is top-level (column 0) | 1,165 | 1,158 bare + 6 no-occurrence-on-line (`super.init`) + 1 all-qualified (`extension Swift.Bool: Alamofire.EmptyResponse`) |
| **module/visibility invalid** (within the above) | **768 naive → 721 robust** | *Naive* (single-line `@testable import`, 675 cross-module internal + 67 not-imported + 23 same-module private/fileprivate + 2 cross-module private + 1 fileprivate = 768). *Robust* (reads multi-line `@testable\nimport Alamofire` in `Tests/ProtectedTests.swift` (9 rows), `@_spi(WebSocket) import Alamofire` in `Tests/WebSocketTests.swift`/`ConcurrencyTests.swift` (38 rows + 1 movement)): **721** = 667 cross-module internal + 28 not-imported + 2 cross-module private + 24 same-module private/fileprivate; 3,900 valid; 666 of the 667 invalid are invalid under every import reading. Earlier lead note 710 = 768 − 58 public not-imported rows; 768 − 58 = 710 holds at the naive level, the robust level is 721. |
| **over-withdrawal by r12** (valid rows the pass withdrew) | **44** | 30 store-only `@testable` conservatism (all top-level + bare/none, target internal `Protected` 20 → `Source/Core/Protected.swift:84`, `Instant` 3 → `Source/Core/Instant.swift:34`, `PathMonitor` 7 → `Source/Features/OfflineRetrier.swift:247`; source files carry `@testable`) + 14 source-text-truncation leaves (of the 15 `leaf-not-on-row-line` withdrawals; the 15th `EmptyResponse` writes `Alamofire.EmptyResponse`, all-qualified, and is correctly withdrawn). Under a corpus-`@testable` + corpus-line rule the kept count would be 1,120 + 44 = **1,164** (not 1,134; corrected). |
| **sound keep** under the narrow rule (top-level target, bare occurrence, valid module visibility, kind-compatible) | **1,120** | 1,114 bare + 6 `super.init` (no occurrence); 44 valid rows more are withdrawn only by the two conservatisms below (30 `@testable` + 14 source-span), so a corpus-backed reading is **1,164** |

The 3,283 + 82 = 3,365 nested member-access binds are the **large unsound class** the lead
flagged; every one is a name-coincidence publication (`continuation.resume()` → `Request.resume()`,
`error?.underlyingError` → the test helper's `underlyingError`, `Endpoint.delay(10).modifying(...)`
→ a type member `modifying`). The shipped pass's own falsifier only exercised unique/ambiguous/
undeclared/decorates, never the member-access case.

### 5.2 Round-12 narrow pass — BUILT and RUN on a COPY (`src/ast/swift-module-scope-r12.ts`)

No live-store write, no `bb index`/`--post`, no `git checkout`. Store copied to
`tmp/swift-lane16/brain-r12.db` and the pass run there with `npx tsx validation/swift-lane/run_swift_round12.ts <copy.db>`
(the driver `run_swift_round12.ts` is committed in this lane; the temp copy is not).

**Known conservatism #1 (store-only `@testable`):** `brain_import` records `@testable import
Alamofire` exactly like a plain `import Alamofire` (no testable flag; 45 test files import
Alamofire, 17 of them `@testable` in the corpus, plus `Tests/ProtectedTests.swift` with a
multi-line `@testable` and two `@_spi` files). Cross-module `internal` targets are therefore
treated as NOT visible even under `@testable` — the pass under-binds rather than over-binds.
For the 578 bound rows this costs nothing (all same-module or public/open + store import where
cross-module; 578/578 valid under the store rule and under the corpus rule). Its cost is exactly
the **30** `module-visibility-invalid` withdrawals that are corpus-`@testable`-valid: all 30 are
top-level + bare/none, target `internal`, source file `@testable` with `@testable import Alamofire`
(28 single-line in the audit's first reading + 2 multi-line in `ProtectedTests`; the robust count
above reads all 30 as `@testable`). They are `Protected` 20 (`Source/Core/Protected.swift:84`),
`Instant` 3 (`Source/Core/Instant.swift:34`), `PathMonitor` 7
(`Source/Features/OfflineRetrier.swift:247`). Kept bound rows carry the old `why` reasonCode
(`a-swift-module-is-one-flat-namespace...`) unchanged — it is still true of them (unique declaration
in the module); only withdrawn/bound rows are re-worded.

**Second conservatism (source-span):** 15 bound rows whose target is top-level, visible and
kind-compatible were withdrawn as `leaf-not-on-row-line` because the source symbol's `source_text`
does not span the row's line (the conformance sits in a type/extension body while the stored source
symbol is a short declaration). 14 of the 15 are bare on the corpus line and would be kept under a
corpus-line check; the 15th, `Tests/ResponseSerializationTests.swift:615`, writes
`extension Swift.Bool: Alamofire.EmptyResponse` — all-qualified — and is correctly withdrawn.
So the store-only pass under-keeps by 44 valid rows (30 + 14): a corpus-backed reading keeps
**1,164** (1,120 + 44). Reconciliation of candidate vs kept counts: the broader candidate scan
counted 1,128 bound candidates (1,114 bare + 14 source-span); 1,128 − 14 = 1,114, plus the 6
`super.init` no-occurrence rows the candidate scan did not count = 1,120; and a corpus-backed
reading is 1,120 + 30 (testable) + 14 (source-span) = 1,164. No discrepancy once the two
conservatisms are named.

**Rule (store-only, deterministic, no filesystem):**
1. *Withdraw* every existing `bindingBasis='swift-module-scope'` bind that fails the soundness rule:
   the target's `source_text` must start at column 0 (top-level, not a member of a type/extension);
   the target must be visible from the source module (same module, or `public`/`open` + an import of
   the target module via `brain_import`; `private`/`fileprivate` only same-file); the row's own
   line (reconstructed from the source symbol's `source_text` + `line_number`) must not write the
   leaf only qualified or mixed; the kind must be compatible (`calls`→function/method/constructor,
   `instantiates`→class/struct/enum/type/typealias). Withdrawn rows get `target_symbol_id=NULL`,
   `reasonCode='r12-withdrawn-module-scope-binding-unsound'`, `r12Withdrawn=true`,
   `r12WithdrawClass`, and `bindingBasis` removed — they return to **GAP** (no `bindingPolicy`).
2. *Bind* the unbound `refused-r1-bare-leaf-unscoped` Swift rows that are provable: not
   `decorates`; the leaf is written BARE on the row's own line; the source file declares no symbol
   of that name (shadowing); the leaf has EXACTLY ONE visible top-level declaration in the modules
   the source file can see (own module + `Alamofire` where the store imports it); kind-compatible.
   Bound rows get `bindingBasis='swift-module-scope-r12'`, the reasonCode,
   `is_cross_file` set from the two files (0 same-file / 1 cross-file), and the r1
   `bindingPolicy` **plus** the r1 `premiseMismatch`/`premiseMismatchProof` markers are removed —
   a bound row must not carry a refused policy or a "withdrawn by the r1 guard" proof (the shipped
   restore left those markers on restored rows; this pass clears them).
3. *Re-dispose* the 700 unbound `decorates` r1 rows by KIND to
   `refused-attribute-is-not-a-declaration` (never bound — an attribute is not a declaration),
   removing the r1 `bindingPolicy` and the r1 `premiseMismatch`/`premiseMismatchProof` markers,
   collapsing them with the 17 already so disposed → 717 (all 717 are `decorates`).

**Measured before → after (COPY; live store untouched):**

| | before (current `.tmp-un8`) | after round-12 copy | delta |
|---|---:|---:|---:|
| resolved Swift rows | 11,515 | **8,592** | −2,923 |
| └ structural-declared-both-ends + contains | 6,894 | 6,894 | 0 |
| └ swift-module-scope (bound) | 4,621 | **1,120** | −3,501 |
| └ swift-module-scope-r12 (new) | 0 | **578** | +578 |
| declared-external | 2,009 | 2,009 | 0 |
| by_design | 6,260 | **5,682** | −578 |
| GAP | **0** | **3,501** | +3,501 |
| contract (19,784) closes | PASS | **PASS** (8,592+2,009+5,682+3,501) | |
| refused-r1-bare-leaf-unscoped rows | 4,587 | **3,309** = 3,264 symbol-sourced left-unbound (2,901 no-visible-top-level + 42 mixed + 318 all-qual + 3 no-line) + 45 Swift file-level | −1,278 |
| refused-attribute-is-not-a-declaration | 17 | **717** (all `decorates`) | +700 |
| `premiseMismatch` rows (Swift-scoped) | 4,587 | **3,309** = the remaining r1 rows; **0 on bound rows**, **0 on attribute rows** | −1,278 |
| `bindingPolicy` present on bound rows | — | **0** | |
| coverage RAW / NET | 58.2% / 64.8% | **43.4% / 48.3%** | honest drop: 3,501 unsound binds withdrawn |
| wrong rate over swift decided | 75/8,326 = 0.901% | **75/5,403 = 1.388%** | same 75 rows, smaller denominator; all 75 sit in `structural-declared-both-ends`, none in the module-scope family |
| module-scope family rows failing the narrow rule | 3,501 | **0** | |
| dangling target_symbol_id | 0 | **0** | |
| decorates r1 mislabel | 700 | **0** | |

Reason counts RUN1: `withdraw:nested-target` 3,456 · `withdraw:module-visibility-invalid` 30 ·
`withdraw:leaf-not-on-row-line` 15 · `unbound:decorates-disposed-by-kind` 700 ·
`unbound:no-visible-top-level` 2,901 · `unbound:member-access-mixed` 42 ·
`unbound:member-access-all-qual` 318 · `unbound:leaf-not-on-row-line` 3. Remaining
`refused-r1-bare-leaf-unscoped` rows after the pass = 3,309 = 3,264 symbol-sourced left-unbound
(2,901 + 42 + 318 + 3) + the 45 file-level rows the pass does not scan (its unbound query joins
`brain_symbol` on the source symbol). Row-level arithmetic: **4,587 = 578 bound + 700 re-disposed
decorates + 3,309 r1 left**. The 717 attribute-policy rows after = the 17 already disposed + the
700 re-disposed.

**578 newly bound rows** (all corpus-verified: 578/578 bare on their own line, 578/578 target
top-level, 578/578 target file declares the name, 578/578 module-visibility valid): by kind
instantiates 411 · calls 167; by target: `Completion` 395, `wait` 148, `url` 19, `Interceptor` 16
(395+148+19+16 = 578; **`Endpoint` 0** — the only `Endpoint` declaration,
`Tests/TestHelpers.swift:37`, is already bound in the kept restore). The 579-candidate count
(578 bound + 1 `url` row left unbound by source-span) is not 579 verified rows; the unbound row is
not verified. None of the 578 targets its own source file (same-file 0; module pairs
AlamofireTests→AlamofireTests 562, AlamofireTests→Alamofire 11, Alamofire→Alamofire 5; all 578
`is_cross_file=1` because even same-module different-file rows are cross-file — 0 same-file).
All 11 cross-module bound rows are `open` targets imported via `@testable import Alamofire`
(11/11 corpus `@testable`); the 1,120 kept bound rows are 1,120/1,120 with no cross-module
non-public target (447 cross-module kept: 307 `public` + 140 `open`; same-module 673; 0 rely on
`@testable` internal visibility; 0 duplicate top-level, 0 shadowed). Kept kinds: calls 438,
instantiates 644, extends 26, implements 12 (438+644+26+12 = 1,120).

**Falsifier both directions** (`validation/swift-lane/falsify_swift_round12.ts`, on a fresh temp
copy, exit 0, **18/18 PASS** on the current module — 14 original arms plus C2/C3 (bound row carries
no stale r1 premise marker; `is_cross_file` from facts), E2 (re-disposed row has no stale marker),
F8/F9 (no bound row carries `premiseMismatch`; `premiseMismatch` rows == remaining r1 rows)):
- A sound bound row (`concurrentlyPerform`, top-level bare) **stays bound**;
- B unsound bound row (`resume`, nested member access) **withdrawn** (target NULL,
  `r12Withdrawn=1`, reasonCode set);
- C provable unbound row (`wait`) **bound** with basis `swift-module-scope-r12` and r1 policy removed;
- D member-access unbound row (`url`, all-qual) **stays unbound** with r1 policy;
- E `decorates` **stays unbound** and re-disposed to `refused-attribute-is-not-a-declaration`
  (with no stale `premiseMismatch`);
- F idempotence: second run withdraws 0, binds 0, re-disposes 0, keeps 1,120; contract closes on the
  run; GAP 3,501 == withdrawnBound; 0 dangling; no bound row carries `premiseMismatch`; the 3,264
  Swift-symbol `premiseMismatch` rows equal the 3,264 remaining Swift-symbol r1 rows.

**Idempotence**: RUN2 over the same copy `{keptBound:1120, withdrawnBound:0, bound:0,
disposedDecorates:0, leftUnbound:3264}`. Also verified: 1,698 module-scope-family rows on the copy
are all `(top-level target, bare line, valid visibility, target-file declares)` — 1,114
`swift-module-scope` bare + 6 `super.init` no-occ + 578 r12; 0 failing.

**What is built vs projected**: BUILT — the pass (no filesystem, store-only), its falsifier, and the
before/after measurements on a copy. NOT DONE — wiring the pass into `parallel-indexer.ts` (Lead's
file; must run after `applySwiftModuleScopeRestore` / before the late externality pass), and any
write to the live store. The 3,309 remaining r1 rows need a different honest disposition (they are
mostly member accesses on a receiver whose type the analyzer cannot infer, plus names declared
nowhere visible); the 3,501 withdrawn rows remain GAP (unresolved) until a real resolver or an
honest `declined-` class is written for them.

### 5.3 Independent fresh-copy verification (swift-owner, `SWIFT-INDEPENDENT-VERIFY-2026-12-15.md`, e38ae7a98)

A separate agent re-ran the round-12 pass and the falsifier on private fresh copies (live store
sha256 `69465986…` unchanged, WAL 0; `copy.db` and `recheck.db` byte-identical sha256 `e89b8263…`)
and confirmed: deterministic/idempotent (RUN2 keeps 1,120, withdraws 0, binds 0, re-disposes 0);
578 bound rows sound under both the store rule and the corpus `@testable` rule (by kind 411/167;
targets Completion 395 / wait 148 / url 19 / Interceptor 16 / Endpoint 0; 0 shadowed, 0 same-file);
1,120 kept rows all valid (0 invalid, 0 duplicate top-level, 0 shadowed, 0 cross-module internal;
kinds calls 438 / inst 644 / extends 26 / implements 12; 1,114 bare + 6 `super.init`); **44
over-withdrawals** (30 `@testable`-conservatism rows + 14 source-span leaves; the 15th
`EmptyResponse` all-qualified, correctly withdrawn); robust invalid 721 (768 naive → 759 → 721);
r12 NOT wired (referenced nowhere in `src/` or `script/`; `parallel-indexer.ts:13119` still calls
only `applySwiftModuleScopeRestore`); live store still has 4,621 module-scope binds and 0 GAP.
The AFTER-copy 75-WRONG rate is 1.388% (75/5,403) against the live 0.901% (75/8,326) — same 75
rows, smaller denominator.

That note's addenda were folded into this page: 579 → 578; `Endpoint` 8 → 0 / `url` 19 (Endpoint's
declaration was already bound in the kept restore); 3,493 → 3,501; "all 15 corpus-line" → 14 of 15;
over-withdrawal 44 → corpus-backed keep 1,164 (not 1,134). Two of the note's findings were acted
on in the module itself (committed with this page): (a) the 578 bound rows no longer carry the
stale r1 `premiseMismatch`/`premiseMismatchProof` (the r12 bind removes them, and the 700
re-disposed `decorates` rows also drop the r1 premise marker), so after the pass Swift-scoped
`premiseMismatch` rows = 3,309 = the remaining r1 rows, 0 on bound rows, 0 on attribute rows; (b)
`is_cross_file` is now set from the source/target files (0 same-file, 1 cross-file) instead of
unconditionally 1 — measured on the copy still 578 × 1 because all 578 cross files (562+11+5
module pairs, 0 same-file). The falsifier gained 4 assertions for these (C2, C3, E2, F8, F9) and
now reports **18/18 PASS**. All pass/withdraw/bind counts are unchanged from the independent run
(3,501 / 1,120 / 578 / 700), so the independent verification's counts stand; only the metadata and
`is_cross_file` details moved, and the note's own §11 recommendations (a) and `is_cross_file`
were courses of action, not defects in the counts.

## 6. Commit

Committed only this lane's files by explicit path (no live-store write, no `bb index`, no
`git checkout`):
- `3b5441c8c` — first pass: page + `falsify_swift_round12.ts` + `run_swift_round12.ts` +
  `measure_swift_round12.py` + `measure_swift_narrow_candidates.py` +
  `src/ast/swift-module-scope-r12.ts` (6 files, 1,038 insertions);
- `df281568d`, `91d832452`, `3c8827781` — page finalization, §3 OK decomposition, source-span note;
- `91191da9a` — independent-verification addenda on the page (579→578, Endpoint 0 / url 19,
  3,493→3,501, 14-of-15, §5.3 added);
- `38e40cd2f` — module metadata fix (clear stale `premiseMismatch`/`premiseMismatchProof` on
  bound and re-disposed rows; `is_cross_file` from file ids; falsifier extended to 18 checks);
- final page/measure-script commit — 768→721 robust audit, 44 over-withdrawals / corpus-backed
  1,164, 15 false-WRONG / 60 genuine split, measure-script provenance note, commit list.
Sibling `swift-owner` owns `validation/swift-lane/SWIFT-INDEPENDENT-VERIFY-2026-12-15.md`; it was
read, not edited. Temp copies (`tmp/swift-lane16/`) are scratch and not committed.

---

## 7. THE ROUND-12 PASS WAS APPLIED TO THE LIVE STORE — 2026-12-15 ~00:50 EST (Lead)

After the copy verification above, the Lead applied `applySwiftRound12Scope` to the live store
`.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db` (quiescent: no
`.index.lock`, WAL 0; backup taken first at `.tmp-un8/pre-r12-backup.db`, 371 MB), in one
transaction, then ran it a second time:

```
RUN1 {"scannedBound":4621,"keptBound":1120,"withdrawnBound":3501,"scannedUnbound":4542,"bound":578,
      "disposedDecorates":700,"leftUnbound":3264,
      "reasonCounts":{"withdraw:nested-target":3456,"withdraw:module-visibility-invalid":30,
                      "withdraw:leaf-not-on-row-line":15,
                      "unbound:decorates-disposed-by-kind":700,"unbound:no-visible-top-level":2901,
                      "unbound:member-access-mixed":42,"unbound:member-access-all-qual":318,
                      "unbound:leaf-not-on-row-line":3}}
RUN2 {"scannedBound":1120,"keptBound":1120,"withdrawnBound":0,"bound":0,"disposedDecorates":0,...}
```

| measure | before r12 | after r12 (live) |
|---|---:|---:|
| whole-store resolved | 17,732 | **14,809** |
| swift-symbol resolved | 11,515 | **8,592** |
| `swift-module-scope-r12` bound | 0 | **578** |
| withdrawn (`r12Withdrawn=1`) | 0 | **3,501** |
| stale `premiseMismatch` on bound rows | 578 | **0** |
| contract (swift-symbol 19,339) | 11,515 + 2,009 + 6,260 + 0 | **8,592 + 1,621 + 5,625 + 3,501** |

Contract closes: 19,339 = 8,592 resolved + 1,621 external (declared-external) + 5,625 by_design +
3,501 GAP. 0 dangling; 578 bound carry basis `swift-module-scope-r12`; the 60 genuine / 75
instrument WRONG rows are unchanged.

**Rate re-measured on the live post-r12 store** (`validation/swift-lane/verify_swift_population.py
<db> .corpus3/swift-alamofire`; output `validation/swift-lane/results-after-r12-2026-12-15.txt`):

```
resolved 14,809 · contains excluded 22,139 · checkable 5,480
OK 5,328 · WRONG 75 · UNVERIFIABLE 0 · NOT-SWIFT 77
WRONG RATE 1.388% over 5,403 decided
```

Same 75 rows (63 property + 11 class + 1 struct; 15 confirmed-false verdicts, 60 genuine = 1.11%),
but the decided denominator dropped from 8,326 to 5,403 because the 3,501 unsound binds were
withdrawn — the AFTER-copy figure 75/5,403 = 1.388% is now the LIVE figure. The recorded 0.901%
(75/8,326) described the pre-r12 store and is superseded.

Still open after this: the 4,587 mislabelled r1 rows (criterion 1; now 3,264 symbol left + 45
file-level plus the 700 decorates + 578 bound), criterion 5 one-way direction, the 60 genuine
WRONG rows, criterion 2 strict reasonCode, and r12 is still NOT wired into
`parallel-indexer.ts` / `apply-guards.ts` (it was applied standalone by the Lead).
