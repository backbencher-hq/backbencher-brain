// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the ONE declaration of which bb_analyze modes accept `limit`,
//   what the ceiling is, and what the default is; every surface reads this table.
// WHICH TOOL IT SERVES — bb_analyze.
// WHY IT EXISTS — ANLZ-001. The published example `{"mode":"impact","limit":50}` was
//   hand-written prose in the descriptor and the handler refused it, so the tool
//   contradicted its own documentation and the example gate had been RED since this
//   campaign began. The defect was not the single example: it was that the LIMIT
//   RULES lived in three independent transcriptions (the handler's `LIMIT_MODES`
//   set, the handler's `LIMIT_CEILING` map, and the prose in the schema description
//   and the examples) with nothing forcing them to agree. Two derivations of one
//   fact is the defect's own shape (§0.8b), so the set, the ceiling and the default
//   are declared ONCE here and the refusal text, the schema prose and the examples
//   are all derived from it.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_analyze/work/matrix.ts
//   (mode x option matrix) and script/verify-tool-examples.ts (executes the examples).
// EDIT TOGETHER WHEN THIS CHANGES — handler.ts, descriptor.ts, the per-tool curation
//   at script/tool-docs/curation/bb_analyze.ts, and docs/BB_ANALYZE.md.
// CONTRACTS IT MUST NOT BREAK — this table is the authority: adding a mode to the
//   schema without giving it a rule here is a gate failure, not a runtime surprise.
// ─────────────────────────────────────────────────────────────────────────────

/** Every executable mode, in schema order. The descriptor's `modes` and the
 *  handler's dispatch must both cover exactly this set (asserted by the matrix gate). */
export const ANALYZE_MODES = [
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
  "test_quality",
] as const

export type AnalyzeMode = (typeof ANALYZE_MODES)[number]

/**
 * The one `limit` rule per mode.
 *
 * `applies: true` means the parameter BOUNDS the answer and the answer reports
 * what it returned against what exists. `applies: false` means the mode has no
 * page of its own (it returns one fixed-shape report), and passing `limit` is
 * REFUSED by name rather than silently ignored — a parameter accepted and
 * ignored is a defect, and so is one advertised and refused.
 *
 * `unit` is what the number counts: a caller who passes `limit: 10` to `callers`
 * means ten callers, not ten files. Naming the unit is what makes the default
 * legible and stops the docs from saying "items" where four different things
 * were meant.
 *
 * `ceiling` is refused, never clamped, so a returned page always means the page
 * that was asked for. `defaultLimit` is what the mode uses when the caller
 * passes nothing; it is published so the answer's "returned N of M" is
 * interpretable without reading the source.
 */
export interface LimitRule {
  applies: boolean
  unit?: "edges per direction" | "files" | "entries"
  defaultLimit?: number
  ceiling?: number
}

export const LIMIT_RULES: Readonly<Record<AnalyzeMode, LimitRule>> = {
  // Graph modes: `limit` is EDGES PER DIRECTION because a caller who passes
  // limit:10 to `callers` means ten callers. 25 keeps a hub answer (~800 bytes
  // per edge pretty-printed) inside a readable payload while still showing the
  // SHAPE of the fan-in.
  callers: { applies: true, unit: "edges per direction", defaultLimit: 25, ceiling: 5_000 },
  callees: { applies: true, unit: "edges per direction", defaultLimit: 25, ceiling: 5_000 },
  trace: { applies: true, unit: "edges per direction", defaultLimit: 25, ceiling: 5_000 },
  dependencies: { applies: true, unit: "files", defaultLimit: 20, ceiling: 2_000 },
  test_mapping: { applies: true, unit: "entries", defaultLimit: 50, ceiling: 2_000 },
  test_gaps: { applies: true, unit: "entries", defaultLimit: 50, ceiling: 2_000 },
  test_quality: { applies: true, unit: "files", defaultLimit: 50, ceiling: 2_000 },
  // Fixed-shape reports. `stats` and `complexity` return one object whose facts
  // are counts and metrics; `impact` returns the canonical bounded walk whose
  // declared bounds are the node budget, the depth cap and the clock, not a page
  // number; `test_impact` refuses a page for the same reason.
  stats: { applies: false },
  complexity: { applies: false },
  impact: { applies: false },
  test_impact: { applies: false },
}

/** Modes for which `limit` is accepted. Derived, never restated. */
export const LIMIT_MODES: ReadonlySet<string> = new Set(
  ANALYZE_MODES.filter((m) => LIMIT_RULES[m].applies),
)

/** Modes for which `target` is meaningful. `complexity` takes a file path or a
 *  directory prefix here rather than a symbol name — see the schema. */
export const TARGET_MODES: ReadonlySet<string> = new Set([
  "callers",
  "callees",
  "trace",
  "complexity",
  "impact",
  "test_impact",
])

/** Modes for which `filePath` scopes the answer to a project-relative path PREFIX. */
export const FILEPATH_MODES: ReadonlySet<string> = new Set([
  "dependencies",
  "test_mapping",
  "test_gaps",
  "test_quality",
])

/** Modes that cannot answer without a `target`. */
export const TARGET_REQUIRED_MODES: ReadonlySet<string> = new Set([
  "callers",
  "callees",
  "trace",
  "impact",
  "test_impact",
])

