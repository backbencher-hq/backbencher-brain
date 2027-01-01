# Changelog

## 0.3.4 — TypeScript round 5, Python round 7, Rust wave 5, Java waves 5-6, JS waves 4-5

171 commits since 0.3.3 (145 non-merge) across the merged lanes: TypeScript round 5 (16),
Rust wave 5 (33), Python round 7 (22), Java wave 5 (21) + wave 6 (7), JavaScript waves 4-5
(9), cross-language bridge work (10), plus the integration fixes that make the merged tree
pass its deep gates again. The still-active branches are untouched and stay open.

### TypeScript — round 5 (the Vue jump)

- **Vue files join the import-bound resolution scope** (`TS-R-060`): fresh-store TS+tsx resolved
  **49.9% / 52.6%** (was 50.1% before; 18,105 rows after the round-5 code), **vue 74.3%**
  resolved (was 47.8%), cross-language links **911** (was 458), message-contract facts 315 → 0.
- A name re-exported from an external package through a workspace member is declared external
  (`TS-A5-006`); owner provenance — a lib-interface owner or an externally-imported owner is
  declared external; workspace-member imports are project-local, not external; prototype member
  of a locally-annotated lib receiver declared external; member-expression constructor /
  `instanceof` carry receiver evidence; `receiverPath` on `uses` reads (JA-071 side); round-5C
  cross-language truth audit (`TS-C5-001..007`: self-pair bridge targets, refused rows'
  `bridge_mechanism`, json/yaml import language, gRPC Invoke-vs-proto).
- `TS-R-003` recorded WONTFIX (no tsconfig-paths corpus; the synthetic probe binds); TS
  fixtures 154/154.

### Python — round 7 (overrides correctness and the last open row)

- **`PY-R-027` — the last OPEN ledger row — decided and FIXED** (`be2421c55`): the `overrides`
  pass consults the complete project index (inheritance-closed, fail-closed without an index);
  on sqlalchemy the guess tier drops **3,972 → 983 (−75%)**.
- R7 keeps the R6 verdict totals unchanged (0 UNEXPLAINED, 0 outgoing unresolved; 1,371,568
  edges): its changes are about whether edges are TRUE — override confidence/binding, a
  `.items()` value-target owner evidence class, cross-language extraction.
- Also in this release (R6, in main since 0.3.3): the residual closure and the R6 fixes.

### Rust — wave 5

- Canonical raw identifiers at every emission site (`RUST-W5-R-01/02/06/07/08`); Rust
  subprocess requires an interpreter/shell or a direct script program; broker evidence comes
  from a use declaration, not any file text (`RUST-W5-X-05`); a module segment inside a nested
  type path is not a value read (`RUST-W5-R-06`); differential uses oracle mirrors the
  nested-type-path refusal (`RUST-W5-R-01`); wave-5 arm: **324,152 edges**, uses 22,946,
  residual 138,315. `RUST-W4-P-01` remains OPEN-EXTERNAL (per-tree parent caching).

### Java — waves 5-6

- **Wave 5**: the gate models the store's external-declaration pass (`W5-L-001`) — whole-population
  unresolved **98,718 → 55,099 (−43,619)**; annotation ARRAY routes and `@HttpExchange`
  verbs (`W5-X-08/X-14`, bridge-contract 60/60); JVM dotted imports emit new-plane import-path
  facts (`X-11`); an OpenAPI schema route define pairs the server route implementing it (`X-13`);
  JVM test→main and shared-root import candidates (`X-19`); `super`/`this` keyword refusals
  disclosed by design (7,221).
- **Wave 6 — the wildcard-import owner decision** (`JAVA-W6-D-001`): a JDK type catalog
  (`src/ast/java-jdk-types.ts`: 168 packages, 3,915 public top-level types from OpenJDK 17);
  `import java.util.*` + `Map` resolves the owner to the JDK type under fail-closed guards
  (complete project index, plain identifier, not declared in-file, not single-type imported,
  no competing non-JDK wildcard).

### JavaScript — waves 4-5

- **JA-071** — a `uses` member read records its immediate receiver chain (`receiverPath`); a
  bare host-global constructor is claimed host-global-type (`JA-070`); an unclaimable host
  receiver member is withdrawn with its named reason instead of leaf-bound (`JA-069`);
  **JA-067** extensions: named-import receiver, optional-chain receiver, dotted `mixes_in`
  target and member decorator; builtin-owner-member claim covers the `uses` arm and
  jsdoc/assignment evidence (`JA-068`).

### Repository integration fixes (making the merged tree pass its deep gates)

The merged waves left nine deep gates red; this release fixes them:
- `script/m14/oracles/python-truth.ts` — `baseRefs` type carries the `line` the R6-A05 change
  reads (5 script-typecheck errors → 0).
- Analyzer hygiene — bare web-tree-sitter node identity comparisons replaced with `.id`
  (JS `n !== body`, Rust `outer !== p`).
- Fixture coverage — dead grammar literals removed (TS `module_declaration` /
  `namespace_declaration`, JS `jsx_member_expression`, Rust `comment` / `constrained_type_parameter`).
- `StoredBridgeLink` wired into the graph-facing bridge row (`src/intelligence/graph/graph-engine.ts`).
- `summary.edgesByType.bridge` published whenever the bridge plane is searched (page + a new
  `includeBridges` probe in `verify-tool-page-claims`).
- `BB_XL_RETIRE_SYNTHETIC` documented; `decorates` added to the Java `requiredKinds`
  (emitted since 2026-12-26); `public-tools.json`, the tool-doc inventory and the M48
  param-matrix regenerated.

### Verification

`tsc --noEmit` (both tsconfigs) clean; the previously failing deep gates all pass on the
merged tree: `audit/completeness`, `audit/fixture-coverage`, `audit/hygiene`,
`audit/script-typecheck`, `m15/verify-contracts`, `verify-tool-page-claims`,
`m40/verify-a9-purge`, `m48/verify-p4-param-matrix`, `m62/verify-consumers`. CI green on the
release commit.

## 0.3.3 — Python round 6 closes the unexplained residual, JS round 17 (JA-067), Java wave 4 close

47 commits since 0.3.2 (37 non-merge) from the merged lanes: Python round 6 (20), Java wave 4
close (5), JavaScript wave-4 / rounds 17-18 (12), plus the JS round-16 audit records. The open
wave-5 / round-5 branches are untouched and stay open for the next release.

### Python — round 6: the whole-population residual is CLOSED

- **Whole-population verdict at the wave-6 head: 0 UNEXPLAINED incoming (was 65), 0 outgoing
  unexplained** — `PY-R6-REMEASURE` records the residual closed, not re-priced (11,490 files parsed, 220,350 symbols, 1,371,568 relationships).
- **Receiver typing** — decorates over a module-value receiver carries a
  dispatch-on-receiver reasonCode (`PY-R6-A01`); `__slots__` names publish per-site even when
  the class also annotates the field (`PY-R6-A02`); a local alias of a typed variable carries
  its receiver type (`PY-R6-A03`); nested calls in comprehensions (`PY-R6-A04`); the oracle
  `extends`/`implements` carries each base own line, not the class line (`PY-R6-A05`).
- **Imports** — colon-target Python imports route through the package re-export chain
  (`PY-R6-01`); owner/policy consistency, same-file ambiguity and declared-local sample
  (`PY-R6-02..05`).
- **Cross-language** — residual Python bridge shapes: Starlette / Django / Flask `add_url_rule`
  / Ninja, `os.*` spawn, gRPC stub arms (`PY-R6-XL01..03`); `PYTHON-R6-MEASUREMENTS.md` and the
  bridge-contract Python matrix updated.

### JavaScript — wave-4 / round 17: JA-067 and the host-global constructor

- **JA-067** — a dotted target through an import-bound receiver resolves through its module
  (surface, re-export chain, star redistribution) and detaches with a by-design policy when the
  module does not publish the member; the later dotted pass no longer re-binds it.
- Extensions — a member decorator `@deco.name()` and a dotted `mixes_in` target through an
  import binding resolve through the module (binding gates B22 / B23).
- **Host-global constructor** — a BARE host-global constructor (`new ReferenceError()`) is
  claimed host-global-type (the host arm skipped `instantiates` whole while the runtime arm
  claimed `new Buffer()`); a member-expression constructor stays unclaimed; binding gates
  B24 / B25 pin the default-import dotted semantics.
