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
import { ANALYZE_MODES, LIMIT_RULES, limitDefaultsLine, RETIRED_MODES, retiredModeRefusal, TARGET_MODES, FILEPATH_MODES } from "./contract"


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

/**
 * ANLZ-016 — the retirement notice, DERIVED from RETIRED_MODES so the schema
 * cannot describe a different cut from the one the handler enforces.
 *
 * It sits in the `mode` property's description because that is what an agent
 * reads when it is choosing a mode. The boundary hook in tool-validation.ts
 * answers a caller who already TYPED a retired mode; this answers the caller who
 * is still deciding. Both read the same table.
 */
const RETIRED_NOTICE =
  Object.keys(RETIRED_MODES).length === 0
    ? ""
    : " ANLZ-016 RETIRED FOUR MODES — " +
      Object.entries(RETIRED_MODES)
        .map(([mode, r]) => `\`${mode}\` (use ${r.use})`)
        .join("; ") +
      ". Each duplicated a sibling tool and answered it less completely. The surviving modes are exactly the questions no other tool answers, and the test-intel modes are the PRIMARY door to test linkage, and `test_gaps`/`test_quality` are the ONLY door to a PROJECT-WIDE test census — but adjacency is not exclusive: `bb_graph` publishes `isTestCode` on every caller row, so a one-symbol adjacency question can be answered there too (UNIQ-002: the previous wording claimed these were the ONLY door to test linkage, which is measurably false)."

