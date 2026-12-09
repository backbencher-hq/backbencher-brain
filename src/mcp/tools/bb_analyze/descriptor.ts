// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the executable descriptor for bb_analyze: name, description, input schema, modes, defaults and examples.
// WHICH TOOL IT SERVES — bb_analyze (this file is the contract authority for the tool's schema and documentation).
// WHERE ITS EVIDENCE LIVES — docs/data/public-tools.json, docs/tools/bb_analyze.md, validation/tools/bb_analyze/**.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_analyze/handler.ts, script/tool-docs/curation/bb_analyze.ts, and docs/tools/bb_analyze.md (generated).
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, freshness flags,
//   read/write boundary, and the no-regex policy (validation/tools/regex-allowlist.json).
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolDescriptor } from "../types"
import { ANALYZE_MODES, LIMIT_RULES, limitDefaultsLine, ANALYZE_DEFAULT_MAX_DEPTH, ANALYZE_MIN_DEPTH, ANALYZE_MAX_DEPTH } from "./contract"


/**
 * Attach the mode's own default `limit` to an example when — and only when — the
 * mode takes one, and THROW if an example contradicts the table.
 *
 * The first version of this helper silently DROPPED a `limit` on a mode that
 * takes none, which made the published example correct but hid the author error:
 * a planted pre-fix example (the shipped ANLZ-001 defect) still produced a green
 * example gate, because the defect had been sanitised away at module load. A
 * guard that quietly repairs bad input cannot be shown to work, and an example
 * that disagrees with the handler is a defect to FAIL on, not to rewrite in
 * flight. So a contradiction is thrown here: the tool registry refuses to load
 * and the example gate goes red, which is the only outcome that makes the
 * mistake visible to the person who made it.
 *
 * This is the ONE place an example's `limit` comes from — no hand-written number
 * can drift away from the contract the handler refuses on.
 */
function withLimits(
  examples: ReadonlyArray<Record<string, unknown>>,
): ReadonlyArray<Record<string, unknown>> {
  return examples.map((example) => {
    const mode = String(example.mode)
    const rule = LIMIT_RULES[mode as keyof typeof LIMIT_RULES]
    if (!rule) {
      throw new Error(`bb_analyze descriptor: example names unknown mode "${mode}"`)
    }
    if (!rule.applies) {
      if (example.limit !== undefined) {
        throw new Error(
          `bb_analyze descriptor: example for mode "${mode}" carries limit:${String(example.limit)} ` +
            `but that mode takes no limit (it returns one fixed-shape report). ` +
            `The handler refuses this, so publishing it would contradict the tool — this is exactly ANLZ-001.`,
        )
      }
      return example
    }
    return example.limit === undefined ? { ...example, limit: rule.defaultLimit } : example
  })
}

