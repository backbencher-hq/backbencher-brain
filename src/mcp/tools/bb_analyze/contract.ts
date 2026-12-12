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

/**
 * Every executable mode, in schema order. The descriptor's `modes` and the
 * handler's dispatch must both cover exactly this set (asserted by the matrix gate).
 *
 * ANLZ-016 — THE UNIQUENESS CUT. This list held ELEVEN modes. Four of them were
 * removed because each answered a question another tool already answers, and
 * answered it worse:
 *
 *   callers / callees / trace  →  `bb_graph`        (same engine, same index, same
 *                                                   declared totals, a BIGGER page:
 *                                                   measured on bettercap, both doors
 *                                                   declare 425 callers for `Run` and
 *                                                   bb_graph returns 143 rows where
 *                                                   this tool returned 25)
 *   impact                     →  `bb_impact`      (same `computeImpact` calculator:
 *                                                   measured on `WiFi`, direct 8/8,
 *                                                   total 40/40, identical root, the
 *                                                   same 8 affected files — this tool
 *                                                   returned a file rollup where
 *                                                   bb_impact returns all 40 symbol
 *                                                   rows WITH per-edge evidence)
 *
 * The seven that remain are the only door in the whole tool suite to test linkage
 * (`test_mapping`, `test_gaps`, `test_impact`, `test_quality`) plus file-graph,
 * project-inventory and complexity questions no sibling answers. The owner's rule
 * is verbatim "if some mods are copy of others we need to cut, but unique no".
 *
 * REMOVING A MODE IS A ONE-LINE EDIT HERE, ON PURPOSE: every surface (schema
 * enum, `modes`, `freshnessModes`, LIMIT_RULES' consumers, the refusal texts,
 * the examples, the matrix gate) derives from this array. That is the whole
 * lesson of ANLZ-001 — the limit rules were transcribed three times and drifted.
 */
export const ANALYZE_MODES = [
  "dependencies",
  "stats",
  "complexity",
  "test_mapping",
  "test_gaps",
  "test_impact",
  "test_quality",
] as const

export type AnalyzeMode = (typeof ANALYZE_MODES)[number]

/**
 * The modes ANLZ-016 retired, each with the sibling that answers its question
 * better and the measured reason.
 *
 * WHY THIS IS DECLARED AND NOT JUST DELETED — a removal that only deletes leaves
 * a caller who remembers `mode:"callers"` with a bare "mode must be one of: …".
 * The owner's second law is that a tool must be HELPFUL, not forced: cutting a
 * duplicate is helpful, and naming the door that wins the question is the helpful
 * form of the cut. So the reason and the pointer live in ONE place, which the
 * schema description, the handler's refusal and the gate all read.
 *
 * The order is the order they were advertised in, so the schema diff is legible.
 */
export const RETIRED_MODES: Readonly<Record<string, { use: string; reason: string }>> = {
  callers: {
    use: 'bb_graph with {"symbol":"<name>","direction":"callers"}',
    reason: "same engine and index, and bb_graph returns the fuller page — measured on bettercap, both doors declare 425 callers for `Run` while bb_graph returned 143 rows and bb_analyze returned 25",
  },
  callees: {
    use: 'bb_graph with {"symbol":"<name>","direction":"callees"}',
    reason: "same engine and index, fuller page — both doors declare 375 callees for `Run`, bb_graph returned 192 rows against bb_analyze's 25",
  },
  trace: {
    use: 'bb_graph with {"symbol":"<name>","direction":"both"}',
    reason: "trace was the union of the two directions bb_graph already returns; measured on bettercap both doors declare 425 callers / 375 callees for `Run`",
  },
  impact: {
    use: 'bb_impact with {"symbol":"<name>"}',
    reason: "same canonical computeImpact walk — measured on `WiFi` both doors declare direct 8 / total 40 / the same root and the same 8 affected files, but bb_impact publishes all 40 symbol rows with per-edge evidence where bb_analyze returned only a file rollup",
  },
}

/** True when `mode` names a mode ANLZ-016 retired. */
export function isRetiredMode(mode: string): boolean {
  return Object.prototype.hasOwnProperty.call(RETIRED_MODES, mode)
}

/**
 * The refusal for a retired mode — names the RETIREMENT, the sibling that
 * answers the question, and the measurement that justified the cut.
 *
 * Structured as a teaching message rather than "invalid mode", because the
 * caller's next step is knowable and this is the only place that knows it.
 */
export function retiredModeRefusal(mode: string): string {
  const entry = RETIRED_MODES[mode]
  if (!entry) return `bb_analyze: mode "${mode}" is not a mode of this tool`
  return (
    `bb_analyze: mode "${mode}" was RETIRED (ANLZ-016) — it duplicated another tool and answered it less completely. ` +
    `Use ${entry.use} instead, which answers the same question with more of the answer. Here is why the duplicate was cut: ${entry.reason}. ` +
    `bb_analyze now owns ONLY the questions no sibling tool answers: ${ANALYZE_MODES.join(", ")}.`
  )
}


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
  // ANLZ-016 removed the three graph modes' rules (edges per direction) with the
  // modes themselves — `bb_graph` publishes its own `edgeLimit`, which is the
  // page bound for that question. What is left is one rule per surviving mode.
  dependencies: { applies: true, unit: "files", defaultLimit: 20, ceiling: 2_000 },
  test_mapping: { applies: true, unit: "entries", defaultLimit: 50, ceiling: 2_000 },
  test_gaps: { applies: true, unit: "entries", defaultLimit: 50, ceiling: 2_000 },
  test_quality: { applies: true, unit: "files", defaultLimit: 50, ceiling: 2_000 },
  // Fixed-shape reports. `stats` and `complexity` return one object whose facts
  // are counts and metrics; `test_impact` returns a bounded walk whose declared
  // bound is the clock, not a page number.
  stats: { applies: false },
  complexity: { applies: false },
  test_impact: { applies: false },
}

/** Modes for which `limit` is accepted. Derived, never restated. */
export const LIMIT_MODES: ReadonlySet<string> = new Set(
  ANALYZE_MODES.filter((m) => LIMIT_RULES[m].applies),
)

/** Modes for which `target` is meaningful. `complexity` takes a file path or a
 *  directory prefix here rather than a symbol name — see the schema. */
export const TARGET_MODES: ReadonlySet<string> = new Set([
  "complexity",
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

/**
 * ANLZ-016: NOTHING here walks the graph any more.
 *
 * `maxDepth`, `file` and the depth bounds existed to parameterise the
 * `callers`/`callees`/`trace` walks. Those modes are retired, so no surviving
 * mode takes either parameter — and a parameter the schema advertises that every
 * mode refuses is EXACTLY the ANLZ-001 defect shape. Both were therefore removed
 * from the schema, the handler's accepted set and the descriptor's `defaults`
 * together, rather than left declared-but-always-refused.
 *
 * `bb_graph` accepts `maxDepth` and `file` on the same engine and publishes the
 * same `depthCap`/`rootMatch` declaration — see the retirement pointer in
 * RETIRED_MODES.
 */
export const DEPTH_MODES: ReadonlySet<string> = new Set()

/**
 * ANLZ-016: empty for the same reason as DEPTH_MODES.
 *
 * SYS-010 is NOT undone by this — `bb_graph` and `bb_impact` still accept `file`
 * and still publish the copy disambiguation, and RETIRED_MODES points a caller
 * who used it here at exactly those doors.
 */
export const FILE_DISAMBIGUATION_MODES: ReadonlySet<string> = new Set()

