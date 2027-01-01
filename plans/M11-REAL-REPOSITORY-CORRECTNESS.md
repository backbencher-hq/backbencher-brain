# M11 Real-Repository Analyzer Correctness

Status: planned
External clone root: `<corpus-root>/bb_tests/repositories`

M11 validates the complete indexing and intelligence pipeline on real
repositories. It is not a documentation-cleanup milestone and it does not
allow project-specific filters to hide analyzer defects.

## Objective

For each supported language, prove that the same language-independent contract
holds across source discovery, Tree-sitter/WASM parsing, AST extraction,
normalization, persistence, cross-file resolution, cross-language resolution,
analysis, CLI presentation, MCP presentation, and incremental lifecycle
operations.

"Perfect" means no silent fabrication, no unexplained missing records, and
measured high precision/recall against independently verifiable ground truth.
Where a language or construct is statically undecidable, the result must be
explicitly unresolved, inferred, or unsupported rather than presented as exact.

## Language Hierarchy

The advertised 40+ language claim is tested in two tiers. Tier 1 receives deep
real-repository validation and all universal relationship contracts. Tier 2
receives representative-repository validation and the same contracts where
the language grammar supports them; unsupported constructs are measured and
declared, never silently ignored.

### Tier 1: deep validation

1. TypeScript
2. JavaScript
3. Dart
4. Python
5. Elixir
6. Clojure
7. Go
8. Kotlin
9. C
10. C++
11. C#
12. Rust
13. Ruby
14. SQL
15. XML
16. Bash
17. Haskell
18. Clean
19. Java
20. Swift
21. HTML
22. CSS

### Tier 2: broad validation

23. GraphQL
24. YAML
25. JSON
26. Vue
27. Svelte
28. PHP
29. Perl
30. R
31. Lua
32. Erlang
33. F#
34. Scala
35. Groovy
36. HCL
37. PowerShell
38. Objective-C
39. Zig
40. Cython/typed Python constructs
41. Make/Shell build scripts
42. Markdown/documentation syntax

The language list is a validation inventory, not a promise that every
construct in every ecosystem has equal semantic resolution. The final support
matrix must report parser availability, extraction coverage, relationship
coverage, known limitations, and confidence by language.

## Universal Symbol Contract

Every language adapter must be tested for these fields whenever the grammar
provides them:

- stable symbol identity and language
- symbol kind and qualified/container name
- owner name and containing symbol
- exact file path, start/end byte offsets, and start/end lines
- declarations, parameters, return/type information when available
- documentation/comments where available
- extracted complexity metrics without fabricated values
- syntax errors and unsupported constructs

## Complete Relationship Contract

The normalized graph contract is not limited to a fixed list copied from the
current schema. M11 must first inventory every relationship emitted today,
then derive the complete applicable ontology for each language and ecosystem.
The following are mandatory core families, not an exhaustive list:

`calls`, `extends`, `implements`, `instantiates`, `uses`, `imports`,
`exports`, `overrides`, `references`, `contains`, `depends`, `field_access`,
ownership/container relationships, regex usage, and variable/type bindings.

Language-specific constructs must add their own relationships. Examples
include declaration/definition, overload, trait/impl, protocol/conformance,
mixin, extension, part/library, include/preprocessor, macro expansion,
behaviour/callback, typeclass/instance, module alias, re-export, partial type,
template/generic specialization, schema/table/foreign-key, selector/template,
data-flow, capture, annotation/decorator, and generated-origin relationships.
This list is also illustrative rather than final. The per-language inventory
and independent ground truth determine completeness.

Each edge must include source and target identity, relationship type, source
location when available, confidence/evidence classification, and an explicit
unresolved state when exact resolution is impossible. No edge may point to a
phantom file or symbol. Same-name symbols in different scopes/files must not
be conflated.

## Verification Stages

1. Corpus inventory: repository URL/path, revision, language mix, file count,
   generated/vendor exclusions, size, and licensing/access note.
2. Parser/WASM: language detection, parser selection, WASM loading, worker
   isolation, cache behavior, compiled-runtime resolution, and graceful
   unsupported-parser behavior.
3. Source discovery: deterministic file set, symlink/path safety, exclusion
   rules, deleted-file cleanup, and project identity.
4. AST extraction: symbols, source ranges, containers, declarations, syntax
   errors, comments, imports, exports, and language-specific constructs.
