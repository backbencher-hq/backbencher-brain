// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the curated reference text for bb_analyze (returns, errors, limitations, performance, safety, evidence).
// WHICH TOOL IT SERVES — bb_analyze (rendered into docs/tools/bb_analyze.md and docs/data/public-tools.json).
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_analyze.md, docs/data/public-tools.json, website/src/data/tools.generated.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_analyze/descriptor.ts, src/mcp/tools/bb_analyze/handler.ts, and script/verify-tool-docs.ts (generator).
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, freshness flags,
//   read/write boundary, and the no-regex policy (validation/tools/regex-allowlist.json).
// ─────────────────────────────────────────────────────────────────────────────

import type { CuratedToolDocumentation } from "../types"

export const curation: CuratedToolDocumentation = {
    returns: [
      "Mode-specific typed analysis: file dependency edges, project counts, complexity metrics, or test evidence",
      "A declared bound on every answer — what was returned, what exists, and whether the set is the whole one",
      "Explicit unavailable states: a metric or target that cannot be computed is `available: false` / `notFoundReason`, never a substituted number",
    ],
    errors: [
      "Missing required mode",
      "Missing or blank target for a target-based mode",
      "Option irrelevant to the selected mode (refused, never ignored)",
      "`limit` on a mode it does not apply to, or `limit: 0`",
      "A `complexity` target that names no indexed file and no directory prefix",
    ],
    limitations: [
      "Static relationships cannot establish runtime behavior",
      "Test results describe indexed static evidence, not executed coverage; a project whose tests the indexer did not recognise is reported as having none, with the reason",
      "ANLZ-016 RETIRED this tool's four duplicate modes, so the graph semantics that used to be documented here now live with the doors that own those questions. `callers`/`callees`/`trace` were duplicates of `bb_graph` (same engine, same index, and a fuller page: measured on bettercap both doors declared 425 callers for `Run` while bb_graph returned 143 rows and this tool returned 25) and `impact` duplicated `bb_impact` (same canonical computeImpact walk: measured on `WiFi` both declared direct 8 / total 40 / the same root / the same 8 affected files, but bb_impact publishes all 40 symbol rows with per-edge evidence where this tool returned only a file rollup). Their owner-cascade semantics, their ambiguity declaration (`rootMatch`) and their depth/`file` parameters all remain available at those two doors",
      "ANLZ-016: the graph kind-set semantics (`contains` is membership not dependency, `uses`/`references` are lexical, the stored `relationshipType` composition) moved to `bb_graph` with the modes that reported it, and that tool states the same measured composition per answer. `bb_impact` states the rule it applies (`IMPACT_REL_TYPES`) the same way. Nothing about those rules is restated here, because a second transcription is exactly ANLZ-001's defect shape.",
      "ANLZ-016: the ambiguity declaration (`rootMatch`: `exact` / `exact-any-kind` / `containment`, with `picked` and the cross-copy denominator) belongs to the doors that still answer graph questions — `bb_graph` and `bb_impact`. This tool kept no mode that resolves a name through the graph, so it publishes no `rootMatch` and must not be read as having one.",
      "A CASE difference resolves by containment, because the exact step is `name = ?` (case-sensitive) and SQLite's `LIKE` is case-insensitive for ASCII. So `target: \"HUB\"` and `target: \"hub\"` are the same answer, reached by the weaker step — which is why `rootMatch` says `containment` for the first",
      "`limit` has two ends and both are declared: refused below 1 (an empty page is indistinguishable from a real answer) and refused above 5,000 for the graph modes / 2,000 for the rest. It is refused rather than clamped, because a returned page must mean the page that was asked for. Measured on this repository's src, `limit: 2147483648` was accepted before this and answered with the whole corpus",
      "`complexity` accepts a directory prefix at ANY depth, including a top-level directory. It did not: the prefix branch required a `/` in the target, so `target: \"ast\"` was refused as \"no indexed file matches\" while 84 indexed files sat under it, and the same for every top-level directory on every project",
      "`complexity` publishes both file counts: `filesMatchingScope` is how many files the scope names and `filesInScope` is how many hold a symbol the metrics are over. They differ when a file in scope has no indexed symbol (83 of 84, measured), and `linesOfCode` covers the second number — so the gap is visible instead of an unexplained discrepancy",
      "`test_mapping.summary.productionSymbols` and `test_gaps.summary.productionSymbols` are the SAME number, and each report also states `excludedAsNoise`, so `productionSymbols + excludedAsNoise` is the store's population under the mode's own filter. `test_gaps.summary.total` is a count of GAPS, not of production symbols — it is the population minus `directlyTested`, and the identity closes in public",
      "A `not-found` answer is bounded: the target is echoed at most 200 characters with its full length stated. A 4,000-character target produced a 9,409-byte answer (~2.6k tokens for two words of information) before this. The bound is on the ECHO only — the search always uses the whole string",
      "A name resolves among several stored symbols. `rootCandidates` says how many — 1 means the name was unique, more means the answer is about one of several",
      "ANLZ-016: `impact` is retired (`bb_impact` keeps it, including its `notFoundReason: \"not-traversable\"` contract and the measured finding that a constant and an enum DO root while a type alias and a namespace refuse). The only surviving mode that resolves a SYMBOL name is `test_impact`, and its not-found answer is declared the same way: `found: false` plus an explanation, never an exception.",
      "A depth-capped walk is TRUNCATION and says so: `summary.truncated` is true with `truncationReason` naming the depth cap, beside `maxDepth` and `maxDepthReached`",
      "`test_impact` refuses `limit`, so its declared bound is the same 2,000 ms walk ceiling the command accepts no page size for: `summary` carries `returned`, `total`, `truncated`, `truncationReason`, `timeBudgetMs`, `timeBudgetExhausted` and `depthCap`. An answer with `truncated: true` names the bound that fired",
      "`test_quality`'s `limit` bounds the files ANALYSED and the files RETURNED: `summary` carries `returned`, `totalFiles` and `truncated`, so `limit: 1` answers one row and says it is one of three, not three rows with no page statement",
      "`complexity`'s `breakdown` is a page of at most the 20 highest-complexity symbols; `breakdownReturned` and `breakdownTruncated` state what was cut, beside `symbolCount` (the population)",
      "A record's `stale` flag means its file changed after indexing OR is gone from disk: `missing` is not `fresh`, and the modes that carry row flags (dependencies/complexity/test_mapping/test_gaps/test_quality) all mark it",
      "`dependencies` and the three test modes accept an EXACT project-relative file as `filePath`, not only a directory prefix; matching is on a whole segment boundary, so `src/util` does not match `src/utilities`",
      "ANLZ-016: the graph modes' 2,000 ms walk ceiling moved to `bb_graph` with the modes it bounded. The one surviving walk — `test_impact` — keeps its own declared ceiling, published as `summary.timeBudgetMs` with `summary.timeBudgetExhausted` saying whether it fired (`walk-time-budget-exhausted` among the reasons). It is declared rather than inherited: the engine applies no clock bound unless a caller asks for one, so the bound is visible here instead of implicit, and an answer that hit it says so.",
      "`dependencies` resolves an internal specifier against the importing file's own directory and LABELS each edge `resolved` / `suffix-match` / `unresolved`. It is not a guess from a basename: on this repository's own src only 74 of 906 `imports` relationships carry both endpoints and `brain_import.resolved_symbol_id` is empty, so specifier resolution is the primary path, not a fallback",
      "A file's `dependents` and `dependencies` lists are capped per row; `dependentsTotal` / `dependenciesTotal` are the real sizes and the Truncated flags say the list was cut",
      "Neither list carries `fileId` — a file id is `<40-hex project id>:<relative path>`, so it repeated the path printed beside it (56,540 of 121,340 bytes on a default page of this repository's src). The path is the locator, `resolution` says how it was reached, and the row above carries the id for the file the row is about",
      "`metrics.couplingEdges` counts only the relationship types listed in `couplingRelationshipTypes`; `exports` and `contains` are index bookkeeping. `stats.relationships` is every row and is a different number",
      "`metrics.maintainability` is unavailable when the formula's domain does not cover the scope (it is negative above roughly 3·10⁴ non-blank lines) rather than clamped to 0",
      "Locations are project-relative. `nodes[].filePath` (absolute) is not emitted, so the same question returns the same bytes on any machine",
      "A mapping entry carries at most 20 links (`linksTruncated` says when more exist); the ranking and every summary count use the complete set",
      "`provenance` on a `dependencies` page is on the REPORT, not repeated per row",
    ],
    performance: "Every collection mode is a page and says so. `limit` bounds the answer — 20 files for dependencies, 50 entries for test_mapping/test_gaps, 50 files for test_quality; `stats`, `complexity` and `test_impact` take no page and REFUSE `limit` by name rather than ignoring it. ANLZ-016 removed the graph modes from this tool, and with them the only latency figures quoted here that were dominated by the graph walk — `bb_graph` and `bb_impact` carry their own declared budgets (`edgeLimit`, `nodeBudget`, `depthCap` and a wall-clock ceiling published on the answer), so a caller who needs a latency figure for a graph question reads it from the door that answers it. The four surviving collection modes are bounded by `limit` on the row side and by their engines' own declared sampling on the file side, and each answer reports what it returned against what exists because a short page is never the whole set. NO LATENCY FIGURE IS PUBLISHED FOR THIS TOOL IN THIS ROW: the last honest measurement predates the cut and quoted retired modes, so the numbers would describe an answer the tool no longer serves. Measure before quoting.",
    safety: "Read-only. Analysis never creates tests or edits source.",
    evidence: "Findings derive from brain_* symbols, files, relationships, complexity, and test-file classifications. `provenance.evidenceClass` classifies what kind of claim the answer is; `unknowns` names every absence the answer rests on.",
}

/** Cross-reference rendered into the `Relationship to other tools` section. */
export const relation: string = "`bb_analyze` owns the questions no sibling tool answers: file dependency edges (`dependencies`), project inventory (`stats`), per-file complexity (`complexity`) and test linkage (`test_mapping`/`test_gaps`/`test_impact`/`test_quality`). ANLZ-016 retired its four duplicate modes, so the per-symbol call graph is `bb_graph` (same engine, evidence tiers, plus the `maxDepth` and `file` parameters that used to live here) and bounded blast radius is `bb_impact` (the same canonical computeImpact walk, with all symbol rows instead of a file rollup)."