export const descriptor: ToolDescriptor = {
    name: "bb_analyze",
    description: "Unified evidence-backed analysis over graph relationships, dependencies, project statistics, complexity, impact, and test intelligence. Select exactly one mode. Every read mode carries a freshness block (fresh/stale/missing counts + remediation) resolved against the live working tree, and report rows carry a stale flag when their file changed after indexing. Every mode is BOUNDED and says so: `limit` is the most items returned (edges per direction for callers/callees/trace, files for dependencies, entries for the test modes, the same everywhere) and the answer reports what it returned against what exists, so a page is never read as the whole set. callers/callees/trace/impact share the graph engine's owner-cascade semantics — a relationship stored against a class member is attributed to the owner class — and every edge states which it was through `targetMatch`. WHICH symbol the name resolved to is declared as well: `rootMatch` is `exact`, `exact-any-kind` or `containment`, and `containment` means the answer is about a symbol whose name CONTAINS the one asked for, or differs only in case — `found: true` on its own does not mean the name was itself a symbol. Locations are project-relative. Per-mode parameters: target applies to callers, callees, trace, complexity, impact, and test_impact; filePath scopes dependencies, test_mapping, test_gaps, and test_quality to a project-relative path PREFIX and is REFUSED (not ignored) on every other mode; limit applies to callers, callees, trace, dependencies, test_mapping, test_gaps and test_quality and is refused elsewhere; stats is always project-wide. test_mapping/test_gaps/test_impact validate every candidate link: a stored call or instantiation is not test evidence until the test can reach the target (same package/module or an actual import), and rows that fail validation are counted per reason (`unvalidatedLinks`/`unvalidatedByReason`) and declared in `provenance.unknowns` instead of being published; `test_impact` applies the same contract to every caller edge it publishes, so a name-resolved row that does not prove a test link is never reported as test impact. For selector calls, the receiver is proven from the calling file's own declarations (hash-gated); unknown receivers fail closed.",
    inputSchema: { type: "object", properties: { mode: { type: "string", enum: ["callers", "callees", "trace", "dependencies", "stats", "complexity", "impact", "test_mapping", "test_gaps", "test_impact", "test_quality"], description: "analysis mode" }, target: { type: "string", description: "A symbol name for callers/callees/trace/impact/test_impact, or a project-relative FILE PATH for complexity (an exact file, or a directory prefix at any depth INCLUDING a top-level one; anything else is refused rather than treated as a path fragment). `symbol`/`symbolName`/`query` are accepted as aliases. A target is a VALUE, never a pattern: `%`, `_` and `\\` are escaped and match themselves. Echoed back bounded at 200 characters with its full length stated — the search always uses the whole string." }, filePath: { type: "string", description: "Project-relative path PREFIX scoping dependencies, test_mapping, test_gaps and test_quality. Refused on every other mode. Matched on a whole segment boundary, so `src/util` does not match `src/utilities`." }, maxDepth: { type: "number", description: `How many hops the call-graph walk goes for callers, callees and trace. DEFAULT ${ANALYZE_DEFAULT_MAX_DEPTH} — the same default bb_graph uses, because it is the same engine over the same index and two doors must not disagree on a default question (measured on SampleApp, \`dispose\` answers 195 callers at depth 3 and 238 at depth 5). Range ${ANALYZE_MIN_DEPTH}-${ANALYZE_MAX_DEPTH}, matching the engine; out of range is REFUSED rather than clamped so the \`depthCap\` on the answer always means the depth that was asked for. The answer publishes \`depthCap\`, \`maxDepthReached\` and \`depthCapped\`, so the depth a set was taken at is never inferred. Refused by name on every mode that does not walk. Deeper is NOT uniformly larger: the walk also has a 2,000 ms clock ceiling, so a depth-5 walk can hit the ceiling sooner and return fewer edges than depth 3 — \`truncated\`/\`truncationReasons\` say which bound fired.` }, file: { type: "string", description: "Disambiguates WHICH copy of a name to walk, on callers, callees and trace: a project-relative or absolute path, and the name must match within that file. When a name is stored many times (measured on SampleApp: 223 copies of `dispose`, 1,384 of `build`, 7,839 of `title`) the answer is about ONE copy chosen by a gravity tie-break, and its callers are NOT the name's callers. The answer always declares this — `rootMatch.requested`/`via`/`nameMatches` plus `picked` (which copy it answered about) and `disambiguatedBy` — and `summary.crossCopy` gives the cross-copy denominator. Pass `file` to ask about another copy; this is the same argument and the same declaration shape `bb_graph` and `bb_impact` publish, so one vocabulary describes the ambiguity at every door. Refused by name on every other mode." }, includeTests: { type: "boolean", description: "Restores test-file dependencies in mode `dependencies`, which filters them out by default (a test file is real coupling but not blast radius). Each row publishes `testFilesExcluded` so the exclusion is visible either way, and `summary.includeTests` states which set the rows are from. Refused by name on every other mode — the test-intel modes are about test files and take `filePath` instead." }, limit: { type: "number", description: `Maximum items returned. It counts a DIFFERENT unit per mode, and the unit is part of the contract: ${ANALYZE_MODES.filter((m) => LIMIT_RULES[m].applies).map((m) => `${m} = ${LIMIT_RULES[m].unit}`).join(", ")}. Defaults: ${limitDefaultsLine()}. Accepted range per mode: 1-5000 for callers/callees/trace, 1-2000 for dependencies and the test modes. 0 and anything above a mode's ceiling are REFUSED rather than clamped, because a returned page must mean the page that was asked for. The answer reports what it returned against what exists, so a short page is never read as the whole set. REFUSED by name on ${ANALYZE_MODES.filter((m) => !LIMIT_RULES[m].applies).join(", ")} — those return one fixed-shape report rather than a page, and a parameter that is accepted and ignored is a defect.` } }, required: ["mode"] },
    mutability: "read",
    requiresIndex: true,
    modes: ANALYZE_MODES,
    // Every bb_analyze mode is a read path over the index — all carry
    // the staleness envelope on their output.
    freshnessModes: ANALYZE_MODES,
    aliases: [],
    deprecated: false,
    documentation: {
      category: "analysis",
      summary: "One typed analysis surface over the graph, the file graph, project counts, complexity, impact and test evidence. Every mode is bounded, declares its own bounds, and reports what it returned against what exists.",
      // The REAL defaults, per mode. A single number was wrong in every mode:
      // 25 edges per direction for the graph modes, 20 files for dependencies,
      // 50 entries for test_mapping/test_gaps, 50 files for test_quality.
      defaults: {
        limit: "25 edges per direction (callers/callees/trace); 20 files (dependencies); 50 entries (test_mapping/test_gaps); 50 files (test_quality)",
        target: "required for callers, callees, trace, impact, test_impact; optional file path or directory prefix for complexity",
        filePath: "optional path prefix (or an exact file) for dependencies, test_mapping, test_gaps, test_quality",
        includeTests: "optional boolean, mode `dependencies` only (default false: test-file dependencies are filtered out and counted in `testFilesExcluded`)",
        file: "optional path, callers/callees/trace only; names which copy of an ambiguous symbol to walk",
        maxDepth: `${ANALYZE_DEFAULT_MAX_DEPTH} hops (callers/callees/trace); accepted range ${ANALYZE_MIN_DEPTH}-${ANALYZE_MAX_DEPTH}`,
      },
      // ANLZ-001. These are DERIVED from LIMIT_RULES: an example can only carry a
  // `limit` when the table says the mode takes one, and the number is the mode's
  // own default rather than a copy that can drift. The published example that
  // shipped here was `{"mode":"impact","target":"handleRequest","limit":50}` and
  // the handler refused it — the tool contradicted its own documentation and the
  // example gate (script/verify-tool-examples.ts) was red for exactly that. A
  // hand-written example list is a second derivation of the limit contract, and
  // it drifted; this one cannot, because it is built from the same table the
  // handler refuses on.
  examples: withLimits([
    { mode: "callers", target: "handleRequest" },
    { mode: "complexity", target: "src/api" },
    { mode: "test_quality" },
    { mode: "dependencies", filePath: "src/core" },
    // was `{ mode: "impact", target: "handleRequest", limit: 50 }` — impact takes
    // no page, so the corrected example drops the limit AND the example list now
    // exercises impact without inventing a parameter for it.
    { mode: "impact", target: "handleRequest" },
  ]),
    },
}