5. Persistence: database counts, stable identities, idempotence, no phantom
   rows, no duplicate rows, and schema/index integrity.
6. Relationships: all universal edges, cross-file resolution, cross-language
   resolution, scope isolation, confidence, and unresolved reporting.
7. Intelligence: search, graph, impact, complexity, patterns, security,
   test intelligence, documentation, migration, and history.
8. Lifecycle: cold index, warm index, incremental update, deletion, rename,
   parser failure, restart, concurrent indexing, and recovery.
9. Interfaces: library, Bun CLI, compiled Node CLI, MCP discovery, MCP
   dispatch, validation, serialization, and error parity.
10. Complexity: wall time, CPU time, peak RSS, database size, rows/s,
    symbols/s, relationships/s, query latency, and scaling behavior by
    repository size. Each stage gets a declared budget and measurement.

## Evidence Rules

- Real repositories are pinned to exact revisions.
- Expected results are stored as manifests or independently generated truth;
  they are not copied from the implementation under test.
- Every failure records the earliest failing layer and a minimized fixture.
- Fixes must be language-general and pass at least one positive and one
  negative fixture for the affected grammar/relationship.
- Project-specific exclusions or post-processing are prohibited unless they
  are part of a documented language-wide rule.
- A tool result is accepted only when its underlying indexed facts are valid.
- Precision, recall, false-positive rate, false-negative rate, and unknown
  rate are reported separately; a passing exit code alone is insufficient.

## External Corpus

Existing local projects may be used without copying them:

- `<corpus-root>/TypeScript`
- `<corpus-root>/vscode`
- `<corpus-root>/flutter`
- `<corpus-root>/SampleApp`
- `<corpus-root>/roslyn`
- `<corpus-root>/intellij-community`

New repositories must be cloned under `<corpus-root>/bb_tests/repositories`.
Only cloned source repositories live outside this repository. Corpus
manifests, pinned revisions, expected facts, minimized fixtures, measurements,
benchmark history, raw/normalized results, audits, and harness code live in
version-controlled directories in this repository. External repositories are
reproducible inputs; all evidence and work products are local project assets.


## TypeScript lane — review status (2026-12-27)

Tier 1, first analyzer. The TypeScript analyzer lane has had three review rounds on
`src/ast/real-typescript-analyzer.ts` and its store/cross-language passes. The ledger is
`validation/typescript-lane/TS-REVIEW-LEDGER.md` with 46 recorded rows and round-3 evidence
under `validation/typescript-lane/review-2026-12-26/round-3/`.

Open items that still need work (evidence in the round-3 pages):

- **TS-B3-008 (P2, honesty)** — a call through a project-local barrel that re-exports from an
  external package (`import { isArray } from './types'`, `types.ts` re-exports from
  `@vue/shared`) is an unmarked GAP instead of `declared-external-import`. The chain does not
  follow a local barrel's re-export to the external specifier.
- **TS-B3-009 (P2, cross-language)** — a TSX `<StepCard/>` whose `StepCard` is a default import
  from a `.vue` SFC does not resolve: a `<script setup>` SFC emits no default-export row, and
  `renders` is not in the binding-resolution labels. In progress (task-7).
- **TS-A3-O1 (P3)** — direct chained `new Ns.W().run()` still carries an unresolved receiver.
- **TS-A3-O3 (P3)** — declared-type refs inside a callback body are attributed to the callback's
  local name (documented contract, oracle cannot model it).
- **TS-A3-O4/O5 (P3)** — class-field initializer bodies attributed to the class, and module-level
  block locals becoming module constants; both match the JS twin's rule, unchanged.
- **TS-R-003 (BLOCKED)** — criterion-7 store re-measure needs the 5.8 GB `.tmp-ts-lane` store
  (`validation/typescript-lane/TYPESCRIPT-CERTIFICATION-RECONCILIATION.md`).



## TypeScript lane — remaining work added 2026-12-27

Open items from the round-3 measurements (element-plus store, 17,693 TS-source rows,
resolved 44.6%; referential rows 66,610, resolved 20.2%). Full evidence:
`validation/typescript-lane/TS-REVIEW-LEDGER.md` and
`validation/typescript-lane/review-2026-12-26/round-3/`.

