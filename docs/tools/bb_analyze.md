<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the generated reference for bb_analyze: contract, input schema, returns, examples, errors, limitations, performance, safety and evidence semantics.
WHO IT IS FOR — callers of bb_analyze through any MCP host, the CLI (`bb tool bb_analyze`), or a library.
EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tools/bb_analyze/descriptor.ts, src/mcp/tools/bb_analyze/handler.ts, script/tool-docs/curation/bb_analyze.ts; regenerate with `npx tsx script/verify-tool-docs.ts --only bb_analyze --write`.
-->
# `bb_analyze`

Unified evidence-backed analysis over graph relationships, dependencies, project statistics, complexity, impact, and test intelligence. Select exactly one mode. Every read mode carries a freshness block (fresh/stale/missing counts + remediation) resolved against the live working tree, and report rows carry a stale flag when their file changed after indexing. Every mode is BOUNDED and says so: `limit` is the most items returned (edges per direction for callers/callees/trace, files for dependencies, entries for the test modes, the same everywhere) and the answer reports what it returned against what exists, so a page is never read as the whole set. callers/callees/trace/impact share the graph engine's owner-cascade semantics — a relationship stored against a class member is attributed to the owner class — and every edge states which it was through `targetMatch`. WHICH symbol the name resolved to is declared as well: `rootMatch` is `exact`, `exact-any-kind` or `containment`, and `containment` means the answer is about a symbol whose name CONTAINS the one asked for, or differs only in case — `found: true` on its own does not mean the name was itself a symbol. Locations are project-relative. Per-mode parameters: target applies to callers, callees, trace, complexity, impact, and test_impact; filePath scopes dependencies, test_mapping, test_gaps, and test_quality to a project-relative path PREFIX and is REFUSED (not ignored) on every other mode; limit applies to callers, callees, trace, dependencies, test_mapping, test_gaps and test_quality and is refused elsewhere; stats is always project-wide. test_mapping/test_gaps/test_impact validate every candidate link: a stored call or instantiation is not test evidence until the test can reach the target (same package/module or an actual import), and rows that fail validation are counted per reason (`unvalidatedLinks`/`unvalidatedByReason`) and declared in `provenance.unknowns` instead of being published; `test_impact` applies the same contract to every caller edge it publishes, so a name-resolved row that does not prove a test link is never reported as test impact. For selector calls, the receiver is proven from the calling file's own declarations (hash-gated); unknown receivers fail closed.

## Contract

- Category: `analysis`
- Mutability: `read`
- Requires index: `true`
- Modes: `callers`, `callees`, `trace`, `dependencies`, `stats`, `complexity`, `impact`, `test_mapping`, `test_gaps`, `test_impact`, `test_quality`
- Planned modes (roadmap, not executable): (none)
- Defaults: `{"limit":"25 edges per direction (callers/callees/trace); 20 files (dependencies); 50 entries (test_mapping/test_gaps); 50 files (test_quality)","target":"required for callers, callees, trace, impact, test_impact; optional file path or directory prefix for complexity","filePath":"optional path prefix (or an exact file) for dependencies, test_mapping, test_gaps, test_quality","includeTests":"optional boolean, mode `dependencies` only (default false: test-file dependencies are filtered out and counted in `testFilesExcluded`)","file":"optional path, callers/callees/trace only; names which copy of an ambiguous symbol to walk","maxDepth":"5 hops (callers/callees/trace); accepted range 1-10"}`

## Input Schema

