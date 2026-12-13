<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the generated reference for bb_analyze: contract, input schema, returns, examples, errors, limitations, performance, safety and evidence semantics.
WHO IT IS FOR — callers of bb_analyze through any MCP host, the CLI (`bb tool bb_analyze`), or a library.
EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tools/bb_analyze/descriptor.ts, src/mcp/tools/bb_analyze/handler.ts, script/tool-docs/curation/bb_analyze.ts; regenerate with `npx tsx script/verify-tool-docs.ts --only bb_analyze --write`.
-->
# `bb_analyze`

Typed analysis over four questions no sibling tool answers: file dependency edges (`dependencies`), project inventory (`stats`), per-file cyclomatic complexity and coupling (`complexity`), and TEST LINKAGE (`test_mapping`, `test_gaps`, `test_impact`, `test_quality`) — the only door to a PROJECT-WIDE test census, though one-symbol adjacency is also answerable via `bb_graph`'s `isTestCode` field. Select exactly one mode. ANLZ-016 RETIRED this tool's four duplicate modes: `callers`/`callees`/`trace` now belong to `bb_graph` (same engine, same index, and a fuller page — measured on bettercap both doors declared 425 callers for `Run` while bb_graph returned 143 rows and this tool returned 25) and `impact` belongs to `bb_impact` (same canonical computeImpact walk: measured on `WiFi`, direct 8/8, total 40/40, identical root and the same 8 affected files, but bb_impact publishes all 40 symbol rows with per-edge evidence where this tool returned only a file rollup). The cut follows the owner's rule — a mode that copies another tool's question is removed, a unique one stays. Every read mode carries a freshness block (fresh/stale/missing counts + remediation) resolved against the live working tree, and report rows carry a stale flag when their file changed after indexing. Every mode is BOUNDED and says so: `limit` is the most items returned — files for `dependencies`, entries for `test_mapping`/`test_gaps`, files for `test_quality` — and the answer reports what it returned against what exists, so a page is never read as the whole set. Per-mode parameters: `target` applies to `complexity` (a project-relative FILE PATH or directory prefix, never a symbol name) and `test_impact` (a symbol name); `filePath` scopes `dependencies`, `test_mapping`, `test_gaps` and `test_quality` to a project-relative path PREFIX and is REFUSED (not ignored) on every other mode; `limit` applies to `dependencies`, `test_mapping`, `test_gaps` and `test_quality` and is refused elsewhere; `stats` is always project-wide. A parameter accepted and silently ignored is a defect, and so is one advertised and refused. test_mapping/test_gaps/test_impact validate every candidate link: a stored call or instantiation is not test evidence until the test can reach the target (same package/module or an actual import), and rows that fail validation are counted per reason (`unvalidatedLinks`/`unvalidatedByReason`) and declared in `provenance.unknowns` instead of being published; `test_impact` applies the same contract to every caller edge it publishes, so a name-resolved row that does not prove a test link is never reported as test impact. For selector calls, the receiver is proven from the calling file's own declarations (hash-gated); unknown receivers fail closed. For the per-symbol call graph use `bb_graph`; for bounded blast radius use `bb_impact`.

## Contract

- Category: `analysis`
- Mutability: `read`
- Requires index: `true`
- Modes: `dependencies`, `stats`, `complexity`, `test_mapping`, `test_gaps`, `test_impact`, `test_quality`
- Planned modes (roadmap, not executable): (none)
- Defaults: `{"limit":"20 files (dependencies); 50 entries (test_mapping); 50 entries (test_gaps); 50 files (test_quality)","target":"required for test_impact; optional file path or directory prefix for complexity","filePath":"optional path prefix (or an exact file) for dependencies, test_mapping, test_gaps, test_quality","includeTests":"optional boolean, mode `dependencies` only (default false: test-file dependencies are filtered out and counted in `testFilesExcluded`)"}`

## Input Schema

