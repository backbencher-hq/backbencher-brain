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