```json
{
  "type": "object",
  "properties": {
    "mode": {
      "type": "string",
      "enum": [
        "callers",
        "callees",
        "trace",
        "dependencies",
        "stats",
        "complexity",
        "impact",
        "test_mapping",
        "test_gaps",
        "test_impact",
        "test_quality"
      ],
      "description": "analysis mode"
    },
    "target": {
      "type": "string",
      "description": "A symbol name for callers/callees/trace/impact/test_impact, or a project-relative FILE PATH for complexity (an exact file, or a directory prefix at any depth INCLUDING a top-level one; anything else is refused rather than treated as a path fragment). `symbol`/`symbolName`/`query` are accepted as aliases. A target is a VALUE, never a pattern: `%`, `_` and `\\` are escaped and match themselves. Echoed back bounded at 200 characters with its full length stated — the search always uses the whole string."
    },
    "filePath": {
      "type": "string",
      "description": "Project-relative path PREFIX scoping dependencies, test_mapping, test_gaps and test_quality. Refused on every other mode. Matched on a whole segment boundary, so `src/util` does not match `src/utilities`."
    },
    "maxDepth": {
      "type": "number",
      "description": "How many hops the call-graph walk goes for callers, callees and trace. DEFAULT 5 — the same default bb_graph uses, because it is the same engine over the same index and two doors must not disagree on a default question (measured on SampleApp, `dispose` answers 195 callers at depth 3 and 238 at depth 5). Range 1-10, matching the engine; out of range is REFUSED rather than clamped so the `depthCap` on the answer always means the depth that was asked for. The answer publishes `depthCap`, `maxDepthReached` and `depthCapped`, so the depth a set was taken at is never inferred. Refused by name on every mode that does not walk. Deeper is NOT uniformly larger: the walk also has a 2,000 ms clock ceiling, so a depth-5 walk can hit the ceiling sooner and return fewer edges than depth 3 — `truncated`/`truncationReasons` say which bound fired."
    },
    "file": {
      "type": "string",
      "description": "Disambiguates WHICH copy of a name to walk, on callers, callees and trace: a project-relative or absolute path, and the name must match within that file. When a name is stored many times (measured on SampleApp: 223 copies of `dispose`, 1,384 of `build`, 7,839 of `title`) the answer is about ONE copy chosen by a gravity tie-break, and its callers are NOT the name's callers. The answer always declares this — `rootMatch.requested`/`via`/`nameMatches` plus `picked` (which copy it answered about) and `disambiguatedBy` — and `summary.crossCopy` gives the cross-copy denominator. Pass `file` to ask about another copy; this is the same argument and the same declaration shape `bb_graph` and `bb_impact` publish, so one vocabulary describes the ambiguity at every door. Refused by name on every other mode."
    },
    "includeTests": {
      "type": "boolean",
      "description": "Restores test-file dependencies in mode `dependencies`, which filters them out by default (a test file is real coupling but not blast radius). Each row publishes `testFilesExcluded` so the exclusion is visible either way, and `summary.includeTests` states which set the rows are from. Refused by name on every other mode — the test-intel modes are about test files and take `filePath` instead."
    },
    "limit": {
      "type": "number",
      "description": "Maximum items returned. It counts a DIFFERENT unit per mode, and the unit is part of the contract: callers = edges per direction, callees = edges per direction, trace = edges per direction, dependencies = files, test_mapping = entries, test_gaps = entries, test_quality = files. Defaults: 25 edges per direction (callers); 25 edges per direction (callees); 25 edges per direction (trace); 20 files (dependencies); 50 entries (test_mapping); 50 entries (test_gaps); 50 files (test_quality). Accepted range per mode: 1-5000 for callers/callees/trace, 1-2000 for dependencies and the test modes. 0 and anything above a mode's ceiling are REFUSED rather than clamped, because a returned page must mean the page that was asked for. The answer reports what it returned against what exists, so a short page is never read as the whole set. REFUSED by name on stats, complexity, impact, test_impact — those return one fixed-shape report rather than a page, and a parameter that is accepted and ignored is a defect."
    }
  },
  "required": [
    "mode"
  ]
}
```

## Returns

- Mode-specific typed analysis: graph edges, file dependency edges, project counts, complexity metrics, impact, or test evidence
- A declared bound on every answer — what was returned, what exists, and whether the set is the whole one
- Explicit unavailable states: a metric or target that cannot be computed is `available: false` / `notFoundReason`, never a substituted number