```json
{
  "type": "object",
  "properties": {
    "mode": {
      "type": "string",
      "enum": [
        "dependencies",
        "stats",
        "complexity",
        "test_mapping",
        "test_gaps",
        "test_impact",
        "test_quality"
      ],
      "description": "The analysis mode — exactly one. Each surviving mode answers a question no sibling tool answers: dependencies (file-level import edges), stats (project inventory), complexity (per-file cyclomatic metrics and coupling), test_mapping / test_gaps / test_impact / test_quality (the only PROJECT-WIDE test-census door in this tool set; `bb_graph` also publishes `isTestCode` per caller row). ANLZ-016 RETIRED FOUR MODES — `callers` (use bb_graph with {\"symbol\":\"<name>\",\"direction\":\"callers\"}); `callees` (use bb_graph with {\"symbol\":\"<name>\",\"direction\":\"callees\"}); `trace` (use bb_graph with {\"symbol\":\"<name>\",\"direction\":\"both\"}); `impact` (use bb_impact with {\"symbol\":\"<name>\"}). Each duplicated a sibling tool and answered it less completely. The surviving modes are exactly the questions no other tool answers, and the test-intel modes are the PRIMARY door to test linkage, and `test_gaps`/`test_quality` are the ONLY door to a PROJECT-WIDE test census — but adjacency is not exclusive: `bb_graph` publishes `isTestCode` on every caller row, so a one-symbol adjacency question can be answered there too (UNIQ-002: the previous wording claimed these were the ONLY door to test linkage, which is measurably false)."
    },
    "target": {
      "type": "string",
      "description": "A symbol name for test_impact, or a project-relative FILE PATH for complexity (an exact file, or a directory prefix at any depth INCLUDING a top-level one; anything else is refused rather than treated as a path fragment). `symbol`/`symbolName`/`query` are accepted as aliases. A target is a VALUE, never a pattern: `%`, `_` and `\\` are escaped and match themselves. Echoed back bounded at 200 characters with its full length stated — the search always uses the whole string."
    },
    "filePath": {
      "type": "string",
      "description": "Project-relative path PREFIX scoping dependencies, test_mapping, test_gaps and test_quality. Refused on every other mode. Matched on a whole segment boundary, so `src/util` does not match `src/utilities`."
    },
    "includeTests": {
      "type": "boolean",
      "description": "Restores test-file dependencies in mode `dependencies`, which filters them out by default (a test file is real coupling but not blast radius). Each row publishes `testFilesExcluded` so the exclusion is visible either way, and `summary.includeTests` states which set the rows are from. Refused by name on every other mode — the test-intel modes are about test files and take `filePath` instead."
    },
    "limit": {
      "type": "number",
      "description": "Maximum items returned. It counts a DIFFERENT unit per mode, and the unit is part of the contract: dependencies = files, test_mapping = entries, test_gaps = entries, test_quality = files. Defaults: 20 files (dependencies); 50 entries (test_mapping); 50 entries (test_gaps); 50 files (test_quality). Accepted range per mode: 1-2000 for dependencies, 1-2000 for test_mapping, 1-2000 for test_gaps, 1-2000 for test_quality. 0 and anything above a mode's ceiling are REFUSED rather than clamped, because a returned page must mean the page that was asked for. The answer reports what it returned against what exists, so a short page is never read as the whole set. REFUSED by name on stats, complexity, test_impact — those return one fixed-shape report rather than a page, and a parameter that is accepted and ignored is a defect."
    }
  },
  "required": [
    "mode"
  ]
}
```

## Returns

- Mode-specific typed analysis: file dependency edges, project counts, complexity metrics, or test evidence
- A declared bound on every answer — what was returned, what exists, and whether the set is the whole one
- Explicit unavailable states: a metric or target that cannot be computed is `available: false` / `notFoundReason`, never a substituted number

## Examples

`{"mode":"complexity","target":"src/api"}`

`{"mode":"test_quality","limit":50}`

`{"mode":"dependencies","filePath":"src/core","limit":20}`

`{"mode":"test_impact","target":"handleRequest"}`

## Errors

- Missing required mode
- Missing or blank target for a target-based mode
- Option irrelevant to the selected mode (refused, never ignored)
- `limit` on a mode it does not apply to, or `limit: 0`
- A `complexity` target that names no indexed file and no directory prefix

## Limitations