export const descriptor: ToolDescriptor = {
    name: "bb_analyze",
    description: "Typed analysis over four questions no sibling tool answers: file dependency edges (`dependencies`), project inventory (`stats`), per-file cyclomatic complexity and coupling (`complexity`), and TEST LINKAGE (`test_mapping`, `test_gaps`, `test_impact`, `test_quality`) — the only door to a PROJECT-WIDE test census, though one-symbol adjacency is also answerable via `bb_graph`'s `isTestCode` field. Select exactly one mode. ANLZ-016 RETIRED this tool's four duplicate modes: `callers`/`callees`/`trace` now belong to `bb_graph` (same engine, same index, and a fuller page — measured on bettercap both doors declared 425 callers for `Run` while bb_graph returned 143 rows and this tool returned 25) and `impact` belongs to `bb_impact` (same canonical computeImpact walk: measured on `WiFi`, direct 8/8, total 40/40, identical root and the same 8 affected files, but bb_impact publishes all 40 symbol rows with per-edge evidence where this tool returned only a file rollup). The cut follows the owner's rule — a mode that copies another tool's question is removed, a unique one stays. Every read mode carries a freshness block (fresh/stale/missing counts + remediation) resolved against the live working tree, and report rows carry a stale flag when their file changed after indexing. Every mode is BOUNDED and says so: `limit` is the most items returned — files for `dependencies`, entries for `test_mapping`/`test_gaps`, files for `test_quality` — and the answer reports what it returned against what exists, so a page is never read as the whole set. Per-mode parameters: `target` applies to `complexity` (a project-relative FILE PATH or directory prefix, never a symbol name) and `test_impact` (a symbol name); `filePath` scopes `dependencies`, `test_mapping`, `test_gaps` and `test_quality` to a project-relative path PREFIX and is REFUSED (not ignored) on every other mode; `limit` applies to `dependencies`, `test_mapping`, `test_gaps` and `test_quality` and is refused elsewhere; `stats` is always project-wide. A parameter accepted and silently ignored is a defect, and so is one advertised and refused. test_mapping/test_gaps/test_impact validate every candidate link: a stored call or instantiation is not test evidence until the test can reach the target (same package/module or an actual import), and rows that fail validation are counted per reason (`unvalidatedLinks`/`unvalidatedByReason`) and declared in `provenance.unknowns` instead of being published; `test_impact` applies the same contract to every caller edge it publishes, so a name-resolved row that does not prove a test link is never reported as test impact. For selector calls, the receiver is proven from the calling file's own declarations (hash-gated); unknown receivers fail closed. For the per-symbol call graph use `bb_graph`; for bounded blast radius use `bb_impact`.",
    inputSchema: { type: "object", properties: { mode: { type: "string", enum: [...ANALYZE_MODES], description: `The analysis mode — exactly one. Each surviving mode answers a question no sibling tool answers: dependencies (file-level import edges), stats (project inventory), complexity (per-file cyclomatic metrics and coupling), test_mapping / test_gaps / test_impact / test_quality (the only PROJECT-WIDE test-census door in this tool set; \`bb_graph\` also publishes \`isTestCode\` per caller row).${RETIRED_NOTICE}` }, target: { type: "string", description: "A symbol name for test_impact, or a project-relative FILE PATH for complexity (an exact file, or a directory prefix at any depth INCLUDING a top-level one; anything else is refused rather than treated as a path fragment). `symbol`/`symbolName`/`query` are accepted as aliases. A target is a VALUE, never a pattern: `%`, `_` and `\\` are escaped and match themselves. Echoed back bounded at 200 characters with its full length stated — the search always uses the whole string." }, filePath: { type: "string", description: "Project-relative path PREFIX scoping dependencies, test_mapping, test_gaps and test_quality. Refused on every other mode. Matched on a whole segment boundary, so `src/util` does not match `src/utilities`." }, includeTests: { type: "boolean", description: "Restores test-file dependencies in mode `dependencies`, which filters them out by default (a test file is real coupling but not blast radius). Each row publishes `testFilesExcluded` so the exclusion is visible either way, and `summary.includeTests` states which set the rows are from. Refused by name on every other mode — the test-intel modes are about test files and take `filePath` instead." }, limit: { type: "number", description: `Maximum items returned. It counts a DIFFERENT unit per mode, and the unit is part of the contract: ${ANALYZE_MODES.filter((m) => LIMIT_RULES[m].applies).map((m) => `${m} = ${LIMIT_RULES[m].unit}`).join(", ")}. Defaults: ${limitDefaultsLine()}. Accepted range per mode: ${ANALYZE_MODES.filter((m) => LIMIT_RULES[m].applies).map((m) => `1-${LIMIT_RULES[m].ceiling} for ${m}`).join(", ")}. 0 and anything above a mode's ceiling are REFUSED rather than clamped, because a returned page must mean the page that was asked for. The answer reports what it returned against what exists, so a short page is never read as the whole set. REFUSED by name on ${ANALYZE_MODES.filter((m) => !LIMIT_RULES[m].applies).join(", ")} — those return one fixed-shape report rather than a page, and a parameter that is accepted and ignored is a defect.` } }, required: ["mode"] },
    mutability: "read",
    requiresIndex: true,
    modes: ANALYZE_MODES,
    // Every bb_analyze mode is a read path over the index — all carry
    // the staleness envelope on their output.
    freshnessModes: ANALYZE_MODES,
    // ANLZ-016 — the boundary hook reads THIS map, and it is built from
    // contract.ts's RETIRED_MODES with `retiredModeRefusal()`, so the message the
    // MCP/CLI door speaks is the SAME sentence the handler speaks in-process and
    // the same one the schema's `mode` description summarises. One author, one
    // table, three readers — the opposite of ANLZ-001's three transcriptions.
    retiredModes: Object.fromEntries(
      Object.keys(RETIRED_MODES).map((mode) => [mode, retiredModeRefusal(mode)]),
    ),
    aliases: [],
    deprecated: false,
    documentation: {
      category: "analysis",
      summary: "One typed analysis surface over the graph, the file graph, project counts, complexity, impact and test evidence. Every mode is bounded, declares its own bounds, and reports what it returned against what exists.",
      // The REAL defaults, per mode. A single number was wrong in every mode:
      // ANLZ-016: every line here is DERIVED from the contract table, because a
      // hand-written default is a second transcription of one fact — the exact
      // shape that produced ANLZ-001. `limit` in particular used to spell out
      // "25 edges per direction (callers/callees/trace); …" by hand, and would
      // have gone on advertising a retired mode after the cut.
      defaults: {
        limit: limitDefaultsLine(),
        target: `required for ${[...TARGET_MODES].filter((m) => m !== "complexity").join(", ")}; optional file path or directory prefix for complexity`,
        filePath: `optional path prefix (or an exact file) for ${[...FILEPATH_MODES].join(", ")}`,
        includeTests: "optional boolean, mode `dependencies` only (default false: test-file dependencies are filtered out and counted in `testFilesExcluded`)",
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
  // ANLZ-016: the four retired modes' examples are gone with the modes. Two of
  // them (`callers`, `impact`) had been the long-standing published examples and
  // one of those was the ANLZ-001 defect itself — the example list is now exactly
  // the surviving surface, and `withLimits` still THROWS if an example names a
  // mode the contract does not hold, which is how this list was caught still
  // advertising `callers` moments after the cut.
  examples: withLimits([
    { mode: "complexity", target: "src/api" },
    { mode: "test_quality" },
    { mode: "dependencies", filePath: "src/core" },
    { mode: "test_impact", target: "handleRequest" },
  ]),
    },
}
