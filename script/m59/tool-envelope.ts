// script/m59/tool-envelope.ts — M59.W22 (#888) — the ONE place that knows where a
// bb tool answer keeps its rows.
//
// THE DEFECT THIS PINS. Five gates in this directory read `parsed.callers` /
// `parsed.nodes` / `callees` off the RAW tool result. But every bb tool answers
// through `boundedResult()` (src/mcp/tools/shared.ts), which serialises an
// envelope of the shape
//
//     { summary: { truncated, edgeLimit, callersIfUncapped, … }, data: { root, callers, callees, nodes, provenance } }
//
// so the rows live under `parsed.data.callers`, NOT `parsed.callers`. Reading
// the top level yields `undefined`, the caller coalesces with `?? []`, and the
// gate reports `edges=0 err=false` against an answer that really returned 200
// callers. That is not a failing product; it is a gate measuring a question it
// never asked — the same class of instrument lie as m59's tautological floor
// check (#888) and its vacuous corpus directory (#887).
//
// THE FIX, AND WHY IT IS ONE FUNCTION. Hand-editing 13 `?.callers` reads would
// fix today's gates and leave tomorrow's to relearn the shape. Every row read in
// this directory now goes through `toolCallers` / `toolCallees` / `toolNodes` /
// `toolSummary`, so the envelope shape is stated in ONE file: a future change to
// the envelope is a one-line change here, and a new gate that reaches for
// `parsed.callers` directly is a grep away from being caught.
//
// WHAT IT DOES NOT DO. It does not invent rows, does not repair a malformed
// envelope, and does not turn a `null`/absent field into a plausible count — an
// absent array stays `[]` and an absent node table stays `{}`, which is what the
// callers already interpret as "the answer carried none". The DECLARATION of
// whether that absence is honest (`truncated`, `truncationReason`,
// `totalsAreLowerBounds`) is read from `summary` through `toolSummary` so it can
// never be confused with content.

/** The `summary` block of a tool envelope — the DECLARATIONS (truncated, limits,
 *  totals), never the rows. Empty object when the envelope carried none. */
export function toolSummary(parsed: any): Record<string, any> {
  const s = parsed?.summary
  return s && typeof s === "object" ? (s as Record<string, any>) : {}
}

/** The `data` block of a tool envelope — the rows. Empty object when absent, so
 *  a caller that reads a missing member gets `undefined` rather than a crash,
 *  and the emptiness is distinguishable at `toolData(parsed).callers === undefined`. */
export function toolData(parsed: any): Record<string, any> {
  const d = parsed?.data
  return d && typeof d === "object" ? (d as Record<string, any>) : {}
}

/** The caller edges of a bb_graph / bb_analyze answer (`parsed.data.callers`).
 *  Always an array — `[]` when the answer carried no caller rows. */
export function toolCallers(parsed: any): any[] {
  const c = toolData(parsed).callers
  return Array.isArray(c) ? c : []
}

/** The callee edges (`parsed.data.callees`). Always an array. */
export function toolCallees(parsed: any): any[] {
  const c = toolData(parsed).callees
  return Array.isArray(c) ? c : []
}

/** The node table (`parsed.data.nodes`) — id → node. Always an object. */
export function toolNodes(parsed: any): Record<string, any> {
  const n = toolData(parsed).nodes
  return n && typeof n === "object" && !Array.isArray(n) ? (n as Record<string, any>) : {}
}

/** Every row-bearing member at once, for a gate that needs more than one. */
export interface ToolEnvelope {
  summary: Record<string, any>
  data: Record<string, any>
  callers: any[]
  callees: any[]
  nodes: Record<string, any>
}

export function unwrapToolEnvelope(parsed: any): ToolEnvelope {
  return {
    summary: toolSummary(parsed),
    data: toolData(parsed),
    callers: toolCallers(parsed),
    callees: toolCallees(parsed),
    nodes: toolNodes(parsed),
  }
}

/**
 * The envelope-shape check a gate can assert: returns a reason string when the
 * answer LOOKS like rows were carried at the top level while `data` is empty —
 * i.e. the exact mistake this module exists to prevent. Returns null when the
 * envelope is shaped as the wire delivers it (rows under `data`, or no rows at
 * all in either place).
 *
 * This is deliberately a DIAGNOSTIC, not a coercion: it never moves rows from
 * the top level into `data`, because doing so would make the next gate's
 * top-level read succeed silently and the bug would be invisible again.
 */
export function toolEnvelopeShapeError(parsed: any): string | null {
  if (!parsed || typeof parsed !== "object") return "tool answer is not a JSON object"
  const d = toolData(parsed)
  const topLevelRowKeys = ["callers", "callees", "nodes"].filter((k) => (parsed as any)[k] !== undefined)
  if (topLevelRowKeys.length > 0 && Object.keys(d).length === 0) {
    return `rows are at the top level (${topLevelRowKeys.join(",")}) but parsed.data is empty — the envelope is { summary, data }; read parsed.data.<key>`
  }
  return null
}