- **Host receiver whose member is not claimable** (JA-069) — a member on a runtime global
  (`require.resolve`, `process.argv`, `Buffer.from`) has no citation in the closed vocabulary;
  the row is WITHDRAWN with its named reason instead of leaf-bound (measured: lodash
  `require.resolve` no longer binds to the project's `resolve`); the fixture pins positive and
  shadow guard.
- Round-18 summary and Pass-A delta note recorded; the wave-4 unresolved-class classification
  (no decidable platform claim; vendor helpers are not globals).

### Java — wave 4 close

- **Implicit `java.lang` receiver-import claim** (JLS 7.3; specifier `java.lang.<Owner>`,
  file-declared): the verifier accepts it with a control; `ROUND4-CORE` findings C-005..C-010
  and the core-wave4 probe; ledger round close + docs.

### Verification

`tsc --noEmit` clean; the `pr` tier green; CI, OS matrix and lane-protection green on the
release commit.

## 0.3.2 — analyzer waves 4-5: Python, Java, Rust, JavaScript and TypeScript

97 commits since 0.3.1 (89 non-merge) from four merged review waves: Python round 5 (30
commits), Java wave 4 (26), Rust wave 4 (19), JavaScript rounds 16-17 (10) and TypeScript
round 4-5 (3). The three lane branches still carrying work are untouched and stay open.

### Python — round 5 (receiver typing and resolution)

- **Receiver typing** — indexed container receivers typed by the container annotation
  (`PY-R5-A01`); NamedTuple/TypedDict field types type the member chain (`PY-R5-A02`);
  `isinstance` narrowing types a receiver inside its guarded region (`PY-R5-A03`); a
  typing.cast chain receiver types the member call (`PY-R5-A05`); `typing.assert_type`
  narrows the asserted name for the rest of the body (`PY-R5-A07`); chained call on a typed
  receiver root resolves the root's class return (`PY-R5-A04`).
- **Imports** — single-segment Python modules + `__init__` re-export chain bind imports;
  single-segment packages handled; inherited same-kind collapse (`PY-R5-01/02`).
- **Performance** — `pythonHttpClientVars` hoisted out of the per-call walk (an O(N^2)
  extractor); whole-population re-measure (11,490 files; gate PASS, 65 unexplained within
  ceiling); cross-language coverage report and shape decisions (`PY-R5-XL01..05`); import-path
  fact delta on requests (279 → 284).

### Java — wave 4 (receiver, bridges, bridge facts)

- **Bridge facts** — JNA, generated gRPC stub + `@Generated` source, Kafka/Rabbit/JMS named
  args; a URL literal is an HTTP request, not a message topic (`X-06b`); the legacy spawn
  scan recognises `ProcessBuilder` (`X-07b`).
- **Receiver typing** — receiver-import claim population estimated (45.9% of owner rows),
  `receiverImport` covers `uses` field reads, `importedFrom` gate channel, bounded-scope
  probe adapted to the shared `touchedFileIds` API, read syscalls measured.
- After-arm measurements: resolved **+38,139**, bindOK **+51,579**. `ROUND4-CORE` and
  `ROUND4-XLANG` reports committed. Ledger items X-06b/X-07b fixed.

### Rust — wave 4 (receiver, exports, oracle)

- `pub use m::*` expands an inline module's public names into re-exports (`RUST-W4-R-07`);
  typed const/static item receivers resolve the member (`RUST-W4-R-06`); callable-type
  spelling reads word boundaries on the original text and `mut Fn` patterns; oracle mirrors
  + callable-param fixes (`RUST-W4-R-01/02/12`, `S-01`); `#[cfg(test)]` ruling stands
  (WONTFIX), R-08 blanket-impl override ruling stands.
- Whole-population declaration refresh from the wave-4 arm: calls 180,337, exports 6,242
  after the glob re-export, TOTAL 325,596 edges.

### JavaScript — rounds 16-17

- **JA-065/066** — a member-expression constructor (`new ns.Thing()`) and an `instanceof`
  type (`v instanceof ns.Thing`) are receiver references, not bare names: stamped
  unresolved-receiver, withdrawn from the name pass, re-attached only when the receiver's
  import clause proves it (`new Backbone.Model()` no longer binds to an unrelated local Model).
- **JA-067** — dotted heritage base through an import binding binds by leaf; **JA-068** —
  the builtin-owner-member claim covers the `uses` arm and jsdoc/assignment evidence;
  **JA-B04 / JA-A12** design rulings recorded with re-verified evidence.

### TypeScript — round 4-5

- One JSX component rule behind both row kinds; the two stale "not emitted" claims retired.
- A nested named declaration owns its body (class/method attribution); the right operand of
  `instanceof` is a type position; round-4 final oracle evidence and the script-setup SFC
  default-export row.

### Verification

`tsc --noEmit` clean; the `pr` tier green; CI, OS matrix and lane-protection green on the
release commit.

## 0.3.1 — the bridge completion and waves 3-4 of the analyzer review

163 commits since 0.3.0 (140 non-merge) across five merged lanes: the cross-language bridge
model reaches completion (12+ languages of extraction, report/cluster coverage, schema contracts,
and the opt-in graph/impact traversal), and the Java, JavaScript, Python, TypeScript and Rust
review waves 3-4 land their fixes. The five lane branches still carrying round-5/4 work are not
part of this release and remain open.

### Cross-language bridge model — completion

- **Bridge extraction reaches 12+ languages** — schema/message/ABI/generated contracts, SFC and
  HTML embedded extraction, and a bridge feature completion pass over `bb bridges report` and
  `bb bridges cluster` (`src/cli/bridges.ts`, `bridge-extract-langs.ts`, `bridge-extract-broker.ts`,
  `bridge-extract-schema.ts`).
- **Bridge facts are opt-in in traversal** — `bb_graph` and `bb_impact` accept
  `includeBridges`; the default call graph is untouched and `bridgesIncluded` reports whether the
  plane was searched. The default retirement flag was flipped so stored bridge facts are served
  rather than only derived.
- **Web associations** — HTML `<link>/<script>/<img>` resources and CSS/SCSS `@import`/`@use`/`@forward`
  emit `import-path` facts; the web extensions infer their language so html→css and html→js links
  form (web-assoc gate 28/28). `Router()` alias variants (require/call/imported/chained) emit the
  route definition.
- Contract documentation: `docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md` updated (~300 lines) and
  `docs/BB_CROSS_LANGUAGE.md` rewritten to the two-plane model.

### Analyzer review — waves 3-4

- **Java (wave 3)** — static-import precedence guard re-binds to the imported class; the
  `importedFrom` seam is consumed by the store; `ProjectIndex.qualifyTypeWithFile` reads the
  `package` declaration; cross-language broker facts keyed consistently; wave-3 ledger closed
  with the X-006 design decision.
- **JavaScript (wave 3)** — host-global external claims are site-scoped (a lexical shadow in one
  function no longer withdraws the rest); the JS cross-language docs now describe the two-plane
  model; `verify-js-binding-resolution` 47/47; the web-association audit closed.
- **Python (round 4)** — PEP 328 relative imports are project-local for the external-claim gates;
  `__slots__` string names publish as class-attribute members; decorates rows join the
  import-bound resolution; chained receiver callee check is a regex-free char scan; whole-population
  re-measure summary committed; one generated-code fact per artifact (banner path anchored to the
  artifact directory — `PY-R4-05`); message-contract/http-contract/shell-command fact guards.
- **TypeScript (round 4)** — dedupe the declaration-owned uses row against the main type pass; a
  module-level annotated declarator's type mention publishes; type arguments in a declarator
  initializer belong to the declarator; a `typeof` type query names the value symbol; an enum
  member read is a uses; heritage bases are type mentions; callback-bound object literal keeps its
  containment row; the TS external-receiver disposition is wired on full and bounded paths.
- **Rust (wave 3)** — rule RUST-W3-R-08 and RUST-W3-X-06 with reasons; generic/module-qualified
  field types no longer re-spell onto same-named locals; duplicate struct names skipped; lifetime
  identifiers no longer publish `uses`; non-root inline-module mount arithmetic; `isFile` memoized
  for the claim probes; `build.rs` `compile_protos` facts link the build script to its `.proto`
  inputs; `.pb.rs` and prost-banner generated-code conventions.

### Repository hygiene

- `.ts-store/` (a 328 MB measurement database accidentally tracked) removed from the unpushed
  history and ignored; the pre-rewrite backup bundle is kept outside the tree.
- 82 unreferenced `_tmp` scratch files removed (140 MB); root scratch directories pruned.
- Full Backbencher Trace brand kit committed at `assets/brand/` and the README logo switched to
  the 88 px trace badge (`assets/brand/trace-badge.png`).
- `script/xl/verify-web-assoc.mts` wired into `test:xl` (a merged wave left it an undeclared
  orphan); the Rust prost-banner gate expectation aligned to the path-anchoring rule.

### Verification

`tsc --noEmit` and `npm test` green; the `pr` tier green; CI, OS matrix and lane-protection
green on the release commit; the bridge-schema gate 104/104; web-assoc 28/28; routes fixture
27/27.

## 0.3.0 — the cross-language bridge contract, and the six-lane review

The biggest analyzer-review round so far: six language lanes (Java, JavaScript, Python,
TypeScript, Rust, Dart) audited and merged, a new two-plane bridge model that stops the
cross-language layer claiming calls that never happened, and a large cleanup of leftover scratch
files. 296 commits since 0.2.9 (244 non-merge).

### The cross-language bridge contract — a new two-plane model

A cross-language hand-off is no longer written into the call graph. The previous implementation
wrote synthetic `uses` rows into `brain_relationship` for file-level imports, so the graph
claimed calls that never happened (measured on the reference store: 57/57 flagged rows touched
fixtures/scripts). The model is now two planes:

1. **Resolved symbol edges (`brain_relationship`, unchanged)** — a binding the resolver proved.
   Cross-language is an attribute of the two endpoints, never evidence about the binding.
2. **Bridge facts (`brain_bridge_fact` + `brain_bridge_link`, new)** — analyzer-emitted facts
   about a contract (a route, a channel+method, an ABI name, a script path, a generated
   artifact); the shared pairing pass joins two facts on their contract key.

- New shared model: `src/ast/bridge-contract.ts`, `bridge-extract.ts`, `bridge-pairing.ts`;
  `ParseResult.bridgeFacts` flows through the engine and pool-worker; schema tables
  `brain_bridge_fact` / `brain_bridge_link` with their indexes.
- `bb_cross_language` serves a second plane: stored bridge facts and their pairings rendered
  separately from the resolved-edge facts (`docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`,
  `docs/BB_CROSS_LANGUAGE.md`).
- Gate: `script/xl/verify-bridge-contract.mts`; the contract doc is the hand-off for every
  analyzer lane.

### The six-lane review — findings fixed per lane

Every lane has its own durable ledger under `validation/<lane>-lane/review-2026-12-26/`.
Totals as recorded there:

- **Java** — 37 findings FIXED, 1 REJECTED, 1 OPEN-BLOCKED (plus 2 extension findings closed).
  Receiver typing (anonymous-class
  `super`/`this`, inner shadowing, field/param/local/return owners, pattern variables), static
  receivers and rebinds, import guard, Java model discovery from annotation/record shapes.
- **JavaScript** — 67 FIXED, 2 WONTFIX, 3 OPEN (decided). Object-literal receivers,
  mixin `this`-resolution, ES5 function-typed owners, namespace chains, default-parameter `new`
  typing, static vs instance field slots, the import redistribution path (a star-barrel import
  no longer binds to an unrelated decoy), `verify-js-binding-resolution` 47/47.
- **Python** — 53 FIXED, 10 WONTFIX, 1 OPEN (plus round-3 bridge-contract fixes).
  Attribute-write reads, intermediate
  receivers, nested-`self` scoping, enum bases, class-body calls, module/class-body member
  reads, receiver-root refusal on ambiguity, ctypes/cffi FFI bridge pairs, return-annotation
  owner evidence, receiver-type perf.
- **TypeScript** — 46 rows: 42 FIXED, 3 WONTFIX, 1 BLOCKED (plus round-3 fixes).
  Node stdlib never refuted by a
  same-named project declaration, path-alias original name, array-method callback typing, enum
  receiver member owner, anonymous callback locals, NAPI `.node` FFI links, object-literal
  accessors; a client `api.get('/path')` is not a route definition.
- **Rust** — 45 FIXED, 2 DUPLICATE. Visibility surface, fn modifiers, macro_export,
  attribute decorates, scope-correct use bindings, macro claims, store wiring, member-call
  refusal, override lines, cross-file rebind caller file.
- **Dart** — the review ledger landed (lane in progress; no fixes in this release).

### Repository hygiene

- 82 unreferenced `_tmp` scratch files dropped (140 MB, mostly the Julia lane);
  `script/m14/_tmp-mix.ts` removed.
- Root scratch directories removed (`.agents`, `.worktrees`, `.tools`, `.xf-resfix`,
  `.tmp-review-b`); the pre-filter backup of the repo lives outside the tree.
- `.ts-store/` (a 328 MB measurement database accidentally tracked by a merge) removed from
  the unpushed history and ignored.
- `docs/data/public-tools.json` regenerated, `docs/M10-PUBLIC-CONTRACT-ATTESTATION.md`
  points at the archived migration guide.
- Release policy recorded in `CHANGELOG.md` → "Version numbering": the sequence continues
  `0.3.0 → 0.3.9 → 0.4.0 → …` (single-digit last field), enforced by the publish workflow.

### Verification

`tsc --noEmit` and `npm test` green; the `pr` tier 35/35; CI, OS matrix and lane-protection
green; all 50 language fixture suites pass; `verify-review-recall-and-gaps` 25/25; the
bridge-contract gate passes.

## 0.2.9 — the JS, TS, Python and Java review fixes

A large analyzer review round: four language lanes were audited in parallel, and their
findings are merged into `main`. 226 non-merge commits since 0.2.8; the per-lane ledgers carry
the full record (`validation/{java,javascript,python}-lane/review-2026-12-26/`,
`validation/typescript-lane/TS-REVIEW-LEDGER.md`).

### TypeScript — 46 findings (42 fixed, 3 ruled, 1 blocked)

- A Node stdlib import is never refuted by a same-named project declaration.
- Path aliases resolve the alias's ORIGINAL name, not the local spelling; a parameter that
  shadows the alias is not the import.
- Array-method callback parameters inherit the receiver element type; enum receiver member
  access carries the enum owner; anonymous callback locals are not module symbols.
- FFI: a NAPI `.node` require links to its native counterpart; object-literal accessors source
  their bodies from the accessor symbol.
- Cross-language: a client `api.get('/path')` is not treated as a route definition.

### JavaScript — 44 findings (36 fixed, 2 ruled, 3 decided-open)

- Object-literal receivers type `api.save()` and `this.m()` inside a literal; mixin
  `this`-resolution uses the member-owning owner population.
- ES5 function-typed owners resolve through the analyzer's `contains` edge; the multi-segment
  namespace chain `ns.obj.run()` resolves; a default-parameter `new` value types the receiver.
- Static vs instance field slots are separated; aggregate `imports[]` items carry the local
  alias; the outer-class owner leak is closed.

### Python — 45 findings (36 fixed, 8 ruled, 1 open)

- `uses` no longer emits a member READ for attribute WRITE targets; intermediate receivers are
  not emitted twice; `self` in a nested function is not the enclosing class.
- In-file enum bases are read for overrides; class-body calls attribute correctly; module- and
  class-body member reads are published; enum subclasses classify as enums.
- Receiver-root refusal returns a refusal on ambiguity rather than `cands[0]`; comment/fixture
  honesty fixes.

### Java — 40 findings (38 fixed, 1 rejected, 1 open-blocked)

- Receiver typing: anonymous-class `super`/`this`, inner shadowing, field/param/local/return
  owners, anonymous `new` argument calls, pattern-variable bindings, static receivers, field-vs-
  method rebind, Java import guard, super-self binding.
- Java model discovery reads analyzer annotation/record shapes; decorates kind-audit counts
  are consistent.

### Fixes that fell out of merging the four lanes

- **generated-code derivation was killed by a missing `brain_file.path` column** — the merged
  Java banner block prepared `SELECT path FROM brain_file` unconditionally; on a handle without
  that column the mechanism-wide catch turned every convention row off (XL-2 `*Grpc.cs`/`.pb.cs`
  3 → 0 rows). The query is now optional and XL-2 is back to 3 rows.
- Regenerated `docs/data/public-tools.json` and the tool-doc inventory after the merge.
- Route linking grows to **22/22** client calls (was 12/12 in 0.2.8); the review recall gate is
  25/25; all 50 language fixture suites pass; `npm test`, `tsc --noEmit` and the `pr` tier
  (35/35) are green.

### Not in this release (still active on their branches)

The lane branches `python-review-2026-12-26`, `typescript-review-2026-12-26`,
`java-review-2026-12-26`, `javascript-review-2026-12-26` and `rust` carry continued review work
(round 2-12 commits after the merge) and are intentionally not merged here.
`script/m14/verify-js-binding-resolution.ts` remains at 44/47 (B6/B7/B16, tracked in the
JavaScript ledger).

## 0.2.8 — cross-language phase no longer stalls, and review rounds 2-3

Two bodies of work: the cross-language phase was profiled to a set of quadratic
and unbounded loops (a 7k-file index could sit for hours in it), and the second and
third review passes closed the remaining import shapes and inherited-call gaps.

### Cross-language (`crossLanguage`) phase — from hours to seconds

The review (`reviews/xl-phase-latency-review.md`) measured the phase at **768 s** on a
copy of this repository's 6,822-file store and identified one quadratic loop and
several unbounded scans. Measured after the fixes: phase **16 s**, `applyCrossLanguageEvidence()`
**21 s** (digest-identical output).

- **`cross-language-bridges.ts`** — the `repByFile` representative scan built a
  `Map<id, symbol_type>` once instead of calling `rows.find(...)` per row (the
  O(symbols²) stall, 528 s alone on that store).
- **`cross-language-evidence.ts`** — chain-neighbour resolution is cached per file
  (one-hop neighbours computed once, 4,018 walks no longer re-resolve every import
  per visit); a cap-hit BFS caches its capped closure instead of being re-walked;
  the two clearing UPDATEs are skipped by an indexed existence probe when no row is
  flagged (a clean re-run no longer scans 843k rows to prove 0 changed).
- **`parallel-indexer.ts`** — the P0-2 nested-type guard is materialised once from
  the distinct specifiers (82 on the reference store) instead of a correlated
  leading-wildcard LIKE over 327k symbols per row; the original guard is kept for
  callers without `prepare` (0-diff verified over all 82 specifiers).
- **`js-import-provable-rebind.ts`, `js-same-file-preference.ts`** — row→file path
  lookup uses a path index (set + distinct lengths) instead of scanning every known
  file per row (237 s → 24 s measured; 0 diffs over 273,312 rows).
- **`schema-ddl.ts`** — the missing `brain_file(project_id, relative_path)` index
  (the column `sourceFileIdSql()` matches on) is added to the DDL and the
  self-healing index list.
- **HTTP-contract route linking** — `normalizeRoutePath` now collapses Flask
  converters, Express `:id`, JS `${…}` and ASP.NET/Spring `{id}` to one placeholder;
  absolute URLs, base+literal, template bases and axios-instance calls are client
  patterns; routes recorded at module level are discovered; and the edge points at
  the **handler symbol** (not the file's module symbol). New fixture gate
  `validation/cross-language-fixtures/routes/verify.mts`: **12/12** client calls link
  to their handler (was 0/12).

### Review rounds 2 and 3 — remaining recall shapes and inherited calls

- **Default-import calls** (`import h from './d'; h()`) resolve: the binding index
  records the module's default-export symbol and the planner binds the bare call.
- **Inherited and `super` calls across files** resolve: the owner channel walks the
  ancestor chain (`superTypesById`); `this.m()` and `super.m()` land on the base
  class (0/17 and 0/12 before).
- **`bb_impact` unresolved incoming** now counts the leaf after a scope-qualified
  NUL (`withLocal\0foo`) and target aliases recorded in `brain_import`, so the
  unresolved count no longer under-reports.
- **Named-object member** (`import { utils } from './utils'; utils.isFunction(x)`)
  and the **axios default-const-object** (`const utils = {…}; export default utils`)
  shapes resolve through the object's symbol ownership.
- Acceptance gate `m14/verify-review-recall-and-gaps` covers the new shapes
  (25/25 on the review fixture).

### Verified

`npm test` green; `tsc --noEmit` green; `verify-xl-admission` 10/10,
`verify-rvb1-3-bridges` 13/13, `verify-resolution-fixes` 46/46,
`verify-xl4-bounded-order` 7/7, `verify-xl7-boundary-vs-evidence` 7/7,
`m14/verify-review-recall-and-gaps` 25/25, `m62/verify-consumers` VERIFIED 33/33,
routes fixture 12/12; CI green.

## 0.2.7 — the review fixes: member-call recall, name-only refusal, unresolved-inbound declaration

An external review ran the shipped product on an untuned project and reported three findings, all
fixed and gated in this release. The acceptance gate is
`script/m14/verify-review-recall-and-gaps.ts` (18/18 PASS, now in the deep verify tier); the evidence
page is `validation/review-2026-12-25/RECALL-NAME-ONLY-GAPS-FIX.md`.

### Recall — namespace / default / CommonJS member calls resolve

- **The defect.** A call through an imported namespace or default-export object (`utils.isFunction(x)`)
  stayed unresolved: the analyzers mark an unknown-type receiver `withdrawn-unproven-receiver` (correct),
  and the module-member planner that *does* have the proof was never wired into the pipeline. TypeScript
  import edges also carried no `declaredKind`, so a namespace binding could not be told from a named one.
- **The fix.** `src/ast/binding-resolution.ts` gains the `import-default-member` and
  `import-require-member` routes beside `import-namespace`; `build-binding-index.ts` classifies
  namespace bindings from the whole-module target and CommonJS `require` bindings; the TypeScript
  analyzer emits `declaredKind` (`namespace` / `named`) and the barrel shapes — `declaredName` /
  `exportedAs`, `export *` star form, and default inline-object members — through the same
  `reexportsByFile` / `starsByFile` / `objectLiteralMembers` model the JavaScript twin already used.
- Measured on the review fixture: 1 of 161 TypeScript namespace/default calls resolved before; the
  review gate now requires them all to land on the declarer, and the two-hop / star-barrel shapes
  as well.

### Wrong edges — an unknown receiver is no longer bound by bare name

- **The defect.** `list.add(x)`, `collection.get(i)`, `o.getName()`, `dict.get()`, `.items()` are
  members of a receiver whose type nothing established; the bare-name arms bound them to whatever
  project declaration carried that name, and the store then asserted a resolved-looking edge
  (`name-only binding reported as resolved`).
- **The fix.** `src/ast/member-call-name-only-refusal.ts` applies one rule: a Python/Java `calls` row
  whose callee carries a receiver and whose basis is a bare-name arm is downgraded to a name-only
  candidate (`bindingBasis: "name-only"`), never a resolved edge. Proven bases (owner / qualified /
  import-proven) are untouched.
- Both fixes are wired into the pipelines (`parallel-indexer.ts` binding resolution for the JS/TS
  languages; the name-only downgrade pass), which is why the fix shows in the built `bin/bb` too.

### `bb_impact` declares unresolved inbound sites on every answer

- `unresolvedIncoming: { unboundByName, nameOnlyCandidates, note }` is now part of every `bb_impact`
  answer. The counts above count BOUND dependents only; `unboundByName` is the number of stored rows
  that name this root by name and could not be bound, `nameOnlyCandidates` those bound by name only.
  Both are declared unknown (`null`), never zero, when the probe could not run — so "2 callers" with
  three unresolved sites named the same symbol reads as a floor, not a total. The generated
  `docs/tools/bb_impact.md` page documents the field.

### Gates and documentation

- `m14/verify-review-recall-and-gaps` registered in the deep verify tier (it was an undeclared
  orphan); the C include-form fixture gained the expectation file the merged C lane had left out
  (`audit/fixtures`); the `m62` consumers record was regenerated after the impact change; the
  dangling `docs/m57/issues/t1.md` reference points at its archived copy; the bb_ask generator no
  longer claims a "local word vectors" mode.

### Verified

`npm test` green; `tsc --noEmit` green; the pr tier 35/35 at the release commit; CI, OS matrix and
lane-protection green; `audit/fixtures` all 50 languages 0 failures; `m62/verify-consumers` VERIFIED
33/33.

## 0.2.6 — the three analyzer lanes merged, and the Windows installer fixed

The three analyzer branches that were still open after 0.2.5 are now on main, each merged with
its conflicts resolved and its evidence kept honest:

- **C (`analyzer/C-final`)** — the include edge names a FILE: a quoted `#include "x.h"` is now a
  `part_of` row whose target is the module symbol, emitted through the file-claim channel that
  stats the candidate on disk (`fileClaimForTarget`, `FILE_CLAIM_MAX_BYTES`). The analyzer now
  declares the fourth `analyze()` context parameter, so `projectRoot` arrives and
  `importProjectFile` is reachable. Measured on the whole population: 990 rows stated rather than
  silent, `extFAIL` still 0. Eight `script/m14/c-*.ts` instruments landed with it. The separate
  C lane findings it carried (`c-wall-defect-split`, R130/R131) are in
  `docs/analyzers/FINAL-ROUND-FOUR-LANES.md`.
- **Rust (`analyzer/RUST-final`)** — round 8: `causeRulings.__byKind` answers clause 6 for all 14
  kinds (blank before), the four zero-edge suspects decided on evidence, and the clause-3 guard
  that could not fail was removed. `script/m14/rust-clause-verify.ts` checks the declaration
  without a whole-population run, and `validation/m14/results/rust-round8-clause6.md` records the
  round. `docs/analyzers/rust.md` carries the clause-6 section.
- **F# (`analyzer/FSHARP-wave4`)** — the 26-of-26 whole-population retraction: the `711,698`
  residual headline was refuted with its arithmetic and replaced by **563,132** under the gate's
  own definition; the residual-census/dump instruments and the `FSHARP-STATE.md` round sections
  landed. The 2026-12-04 state page remains the current page; the wave-4 sections are an appendix
  to it. The 104 MB residual dump stays out of the repository (regenerable by
  `validation/m14/instruments/fsharp/residual-dump.sh`, now gitignored).

### CI

- **`Verify (release)` runs on manual dispatch only.** It was triggered by every tag push and
  takes 1–2 h (the release tier), duplicating the local `npm run verify:release` run the owner
  performs before tagging; four tag pushes each launched and cancelled it. The workflow stays
  available; it no longer fires on a tag.

### Windows install: `irm https://backbencher.cc/install.ps1 | iex` fixed

A Windows user whose npm worked in `cmd` got `npm is not on PATH; using a GitHub release binary
instead` from PowerShell, then `no prebuilt windows-x64 binary at .../bb-windows-x64.exe` and a red
stack trace — a message that should have been "npm is required". Both installers now:

- look for npm beyond PATH (nvm-windows, nvm, fnm, Volta, Scoop, the Node MSI and per-user
  locations; `BB_NPM` overrides the search), so an npm that is installed is found from PowerShell;
- ask the GitHub release API whether this tag actually publishes a binary for this OS/arch before
  claiming a fallback, so the misleading release-binary message never fires;
- when no npm exists and no release binary is published, fail with the real situation and the
  exact command to run (`npm install -g @backbencher/brain@latest`, or `BB_NPM=...`).

Measured from a Linux host in PowerShell 7 (the same script): npm off PATH → npm is found and the
install proceeds; npm genuinely absent → the clear message above, not a 404.

### Also in this release

- `Verify (release)` workflow and the CI contract updated (`ci-contract.json` triggers).
- The branch list is back to `main` only.
- The `package.json`/`package-lock.json`, `docs/data/m10-baseline.json` and
  `docs/data/public-tools.json` versions are 0.2.6.

## 0.2.5 — analyzer lanes, address truth, and the verification chain rebuilt

The largest release since the public surface settled: four analyzer lanes taken to the
second-lane standard, a campaign of index-integrity fixes, address/line truth (M59/M62), the
seven-mode `bb_analyze` surface with the retired modes refusing by name, and a verification
chain rebuilt from a 386-step shell string into a tiered, parallel, read-only orchestrator
(273 gates, green end to end, twice at one commit).

The product surface is unchanged in shape: 16 public tools, 50 language analyzers, 14
relationship kinds. What changed is that the index now tells the truth about lines, languages,
bindings and staleness; the analyzers are audited against the store; and the repository proves
its claims on a clean clone.

### Analyzer lanes: Julia, Solidity, Vue, Svelte audited against the store

Wave 4 closed the four new lanes against the M14 second-lane standard, each with its own
falsification triad, mutant evidence and a page that matches what the analyzer emits:

- **Julia** — the Base/Core extension leaf fix (a qualified call resolves its leaf, not the
  qualified path), the runtime-vocabulary provenance regenerator, and a store oracle whose D12
  triad passes (17,648 decided / 103 wrong / 0.58 %). Criterion 3 is recorded as NOT MET with the
  7,855 unexplained rows named; the page says so rather than hiding it.
- **Solidity** — the indexed arm is production (calls resolve 5,077, not 4,561), the declaration
  surface counted both sides; criterion 5's "0 regex added" was corrected, and the six helper
  regex literals were replaced with character scans so the census can see them.
- **Vue** — the renders fabrication class fixed (PascalCase builtins were counted as component
  renders), the 15-value three-way verdict published, the JSD53 project-specifier spelling
  survives the SFC seam, two oracle defects repaired.
- **Svelte** — `renders` fabricated 119 markup elements as components; the fix uses the
  compiler's own node rule, with the evidence mutant and whole-population closure.
- **Objective-C** — a self-contradiction in the analyzer, with the fix withdrawn for breaking
  pinned digests (recorded as such).
- The lane index in `docs/second-lanes/` now states the per-lane statuses as measured
  (7 lanes 7/7; julia, solidity, objective-c 6/7 with the missing criterion named).

### Line and address truth (M59/M62)

- `line_number` is 1-based on every edge and every surface; the "one past the last newline"
  clamp (W1) was fixed across the analyzers.
- `bb_graph`/`bb_impact` now answer through the bounded `{ summary, data }` envelope and the
  surfaces were re-pointed to it; the engine's counts publish as lower bounds when a site clip
  fires, with `depthCapped`/`truncated` named.
- An address is a stored call-site line or a declared substitute — `kind`, `line`, source and
  the owning declaration; no surface shows a position it does not know.

### Index truth and integrity (the campaign's index fixes)

- A cross-file binding the analyzer proved external is refused; the authoritative pass no longer
  overwrites a binding it did not make; a deleted file re-resolves its edges instead of leaving
  the graph permanently degraded.
- Scope fixes: `script/**/evidence/` is excluded (9,762 symbols), ignored files are purged like
  deleted ones, external import claims, canonical test layer and `BB_LOG_LEVEL` honoured.
- Enrichment: the context column had no writer (533,352 rows) and the no-op skip read the wrong
  side; pattern matching now fires on name segments, not substrings (0.26 % → 0.80 %).
- Health: the taint check read an archived store and reported an archive's emptiness as the
  pass state; `analyze` publishes the tooling split (W16) and the health/stats divergences are
  fixed; `is_documentation`/`is_config_file` and languages/frameworks columns get producers.
- Bounded indexing (`--changed`/`--resume`/`--file`) is now truly bounded and cannot certify
  cross-language bindings it did not verify.
- Deletion now purges a removed file's embeddings with its symbols; a batch refused by the
  provider counts as progress, not an outage; a run that dies in derived phases can no longer
  certify `complete`.
- The `tfidf-v1` pseudo-embedding was removed (its 55,864 rows counted as "semantic" in `bb_ask`
  answers); the local 50-dim word-vector space was removed earlier in the cycle with every
  fallback routed to keyword/FTS. The shipped docs now state keyword-only mode as the no-key
  state.

### Graph, cross-language, patterns

- The transitive include chain resolves (P1/P2) — a translation unit reaches its includes
  through the files that include them, with the mechanism vocabulary gated.
- `unknown` is not a language: 473,811 edges marked "unknown" were 1,191 real ones and 472,620
  fabricated; the endpoint languages are reconstructed from real stored facts.
- Cross-language wiring is refused with evidence where the persister would clobber the one
  writer (I4); a file's last line is not one past its last newline.
- An imported-and-named declaration is no longer orphaned; orphan candidates whose file is a
  known-partial parse are demoted so the ranking stops putting them on top.
- The engine's byte-budget callback no longer overwrites the caller total (W20); a bound-cut
  walk publishes its engine counts as floors.

### Tools surface

- `bb_analyze` keeps the seven modes that no sibling answers (`dependencies`, `stats`,
  `complexity`, `test_mapping`, `test_gaps`, `test_impact`, `test_quality`); `callers`,
  `callees`, `trace` and `impact` are retired and refuse by name, pointing at `bb_graph` /
  `bb_impact` — the refusal is the current `retiredModeRefusal()` contract. `bb_analyze`'s
  missing-mode message is derived from the live mode list.
- `bb_health`'s answer now carries the bounded `{ summary, data }` payload and events section;
  the `bb_patterns`/`bb_security` evidence wording is the live lead semantics (39 lead-tier /
  0 scan / 14 unsupported of 53 analyzer specs).
- The tool pages, docs index and generated data were reconciled to the 16-tool surface.

### Documentation and repository hygiene

- `README.md` rewritten for a new reader: what `bb` is and what it is for, the symbol/relationship
  model, why it beats grep, what it analyses (50 languages, 14 relationship types,
  cross-language, index, search, embeddings, MCP tools, CLI, IDE/LSP), the declared limits, and
  the language × relationship matrix (`validation/m14/verification/LANGUAGE-MATRIX-EXTENDED.md`).
- The documentation sweep corrected every stale fact that survived the two-layer model change
  (local embedding fallback removed, 16 tools, 50 analyzers, 14 relationship kinds, eleven derived
  phases), marked historical records as historical (skills moved to its own repository,
  campaign-state superseded, bettercap triage frozen), archived 67 uncited campaign records under
  `docs/archive/`, and trimmed the docs-inventory baseline. `docs:verify` and the doc inventory
  are green.
- Repository root cleaned of scratch: 1,986 unreferenced `script/m14/tmp` probes, 222
  unreferenced `.artifacts` logs, ~2,300 unreferenced `validation/tools/*/work` files (~255 MB),
  root scratch and 70 local-only scratch directories; 10 dead verifier scripts removed with the
  orphan baseline trimmed; 11 unused package aliases removed; the verify chain pruned of
  duplicate/evidence-only gates (deep tier keeps product truth; evidence/closure/governance and
  corpus gates live in their own tiers).
- `npm run verify` runs 273 gates in the deep tier and is green end to end (two consecutive
  full runs at one commit); `verify:pr` 35/35; CI green on 0.2.5.

### `npm run verify` is a tiered, parallel orchestrator

The 386-step `&&` shell chain is replaced by `script/verify/run.ts` over a structured gate registry
(`script/verify/gates.json`: id, command, category, tier, inputs, timeout). Gates run in parallel with
per-gate timeouts, every failure is reported in one pass, and the tiers are explicit:

- `npm run verify:pr` — the fast PR/CI bar (35 runner-certified gates, the old `verify:fast` set);
- `npm run verify` — the deep product-truth tier (behaviour, static, docs, analyzer audits,
  selftests, measurements; no closure/governance bookkeeping, no external corpora);
- `npm run verify:release` — deep + evidence, governance and closure;
- `npm run verify:corpus` — gates that need the external corpus checkouts;
- `npm run verify:changed [--since <ref>]` — only the gates whose declared inputs changed.

### Verification is read-only; evidence has one writer

`npm run verify` snapshots `validation/` before and after the run. A gate that rewrites its evidence
record is reported (file + gate) and the file is restored from git, so a verification run never
dirties the tree. Evidence is written in one place — `npm run evidence:update` — which runs the
write-capable gates at one HEAD, projects each lane ledger from its records, reconciles the seal
register and proves the seal audit.

### Evidence freshness is a content fingerprint, not a commit

A record written through `writeSealed` now carries `inputFingerprint`: the sha256 over its gate's
declared input files and the gate command. An unrelated commit keeps evidence fresh; a change to a
file the gate reads makes it stale. `currentCommit` stays in each record as provenance only, and the
closure audits accept consistent evidence by fingerprint instead of demanding one shared commit.
The governance and closure gates (m24-m34, m42, m44, m29) use the rule; the seal audit is green
(M61.A1 VERIFIED, 507 sealed records valid).

### CI

- `ci.yml` — the PR bar: Node 20/22 matrix, typecheck, build, `npm test`, `npm run verify:pr`;
  concurrency cancel, least permissions, job timeout.
- `verify-deep.yml` — nightly + manual deep tier with a JSON report artifact.
- `verify-release.yml` — tags + manual release tier plus `npm pack --dry-run`.
- `verify:ci-config` — a contract gate over the workflow YAMLs (jobs, commands, node matrix, caching,
  timeouts, forbidden secret prints) replacing the four M36 gates that asserted one old CI shape.

### Fixes that fell out of the redesign

- `m20/verify-doc-truth` assertion of the file-mode refusal contract; `m31` gate self-test 69/69 and
  the m31 wave-2 governance; `docs/TOOLS_OVERVIEW.md` lists the live `bb_analyze` modes; the
  `tool-mode-corpus` baseline regenerated and made deterministic (the declared embedding kill switch
  is forced, so a machine whose `~/.bb/config.json` holds a provider key no longer races the 2 s
  timeout); grammar-pins re-emitted after the sanitized C grammar PIN; `verify-m11-corpus` accepts
  the portable corpus-root placeholder; `docs:verify` is green.
- The gate registry is the single source of the verify chain: 40+ gates that read the old
  `package.json` string now read `script/lib/verify-registry.ts`.

## 0.2.4 — the analyzer lanes, the cross-language fix, and the benchmark consolidation

### Cross-language facts: three defects that discarded a working capability

Measuring bb on a large polyglot repository (`dotnet/aspnetcore`, 11,875 files) found that
cross-language resolution worked and the reporting surface discarded the results. All three defects
are fixed and gated:

- **every `bridge_mechanism = "name-resolution"` row was dropped** from the fact list, so a symbol
  holding 722 stored rows answered `factCount: 0`. A name-resolution row is now a candidate only when
  it has no stored call site; the 932 rows carrying a call site were verified against source as real
  C++ → C calls, and the 9 without one are name collisions.
- **the note explaining an empty answer named the wrong cause** — it claimed rows "cannot name a
  language pair" while `unpairableRowCount` was 0, and the two counters that actually fired were
  never surfaced. Both are now reported.
- **`bb_health` reported `complete` for an index the run marked `partial`** — the repersist after
  post-processing decided status from parse errors only and overwrote the derived-failure status. The
  cross-language table was empty across all 1,101,917 rows until `bb index --post` re-ran the phase.

Gates: `verify-cross-language` 48/48 (8/8 mutants), hover 21/21 (5/5), `verify-i2` 27/28 (one
environmental), selftest 50/50. Each gate was confirmed to fail with its fix reverted, for the right
reason.

### Analyzer lanes

Fifteen language lanes reached their verification target in this window. They found fifteen defects
in analyzers that were green on every gate beforehand — a statement about the gates as much as the
analyzers. Each lane's partition identity closed exactly on its population, so the corrections are
arithmetic rather than assertions. Records are under `docs/analyzers/`.

Also fixed: a compile error committed on HEAD in the Groovy analyzer (`tpNode` possibly null — the
filter's element type was nullable). Type-only narrowing; runtime behaviour is unchanged.

### Benchmark documentation consolidated

The benchmark results were reorganised from 25 pages to 5: capability, agent utility, tool quality,
adoption and provider limits, and an index. Superseded wave folders and per-language duplicates
removed; every figure that remains is reproducible by a committed script.

### Pre-release review: the gates that were red because nobody ran them

A full review before this release found six per-analyzer gates red at HEAD that had been green at
v0.2.3. None of the six was reachable from `verify:fast`, `npm test` or CI — they could only be run
by hand, and nobody had. Five of them asserted a superseded `overrides` shape: the analyzers had
moved the target to the member's own name with the declaring type in metadata (the rule
`32777d6a1` established, which twelve lanes ship), and the gates still expected `Owner.method`.
Corrected to the ruled shape, each still naming the owner so the base class is still checked.

Reconciling them found two real analyzer defects, fixed here rather than asserted away:

- The Ruby project-index candidate pass matched an overridden base by its LEAF, so
  `class Child < Wanted::Base` against an index declaring only `Wrong::Base` promoted to
  confidence 0.65 — a verification claim it could not have made. The written base now rides
  `metadata.overridesOwner` and is matched exactly; the correct answer is 0.5/inferred.
- The Ruby oracle rebuilt `scope::leaf` instead of matching the written path, so every SCOPED
  base read as external and a verified in-file override was marked unverified. It now matches the
  declaration's real path.

Also fixed: the shared fixture runner handed every analyzer the file's real path, turning 33 green
fixtures red across five languages whose expectations embed the pseudo path as the symbol prefix.
The real path is now opt-in (`"realPath": true`), the same convention `projectRoot` already used.

`script/m14/verify-analyzer-gates.ts` now runs all 75 analyzer gates as one verdict and
distinguishes PASS / KNOWN-RED / REGRESSION against a recorded baseline, so this class of regression
cannot ship silently again. The eighteen gates that were already red at v0.2.3 are recorded with
their reasons; the baseline may only shrink by deliberate edit.

Measured at the release commit: `verify:fast` 22/22 gates, all 75 analyzer gates 57 pass / 18
known-red / 0 regressions, all 50 languages at 0 fixture failures, `npm test` green.

## 0.2.3 — the JavaScript and TypeScript receivers, and an answer that names its project

Two lines of work, both verified on the tree that ships.

### JavaScript / TypeScript: a member call is never resolved by tie-break

Fifteen commits close the receiver and binding defects in the two analyzers that most
projects actually use. The theme is that a name match is not a resolution:

- **the receiver is typed or withdrawn** — a member call is never resolved by letting a tie
  break choose among candidates; when the receiver's type cannot be established the edge is
  withdrawn and counted instead of guessed;
- **the constructor receiver** — three instruments could not see it, and the edge it was
  producing was wrong;
- **the wrapped receiver** — a cast that is not a wrapper was being read as one, producing
  one more misbinding;
- **a guard that read as a guard and guarded nothing** — the arm re-run now names the
  analyzer that ships;
- **the differential states the bound it cannot cross**, rather than implying coverage it
  does not have.

Two commits in this set are rep**airs rather than features**, and are the reason the others
are trustworthy: a hook had reformatted `real-typescript-analyzer.ts` wholesale (3,134
semicolon lines back to 34), and a store census gate had passed with the feature deleted.
Both are recorded because a gate that passes on a deleted feature is worse than no gate.

32 of 32 JavaScript/TypeScript verification gates pass on this tree.

### MCP: every answer declares the project it answered about

`bb` can be started with `--dir X` while the caller works in Y. It then answered about X with
no warning, and a symbol that exists only in Y came back as `totalMatches=0` — which reads
exactly like "that symbol does not exist". Measured: a server pointed at one project answered
`no results for "alphaOnlySymbol"` with nothing saying which project it had consulted.

Every answer now names its project: JSON answers gain a top-level `project` field, text
answers gain a trailing `[project] <root>` line beside the existing `[match-set]`. Nothing is
re-rooted — the silent wrong answer is made visible, which is the part that matters.

A JSON **array** payload is left byte-identical: it has no place for a `project` field, and
breaking a well-formed answer while adding provenance would be the one thing this must never
do. The suite asserts the payload shape, not only the wording: object gains `project` and
stays parseable, array is unchanged, double-stamping does not double the line.

### Not in this release

The benchmarking campaign (13 commits in `benchmarks/`) is **in progress and deliberately
excluded**. It ships no files: `package.json#files` covers `dist/ wasm/ bin/ docs/ README
CHANGELOG grammars/`, and `benchmarks/` is not among them. Its commits are in history because
work is committed as it lands, not because this release claims it.

### Verified before tagging

`tsc --noEmit` clean, `npm run build` clean, `npm test` green (46/46, 15/15, 21/21),
`npm run verify:fast` 22 gates exit 0, and 32/32 JavaScript/TypeScript gates — all run in an
isolated worktree at the tagged commit, not on a dirty shared checkout.

## 0.2.2 — the closure record, 50 lanes, and the first-run fixes

This release publishes the corrected completion record for the fleet. The previous
`172 / 423 cells done` figure was a **ten-value resolution census on a 48-lane board**,
generated on 2026-10-27 and read as if it were a completion matrix. It was not one: a cell
was marked `~` whenever an edge failed to resolve to a project declaration, including
external targets, declared causes, and targets that name nothing in the repository. A lane
that had closed every residual still read `~`. The board also had 50 lanes, not 48.

The completion record is now
`validation/m14/verification/LANGUAGE-MATRIX-EXTENDED.md`, generated by
`script/m14/extended-matrix.ts` and cross-checked against
`script/m14/coverage-block-gate.ts`:

- **50 lanes**, 14 relationship values, **511 applicable cells**;
- **511 implemented, 0 gaps** — every expressible (lane, type) pair is implemented or ruled;
- 31 cells are `E·U` (implemented, corpus-unexercised; the fixture is the evidence);
- each lane's own denominator and excluded set is published beside it.

The retired ten-value matrix and its generator are deleted. `README`, the analyzer index,
and the language-onboarding issue form now state 50 lanes and link the closure matrix.

### Citation receipts, rebuilt

Every missing measurement artifact was rebuilt against the full corpus at
`<corpus-root>/bb_tests/repositories`: the grammar-node inventories and the
lane censuses, plus the 28 probe, state and review artifacts (bash, markdown,
R, Zig, SCSS, Swift, Lua, JSON, HTML, PowerShell, F#, the published Java/F#
grammar packs, SQL, Protobuf, Dart, Python, Julia, and the state pages).
`coverage-block-gate.ts` reports **0 missing citations**. No citation was
substituted: the gate was held until the real probe files existed.

Dart is measured as fresh-process chunks (a single WASM process exhausts its
module at roughly 7,600 parses): **31,388 files across 5 repositories, 0
failures**, merged by `script/m14/dart-census-merge.ts`. The spec’s population
and annotation counts were updated to that merged measurement.

The gate still reports **25 lanes with silence** (an implemented type not
exercised by the corpus), published in the closure matrix §5.

### First-run and index hygiene

- `.bbignore` now excludes `.corpus*/` and `.cpp-corpus/`; the self-index no longer ingests
  3.7 GB of test corpora, and the demo/number no longer carries 9,277 corpus syntax errors.
- The retired matrix generator no longer writes a completion-shaped table. The resolution
  census is no longer a file in the tree; the closure matrix is the completion artifact.
- `script/m14/go-oracle-audit.ts` had a duplicated `import {` that broke the script
  typecheck; it is fixed.

### Verification

- `npm test` PASS (21/21 checks).
- `npm run typecheck` PASS; `npm run build` PASS.
- `npm run verify:dist` PASS (155 JS chunks, 1,064 relative references).
- `npm run verify:fast` PASS (exit 0).
- `bun run script/m14/coverage-block-gate.ts` PASS (0 missing citations).
- `npm run docs:verify`: the tool-doc and integration-doc gates pass; the full chain needs the separate `website/` checkout for `verify-doc-tool-surface.ts`, absent from this checkout.
- analyzer docs: 50/50 pages, 50/50 complete, 0 unexplained cells.
- extended matrix: matrix and coverage gate agree on all 50 lanes; 0 gaps. Coverage gate: 0 missing citations.



## 0.2.1 — cross-language stops flagging two TypeScript files as different languages

Found by verifying the PUBLISHED 0.2.0, not by any gate, and it is exactly the class of defect
0.2.0 was meant to end: a fresh index of an all-TypeScript project still held ONE row with
`is_cross_language = 1` — a `calls` edge from `src/app/dashboard/page.tsx` to
`src/lib/util.ts`. Both endpoints are TypeScript. Because the flag is a STORED COLUMN, every
reader (`bb_graph`, `bb_impact`, `bb_cross_language`) reported a false cross-language edge, so
the 0.2.0 write-time refusal was correct and still not sufficient.

The cause was a LABEL comparison. `.tsx` has its own grammar id (`tsx`) while `.ts` is
`typescript`, so the seven queries that ask "do these two endpoints have different languages?"
answered YES for two TypeScript files. Every one of those seven was wrong the same way.

The fix normalises the COMPARISON into language families — `tsx`≡`typescript`,
`jsx`/`mjs`/`cjs`≡`javascript` — rather than rewriting the stored ids, because those are real
grammar ids the parsers need. A post-pass also CLEARS a stored flag whose endpoints are in the
same family, so an existing index is repaired by re-indexing rather than needing a rebuild.

Deliberately NOT flattened: `typescript` and `javascript` stay different languages, because a
`.ts` file calling into a `.js` file is a genuine cross-language edge. The gate pins both
directions, since a fix that silenced the false row by flattening everything would delete a
real feature:

  · `.tsx` → `.ts` must NOT be cross-language;
  · `.ts` → `.js` must STILL be cross-language.

### Orphans: the FILE rule honours the same policy

Also caught by verifying the published build: `src/polyfills.ts` was correctly suppressed as
SYMBOLS and still reported as `orphaned_file`. A side-effect file has no referencing symbol and
no importing module, so the file rule fired with nothing left to contradict it. The
`orphaned_file` path now consults the same by-design policy and COUNTS the suppression
(`suppressedByReason.unreferencableByDesign`). On the fixture the published build reported
`unusedFn` + `polyfills.ts`; this build reports only `unusedFn`, with
`unreferencableByDesign=3` disclosed.

Gate `script/m13/verify-cross-language-family.ts`, 8/8 PASS; `verify-orphan-by-design.ts`, 22/22
PASS.

Verified before tagging: `tsc` clean, `build` clean, `npm test` 15/15 + 21/21, `verify:fast`
22 gates exit 0, and the cross-language, alias, exit-guard, status and dependency gates all
pass. On a fresh index of the all-TypeScript fixture: **0** cross-language rows; on the
TS→JS fixture: the edge is still flagged.

## 0.2.0 — TypeScript resolves, the backfill finishes, and the exit is deterministic

Eight defects reported after 0.1.9, each REPRODUCED before it was fixed and verified at the
level the user observes — not only by a unit gate. That distinction is the theme of this
release: three of the 0.1.9 fixes were correct in isolation and dead in the product, because
they were verified on a helper instead of on the path a user runs.

### TypeScript — the launch blocker

`@/*` is the DEFAULT import alias in Next.js, Vite and Create React App. Nothing read
`compilerOptions.paths`, and any specifier starting with `@` was treated as an npm package
scope, so every alias import was unresolved: 80 of 80 alias imports lost on a real Next.js
app (74.1% of internal imports), against 28 of 28 relative imports resolved.

Three layers had to agree, and fixing one looked like success twice:
  · a new `path-aliases` module parses `compilerOptions.paths` with TypeScript's semantics
    (longest pattern wins, one `*`, exact patterns, baseUrl, fallback targets);
  · the indexer persists the aliases to `brain_project_meta` and stops filing an alias
    import as an npm package (`brain_import.is_external`);
  · BOTH specifier resolvers — `import-resolution` (the stored graph) and `dependencies`
    (the view's own resolver) — became alias-aware.
Before/after on a two-file fixture:
  `{'path': '@/lib/util', 'external': True,  'resolution': 'unresolved'}`
  `{'path': 'src/lib/util.ts', 'external': False, 'resolution': 'resolved'}`

An UPGRADE detail that would have hidden the whole fix: the aliases were persisted only when
files were reparsed, so upgrading 0.1.9 → 0.2.0 and running `bb index` on an UNCHANGED project
did nothing (`aliases` never written, and the old `is_external` flag still marking the import
external). Both are fixed — the aliases are written on every run, and an alias-shaped specifier
is resolved on the spot so a stale flag cannot outlive the upgrade. Verified by installing
0.1.9 from npm, indexing, upgrading to 0.2.0 and re-indexing with no source changes.

### Embeddings — the backfill actually finishes

A 422 content-safety rejection now isolates the refused input and the run completes.
The 0.1.9 fix was DEAD CODE: it caught a 422 from `embedMany`, but `embedMany` swallowed the
422 and returned `[]`, so the catch never fired. A unit test of the bisection proved the
algorithm worked while the wiring did nothing ("400 embedded, 55,185 missing"). `embedMany`
now re-throws a 422 on the provider-only path, the tolerant pass reconciles engine state
(so rows are labelled with the right model), and the reconcile result carries `rejected` —
distinct from `failed` (provider down) and `invalid` (malformed response).

### `bb index` exits when it is done

The command printed its whole report and then sat there ("i had to press ctrl c after at
least 2 minutes"). `exitWhenDone` ends it deterministically after stdout drains; the watchdog
is `unref()`d so it never delays a healthy run and can only cut short a real hang. The root
handle was NOT reproduced locally, so the guard does not claim to name it —
`BB_EXIT_DIAGNOSTICS=1` prints what was still open for the next report.

### Honest lists

- **Dependencies**: the 0.1.9 page budget was allocated greedily, so a row late in the
  ranking returned `dependenciesTotal: 89` beside `dependencies: []`. The allowance is now
  split fairly (divided by the rows still to come AND the two lists each carries, floor one
  entry per list), and an exact-file query — one row — still lists every edge.
- **Cross-language**: the 0.1.9 fix filtered the `bb_cross_language` PROJECTION while
  `is_cross_language` is a STORED COLUMN that bb_graph, bb_impact and bb_visualize read
  directly — so the noise left one surface and stayed on the others ("bb_graph N still
  exposes 85"). The refusal moved to the write: a flag is stored only with evidence (an
  analyzer assertion or a real bridge mechanism), never on a `name-resolution` spelling
  collision. The row is still stored and its bridge still says `name-resolution`.
- **Orphans**: bundled JS, Makefile/CMake/Dockerfile targets and polyfills/shim files are now
  suppressed as unreferencable by design, and counted in
  `suppressedByReason.unreferencableByDesign`. A missed orphan leaves cleanup on the table; a
  false one invites an agent to delete live build configuration.
- **Health status**: an EXPLAINED shortfall (a deliberate skip, or a file left alone because
  it was unchanged) no longer derives `incomplete` beside a recorded `complete`. The
  derivation now keys on the UNEXPLAINED shortfall; a genuine loss still fails closed.
- **`bb_ask`**: a flat ranking caused by low coverage now distinguishes a coverage gap from a
  PROVIDER-LIMITED backfill, and says that no scoring change would make those vectors more
  separable. Telling a rate-limited user to "run the backfill" is useless advice.

Verified before tagging: `npm test` (15/15, 21/21), `verify:fast` (22 gates, exit 0), the full
fixture corpus (all pass), `tsc --noEmit`, `npm run build`, and all seventeen gates under
`script/m13/`.

## 0.1.9 — the tool stops asserting what it cannot see

Ten defects reported after 0.1.8, fixed across three tiers. The unifying theme is
the one the external review named: a tool that states more than it can substantiate
is worse than a smaller honest one. Every fix below is pinned by a gate, and where
the defect was reproducible the gate was proven RED against the old code first.

### Embeddings — the reason coverage sat at 20.7%

- **A content-safety refusal no longer stalls the backfill.** A 422 rejects the
  whole *request* although the fault is one input, so one snippet failed its batch —
  and because that snippet sat in every retry of that batch, the run made no further
  progress: measured as "embedded 950 symbols, then stopped with 44,250 still
  pending". The reconcile path now bisects on a 422, isolates the refused text and
  embeds everything else. Refusals are counted in a new `rejected` counter, distinct
  from `failed` (provider down) and `invalid` (malformed response). A 429 is
  deliberately NOT treated as per-item: permanently skipping good text would hide an
  outage.
- **`BB_EMBEDDING_TIMEOUT_MS` now raises the wait ceiling.** It was
  `min(providerBound, 2000)`, so the 2 s read-tool default was also a hard cap and
  `15000` still waited 2000 ms, then silently answered from the 50-dimension local
  space. Unset keeps the fast default; an explicit value wins (capped at 60 s).
- **Health and doctor agree on BACKFILL PENDING.** One boolean answered two
  questions: "may a vector answer be presented as the configured space?" (the 5%
  floor) and "is the backfill finished?". At 20.7% coverage with 43,000 symbols still
  missing, the floor said nothing was pending while doctor promised health would
  report it. The two are now separate. Health's last-run count also carries its
  timestamp and the live coverage beside it, so a stale persisted number cannot read
  as current.

### Honest counts

- **Unchanged files are no longer counted as skipped files.** `skippedFiles`
  incremented for both a >5 MB rule skip and an unchanged file, so a 1,973-file
  incremental run reported `skippedFiles=1973` beside the honest count of one. Now
  split, with both in the denominator and both in the health message.
- **Dependency pages are bounded by rows and exclude test files.** `limit` bounded
  file rows while each row could carry 100 dependencies plus 100 dependents, so a
  page could reach ~10,000 entries (measured: 10,923 lines before host truncation).
  A page row budget now bounds the whole answer; `_test.go` files are filtered,
  counted in `testFilesExcluded`, and restorable with `includeTests: true`.
- **Test mapping no longer spends its link cap on duplicates.** The same test could
  occupy many of the 20 slots through repeated stored edges: 16 repeats of
  `TestModuleParamValidate:107` read as sixteen tests. Links are folded to one per
  (symbol, test), strongest evidence wins, and the fold is counted.

### Refusing to accuse

- **Cross-language facts exclude minified assets and name-only collisions.** A row
  into `openlayers/ol.js` matched identifiers a minifier had minted (`N`, `to`,
  `r`) — a coincidence of the alphabet, not a bridge. 110 of 122 edges were that
  shape, and `bb_cross_language N` alone reported 85. Both classes are refused and
  counted (`excludedAssetRowCount`, `nameOnlyCandidateCount`).
- **A symbol with refused usage evidence is unresolved, not dead.** Orphan detection
  published 4,570 candidates, including live dynamically-registered functions, beside
  a "REFUSED EVIDENCE" note. A false orphan is dangerous — an agent deletes live
  code — so such symbols are now suppressed as `usageUnresolved` and counted. The
  analyzer's inability to see dynamic registration is still a declared limit; what
  changed is that the tool no longer asserts death where it merely lacks evidence.
- **A dialect the grammar cannot parse is declared, not called a file error.**
  `.less` and `.sass` route to the CSS grammar, which has no `@variable`, mixin
  guards or indentation, so it warned about correct constructs — reported to the user
  as "24 Font Awesome LESS/SCSS syntax errors". Those are now counted as declared
  dialect limits, with the raw warnings still stored.

### The manual

- **`man bb` no longer carries a version or a date.** The header read
  `"September 2026" "bb 0.3.0"` while the package was 0.1.8 — eight releases stale,
  because the hand-maintained header had to be edited on every release. The manual
  documents behaviour, not a release; `bb --version` answers "which version". A
  release no longer requires touching it.
- Two stale claims fixed with it: the `index` entry told the reader `--force`
  rebuilds vectors after a model change (contradicting the EMBEDDING SETUP section of
  the same page, which correctly describes the in-place reconcile pass), and
  `BB_EMBEDDING_TIMEOUT_MS` is now documented with its real rule.

### bb_ask

- A non-discriminative ranking now explains itself — how many candidates sit inside
  the margin, the margin, the top score, the coverage that limits it, and that the
  configured-model backfill is what raises it — instead of only withholding a number.
  `totalMatches` beside `limit` remains the candidate bound, already labelled.

Verified before tagging: `npm test` (15/15, 21/21), `verify:fast` (22 gates, exit 0),
the full fixture corpus (all pass), `tsc --noEmit`, `npm run build`, and the ten new
gates. One regression was caught by `npm test` during this work — the first cut of
the content-safety fix routed the whole reconcile pass through the new path and
bypassed its rate-limit circuit breaker — and was fixed before release rather than
after.

## 0.1.8 — hotfix: an existing index is indexable again

Fixes a P0 that shipped in 0.1.7 and made every project with a pre-existing index
unindexable:

    storeResults failed {"error":"no such table: brain_project_meta"}
    a batch failed to store, some files may be missing from DB

The Go module-identity work reads `brain_project_meta`. `ensureProjectMetaTable()`
was added for it but wired into only the FRESH-database path; the existing-index
open path (`src/brain/database.ts`) called its siblings and not this one. Every
index built by an earlier bb therefore had no such table, the read threw inside
`storeResults`, and the whole batch was lost — files silently missing from the DB.

Fixed by calling `ensureProjectMetaTable(raw)` on that path too. Additive and
idempotent: a conforming database pays one `CREATE TABLE IF NOT EXISTS`.

**Workaround for anyone still on 0.1.7:** remove the project's index and re-index.
`bb index --force` does NOT help — measured, still fails.

**Why the previous release passed its gates:** nothing exercised "an index created
by the previous version, opened and indexed again". Every gate and fixture built a
fresh index, so the broken path was never entered. `script/m-fix/verify-old-index-compat.ts`
now covers it, functionally: build the DB, DROP `brain_project_meta` to stand in
for a pre-0.1.7 index, re-open (the migration), add a file, re-index, and require
the new symbol to exist — asserting the row rather than the log, because a
swallowed error would pass a log check. Proven in both directions: with the fix
disabled the gate reports `helper rows=0` and fails; restored, it passes.

Verified before tagging: `verify:fast` 22 gates exit 0, `tsc --noEmit`,
`npm run build`, and the upgrade gate's RED/GREEN control. Reproduced against the
published 0.1.7 artifact first — a table-less DB plus one new file gave exit 1 and
eight error lines; the same scenario on this tree gives exit 0, zero errors, both
files stored.

## 0.1.7 — four analyzers deepen, and the tool stops promising what it cannot do

Owner-facing release. Every claim below was measured by the lane that made it and
is committed with its evidence; the tree itself was verified by the gates named at
the end.

- **Python — duplicate classes, MRO and overload chains.** A later top-level class
  declaration shadows an earlier one instead of both being published, the MRO walk
  resolves override parents, and nested function bodies are descended so their
  truth scopes are real. Direct override keys now resolve exactly, and a rejected
  experiment was reverted rather than kept as dead code.
- **Go — import identity is decided by the module, not by spelling.** `go.mod`
  gives the analyzer the project's own module path, so a project-internal import
  is no longer recorded as an external package (bettercap issue 03: 1,880 of
  1,880 Go imports were external, so the dependency graph had no internal edges
  and dependents came back empty). Package-scoped name binding stops
  `errors.New()` from binding to an unrelated `session.New`, and an old-index
  compat path keeps previously built indexes readable.
- **Rust and C# — emitter correctness and relationship coverage.** The Rust lane
  fixed two `renders`-emitter defects its master review found, closed the
  `renders` truth gap, and re-measured the arm to correct the record. C# added the
  `decorates` relationship, so its pinned and emitted sets are now twelve kinds
  and every record reports twelve — verified in the evidence as "12 relationship
  kinds pinned by csharp fixtures; 12 emitted and all accounted for".
- **Bettercap triage — 12 reported defects verified, none false, and fixed.**
  An external 12-point "still broken" report against the Go analyzer was checked
  adversarially by eight lanes: 5 REAL, 4 REAL-BUT-MISDESCRIBED, 1 REAL-composite,
  2 PARTIAL, with at least one correction to every stated mechanism or number.
  Two P0s led it: a Go rename that planned 2 files and missed a
  package-qualified caller while reporting success, and name-only cross-language
  binding that turned `errors.New()` into an edge to a session method. Both are
  fixed, and the campaign verifier runs the fix gates independently and records
  its own verdicts under `docs/bb-bettercap-fix/evidence/verifier/runs/`.
- **Documentation now matches the code.** The TypeScript page claimed path aliases
  resolve through tsconfig. The analyzer never reads tsconfig at all, so that
  sentence promised resolution the product cannot perform — and the same site
  described the opposite as a known gap elsewhere. The claim is corrected and the
  limitation is now stated where the page states every other limitation. Measured
  on a real Next.js app (`{"@/*": ["./src/*"]}`, 50 files): `../lib/util`
  resolves (`is_external=0`), `@/lib/util` and `~/util` do not (`is_external=1`).
  Resolving aliases is tracked work, not a claim in this release.

Two gates on `main` were red going into this release; both were stale assertions
about corrected product text, not product defects, and both are fixed here — the
`bb doctor` model-mismatch advice (which no longer recommends `--force` for a
vector-space mismatch) and the `bb_security` tier line (whose label changed when
the lead census was disambiguated from the stored-lead count).

Verified before tagging: `npm test` (46/46, 15/15, 21/21), `verify:fast` (22 gates,
exit 0), the full fixture corpus (all pass), `tsc --noEmit`, `npm run build`.

## 0.1.6 — five analyzers, one graph: the gaps that were invisible are now counted

Owner-facing release. Every number below is one the lanes measured on their own
corpora and committed with the evidence that produced it; the release itself was
verified by the gates listed at the end.

This release closes the resolution campaign across five languages at once. Each
lane worked the same way: measure what the analyzer publishes against an
independent oracle, name every gap, fix the analyzer, and re-measure on the whole
population rather than on a sample.

- **Go — the largest recovery of the release.** Three expression-position type uses
  were invisible to the analyzer, which recovered **7,859 edges**. Unexplained
  oracle rows fell **2,640 → 282**, and the generic-call callee misclassification
  closed from **40 → 17**. `GO-GAP-1` is closed: a grammar pin that stopped
  recovery from swallowing declarations, plus the analyzer half it required.
- **JavaScript — the `renders` zero was falsified, not defended.** A real JSX corpus
  produces **15,451 `renders` rows** where the analyzer previously reported none.
  Flow-clause `implements` is read from the Flow grammar properly, decorator
  import claims went **0 of 2,570 → 2,554 of 2,570**, and the oracle tool's own
  two bugs are fixed. Bindings agreement is **FABRIC 0** on that corpus.
- **Java — inheritance is walkable and ambiguity is declared.** Ancestry resolution
  recovered **+8,798** rows on the production arm, leaving **0.3% unexplained**.
  Ambiguous reference targets are disambiguated in a final post-pass, and a
  reference target that genuinely cannot be resolved is refused by name rather
  than guessed — each pinned by a red-controlled fixture.
- **C++ — the ISO standard-library citation claim is now shipped.** Wall B (7,962
  rows) moved from CLAIMED to SHIPPED, all **14 relationship values** are covered
  by the spec table, and the three rulings are re-derived on language semantics
  rather than on grammar idiosyncrasy. The lane also audited its own verifiers and
  corrected the headline: **1,077 assertions**, not the 873/21 it had published.
- **TypeScript — HEAD is regex-free.** The four regex literals that 0.1.4
  reintroduced are now character walks, and the lane's own AST census proves it.
  A field *named* `accessor` is recovered instead of being refused as an empty
  identity, pinned by a mutant; the whole-population arm was re-run after the fix.
- **Engine.** Flow-annotated `.js` files parse with the TypeScript grammar, with a
  TSX retry after the TS attempt and a kill-switch to measure the difference.

Verified before tagging: `npm test` (46/46, 15/15, 21/21), `verify:fast` (22 gates,
0 failures), the full fixture corpus (all pass), `tsc --noEmit`, and `npm run build`.

## 0.1.5 — Java resolves what it inherits; the tools answer from the same evidence

Owner-facing release. Every claim below was verified on a clean tree built from
this commit, not on a working tree that carried unfinished language work.

- **Java analyzer: overrides, inheritance and imports now resolve.** Twenty-two fixes,
  each pinned by a fixture or a compiler-oracle comparison against `javac`:
  - generic interface methods resolve without class type parameters, and unbounded
    method-generics compare by alpha-equivalence;
  - private/nest-aware override parents resolve through the top-level class;
  - Lombok and Spring Data annotations are identified before members are synthesized;
  - project-owned namespace bindings outrank JDK imports, and an explicit single-type
    import outranks a project-wide name collision;
  - inherited members keep their owner through qualified and imported heads;
  - lexical visibility precedes builtin import filtering.
- **bb_ask: two fixes.** A unicode substring query no longer crashes with a parameter
  overflow, and an exact-symbol query no longer duplicates itself as a neighbour —
  `total X` count queries now reach the aggregate path.
- **bb_analyze: one fix.** A not-found graph mode no longer overstates summary bounds,
  and the test fixture gaps behind it are pinned.
- **Out of scope, deliberately:** the C++ analyzer is held at its 0.1.4 behaviour. That
  lane is still in progress, so its macro-recovery work is not in this release; this
  commit names what to revert when the lane lands. The Go lane had no commits here.

## 0.1.4 — the security tool reports leads it can defend

Owner-facing release. Every claim below was verified on the release tree: `npm test`,
the three security gates, `verify:fast` (all gates), the full fixture corpus, and the
packaged-tarball smoke. The in-flight TypeScript and C++ analyzer work present in the
tree at the time of this build is included; those two lanes were not finished, so their
claims here are limited to what the gates measured.

- **`bb_security` is a lead generator, not a vulnerability scanner.** It reports
  lexical source→sink token pairs over the indexed symbols, and the description,
  docs and answers all say so. A lead is stored when a source expression reaches a
  dynamic sink argument in the same symbol, with the rule id, the source and sink
  lines and the assignment reach path. Parameterized, constant-argument,
  comment-only and test-file cases are excluded. What it does not do is stated in
  the tool description and the docs: no data-flow analysis, no cross-symbol
  propagation, no sanitizer modelling, no proof of exploitability. Leads require
  manual validation.
- **Unsupported languages are declared, never a clean zero.** A project written in
  JSON, YAML, SQL or any language with no executable source model now answers with
  "not scanned by bb_security (no executable source model): …" instead of a
  confident-looking empty result. The tier registry is the source of truth, and the
  declaration is per project, read from the files that were actually indexed.
- **The retired token cross-product is replaced, not deleted silently.** The M72
  spec engine writes `brain_security_flow`; the legacy `brain_taint_flow` writer
  runs only under `BB_SECURITY_LEGACY=1` for one release. A pre-M72 row can no
  longer be re-presented as a lead.
- **Live leads are paginated and declared.** `limit` is a live page size (default
  50, max 200) and `offset` pages live leads only; the answer states the page, the
  page size and the declared total, so a page is never mistaken for the whole set.
  `history` keeps its own bounded run page.
- **JavaScript: the receiver-owner and source-attribution work.** A named function
  expression rebinds the uses walk's source; receiver types are scoped to the class
  that declares them; emitted endpoints are real names (measured zero invalid on
  70,157 rows); the `implements` clause is proven grammar-fixable and measured, not
  wired; census artifacts behind the receiver-owner audit tables are tracked.
- **Go: source attribution through closures, func literals and package vars.** A
  channel read in a package-scope closure belongs to the closure's variable; a
  func-typed package var is a call target and its calls were being dropped; the
  `references` edge attributes through a func literal to the owning package var;
  package-scope `instantiates` attributes to the declaration rather than `global`;
  the inherited const type (GO39) and package-scope func-type var (GO40) defects
  are fixed; the dangling-source table is split by resolver because 6,723 was two
  measurements.
- **PowerShell: the type reader tests the argument node, not its text.** A
  `New-Object` dynamic type name is decided by the argument node, because the
  grammar wraps a bare `$t` and a single-quoted `'\$literalType'` identically and
  only the interpolated form carries a `variable` node. Preference variables and
  property symbols are filtered from `contains`; `New-Object` no longer publishes a
  `calls` edge to itself; Verb-Noun cmdlet calls are not user functions.
- **`project-stats` counts symbols per file.** `COUNT(s.id)` over a `LEFT JOIN`
  counted the language row once per symbol, and one row for a file with no
  symbols. The subquery counts per file first.
- **Release gates.** `prepack` and `prepublishOnly` run the dist-integrity check;
  the packaged-install gate packs the tarball, installs it into a temp prefix, runs
  `--version`, runs a real index asserting the summary/path/run lines, and
  `bb setup reset`. Docs and website build clean.

Evidence for this build: `npm test`, the three security gates (52/52, 58/58, 22/22),
`verify:fast` (22/22 gates), the full fixture corpus, the website typecheck and
build, and the packaged-tarball smoke.

## 0.1.3 — UX overhaul

Owner-facing release. Everything below was verified on the packaged tarball before
publication.

- **Embedding setup is key-first.** Paste the API key (hidden, never echoed — the
  old reader leaked the key interleaved with stars), the provider is detected from
  the key, the embedding models that key can use are listed, and the user picks one
  or types a model id. The choice is validated with a live `/embeddings` probe
  before saving. A failed probe keeps the user in the menu (retry / change model /
  change key / skip) instead of dropping out with nothing saved — the loop that
  made every `bb index` re-prompt. OpenRouter is no longer advertised as an
  embedding provider (its catalogue lists none); the custom base-URL + manual model
  path remains.
- **`bb setup` can be re-run and `bb setup reset` removes** the saved provider, key
  and model (and the skip marker) without touching the index. Changing the model
  is reconciled by the next `bb index`: stored symbols are re-embedded in place
  with the new model (no re-parse) and superseded rows are deleted, so an
  unchanged index no longer keeps old vectors. The repair is incremental and
  provider-only: each `bb index` sends only symbols still missing the configured
  model, and a rate-limited provider keeps existing vectors and reports the
  remaining count so a later run continues from there. `bb index --force` remains
  the full parse rebuild. The skip message names both paths.
- **Asymmetric NVIDIA embedding models work end to end.** Nemotron 3.5 embed
  models require `input_type` and reject requests without it; bb now sends
  `passage` for stored symbols, `query` for search queries, and `passage` for the
  setup probe, so `nvidia/nemotron-3.5-embed-8b` on NVIDIA NIM indexes and
  searches. The docs note that OpenRouter's free route has a small daily request
  cap, so bulk embedding should use the NVIDIA NIM endpoint directly.
- **Every post-parse phase is visible and timed**: cross-file/cross-language
  resolution, enrichment (with pattern breakdown and declared dangling/unresolved
  counts), gravity, taints (with flow count), health, integrity, vector blobs and
  planner stats. Long phases print a heartbeat.
- **The completion report is richer:** index database path (with the exact `rm -rf`
  to remove it), DB/WAL size, cross-language edges, taint flows, relationships
  explained + patterns, worker count, per-phase timings and wall time.
- **Embedding drain is live:** vector progress, and on a provider 429 the retry
  attempt, countdown and growing backoff (5s, 10s, 20s, 30s cap) instead of a
  silent wait that looked like a slow indexer. The engine also logs the rate limit
  while it happens.
- **`bb_graph` edges expose the stored enrichment "why"** as
  `metadata.enrichment` (`role`, `pattern`, `layerFlow`, `criticality`,
  `frequency`, `inferredAt`).
- **Release gates:** `prepack` refuses a dist whose chunk references do not
  resolve; a packaged-install gate packs the tarball, installs it, and runs
  `--version`, a real index (asserting the summary/path/run lines) and
  `bb setup reset`. Test evidence for this build: `npm test`, `verify:fast`
  (20 gates), 1,776/1,776 fixtures, a PTY mock-provider setup run, and the
  packaged-tarball smoke.

## 0.1.2 — analyzer verification follow-up

This release is the verification pass the analyzers needed after the first public
release. Every change below is gated by the fixture lane (1,776 fixtures across
all 50 languages, zero regressions) and by the new edge-identity differential gate.

- **Java overrides now substitute generic type arguments.** `Child extends
  Base<String>` resolving `save(T)` is compared as `save(String)`, not by name and
  parameter count; the old generic pairing helper is gone and the new fixture
  `java/generic-override-signatures` pins the behavior.
- **Python resolves the `@dataclass` decorator before inferring fields.** A local
  or project-indexed class named `dataclass` no longer triggers stdlib field rules.
- **C++ macro recovery is verified against Clang**, with the recovery arms recorded
  against real declarations rather than against the oracle's own helper.
- **The differential now has a source-and-target edge identity gate.** It compares
  `label`, `from`, `target` and edge multiplicity instead of label+target only, and
  fails the run when identities are missing or unexpected.
- **Regex fallback is disclosed, not silent.** Graph evidence for a degraded file is
  marked inferred, and `bb index` prints the count of files where AST analysis fell
  back to regex extraction.
- **Endpoint identity reconciliation across Swift, Rust, Ruby, C#, PHP, Go, Kotlin,
  JavaScript and TypeScript**, including nested Rust containment ownership, Ruby
  superclass/alias identities, receiver shadowing, and incremental import parity.
- **`bb_search` respects exact file scope and declares stale symbol misses.**

## 0.1.1 — startup signal and cancellation

- `bb index` prints the discovered file count and the size expectation *before*
  worker startup, so a cold start is never a silent screen; worker startup announces
  itself.
- Ctrl+C during discovery or worker startup cancels cleanly (exit 130) instead of
  waiting out the worker probe.
- The public repository's CI verifies the filtered release tree on its own terms.

## 0.1.0 — first public release

The first public release of Backbencher Brain (`backbencher-brain` on npm, `bb` on
the command line). Everything below is what a fresh `npm install -g @backbencher/brain`
gives you. The section still headed **Unreleased** further down was written against
internal builds and ships in this release; read it as the detailed change record
behind this summary.

### What ships

- **16 MCP tools**, served over stdio to any MCP host (Claude Code, Cursor, VS Code,
  Zed, and anything else that speaks MCP): `bb_search`, `bb_ask`, `bb_analyze`,
  `bb_graph`, `bb_impact`, `bb_patterns`, `bb_security`, `bb_doc`, `bb_visualize`,
  `bb_migrate`, `bb_cross_language`, `bb_edit`, `bb_index`, `bb_health`,
  `bb_annotate`, `bb_annotations`. Tool descriptors are the same for the CLI and the
  MCP server, and `docs/data/public-tools.json` is generated from the executable
  registry so the catalog cannot drift from the tool that answers.
- **50 language analyzers**, from TypeScript/JavaScript, Python, Go,
  Rust, Java/Kotlin/Scala/Groovy and C/C++ through to Haskell, Clojure, Clean, Erlang,
  Julia, Nim, Solidity, HCL/Terraform, Vue, Svelte and more. TSX, Sass and Terraform are
  aliases of the TypeScript, CSS and HCL analyzers, not extra languages; the editor lane
  covers 49 of the 50 (Objective-C is excluded because `.m` is shared with MATLAB) and 48
  carry recorded in-editor evidence. The list is the `SUPPORTED_LANGUAGES` map in
  `src/ast/engine.ts`; the site reads the same map.
- **A CLI with 14 commands**: `bb index` (build/inspect the index), `bb search`,
  `bb mcp`, `bb setup`, `bb stats`, `bb status`, `bb health`, `bb doctor`,
  `bb projects`, `bb onboard`, `bb tool`, `bb upgrade`, `bb version`, `bb help`.
- **An LSP server** (`dist/lsp/server.js` over stdio; the editor extension launches it) for the launch languages recorded in
  `src/lsp/launch_languages.ts` — hover, definition, references, document symbols,
  workspace symbols, call hierarchy. The launch set is extended only through the
  recorded wave protocol, so the set here is what the gates prove, not a promise.
- **Local-first by construction.** The index is SQLite, one database per project,
  outside your repository (`bb stats` prints the path). Nothing is uploaded, there is
  no account, no telemetry and no hosted service; semantic search needs a local
  embedding provider you choose (`bb setup`).
- **Edits that declare their limits.** `bb_edit` does AST-bounded write/update/
  insert/delete/refactor with pre-image checks, dry runs, batch atomicity and a
  formatter step that reports what it actually did. Every read surface carries a
  freshness block rather than quietly answering from a stale index.

### Install

```bash
npm install -g @backbencher/brain     # primary path, Node.js >= 18
bb --version
bb setup                              # optional: semantic search provider
bb index /path/to/project
```

`curl -fsSL https://backbencher.cc/install.sh | bash` and
`irm https://backbencher.cc/install.ps1 | iex` remain as alternatives: they install
the same npm package, and fall back to a checksum-verified GitHub release binary only
when npm is unavailable. Pin a version with `VERSION=0.1.0` in front of either script.
Windows, Linux and macOS are supported; the native modules (`better-sqlite3`,
`web-tree-sitter`) build through npm's normal platform support.

### Known limits, stated rather than buried

- Node.js 18 or newer is required; there is no bundled runtime.
- Parsing and analysis are static. Nothing here executes the code it reads, so a
  clean report is not a proof of correctness or security.
- The LSP serves the languages in the launch set; other indexed languages still get
  the MCP/CLI surfaces but not editor features.
- Semantic retrieval quality depends on the embedding provider you configure; the
  lexical/graph surfaces work without one.
- `npm upgrade`/`bb upgrade` move you to the next published release; the index schema
  migrates in place and is never wiped by an upgrade.

### Version numbering

`0.1.0` is the first public version. Earlier internal builds counted up to `0.3.0`,
and a separate pre-release binary product used `1.0.x` version numbers; neither is
continued here. No `1.0.x` artifact was ever published to npm, and the `1.0.x`
installer line is retired — the installers in this repository install
`backbencher-brain` from npm.

**Release scheme (owner, from 0.2.9):** the sequence continues as `0.3.0`, `0.3.1`
… `0.3.9`, then `0.4.0`, `0.4.1` … `0.4.9`, then `0.5.0` and so on. The middle
number is the release wave and the last is a single digit (0–9); a wave's tenth
release opens the next wave (`0.3.9` → `0.4.0`). The next release after `0.2.9`
is therefore **`0.3.0`**. This is a deliberate choice over `0.2.10`: the project
keeps the last field single-digit so the next wave is a minor bump.

## Unreleased

### The editor surfaces stopped disagreeing with each other

Four surfaces answer "who uses this symbol": the hover card, `bb/graph` `mode:"usages"`
(the hub), `textDocument/references`, and the hover's own `connected:` line. Measured on a
real index over real stdio, one symbol produced four numbers — `greet` reported 6 usages in
prose while its own connections line listed 3 callers, the hub listed 6 caller groups, and
references returned 7 locations. Each number was individually defensible: they counted
different things, and none of them said what.

They now count one thing and say so. A **usage site** is a stored relationship row whose
target is the symbol and whose kind is not a declaration containment, owned in one place
(`src/lsp/relations.ts`); a **count** is a count of served positions, and the unit sentence is
the owner's single copy quoted by every surface. The hover's count equals its rendered rows
plus a declared remainder; zero is stated rather than omitted.

Three separate lies were removed to get there, each found only because a human read the
surface:

- **The hover's "usages" list was not usages.** `greetAll` has zero callers and rendered
  "3 usages" listing its own class (`Greeter`) and its own callee (`greet`). Declaration
  containments now render in their own labelled section and never in the usage list or the
  connection summary.
- **The hub served the owner-family cascade as callers.** A method with **zero** callers
  answered six caller groups — every class member's referrers plus the class's own
  instantiators — so "who calls this" listed symbols that never call it. Cascade rows are now
  excluded **and counted** per bucket (`selfReferentialRows`, `declarationContainments`,
  `ownerFamilyRows`), with `callerCandidateRows` on the payload so every excluded row is
  accounted for. The naive fix — drop everything not adjacent to the root — was measured and
  rejected: it deleted the hub's legitimate transitive call tree. The law that satisfies both
  is that a deeper row is served only when it extends an already-served chain.
- **The class's caller list carried a member's own call**, re-attributed to the class. It now
  equals the class's usage sites.

`script/m55/verify-relations.ts` grew four cross-surface assertions (`R3b`) that pin the
agreement on the wire: a zero-caller symbol answers zero from hover, references and the hub;
an empty answer is empty *by a declared filter* whose counts close the row arithmetic; a
symbol with callers reconciles as groups = usage places + the declared unlocatable referrers.

### A position a surface could not know is no longer shown

Three classes of invented position, all found by reading rendered surfaces:

- **The hover served stored call-site lines past the end of the source.** A three-line file
  with rows stored at lines 40 and 41 rendered two usage links that opened past the file.
  The hover now applies the same line bound `textDocument/references` applies
  (`createPositionMapper(text).lineTexts.length`), refuses to serve such a row, and declares
  the count: *"usages omitted — N stored rows name a call-site line past the end of the source
  file"*, with `data.omittedUsageRows`. Measured before/after: collector sites 2 → 0,
  `omittedUnresolvable` unchanged at 2. The agreement is gated, not described.
- **Call hierarchy listed the root as its own caller and callee**, pointed every `fromRanges`
  entry at a declaration instead of the call site, and threw `-32603` when a caller was
  expanded. Self-edges are dropped and **declared with their reason**; ranges come from the
  M62 address owner and carry the declared unknown where the store holds no real line.
- **Outgoing connected/containment links opened the far end's file at the caller's stored
  line** — a link labelled "instantiates [Greeter]" that opened `greeter.ts:4` when the site is
  `app.ts:4`. Outgoing rows now open the far end's declaration and never turn a stored line
  into a link target for a different symbol.

A new absence code `no_stored_calls` distinguishes "served symbol with an empty call list" from
`symbol_not_at_position`, which was false for it — a machine-readable code a client may branch
on must not contradict the answer.

### The hover's relationship denominator was ten kinds against an index that stores fourteen

`decorates`, `renders`, `mixes_in` and `part_of` were stored, classified by the hover's own tier
owner, and could not be rendered or declared because the denominator and the verb table stopped
at ten. All fourteen now have a denominator entry, both-direction verbs, and — for `part_of` —
a declared absence instead of a link (a module-level inclusion, like `imports`, is not drawn as
a symbol link). The drift gate that catches this was itself anchored on a file the kind
enumeration had moved out of, so it had been reporting a refactor as a pass rather than
checking a fact.

### Warm hover latency: p95 51.31 ms → 9.82 ms

The warm budget is 50 ms (§3). One of three busy shapes missed it. The cause was not the parse:
the hover resolved a full call-site location for **every** row and then discarded it for any row
whose stored call-site line was real, so a 32-file symbol paid 30 file reads and 60 position
mappers per request for positions nothing later read. Now a row with a real stored call-site
line is served from `(caller path, stored line)` validated only by the line-count bound, and
line counts ride a bounded LRU keyed by `(path, mtimeMs, size)` — stat-only on a warm hit,
re-read on any mismatch. Measured with load average 20.67 on 8 CPUs: shape A p50 6.62 ms /
p95 9.82 ms; shapes B and C under 5 ms. No regex was introduced (regex policy: 0 new).

### The extension activated on 7 of the 14 languages the server serves

`src/lsp/launch_languages.ts` is the single owner of the launch set (14 languages), but
`package.json` `activationEvents` and the client's `documentSelector` listed 7. On a Go, Rust,
C, C++, Vue, Svelte or Zig file the extension never activated; in a mixed workspace VS Code
sent no requests for those files at all. Both lists are now derived from the owner through a
type-enforced language-id table, and `esbuild-extension.mjs` fails the build if
`activationEvents` drifts from the launch set.

### The status-bar badge was dead on three paths

Clicking the `bb` badge opened nothing when there was no workspace folder (a single file
opened), when the server was not resolved, or when the server version was incompatible — the
click target was assigned only on the success path. The command is now assigned at creation and
every command is registered before any early return, so no badge renders without a working
click.

### A claim ladder with three definitions

The I0–I5 levels were defined three times and disagreed: the contract said I2
INDEX-CONFORMANT / I3 EDITOR-VERIFIED / I4 FORK-VERIFIED, the extension README said
RUNTIME-PASSED / IN-EDITOR / CROSS-EDITOR, and the status model said HARNESS-VERIFIED /
EDITOR-VERIFIED / PRECISION-VERIFIED. The website rendered two of them side by side. The
contract is governing; both other copies now defer to it and define no second ladder.

### Verification machinery repaired

Six gates were red or silently not running, each for a reason unrelated to the product:

- `verify-relations.ts` M4 anchored on a source expression M62 had moved behind the
  single-owner constant `STORED_LINE_COLUMN`, so it matched zero times.
- `verify-call-hierarchy.ts` C1 asserted a store shape the engine stopped producing in
  `2617ac1bd` ("an unresolved target is reported as unresolved, not matched by name"); it is
  now a hermetic planted-row test, and the seven free verdicts it caused are gone.
- `verify-hover-coverage.ts` V1c read `src/mcp/tool-registry.ts`, where the relationship-kind
  enumeration no longer lives, and its machine metadata shelled out to
  `sysctl -n hw.ncpu`, which crashes on Linux before any result is written.
- `verify-evidence-tree-clean.ts` counted ~6.7k **deliberately gitignored** research artifacts
  as "scratch" while its own self-check asked git the same question and got a different
  answer; and its EVID-TREE claim declared only verifier paths as coverage, so the fingerprint
  could not discriminate and the gate threw on every run that reached the evidence write.
- Four gates (`verify-server`, `verify-usage-scope`, `verify-usages-fallback`) did not pin
  `BB_DATA_DIR`, so on a host with a read-only `~/.bb` every absence-carrier path died with
  `-32603 ENOENT` — a red gate about the sandbox. They now pin a temp data dir unless one is
  supplied, and `L1` is 142/142 reproducibly.

### Documentation and tree hygiene

Documentation now states measured fact rather than narrated decision: the "owner said",
"his words" and "owner live test" framing is gone from the IDE documents and from the
analyzer header template that taught it. Thirteen superseded/duplicate documents and twelve
stray root files (six ad-hoc probes referencing a path that does not exist in this layout, a
certificate log, two XML probes, two superseded root docs, an unused wasm copy) were removed
after a reference grep proved nothing cited them. A new `docs/IDE-LANE-BASELINE.md` records,
per record, what the documents claimed, what the record claimed, what the gate returned at
HEAD, and what is actually true — four different states that had been collapsed into one.

### A `callers` count was not a count of calls

The graph engine's default covers every relationship kind the index stores — documented, and
deliberate, because `contains` is the parent→member edge and excluding it stops a traversal rooted
at a class from reaching that class's own methods. Three consumers in `src/` read that set while
making a claim about one kind:

- `testImpact` published a depth-0 row from a test file as a DIRECT test without asking what kind
  of row it was, so a test class that *contains* the symbol under test answered as a test that
  depends on it — and `testSuggestions` stamped that `direct_call` at 0.85 confidence.
- `testSuggestions`'s `blastRadius`, labelled "caller closure", counted containment and lexical
  rows, and it feeds `priorityFor`, so structure inflated a priority.
- the deprecated `analyzeImpact` (not reachable from any tool since M48) fitted every kind into
  `directSymbols` / `affectedFiles`.

Measured on a fixture whose store holds, from the real analyzer, `realTest --calls--> nested` and
`TestHost --contains--> nested`: the unscoped walk returns both callers, the scoped walk returns
one, and the tool now reports `directTests: [{ testSymbol: "realTest", relationshipType: "calls",
evidence: "direct_call" }]`. `TestImpactReport.directTests` / `indirectTests` and
`AffectedTestEntry` now carry `relationshipType` and `evidence`, so "directly a test" is never
published as "directly calls". `testSuggestions` walks `bb_impact`'s declared dependency rule
(`IMPACT_REL_TYPES`, one list, imported from its owner) instead of every kind.

`bb_analyze`'s page said nothing about the kind set its `callers`/`callees`/`trace` modes walk; it
does now, including that mode `impact` walks the declared dependency rule instead — so a `callers`
count and an `impact` count about the same symbol are not the same question, and both name the rule.
Pinned by `script/m65/verify-edge-kind-scoping.ts`: an inventory of every graph call site in `src/`
(an unscoped one must be a declared all-kinds door), a fixture differential against the store, two
mutations, and source guards so a reverted filter fails the gate.

### The public surface grew from ten to sixteen

The 0.3.0 section below describes that release's surface, and it was accurate when it
was written (2026-08-09). Six tools have been added since, so the live surface is
sixteen — the number is now read from `docs/data/public-tools.json` wherever it is
needed instead of being restated:

- `bb_index` — reindex a file or directory so the index reflects edits immediately,
  plus `mode=post` to re-run derived phases without re-parsing.
- `bb_graph` — per-symbol callers/callees at a declared depth, with per-edge evidence
  tier and confidence from the canonical graph engine.
- `bb_impact` — bounded reverse-dependency impact with a declared node budget and an
  echoed relationship-type rule.
- `bb_cross_language` — stored cross-language facts for one symbol, with absence
  declared rather than inferred when the store holds none.
- `bb_annotate` — write an agent-authored note with `author_class` enforced at the
  schema level, never spoofable.
- `bb_annotations` — read notes back with full provenance and a declared bound.

Same release window, same defect class: `README.md` and both MCP acceptance harnesses
(`script/verify-mcp.ts`, `script/verify-mcp-e2e.ts`) had kept the old count in prose and
in an assertion. The stale assertion failed at command 125 of 358 in `npm run verify`,
which made the 233 commands after it unreachable — so nothing downstream could notice.
Both harnesses now derive the expected surface from the contract file, cover all sixteen
tools (five had no MCP-level test at all, and `bb_index` had never been called as a tool),
and fail with a named missing/undeclared list rather than a bare number.

## 0.3.0

### Intelligence Tools Rebuild

- Published the final ten-tool MCP surface: `bb_search`, `bb_ask`, `bb_analyze`,
  `bb_patterns`, `bb_security`, `bb_doc`, `bb_visualize`, `bb_migrate`, `bb_edit`,
  and `bb_health`.
- Removed compatibility aliases after the announced breaking-release window:
  `bb_select`, `bb_relationships`, `bb_refresh`, `bb_write`, `bb_update`,
  `bb_insert`, `bb_delete`, `bb_refactor`, `bb_test_quality`, and
  `bb_test_suggestions`.
- Replacements are `bb_search mode=symbol`; `bb_analyze` callers/callees/trace and
  test modes; `bb_health refresh=true`; and `bb_edit` write/update/insert/delete/
  refactor modes.
- Removed alias-only stale-index mutation exceptions. Canonical symbol mutations
  require current indexed AST bounds.
- Preserved internal indexing, semantic, graph, analysis, test, edit, health,
  documentation, visualization, and migration engines. They are implementation
  layers, not separately advertised MCP tools.

Historical migration details remain in `archive/docs-pre-consolidation/MCP_TOOL_MIGRATION.md`.
