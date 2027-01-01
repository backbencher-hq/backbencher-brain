# M12 Per-Analyzer AST Perfection

Status: complete — all 47 issues closed; GitHub milestone #12 closed
External clone root: `<corpus-root>/bb_tests/repositories`

M12 is the deepest correctness milestone in the project. Where M11 proved the
full pipeline on real repositories, M12 verifies **each language analyzer
alone, one by one**, in a fixed priority order, to a bar of AST purity,
complexity, symbol completeness, and relationship completeness that no prior
milestone attempted. Each analyzer gets its own issue, its own session, its
own fixtures and ground truth, its own complexity envelope, its own corpus
run, and its own documentation file.

## Objective

For each of the 41 wired language analyzers, prove:

1. **Pure AST extraction** — symbols and relationships are derived from
   Tree-sitter node structure, never from source-text scanning. Regex is
   permitted only where the grammar cannot express the construct, and every
   remaining regex is inventoried, justified, and covered by a negative
   fixture. Zero unclassified regex.
2. **Optimal time complexity** — no `O(n²)` or per-symbol `O(n)` array scans
   in extraction hot paths; lookups use pre-built maps; measured wall time,
   symbols/s, and relationships/s on fixture and corpus, recorded before/after.
3. **Complete symbol extraction** — the full universal symbol contract:
   stable identity, kind, qualified/container name, owner, exact ranges,
   declarations, parameters, return/type info, documentation, complexity
   metrics, syntax errors, and explicit unsupported constructs.
4. **Complete relationship extraction** — the full universal relationship
   contract plus the language-specific ontology, each edge with identity,
   type, location, confidence, and explicit unresolved state.
5. **Differential verification** — positive and negative fixtures with
   independently produced ground truth; precision, recall, false-positive
   rate, false-negative rate, and unknown rate reported separately.
6. **Real-corpus validation** — a pinned, language-representative corpus
   subset per analyzer: 0 parse errors, 0 timeouts, no phantom rows.
7. **Per-analyzer documentation** — every analyzer gets
   `docs/analyzers/<lang>.md` describing its contract mapping,
   supported and unsupported constructs, regex inventory, complexity
   envelope, and evidence pointers.

## Priority Order

The issue sequence is fixed. Each issue depends on its predecessor; no
analyzer is considered done until its issue is closed with evidence.

| # | Family | Analyzers |
| --- | --- | --- |
| 1 | JVM | Java, Kotlin, Clojure, Scala, Groovy |
| 2 | .NET | C#, F# |
| 3 | Web | TypeScript, JavaScript, Dart, Vue, Svelte, HTML, CSS |
| 4 | Systems | C, C++, Rust, Objective-C, Zig, Swift, Go |
| 5 | Functional | Elixir, Erlang, Haskell, Clean |
| 6 | Dynamic | Python, Ruby, PHP, Perl, R, Lua |
| 7 | Data/Shell | SQL, JSON, XML, YAML, HCL, GraphQL, Bash, PowerShell, Make, Markdown |

This is the user-confirmed order (JVM first, web before systems, functional
before dynamic, data/shell last). It deliberately front-loads the languages
with the most complex grammars and the largest real-world corpora.

## Issue Structure

The milestone is split into **43 core issues** plus **integration issues**:

- **M12.01** — Foundation: per-analyzer verification harness, regex census
  automation, complexity measurement tooling, governance, and the
  `docs/analyzers/` template. Baseline regex census for all 41 analyzers is
  recorded here so every later issue has a measurable start state.
- **M12.02 – M12.42** — One issue per analyzer, in priority order. Each issue
  delivers the 7-point contract above and closes only with evidence.