- Static relationships cannot establish runtime behavior
- Test results describe indexed static evidence, not executed coverage; a project whose tests the indexer did not recognise is reported as having none, with the reason
- ANLZ-016 RETIRED this tool's four duplicate modes, so the graph semantics that used to be documented here now live with the doors that own those questions. `callers`/`callees`/`trace` were duplicates of `bb_graph` (same engine, same index, and a fuller page: measured on bettercap both doors declared 425 callers for `Run` while bb_graph returned 143 rows and this tool returned 25) and `impact` duplicated `bb_impact` (same canonical computeImpact walk: measured on `WiFi` both declared direct 8 / total 40 / the same root / the same 8 affected files, but bb_impact publishes all 40 symbol rows with per-edge evidence where this tool returned only a file rollup). Their owner-cascade semantics, their ambiguity declaration (`rootMatch`) and their depth/`file` parameters all remain available at those two doors
- ANLZ-016: the graph kind-set semantics (`contains` is membership not dependency, `uses`/`references` are lexical, the stored `relationshipType` composition) moved to `bb_graph` with the modes that reported it, and that tool states the same measured composition per answer. `bb_impact` states the rule it applies (`IMPACT_REL_TYPES`) the same way. Nothing about those rules is restated here, because a second transcription is exactly ANLZ-001's defect shape.
- ANLZ-016: the ambiguity declaration (`rootMatch`: `exact` / `exact-any-kind` / `containment`, with `picked` and the cross-copy denominator) belongs to the doors that still answer graph questions — `bb_graph` and `bb_impact`. This tool kept no mode that resolves a name through the graph, so it publishes no `rootMatch` and must not be read as having one.
- A CASE difference resolves by containment, because the exact step is `name = ?` (case-sensitive) and SQLite's `LIKE` is case-insensitive for ASCII. So `target: "HUB"` and `target: "hub"` are the same answer, reached by the weaker step — which is why `rootMatch` says `containment` for the first
- `limit` has two ends and both are declared: refused below 1 (an empty page is indistinguishable from a real answer) and refused above 5,000 for the graph modes / 2,000 for the rest. It is refused rather than clamped, because a returned page must mean the page that was asked for. Measured on this repository's src, `limit: 2147483648` was accepted before this and answered with the whole corpus
- `complexity` accepts a directory prefix at ANY depth, including a top-level directory. It did not: the prefix branch required a `/` in the target, so `target: "ast"` was refused as "no indexed file matches" while 84 indexed files sat under it, and the same for every top-level directory on every project
- `complexity` publishes both file counts: `filesMatchingScope` is how many files the scope names and `filesInScope` is how many hold a symbol the metrics are over. They differ when a file in scope has no indexed symbol (83 of 84, measured), and `linesOfCode` covers the second number — so the gap is visible instead of an unexplained discrepancy
- `test_mapping.summary.productionSymbols` and `test_gaps.summary.productionSymbols` are the SAME number, and each report also states `excludedAsNoise`, so `productionSymbols + excludedAsNoise` is the store's population under the mode's own filter. `test_gaps.summary.total` is a count of GAPS, not of production symbols — it is the population minus `directlyTested`, and the identity closes in public
- A `not-found` answer is bounded: the target is echoed at most 200 characters with its full length stated. A 4,000-character target produced a 9,409-byte answer (~2.6k tokens for two words of information) before this. The bound is on the ECHO only — the search always uses the whole string
- A name resolves among several stored symbols. `rootCandidates` says how many — 1 means the name was unique, more means the answer is about one of several
- ANLZ-016: `impact` is retired (`bb_impact` keeps it, including its `notFoundReason: "not-traversable"` contract and the measured finding that a constant and an enum DO root while a type alias and a namespace refuse). The only surviving mode that resolves a SYMBOL name is `test_impact`, and its not-found answer is declared the same way: `found: false` plus an explanation, never an exception.
- A depth-capped walk is TRUNCATION and says so: `summary.truncated` is true with `truncationReason` naming the depth cap, beside `maxDepth` and `maxDepthReached`
- `test_impact` refuses `limit`, so its declared bound is the same 2,000 ms walk ceiling the command accepts no page size for: `summary` carries `returned`, `total`, `truncated`, `truncationReason`, `timeBudgetMs`, `timeBudgetExhausted` and `depthCap`. An answer with `truncated: true` names the bound that fired
- `test_quality`'s `limit` bounds the files ANALYSED and the files RETURNED: `summary` carries `returned`, `totalFiles` and `truncated`, so `limit: 1` answers one row and says it is one of three, not three rows with no page statement
- `complexity`'s `breakdown` is a page of at most the 20 highest-complexity symbols; `breakdownReturned` and `breakdownTruncated` state what was cut, beside `symbolCount` (the population)
- A record's `stale` flag means its file changed after indexing OR is gone from disk: `missing` is not `fresh`, and the modes that carry row flags (dependencies/complexity/test_mapping/test_gaps/test_quality) all mark it
- `dependencies` and the three test modes accept an EXACT project-relative file as `filePath`, not only a directory prefix; matching is on a whole segment boundary, so `src/util` does not match `src/utilities`
- ANLZ-016: the graph modes' 2,000 ms walk ceiling moved to `bb_graph` with the modes it bounded. The one surviving walk — `test_impact` — keeps its own declared ceiling, published as `summary.timeBudgetMs` with `summary.timeBudgetExhausted` saying whether it fired (`walk-time-budget-exhausted` among the reasons). It is declared rather than inherited: the engine applies no clock bound unless a caller asks for one, so the bound is visible here instead of implicit, and an answer that hit it says so.
- `dependencies` resolves an internal specifier against the importing file's own directory and LABELS each edge `resolved` / `suffix-match` / `unresolved`. It is not a guess from a basename: on this repository's own src only 74 of 906 `imports` relationships carry both endpoints and `brain_import.resolved_symbol_id` is empty, so specifier resolution is the primary path, not a fallback
- A file's `dependents` and `dependencies` lists are capped per row; `dependentsTotal` / `dependenciesTotal` are the real sizes and the Truncated flags say the list was cut
- Neither list carries `fileId` — a file id is `<40-hex project id>:<relative path>`, so it repeated the path printed beside it (56,540 of 121,340 bytes on a default page of this repository's src). The path is the locator, `resolution` says how it was reached, and the row above carries the id for the file the row is about
- `metrics.couplingEdges` counts only the relationship types listed in `couplingRelationshipTypes`; `exports` and `contains` are index bookkeeping. `stats.relationships` is every row and is a different number
- `metrics.maintainability` is unavailable when the formula's domain does not cover the scope (it is negative above roughly 3·10⁴ non-blank lines) rather than clamped to 0
- Locations are project-relative. `nodes[].filePath` (absolute) is not emitted, so the same question returns the same bytes on any machine
- A mapping entry carries at most 20 links (`linksTruncated` says when more exist); the ranking and every summary count use the complete set
- `provenance` on a `dependencies` page is on the REPORT, not repeated per row

## Performance

Every collection mode is a page and says so. `limit` bounds the answer — 20 files for dependencies, 50 entries for test_mapping/test_gaps, 50 files for test_quality; `stats`, `complexity` and `test_impact` take no page and REFUSE `limit` by name rather than ignoring it. ANLZ-016 removed the graph modes from this tool, and with them the only latency figures quoted here that were dominated by the graph walk — `bb_graph` and `bb_impact` carry their own declared budgets (`edgeLimit`, `nodeBudget`, `depthCap` and a wall-clock ceiling published on the answer), so a caller who needs a latency figure for a graph question reads it from the door that answers it. The four surviving collection modes are bounded by `limit` on the row side and by their engines' own declared sampling on the file side, and each answer reports what it returned against what exists because a short page is never the whole set. NO LATENCY FIGURE IS PUBLISHED FOR THIS TOOL IN THIS ROW: the last honest measurement predates the cut and quoted retired modes, so the numbers would describe an answer the tool no longer serves. Measure before quoting.

## Safety

Read-only. Analysis never creates tests or edits source.

## Evidence Semantics

Findings derive from brain_* symbols, files, relationships, complexity, and test-file classifications. `provenance.evidenceClass` classifies what kind of claim the answer is; `unknowns` names every absence the answer rests on.

## Relationship to other tools

`bb_analyze` owns the questions no sibling tool answers: file dependency edges (`dependencies`), project inventory (`stats`), per-file complexity (`complexity`) and test linkage (`test_mapping`/`test_gaps`/`test_impact`/`test_quality`). ANLZ-016 retired its four duplicate modes, so the per-symbol call graph is `bb_graph` (same engine, evidence tiers, plus the `maxDepth` and `file` parameters that used to live here) and bounded blast radius is `bb_impact` (the same canonical computeImpact walk, with all symbol rows instead of a file rollup).

## Deep guides

- [Analysis modes and output shapes](../BB_ANALYZE.md)
- [Test intelligence (mode: tests)](../BB_TEST_INTEL.md)
- [Test quality (mode: test_quality)](../BB_TEST_QUALITY.md)
- [Recorded analysis runs](../BB_ANALYSIS_HISTORY.md)

## Staleness

Freshness modes (registered as `freshnessModes`): `dependencies`, `stats`, `complexity`, `test_mapping`, `test_gaps`, `test_impact`, `test_quality`. Staleness surfaces as: `freshness` block (`{ fresh, stale, missing, staleRatio, mode, remediation }`); graph nodes and report rows carry `stale` flags (project-wide modes sample or resolve visible rows only — the block names its coverage mode). When something is stale/missing, the remediation names the registered reindex interfaces: project scope → `reads auto-refresh stale files within budget when enabled — disable with BB_NO_AUTO_REFRESH=1 or refresh=false; manual repair: run: bb index --changed (or the bb_index tool with the project path — incremental, changed files only)`; file scope → `reads auto-refresh this file within budget when enabled — disable with BB_NO_AUTO_REFRESH=1 or refresh=false; manual repair: run: bb index --file "<file>" (or the bb_index tool with that file path)`. Nothing is stale → silence (no remediation text). Detection uses a mtime+size fast path with a content-hash fallback: an edit that leaves both size and mtime unchanged is reported fresh without hashing (same trade-off as git's index stat-cache; accepted, documented in `src/brain/freshness.ts`).

This page is generated from the executable registry and curated documentation. Regenerate THIS page with `npx tsx script/verify-tool-docs.ts --only bb_analyze --write` — one page, which cannot touch another tool's page. A whole-tree regeneration is deliberate and explicit (`--write --all`); a bare `--write` refuses and names every artifact it would rewrite (SYS-015).