- **TS-B3-008 (P2) barrel/alias chain to an external package is left as an unmarked GAP.**
  `import { isArray } from './types'` where `types.ts` re-exports from `@vue/shared` produces
  `calls isArray` with no binding policy and no external marker. Owner: binding-resolution.
- **TS-A3-O1 (P3) chained `new Ns.W().run()`** still carries `typescriptUnresolvedReceiver`
  though `new Ns.W()` alone is fixed.
- **TS-A3-O3/O4/O5 (P3)** — declared-type refs inside a callback body attributed to the
  callback's local name; class-field initializer bodies attributed to the class; module-level
  block locals become module constants. All three match the JS twin's rule (recorded, not a
  TS-only defect).
- **TS-R-003 (BLOCKED)** criterion-7 store re-measure needs the 5.8 GB `.tmp-ts-lane` store.
- **Unresolved-receiver composition**: 2,861 TS-source calls are `withdrawn-unproven-receiver`
  (mostly native Array/String/prototype methods and `fs`/`path` module calls, which are external
  not project code). The remaining gap classes are 1,848 unmarked rows (2.8%) and 3,815
  `refused-non-code-target-language` (targets bound to markdown doc headings).
- **Cross-language coverage — all 50 languages**: the TypeScript lane currently emits
  `import-path` (651 rows on element-plus), `include-chain` (33), and has the route, subprocess,
  FFI, generated-code and `.node` bridge arms. It has no verified cross-language expectation for
  each of the ~50 supported language pairs; the matrix should record per pair whether a
  bridge mechanism exists, fires, and is true. No false claim is allowed to pass (the round-3
  `api.get` route-definition fix closed one such false claim).

## Exit Criteria

- Tier 1 has deep evidence for every listed language and every applicable
  core and language-specific relationship.
- Tier 2 has representative evidence and explicit unsupported coverage.
- No unresolved correctness failure is hidden by a project-specific rule.
- Parser, WASM, AST, persistence, graph, analyzer, CLI, and MCP stages pass.
- Time and space measurements are recorded for cold, warm, and incremental
  indexing plus representative queries.
- The support matrix distinguishes proven, partial, inferred, and unknown
  behavior.

## TypeScript lane — round-5 close (2026-12-31)

Resolution-first round; evidence `validation/typescript-lane/review-2026-12-26/round-5/`
(A.md B.md C.md LEAD-BASELINE.md), ledger round-5 section.

- **Store resolution**: fresh element-plus store TS+tsx rows 17,740, resolved 9,039 → **9,331
  (52.6%)**; Vue rows 25,069, resolved 12,029 → **18,622 (74.3%)** (vue now in the import-bound
  resolution scope, plus the workspace / typed-receiver / owner-provenance arms). Closed buckets:
  `withdrawn-unproven-receiver` 2,128 → 2,053 (lib member + typed parameter/local arms);
  `withdrawn-owner-without-provable-member` 202 → 110 (lib-interface / external-owner provenance);
  workspace false-external 244 → 229 analyzer-side, and the 1,222 project-package external claims
  fixed in `real-typescript-analyzer.ts` (TS-A5-005, workspace-root manifest climb).
- **Cross-language**: Vue/TS in-process `emitter.emit` no longer a message-contract (315 → 0);
  extensionless import targets resolve in TS/Vite order (links 458 → 911); self-pair bridge
  endpoints fixed in graph/impact; refused rows no longer keep a bridge mechanism; gRPC
  Invoke-vs-proto pinned.
- **Analyzer**: member-expression constructor/instanceof carry receiver evidence (TS-A5-001).
- **Closed rows**: TS-R-003 moved BLOCKED → **WONTFIX (recorded)** (no tsconfig-paths corpus;
  synthetic probe binds both alias calls).
- **Remaining open**: `useNamespace` returned object-literal members (~200 rows, P2);
  `props.*` (91); interface member symbols absent from the store (`SelectProps.*`, `Table.emit`,
  `FormInstance.validate` …) for the 110 owner-without-provable-member rows; TS-A3-O3 callbacks
  (P3); 3-deep `new Ns.W().run().run()` chain (P3); fixture-runner TS project-index spec gap;
  TS↔package-import bridges declared not-in-contract.
- **Gates**: TS fixtures 154/0, all 50 language suites green, tsc clean, analyzer regex 0,
  xl gates contract 82/82, langs 81/81, schema 108/0, broker 46/46, graph 21/21, flow 47/47, cli 19.