/**
 * The refusal text for `limit` on a mode that does not take one.
 *
 * Derived from the table above so the message can never list a mode set the
 * table does not hold, and names the modes that DO take the parameter plus what
 * it counts there — a caller who guessed wrong learns the right call.
 */
export function limitRefusal(mode: string): string {
  const takes = ANALYZE_MODES.filter((m) => LIMIT_RULES[m].applies)
  const listing = takes.map((m) => `${m} (${LIMIT_RULES[m].unit})`).join(", ")
  const why = (() => {
    switch (mode) {
      case "impact":
        return "impact is a bounded walk, not a page: its declared bounds are nodeBudget, depthCap and the walk clock, and it publishes all three"
      case "test_impact":
        return "test_impact is a bounded walk, not a page: its declared bound is the walk ceiling, published in summary"
      case "stats":
        return "stats is a fixed-shape project inventory with no collection to page"
      case "complexity":
        return "complexity is a fixed-shape report whose breakdown is a declared top-20 page (see breakdownReturned/breakdownTruncated)"
      default:
        return "this mode returns one fixed-shape report"
    }
  })()
  return `bb_analyze ${mode}: limit does not apply to this mode — ${why}. It bounds: ${listing}. Refusing it rather than ignoring it.`
}

/** The refusal text for a limit above the mode's ceiling. */
export function limitCeilingRefusal(mode: string): string {
  const rule = LIMIT_RULES[mode as AnalyzeMode]
  return `bb_analyze ${mode}: limit must be between 1 and ${rule.ceiling} (${rule.unit}) — refused rather than clamped, so a returned page always means the page asked for.`
}

/** The default page size for a mode, or undefined when `limit` does not apply. */
export function defaultLimitFor(mode: string): number | undefined {
  return LIMIT_RULES[mode as AnalyzeMode]?.defaultLimit
}

/** One line naming the real default per mode, for the descriptor's `defaults`. */
export function limitDefaultsLine(): string {
  return ANALYZE_MODES.filter((m) => LIMIT_RULES[m].applies)
    .map((m) => `${LIMIT_RULES[m].defaultLimit} ${LIMIT_RULES[m].unit} (${m})`)
    .join("; ")
}

/**
 * The walk depth for callers/callees/trace, and the ONE default both doors use.
 *
 * ANLZ-002: the depth was hardcoded `maxDepth: 3` at the call site and declared
 * nowhere — not in the schema, not in `defaults`, not on the answer's own
 * contract — while `bb_graph` defaults to 5 on the same engine and index. The
 * two doors therefore answered `dispose` differently on the same corpus:
 * **195 callers at depth 3, 238 at depth 5.** Neither number was wrong; the
 * defect was that a caller could not tell WHICH depth they had, could not ask
 * for another, and could not know the other door differed.
 *
 * The default is 5, not 3, so `bb_analyze callers` and `bb_graph` agree on a
 * default question — one engine, one index, one default (§0.8b: never let two
 * consumers re-derive one fact). It is also DECLARED: `depthCap`,
 * `maxDepthReached` and `depthCapped` are computed by the engine itself and
 * published on the answer, and the not-found branch declares the same fields.
 *
 * Depth 5 does not cost more payload: `limit` bounds the returned edges, and the
 * engine's own clock ceiling bounds the walk. Measured on SampleApp, the walk at
 * depth 5 is not slower than at depth 3 (the 2,000 ms ceiling samples both, and
 * the depth-5 walk returned fewer nodes on hub `title`: 267 callers at 5 vs 398
 * at 3 — deeper walks hit the ceiling sooner, so depth is not monotone in the
 * returned count. That is the engine's declared sampling behaviour and it is
 * why `depthCap`/`truncated` are published rather than inferred).
 */
export const ANALYZE_DEFAULT_MAX_DEPTH = 5

/** Modes that walk the graph and therefore take `maxDepth`. */
export const DEPTH_MODES: ReadonlySet<string> = new Set(["callers", "callees", "trace"])

/** `maxDepth` bounds, matching the engine's own `Math.max(1, Math.min(…, 10))`. */
export const ANALYZE_MIN_DEPTH = 1
export const ANALYZE_MAX_DEPTH = 10

/** Refusal text for an out-of-range `maxDepth`, naming the range and why. */
export function depthRefusal(mode: string, provided: unknown): string {
  return `bb_analyze ${mode}: maxDepth must be an integer between ${ANALYZE_MIN_DEPTH} and ${ANALYZE_MAX_DEPTH} — got ${JSON.stringify(provided)}. It is refused rather than clamped so the declared depthCap on the answer always means the depth that was asked for.`
}

/**
 * Modes that accept `file` — the copy disambiguator.
 *
 * SYS-010 / the graph engine's own remediation. When a name is stored many times
 * the engine's `provenance.unknowns` says in so many words: "Re-ask with `file`
 * to name another copy." `bb_graph` and `bb_impact` both accept that argument;
 * `bb_analyze` did NOT, so the tool published an instruction it refused to
 * honour — the worst shape of a remediation, because the caller follows it and
 * gets "irrelevant options: file".
 */
export const FILE_DISAMBIGUATION_MODES: ReadonlySet<string> = new Set(["callers", "callees", "trace"])