## Examples

`{"mode":"callers","target":"handleRequest","limit":25}`

`{"mode":"complexity","target":"src/api"}`

`{"mode":"test_quality","limit":50}`

`{"mode":"dependencies","filePath":"src/core","limit":20}`

`{"mode":"impact","target":"handleRequest"}`

## Errors

- Missing required mode
- Missing or blank target for a target-based mode
- Option irrelevant to the selected mode (refused, never ignored)
- `limit` on a mode it does not apply to, or `limit: 0`
- A `complexity` target that names no indexed file and no directory prefix

## Limitations

- Static relationships cannot establish runtime behavior
- Test results describe indexed static evidence, not executed coverage; a project whose tests the indexer did not recognise is reported as having none, with the reason
- Callers/callees/trace/impact modes share the graph engine's owner-cascade semantics: a relationship stored against a class member is attributed to the owner class. Every edge states which it was through `targetMatch` (`exact` or `owner-cascade`); absent means the engine could not tell, which is not the same as `exact`
- Callers/callees/trace answer from the graph engine's DEFAULT kind set, which is EVERY kind the index stores — so a `callers` set means "who has a stored edge INTO this", not only who calls it. `contains` is the parent→member edge, so a class that CONTAINS a symbol is reported as that member's caller (membership, not dependency); `uses`/`references` are lexical evidence and `imports`/`exports` are module-level. Measured on this engine's own answers: lodash `baseConvert` answered 99 `calls` rows of 230 edges, cobra `getCompletions` 36 of 65, rake `standard_rake_options` 72 of 76. Every edge carries its stored `relationshipType`, so the composition is readable per answer. Mode `impact` does NOT share that set: it walks the declared dependency kinds (`calls`, `instantiates`, `extends`, `implements` — `src/lsp/impact.ts` `IMPACT_REL_TYPES`) and states the rule it applied, so a `callers` count and an `impact` count about the same symbol answer different questions
- A name resolves to ONE stored symbol, and WHICH one is declared in `rootMatch`: `exact` (a structural symbol of that name), `exact-any-kind` (a symbol of that name the graph cannot traverse — a constant, a type alias — which still has callers), or `containment`. `containment` is the documented near-miss fallback and means the answer is about a symbol whose name CONTAINS the one asked for. Measured on this repository's src: `target: "us"` answered `found: true` rooted at `analyzeCSharpBareIdentifierUses`, and `target: "_"` answered `found: true` rooted at `build_registry` when no symbol is named `_`. `found: true` alone does not mean the name was a symbol
- A CASE difference resolves by containment, because the exact step is `name = ?` (case-sensitive) and SQLite's `LIKE` is case-insensitive for ASCII. So `target: "HUB"` and `target: "hub"` are the same answer, reached by the weaker step — which is why `rootMatch` says `containment` for the first
- `limit` has two ends and both are declared: refused below 1 (an empty page is indistinguishable from a real answer) and refused above 5,000 for the graph modes / 2,000 for the rest. It is refused rather than clamped, because a returned page must mean the page that was asked for. Measured on this repository's src, `limit: 2147483648` was accepted before this and answered with the whole corpus
- `complexity` accepts a directory prefix at ANY depth, including a top-level directory. It did not: the prefix branch required a `/` in the target, so `target: "ast"` was refused as "no indexed file matches" while 84 indexed files sat under it, and the same for every top-level directory on every project
- `complexity` publishes both file counts: `filesMatchingScope` is how many files the scope names and `filesInScope` is how many hold a symbol the metrics are over. They differ when a file in scope has no indexed symbol (83 of 84, measured), and `linesOfCode` covers the second number — so the gap is visible instead of an unexplained discrepancy
- `test_mapping.summary.productionSymbols` and `test_gaps.summary.productionSymbols` are the SAME number, and each report also states `excludedAsNoise`, so `productionSymbols + excludedAsNoise` is the store's population under the mode's own filter. `test_gaps.summary.total` is a count of GAPS, not of production symbols — it is the population minus `directlyTested`, and the identity closes in public
- A `not-found` answer is bounded: the target is echoed at most 200 characters with its full length stated. A 4,000-character target produced a 9,409-byte answer (~2.6k tokens for two words of information) before this. The bound is on the ECHO only — the search always uses the whole string
- A name resolves among several stored symbols. `rootCandidates` says how many — 1 means the name was unique, more means the answer is about one of several
- mode `impact` refuses a target the graph cannot root at, with `notFoundReason: "not-traversable"` and the symbol type. Measured on a fixture: a type alias and a namespace refuse; a constant and an enum DO root (`found: true`, `rootMatch: "exact-any-kind"`), so the kind alone does not predict the outcome — the field does. Such a symbol IS in the index; `callers`/`callees` resolve the same name because they match any type
- A depth-capped walk is TRUNCATION and says so: `summary.truncated` is true with `truncationReason` naming the depth cap, beside `maxDepth` and `maxDepthReached`
- `test_impact` refuses `limit`, so its declared bound is the same 2,000 ms walk ceiling the command accepts no page size for: `summary` carries `returned`, `total`, `truncated`, `truncationReason`, `timeBudgetMs`, `timeBudgetExhausted` and `depthCap`. An answer with `truncated: true` names the bound that fired
- `test_quality`'s `limit` bounds the files ANALYSED and the files RETURNED: `summary` carries `returned`, `totalFiles` and `truncated`, so `limit: 1` answers one row and says it is one of three, not three rows with no page statement
- `complexity`'s `breakdown` is a page of at most the 20 highest-complexity symbols; `breakdownReturned` and `breakdownTruncated` state what was cut, beside `symbolCount` (the population)
- A record's `stale` flag means its file changed after indexing OR is gone from disk: `missing` is not `fresh`, and the modes that carry row flags (callers/callees/trace/dependencies/complexity/impact/test_mapping/test_gaps/test_quality) all mark it
- `dependencies` and the three test modes accept an EXACT project-relative file as `filePath`, not only a directory prefix; matching is on a whole segment boundary, so `src/util` does not match `src/utilities`
- These three modes' walks run under a wall-clock ceiling THIS TOOL declares — 2,000 ms, published on the answer as `summary.timeBudgetMs` with `summary.timeBudgetExhausted` saying whether it fired (`walk-time-budget-exhausted` among the reasons). It is not an inherited engine default: the graph engine applies no clock bound unless a caller asks for one, so the ceiling is visible here rather than implicit. It is kept because `mode=trace` on a hub is the walk that motivated a clock bound at all. A node is not a unit of work: the per-node caller query is priced by the reproducible ORDER BY, which SQLite applies before the LIMIT, so `edgeLimit` cannot bound it. Measured on this repository's own src: 2,436 matching rows for one symbol cost 85.8 ms of the 87.8 ms, and the walk was unbounded until this budget existed
- `dependencies` resolves an internal specifier against the importing file's own directory and LABELS each edge `resolved` / `suffix-match` / `unresolved`. It is not a guess from a basename: on this repository's own src only 74 of 906 `imports` relationships carry both endpoints and `brain_import.resolved_symbol_id` is empty, so specifier resolution is the primary path, not a fallback
- A file's `dependents` and `dependencies` lists are capped per row; `dependentsTotal` / `dependenciesTotal` are the real sizes and the Truncated flags say the list was cut
- Neither list carries `fileId` — a file id is `<40-hex project id>:<relative path>`, so it repeated the path printed beside it (56,540 of 121,340 bytes on a default page of this repository's src). The path is the locator, `resolution` says how it was reached, and the row above carries the id for the file the row is about
- `metrics.couplingEdges` counts only the relationship types listed in `couplingRelationshipTypes`; `exports` and `contains` are index bookkeeping. `stats.relationships` is every row and is a different number
- `metrics.maintainability` is unavailable when the formula's domain does not cover the scope (it is negative above roughly 3·10⁴ non-blank lines) rather than clamped to 0
- Locations are project-relative. `nodes[].filePath` (absolute) is not emitted, so the same question returns the same bytes on any machine
- A mapping entry carries at most 20 links (`linksTruncated` says when more exist); the ranking and every summary count use the complete set
- `provenance` on a `dependencies` page is on the REPORT, not repeated per row

## Performance

Every collection mode is a page and says so. `limit` bounds the answer — 25 edges per direction for callers/callees/trace (default), 20 files for dependencies, 50 entries for test_mapping/test_gaps, 50 files for test_quality. Measured warm (five runs, p50/p95, in validation/tools/bb_analyze/LATENCY.json): on a 5-file fixture every default mode answers in under 60 ms; on a 97-file synthetic index under 404 ms. On this workspace's reference index (6,452 files, 310,423 symbols, 820,040 relationships) stats answers in 5.2/7.4 s, complexity 2.8/2.9 s, test_quality 0.16/0.31 s, and the graph modes are bounded by a declared 2,000 ms walk ceiling that a single SQL statement can exceed — callers answered 11.0/12.4 s and callees 29.3/64.0 s on that index under fleet load. Default payloads on the reference index: stats 6.2 KB, complexity 5.4 KB, callers (hub) 33.6 KB, dependencies 203.8 KB, test_mapping 66.1 KB, test_quality 73.1 KB. A caller who wants less passes `limit` where the mode accepts it. The graph walk is additionally bounded by depth, per-node site limit, fan-out budget, and the wall-clock budget; whichever fires is named in `truncationReason`.

## Safety

Read-only. Analysis never creates tests or edits source.

## Evidence Semantics

Findings derive from brain_* symbols, files, relationships, complexity, and test-file classifications. `provenance.evidenceClass` classifies what kind of claim the answer is; `unknowns` names every absence the answer rests on.

## Relationship to other tools

For the plain per-symbol call graph use `bb_graph` (same engine, evidence tiers). For bounded impact-with-files use mode `impact` (numbers identical to `bb_impact`).

## Deep guides

- [Analysis modes and output shapes](../BB_ANALYZE.md)
- [Test intelligence (mode: tests)](../BB_TEST_INTEL.md)
- [Test quality (mode: test_quality)](../BB_TEST_QUALITY.md)
- [Recorded analysis runs](../BB_ANALYSIS_HISTORY.md)

## Staleness

Freshness modes (registered as `freshnessModes`): `callers`, `callees`, `trace`, `dependencies`, `stats`, `complexity`, `impact`, `test_mapping`, `test_gaps`, `test_impact`, `test_quality`. Staleness surfaces as: `freshness` block (`{ fresh, stale, missing, staleRatio, mode, remediation }`); graph nodes and report rows carry `stale` flags (project-wide modes sample or resolve visible rows only — the block names its coverage mode). When something is stale/missing, the remediation names the registered reindex interfaces: project scope → `reads auto-refresh stale files within budget when enabled — disable with BB_NO_AUTO_REFRESH=1 or refresh=false; manual repair: run: bb index --changed (or the bb_index tool with the project path — incremental, changed files only)`; file scope → `reads auto-refresh this file within budget when enabled — disable with BB_NO_AUTO_REFRESH=1 or refresh=false; manual repair: run: bb index --file "<file>" (or the bb_index tool with that file path)`. Nothing is stale → silence (no remediation text). Detection uses a mtime+size fast path with a content-hash fallback: an edit that leaves both size and mtime unchanged is reported fresh without hashing (same trade-off as git's index stat-cache; accepted, documented in `src/brain/freshness.ts`).

This page is generated from the executable registry and curated documentation. Run `npm run docs:generate` to update it, or `npx tsx script/verify-tool-docs.ts --only <tool> --write` for a single page.