- **M12.43** — Final per-analyzer audit and release-readiness decision (the
  only issue authorized to close M12's core track).
- **M12.44+** — Integration track: full wiring and pipeline
  (analyzer → database → pool-worker → indexer), tools + analyzers working
  together, framework/library intelligence, and MCP + CLI completeness across
  all 41 languages.

## Per-Analyzer Contract (all 41 issues)

Each analyzer issue must ship:

1. **Regex census** — enumerate every regex/fallback in the analyzer;
   classify each as (a) replaceable with AST node access or (b) unavoidable
   with a written justification. Zero unclassified. The census is
   machine-checked by the foundation harness.
2. **AST purity audit** — extraction derives from Tree-sitter nodes and
   fields. No content scanning beyond grammar-exposed tokens.
3. **Complexity envelope** — no superlinear hot paths; measured wall time,
   symbols/s, relationships/s on the fixture and a corpus subset, with
   before/after values when the issue fixes complexity defects.
4. **Symbol contract** — as defined in Objective (3).
5. **Relationship ontology** — universal families + language-specific
   families, with independent ground truth per family.
6. **Differential verification** — positive and negative fixtures; probe
   reports precision/recall/fp/fn/unknown.
7. **Real-corpus validation** — pinned corpus subset, 0 errors/timeouts.
8. **Documentation** — `docs/analyzers/<lang>.md`.

The evidence root is `validation/m12/<language>/` with the same machine
readable schemas as M11 (ground truth, observed facts, differential results).


## TypeScript lane — post-review status (2026-12-27)

TypeScript is M12.09. The analyzer has since had three review rounds; the durable ledger is
`validation/typescript-lane/TS-REVIEW-LEDGER.md` (46 rows) with round evidence under
`validation/typescript-lane/review-2026-12-26/`. The round-3 workstreams fixed 11 analyzer
defects (enum receiver owner, array-callback element type, callback-local symbol leak, one-hop
method chain typing, static `#private` receiver, accessor override pairing, `satisfies` receiver,
namespace member receiver, type-parameter constraint receiver, qualified type/constructor
receiver, constructor body actor) and 7 store/cross-language defects (client call not a route
definition, Node stdlib import never refuted, path-alias original name, `default as` alias,
module-level alias calls, sibling schema convention, parameter-shadowed alias).

Remaining open items are listed in `plans/M11-REAL-REPOSITORY-CORRECTNESS.md` under "TypeScript
lane — review status": TS-B3-008 (barrel→external gap, P2), TS-B3-009 (TSX renders → `.vue`
default import, P2, in progress), TS-A3-O1 (chained new expression, P3), and the blocked
criterion-7 store re-measure (TS-R-003).

Regex policy: `bun run script/m14/ts-no-regex-count.ts` → 0 regex patterns for the analyzer;
fixtures `--lang typescript` → 147 pass / 0 fail; no-regex gate still holds.



## TypeScript lane — additional items (2026-12-27)

The round-3 deep review added these items; none is closed by the existing 147-fixture suite:

- **Barrel re-export to an external package (TS-B3-008, P2)** — a call through a project-local
  barrel that re-exports from an external package must be disposed `declared-external-import`,
  not left as an unmarked GAP.
- **Chained `new`/constructor receiver (TS-A3-O1, P3)** — `new Ns.W().run()` must carry the
  constructor's owner (the un-chained form is fixed).
- **Declared-type refs in callback bodies (TS-A3-O3, P3)** — attributed to the callback's local
  name; document or fix.
- **Symbol precision for language builtins** — builtin identifiers (`Number`, `String`,
  `setTimeout`, `Array.prototype.*`, `fs`/`path` module members) are not project symbols; a
  row whose target is a builtin must be disposed external, never bound to a coincidental
  project declaration.
- **Tagged templates, arrow functions, class expressions, constructors, static blocks,
  namespace declarations, object-literal methods, generators/async methods** — verify each
  actor and receiver proof; the round-3 pass closed enum/accessor/namespace/constructor/private
  cases, these are the remaining actor classes to audit.
- **Type-system surface** — `keyof`, `typeof` type queries, conditional/mapped/template-literal
  types, tuples, readonly, `infer`, variance, `asserts x is T`, `this` parameter: record which
  emit a reference/use and which are unsupported. Unsupported constructs must be declared in
  the report rather than silently dropped.
- **Decorators (class/method/getter/field/parameter) and their arguments**, index signatures,
  ambient/`declare global`/`declare module`, `export =`, `import x = require()`, `using` —
  audit for complete emission and negative fixtures.
- **Cross-language completeness** — one entry per supported language pair with TypeScript
  (50 languages): bridge mechanism, fired rows, truth check, and a declared "not applicable"
  where the pair has no evidence. Current gaps: no per-pair expectations beyond JS/Vue/Python
  route and subprocess shapes.

Open ledger IDs: TS-B3-008, TS-A3-O1, TS-A3-O3, TS-A3-O4, TS-A3-O5, TS-R-003 (BLOCKED).

## Regex Policy

- **Preferred:** Tree-sitter node/field access for every symbol and
  relationship.
- **Allowed only when the grammar cannot express the construct** — and each
  instance must be named, located, justified, and covered by a negative
  fixture.
- The foundation harness ships a **regex census regression check** that fails
  when a new regex appears without a documented justification, keeping the
  analyzer family permanently regex-disciplined.
- Regex in shared infrastructure (language detection, indexing, storage) is
  governed separately and only counted when it leaks into per-language
  extraction.

## Complexity Contract

- No `O(n²)` or `O(n·m)` scans in extraction hot paths.
- Container/name lookups use pre-built maps (the pattern established in
  M11.x `parallel-indexer.ts`).
- Each analyzer issue records: wall time, symbols/s, relationships/s, peak
  RSS, and database growth on fixture + corpus, with a declared budget.
- Measured evidence lives in `validation/m12/results/`.

## Verification Stages (per analyzer, reuse M11 harness)

1. Corpus inventory: per-language corpus target and pinned revision.
2. Parser/WASM: parser selection, WASM loading, worker isolation.
3. Source discovery: deterministic file set for the corpus subset.
4. AST extraction: symbols, ranges, containers, declarations, errors.
5. Persistence: stable identities, no phantom/duplicate rows.
6. Relationships: universal + language-specific edges, resolution, unknowns.
7. Intelligence: the language's facts feed search/graph/complexity correctly.
8. Lifecycle: cold, warm, incremental, deletion for the language.
9. Interfaces: library, Bun CLI, compiled Node CLI, MCP parity.
10. Complexity: measured envelope per the contract above.

## Evidence Rules (inherited from M11)

- Real repositories are pinned to exact revisions.
- Expected results are produced independently (source, compiler, language
  service, IDE index, or manual audit) — never copied from the analyzer under
  test.
- Every failure records the earliest failing layer and a minimized fixture.
- Fixes must be language-general and pass at least one positive and one
  negative fixture for the affected grammar/relationship.
- Project-specific exclusions or post-processing are prohibited unless part
  of a documented language-wide rule.
- Precision, recall, false-positive rate, false-negative rate, and unknown
  rate are reported separately; a passing exit code alone is insufficient.

## External Corpus

Reuses the M11 corpus inventory plus per-language targets:

- `<corpus-root>/TypeScript`, `<corpus-root>/vscode`,
  `<corpus-root>/flutter`, `<corpus-root>/SampleApp`,
  `<corpus-root>/roslyn`, `<corpus-root>/intellij-community`
- `<corpus-root>/bb_tests/repositories` (pinned M11 clones)
- New per-language acquisitions cloned only under
  `<corpus-root>/bb_tests/repositories`, recorded in
  `validation/m12/corpus-manifest.json`.

## Exit Criteria

- All 41 per-analyzer issues closed with fixture + ground truth + probe +
  corpus + complexity + documentation evidence.
- Regex census green: zero unclassified regex; every remaining regex
  justified and fixture-covered in its analyzer doc.
- No `O(n²)` hot paths; complexity envelopes measured and recorded per
  analyzer.
- Integration issues closed: pipeline wiring (analyzer → DB → pool-worker →
  indexer), tools + analyzers working together, framework/library
  intelligence, and MCP + CLI completeness across all 41 languages.
- M12.43 final audit closed with an explicit release and advertised-language
  decision.

## TypeScript lane — round-5 perf note (2026-12-31)

Full element-plus index (2,583 files) timings observed across the round: round-3 33m 22s
(parse 680s, derive 1,233s); round-4 15m 9s (parse 251s, derive 645s); round-5 9m 35s
(parse 247s, derive 323s) on the same machine (load varies with other lanes running). One
round-5 run under heavy concurrent lane load showed resolution taking ~58m — that was CPU
contention from concurrent re-indexes (load average ~20), not a single-thread regression; a
clean re-run returned to the 9-15m band. Analyzer hot paths reviewed in round 5 (A.md): symbol
lookups indexed (`_symbolIndex`), loops per-file linear, extends depth-capped, workspace
manifest walk cached per root; no new O(n²) site in touched code.
