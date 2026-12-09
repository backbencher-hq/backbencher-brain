import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../src/cli/index"
import { indexProjectParallel } from "../src/ast/parallel-indexer"
import { BrainDatabase } from "../src/brain/database"
import { graphTraversal } from "../src/intelligence/graph/graph-engine"
import { createToolHandlers } from "../src/mcp/tool-handlers"
import { TOOL_DESCRIPTORS } from "../src/mcp/tool-registry"
import { validateToolArguments } from "../src/mcp/tool-validation"

let failures = 0
function check(label: string, condition: boolean, detail = ""): void {
  if (condition) console.log("  ok: " + label)
  else {
    failures++
    console.log("  FAIL: " + label + (detail ? " " + detail : ""))
  }
}

/**
 * M59.A6 (#824) — the line, not just the file.
 *
 * This gate used to certify call-site behaviour with
 * `gammaEdge.callSite.file.length > 0`: it checked the FILE and never the LINE,
 * so it was green while a stored `line_number` of 0 reached the tool as 0.
 * The expectation below is derived from the FIXTURE'S OWN SOURCE (the M59
 * oracle's shape) — the last line that writes `callee()` is the call, since the
 * declaration comes first. A substituted caller-declaration line or a
 * fabricated 0 therefore cannot pass.
 */
function lineOfCall(source: string, callee: string): number {
  const lines = source.split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].includes(`${callee}()`)) return i + 1
  }
  return -1
}

// Purpose-built fixture with a clear call chain: alpha -> beta -> gamma, and a
// self-recursive cycle in loopFn. Each JVM call is written on a DIFFERENT line
// from its caller's declaration, so a substituted declaration line is a wrong
// answer rather than a coincidentally right one.
const TS_CHAIN =
  "export function gamma(): number { return 1 }\n" +
  "export function beta(): number {\n" +
  "  const t = 1\n" +
  "  return gamma() + t\n" +
  "}\n" +
  "export function alpha(): number {\n" +
  "  return beta() + 1\n" +
  "}\n" +
  "export function loopFn(n: number): number { return n <= 0 ? 0 : loopFn(n - 1) }\n"

// Distinct names per language, deliberately: all three fixtures share one
// indexed workspace, and a bare `beta` is ambiguous across them (the traversal
// then resolves to whichever symbol wins by name — measured, and it silently
// sent the JVM assertions to the TypeScript `beta`, whose edge carries no
// line yet).
const JAVA_CHAIN =
  "package p;\n" +
  "\n" +
  "public class Chain {\n" +
  "  static int gammaJ() { return 1; }\n" +
  "\n" +
  "  static int betaJ() {\n" +
  "    int t = 1;\n" +
  "    return gammaJ() + t;\n" +
  "  }\n" +
  "}\n"

const SCALA_CHAIN =
  "object Chain2 {\n" +
  "  def gammaS(): Int = 1\n" +
  "\n" +
  "  def betaS(): Int = {\n" +
  "    val t = 1\n" +
  "    gammaS() + t\n" +
  "  }\n" +
  "}\n"

const root = mkdtempSync(path.join(tmpdir(), "bb-graph-"))

// ACCESS PATH ONLY: the graph family now answers with ONE bounded envelope
// ({ summary, data }, summary first). This flattens the declared envelope back
// to the legacy flat view so every assertion in this gate keeps its identical
// pre-envelope predicate — no check is added, removed or relaxed.
const flattenEnvelope = (payload: any): any =>
  payload && typeof payload === "object" && "summary" in payload && "data" in payload
    ? { ...payload.data, ...payload.summary, summary: payload.summary, data: payload.data }
    : payload


mkdirSync(path.join(root, "src"), { recursive: true })
writeFileSync(path.join(root, "src", "chain.ts"), TS_CHAIN)
writeFileSync(path.join(root, "src", "Chain.java"), JAVA_CHAIN)
writeFileSync(path.join(root, "src", "Chain2.scala"), SCALA_CHAIN)
// One source line calling two members of one class: the owner cascade attributes
// both rows to the class, and the same-site collapse must keep them apart
// because they are different targets (each names its own member).
writeFileSync(
  path.join(root, "src", "multi.ts"),
  "export class Multi {\n  a(): number { return 1 }\n  b(): number { return 2 }\n}\n" +
    "export function sameLineCaller(m: Multi): number {\n  return m.a() + m.b()\n}\n",
)

const projectId = getProjectId(root)
try {
  await indexProjectParallel(projectId, root, {})
  // The enrichment pass is a separate post-pass; this gate does not need its cost,
  // only its STORED shape. Write one metadata row directly (the shape the pass
  // writes) so the door's projection is what is under test, not the enricher.
  const rawForEnrichment = await BrainDatabase.getRawInstance(projectId)
  rawForEnrichment
    .prepare("UPDATE brain_relationship SET metadata = ? WHERE project_id = ?")
    .run(
      JSON.stringify({
        role: "producer",
        pattern: "observer",
        layerFlow: "same-layer",
        criticality: "high",
        frequency: "one_of_3",
        inferredAt: Date.now(),
        evidenceClass: "inferred",
      }),
      projectId,
    )

  const betaGraph = await graphTraversal(projectId, "beta", { direction: "both", maxDepth: 3 })
  check("beta has callers (alpha)", betaGraph.callers.some((e) => betaGraph.nodes[e.from]?.name === "alpha"))
  check("beta has callees (gamma)", betaGraph.callees.some((e) => betaGraph.nodes[e.to]?.name === "gamma"))

  // Call-site correctness: a callee edge's call site file must be the SOURCE
  // file (where the call is written), i.e. beta's file — not gamma's.
  //
  // M59.A6: for TypeScript the LINE half is recorded, not asserted — the check
  // above is about the FILE. Recording it keeps the file check from reading as
  // line certification.
  //
  // THE NOTE USED TO LIE ABOUT THE TOOL (bb_graph review D9). It read "its
  // analyzer emits no line, and 0 is not the call's line" — measured at HEAD on
  // 2026-10-14, the reported line IS the call's line (4 on this fixture), so the
  // analyzer emits it and no 0 is involved. A note that contradicts the same
  // run's own measurement is the class of stale prose this review was written
  // about, so the note now states the measured value and whether it equals the
  // call's line instead of carrying a story that a later lane made false.
  const gammaEdge = betaGraph.callees.find((e) => betaGraph.nodes[e.to]?.name === "gamma")
  check(
    "callee edge call site names the SOURCE file (this is NOT a line claim — see the recorded observation below)",
    !!gammaEdge && gammaEdge.callSite.file.length > 0,
  )
  check("callee edge preserves relationship type", !!gammaEdge && gammaEdge.relationshipType === "calls")
  check("callee edge preserves confidence", !!gammaEdge && typeof gammaEdge.confidence === "number")

  {
    const tsCallLine = lineOfCall(TS_CHAIN, "gamma")
    const reported = gammaEdge?.callSite.line
    console.log(
      `  note (M59.A6): TypeScript's call site line is reported as ${JSON.stringify(reported)} (${gammaEdge?.callSite.kind ?? "no address"}); the call is written on ${tsCallLine}` +
        (reported === tsCallLine
          ? " — equal, so this analyzer's stored line is exact here"
          : " — NOT equal; see the language lane's line coverage"),
    )
  }

  // ── M59.A6: the LINE, exactly, over a real index, for the languages whose
  // analyzers emit one.
  for (const [fixture, source, caller, callee] of [
    ["java", JAVA_CHAIN, "betaJ", "gammaJ"],
    ["scala", SCALA_CHAIN, "betaS", "gammaS"],
  ] as const) {
    const expected = lineOfCall(source, callee)
    const g = await graphTraversal(projectId, caller, { direction: "callees", maxDepth: 3 })
    const edge = g.callees.find((e) => g.nodes[e.to]?.name === callee)
    check(
      `${fixture}: call site is the line the call is WRITTEN on (${callee} at ${expected}, ${caller} declared elsewhere)`,
      edge?.callSite.line === expected,
      `got ${JSON.stringify(edge?.callSite.line)}`,
    )
  }

  // ── M59.A6 negative control, on the REAL index: corrupt the stored line and
  // the gate must fail. A gate that cannot fail on corrupted data is not
  // evidence, and this one is checked against the same predicate as above.
  {
    const dbPath = BrainDatabase.getDbPath(projectId)
    const { Database } = await import("bun:sqlite")
    const db = new Database(dbPath)
    const expected = lineOfCall(JAVA_CHAIN, "gammaJ")
    const rowId = (
      db
        .query(
          "SELECT id FROM brain_relationship WHERE relationship_type = 'calls' AND line_number = ? LIMIT 1",
        )
        .get(expected) as { id: string } | undefined
    )?.id
    check("the java call row the control corrupts exists and stores the real line", typeof rowId === "string")

    if (rowId) {
      const traversalLine = async (): Promise<number | null | undefined> => {
        const g = await graphTraversal(projectId, "betaJ", { direction: "callees", maxDepth: 3 })
        return g.callees.find((e) => g.nodes[e.to]?.name === "gammaJ")?.callSite.line
      }

      // Control A — a WRONG number in the store must not pass.
      db.run("UPDATE brain_relationship SET line_number = 1 WHERE id = ?", [rowId])
      const wrongLine = await traversalLine()
      check(
        "control A: a corrupted stored line (1) is CAUGHT by the same predicate",
        wrongLine !== expected,
        `tool reported ${JSON.stringify(wrongLine)} for a call written on ${expected}`,
      )

      // Control B — with the stored line NULL the tool must not present a
      // substitute AS the call site.
      //
      // MEASURED at HEAD (2026-10-14): the value is the calling symbol's own
      // DECLARATION line, delivered as a labelled `declaration` address
      // (src/intelligence/graph/line-address.ts) — not the 0 that this note used
      // to report, and not the call's line. The predicate below is the same one
      // for both worlds: whatever the tool says must not equal the call line, so
      // the control is about the CLAIM, not about which substitute is chosen.
      db.run("UPDATE brain_relationship SET line_number = NULL WHERE id = ?", [rowId])
      const substituted = await traversalLine()
      console.log(
        `  note (M59.A6): with the stored line NULL the tool reports ${JSON.stringify(substituted)} for a call written on ${expected} — a LABELLED substitute (the caller's own declaration) or an explicit unknown, never the call line; this control refuses a substitute presented AS the call site`,
      )
      check(
        "control B: an absent line is not presented as the call site",
        substituted !== expected,
        `tool reported ${JSON.stringify(substituted)} for an unknown line`,
      )

      db.run("UPDATE brain_relationship SET line_number = ? WHERE id = ?", [expected, rowId])
      const restored = await traversalLine()
      check("control cleanup: restoring the real line makes the predicate pass again", restored === expected)
    }
    db.close()
  }

  // Direction isolation
  const callersOnly = await graphTraversal(projectId, "beta", { direction: "callers" })
  check("callers-only returns no callees", callersOnly.callees.length === 0)
  const calleesOnly = await graphTraversal(projectId, "beta", { direction: "callees" })
  check("callees-only returns no callers", calleesOnly.callers.length === 0)

  // Transitive: alpha -> beta -> gamma at depth 2
  const alphaGraph = await graphTraversal(projectId, "alpha", { direction: "callees", maxDepth: 3 })
  check("alpha transitively reaches gamma", alphaGraph.callees.some((e) => alphaGraph.nodes[e.to]?.name === "gamma"))
  check("summary reports maxDepthReached >= 1", alphaGraph.summary.maxDepthReached >= 1)

  // Cycle handling: loopFn calls itself; traversal must terminate.
  const loopGraph = await graphTraversal(projectId, "loopFn", { direction: "both", maxDepth: 5 })
  check("self-recursive traversal terminates", !!loopGraph.summary)

  // relationshipTypes filter honored: restrict to a type with no edges.
  const filtered = await graphTraversal(projectId, "beta", { direction: "callees", relationshipTypes: ["implements"] })
  check("relationshipTypes filter excludes calls edges", filtered.callees.length === 0)

  // Truncation metadata present and false on a tiny graph.
  check("truncated flag present and false for small graph", betaGraph.summary.truncated === false)

  // ── GRPH-001 — a DEPTH CAP is not a truncation, and this gate now tests
  // `maxDepth:1`, which is the gap that let the defect ship. The old assertion
  // above only asked `truncated === false` on ONE depth of ONE small symbol, so
  // the cap branch (reached only when `maxDepth` cuts a still-expanding
  // frontier) was never executed by any assertion.
  //
  // The rule, stated so it can fail: two depths that return the IDENTICAL edge
  // set cannot both have withheld evidence inside the shallower scope, so
  // NEITHER may declare truncation. The second check is the mirror that stops
  // this being satisfied by "make truncated false everywhere": a real bound
  // (`maxEdges: 1`) must STILL declare truncation.
  {
    const shallow = await graphTraversal(projectId, "alpha", { direction: "callees", maxDepth: 1, timeBudgetMs: 0 })
    const deeper = await graphTraversal(projectId, "alpha", { direction: "callees", maxDepth: 2, timeBudgetMs: 0 })
    const ids = (r: Awaited<ReturnType<typeof graphTraversal>>) =>
      JSON.stringify(r.callees.map((e) => `${e.rowId ?? ""}|${e.from}->${e.to}`).sort())
    // The fixture chain is alpha -> beta -> gamma, so maxDepth:1 reaches beta
    // and maxDepth:2 also reaches gamma: the two sets must DIFFER, proving this
    // fixture can actually exercise the cap rather than passing vacuously.
    check(
      "GRPH-001 setup: the fixture chain is deeper than maxDepth:1 (so the cap branch is reachable)",
      ids(shallow) !== ids(deeper),
      `maxDepth:1 edges=${shallow.callees.length} maxDepth:2 edges=${deeper.callees.length}`,
    )
    // On a 3-node chain maxDepth:2 already exhausts the store, so the deeper
    // run must be complete: nothing is left to cut.
    check(
      "GRPH-001: a walk that reached the end of the store declares NO truncation",
      deeper.summary.truncated === false && (deeper.summary.truncationReasons ?? []).length === 0,
      `truncated=${deeper.summary.truncated} reasons=${JSON.stringify(deeper.summary.truncationReasons)}`,
    )
    // THE DEFECT ITSELF: the depth cap that only declines to expand OUT-OF-SCOPE
    // children must publish `depthCapped` and must NOT publish truncation.
    check(
      "GRPH-001: the depth cap is published as `depthCapped`, not as a truncation",
      shallow.summary.depthCapped === true &&
        shallow.summary.truncated === false &&
        !(shallow.summary.truncationReasons ?? []).some((r) => r.includes("depth-cap-reached")),
      `depthCapped=${shallow.summary.depthCapped} truncated=${shallow.summary.truncated} reasons=${JSON.stringify(shallow.summary.truncationReasons)}`,
    )
    // Mirror: a bound that DOES withhold in-scope evidence still declares it.
    const cut = await graphTraversal(projectId, "alpha", { direction: "callees", maxDepth: 3, maxEdges: 1, timeBudgetMs: 0 })
    check(
      "GRPH-001 mirror: a real bound still declares truncation (the fix is not 'always false')",
      cut.summary.truncated === true,
      `maxEdges=1 truncated=${cut.summary.truncated} edges=${cut.callees.length}`,
    )
  }

  // ── D5 (bb_graph review) — a FILTER is not a BOUND.
  //
  // `relationshipTypes` is a subset the CALLER asked for, so it must not set
  // `truncated`: that boolean has to keep answering "did a declared bound stop
  // the walk?". The gate above cannot see the difference — 0 edges passes for
  // an empty store and for a filter that matched nothing — so these checks
  // require the two channels to say which one happened, and the negative control
  // below proves they are not both hardcoded true.
  check(
    "D5: a type-narrowed traversal is NOT reported as truncated",
    filtered.summary.truncated === false && !filtered.summary.truncationReason,
    `truncated=${filtered.summary.truncated} reason=${JSON.stringify(filtered.summary.truncationReason)}`,
  )
  check(
    "D5: the filter declares itself in its OWN channel (filterNarrowed + filterReason)",
    filtered.summary.filterNarrowed === true && String(filtered.summary.filterReason ?? "").includes("relationshipTypes:implements"),
    `filterNarrowed=${filtered.summary.filterNarrowed} filterReason=${filtered.summary.filterReason}`,
  )
  check(
    "D5 negative control: an un-narrowed traversal claims no filter",
    betaGraph.summary.filterNarrowed === false && betaGraph.summary.filterReason === null,
    `filterNarrowed=${betaGraph.summary.filterNarrowed} filterReason=${betaGraph.summary.filterReason}`,
  )

  // ── D6 (bb_graph review) — `maxEdges` below `edgeLimit` is honored.
  const squeezed = await graphTraversal(projectId, "alpha", { direction: "callees", maxDepth: 3, maxEdges: 1 })
  const squeezedEdges = squeezed.callers.length + squeezed.callees.length
  check(
    "D6: maxEdges below edgeLimit bounds the answer (1 requested, 1 returned)",
    squeezedEdges === 1 && squeezed.summary.maxEdges === 1,
    `edges=${squeezedEdges} maxEdges=${squeezed.summary.maxEdges} edgeLimit=${squeezed.summary.edgeLimit}`,
  )
  check(
    "D6: honoring that bound is DECLARED as a bound (not silent)",
    squeezed.summary.totalEdgeLimitReached === true && String(squeezed.summary.truncationReason ?? "").includes("total-edge-limit"),
    `reached=${squeezed.summary.totalEdgeLimitReached} reason=${squeezed.summary.truncationReason}`,
  )
  check(
    "D6: the un-asked-for case is unchanged (no maxEdges -> the default, not 1)",
    betaGraph.summary.maxEdges === 1000 && betaGraph.summary.totalEdgeLimitReached === false,
    `maxEdges=${betaGraph.summary.maxEdges} reached=${betaGraph.summary.totalEdgeLimitReached}`,
  )

  // ── D10 — the reasons as data, not only as a joined string.
  check(
    "D10: truncationReasons is a list whose join is exactly truncationReason",
    Array.isArray(squeezed.summary.truncationReasons) &&
      squeezed.summary.truncationReasons.join("+") === String(squeezed.summary.truncationReason),
    `reasons=${JSON.stringify(squeezed.summary.truncationReasons)} joined=${JSON.stringify(squeezed.summary.truncationReason)}`,
  )
  check(
    "D10: an unbounded answer reports an EMPTY list, never a placeholder reason",
    Array.isArray(betaGraph.summary.truncationReasons) && betaGraph.summary.truncationReasons.length === 0,
    `reasons=${JSON.stringify(betaGraph.summary.truncationReasons)}`,
  )

  // ── D7 (bb_graph review) — the default answer is a function of the DATA.
  //
  // The review's finding was not that a clock bound existed; it was that the
  // DEFAULT asked for one, so two identical questions could get 200 edges and
  // 509 edges (measured on this repository's own index: four of five identical
  // default calls of `push` at depth 3 answered 200 edges in 2,489-16,635 ms
  // while the unbounded walk answered 509 in 2,854-4,755 ms with byte-identical
  // shapes) — and a paragraph in the docs is not a bound. These checks make the
  // policy load-bearing, and each one FAILS if the default is put back:
  //  · a default call publishes `timeBudgetMs: 0` (the applied bound is what the
  //    answer reports, so this reads the engine's decision, not a comment);
  //  · two identical default calls agree edge for edge, and agree with the same
  //    question asked explicitly unbounded;
  //  · a ceiling the CALLER sets is published as asked, and when it fires the
  //    answer declares a sample rather than a complete set;
  //  · a sampled answer is never LARGER than the complete one (the negative
  //    control that keeps the first checks from passing on a truncated answer).
  const edgeKeys = (r: Awaited<ReturnType<typeof graphTraversal>>): string[] =>
    [...r.callers, ...r.callees]
      // The edge no longer carries a bare `lineNumber`: M62.A1 moved every published
      // position into the address owner, so the key compares the ADDRESS. Reading the
      // removed field yielded `undefined` for every edge, which made this key blind to
      // exactly the difference (two rows on different call sites) it exists to see.
      .map((e) => `${e.relationshipType}|${e.from}->${e.to}|${e.callSite.kind}:${e.callSite.line ?? "null"}|${e.rowId ?? ""}`)
      .sort()
  const defaultA = await graphTraversal(projectId, "beta", { direction: "both", maxDepth: 3 })
  const defaultB = await graphTraversal(projectId, "beta", { direction: "both", maxDepth: 3 })
  const unbounded = await graphTraversal(projectId, "beta", { direction: "both", maxDepth: 3, timeBudgetMs: 0 })
  check(
    "D7: the DEFAULT asks for no clock bound (the applied budget is 0)",
    defaultA.summary.timeBudgetMs === 0 && defaultA.summary.timeBudgetExhausted === false,
    `summary.timeBudgetMs=${defaultA.summary.timeBudgetMs} exhausted=${defaultA.summary.timeBudgetExhausted}`,
  )
  check(
    "D7: two identical default calls agree edge for edge (reproducible without asking)",
    JSON.stringify(edgeKeys(defaultA)) === JSON.stringify(edgeKeys(defaultB)),
    `${edgeKeys(defaultA).length} vs ${edgeKeys(defaultB).length} edge(s)`,
  )
  check(
    "D7 negative control: the default is the SAME answer as asking for no bound explicitly",
    JSON.stringify(edgeKeys(defaultA)) === JSON.stringify(edgeKeys(unbounded)),
    `${edgeKeys(defaultA).length} vs ${edgeKeys(unbounded).length} edge(s)`,
  )
  const capped = await graphTraversal(projectId, "beta", { direction: "both", maxDepth: 3, timeBudgetMs: 1 })
  const cappedReasons = capped.summary.truncationReasons ?? []
  check(
    "D7: a ceiling the caller sets is published as asked, not silently raised",
    capped.summary.timeBudgetMs === 1,
    `requested 1 -> summary.timeBudgetMs=${capped.summary.timeBudgetMs}`,
  )
  check(
    "D7: a walk that hits its ceiling DECLARES a sample (truncated + the reason)",
    capped.summary.timeBudgetExhausted !== true ||
      (capped.summary.truncated === true && cappedReasons.includes("walk-time-budget-exhausted")),
    `fired=${capped.summary.timeBudgetExhausted} truncated=${capped.summary.truncated} reasons=${JSON.stringify(cappedReasons)} edges=${capped.callers.length + capped.callees.length}`,
  )
  check(
    "D7: a sampled answer is a SUBSET, never larger than the unbounded one",
    capped.callers.length + capped.callees.length <= unbounded.callers.length + unbounded.callees.length,
    `capped=${capped.callers.length + capped.callees.length} unbounded=${unbounded.callers.length + unbounded.callees.length}`,
  )

  // ── The DOOR, not only the engine (the per-tool gate used to call the engine
  // directly, so the handler's defaults, refusals and payload shape were outside
  // it). These run the same three layers the MCP server runs.
  const handlers = createToolHandlers() as unknown as Record<string, (args: Record<string, unknown>, ctx: unknown) => Promise<any>>
  const graphDescriptor = TOOL_DESCRIPTORS.find((d) => d.name === "bb_graph")!
  const door = async (args: Record<string, unknown>) => {
    try {
      const validated = validateToolArguments(graphDescriptor, args)
      const result = await handlers["bb_graph"]!(validated, { projectId, projectPath: root })
      const text = String(result?.content?.[0]?.text ?? "")
      if (result?.isError) return { ok: false as const, error: text }
      return { ok: true as const, json: flattenEnvelope(JSON.parse(text)) }
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) }
    }
  }
  const doorBlank = await door({ symbol: "   " })
  check(
    "door: a blank symbol is REFUSED instead of echoed back as a not-found scan",
    !doorBlank.ok && doorBlank.error.includes("requires symbol"),
    `door answered ${doorBlank.ok ? "a graph" : JSON.stringify(doorBlank.error)}`,
  )
  const doorFractionalDepth = await door({ symbol: "beta", maxDepth: 2.5 })
  check("door: a fractional maxDepth is refused, never floored", !doorFractionalDepth.ok && /whole number/.test(doorFractionalDepth.error), String(doorFractionalDepth.ok ? "accepted" : doorFractionalDepth.error))
  const doorFractionalEdges = await door({ symbol: "beta", maxEdges: 2.5 })
  check("door: a fractional maxEdges is refused, never floored", !doorFractionalEdges.ok && /whole number/.test(doorFractionalEdges.error), String(doorFractionalEdges.ok ? "accepted" : doorFractionalEdges.error))
  const doorDefault = await door({ symbol: "beta" })
  // D11 — the enrichment "why" reaches the DOOR. The stored metadata is what
  // explains a relationship (role, criticality, pattern, layer flow); if the
  // handler drops it, every explanation is invisible to the caller.
  const doorEnriched = await door({ symbol: "alpha", direction: "callees" })
  const enrichedEdges: any[] = doorEnriched.ok ? [...(doorEnriched.json.callers ?? []), ...(doorEnriched.json.callees ?? [])] : []
  const explainedEdge = enrichedEdges.find(
    (e) => e.enrichment && (typeof e.enrichment.role === "string" || typeof e.enrichment.criticality === "string"),
  )
  check(
    "D11: bb_graph edges expose the stored enrichment why (role/criticality + inferredAt)",
    Boolean(explainedEdge) && typeof explainedEdge.enrichment.inferredAt === "number",
    JSON.stringify(explainedEdge ?? enrichedEdges.slice(0, 2)),
  )
  const engineDefault = await graphTraversal(projectId, "beta", {})
  check(
    "door: an omitted maxDepth applies the DECLARED default (5) — the same default the engine uses",
    doorDefault.ok && doorDefault.json.summary.maxDepth === 5 && engineDefault.summary.maxDepth === 5,
    `door maxDepth=${(doorDefault as any).json?.summary?.maxDepth}, engine maxDepth=${engineDefault.summary.maxDepth}`,
  )
  const doorEdges = doorDefault.ok ? [...doorDefault.json.callers, ...doorDefault.json.callees] : []
  check(
    "door: every edge publishes the stored tier claim and resolution basis beside the derived tier",
    doorEdges.length > 0 && doorEdges.every((e: any) => "evidenceClass" in e && "targetBasis" in e && "rowId" in e),
    `${doorEdges.length} edge(s); fields=${JSON.stringify(Object.keys(doorEdges[0] ?? {}))}`,
  )

  // Same-line, two-member calls: two stored rows, two edges, no collapse.
  const sameLine = await door({ symbol: "Multi", direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
  const sameLineMembers = sameLine.ok ? sameLine.json.callers.map((e: any) => e.matchedMember?.name ?? null) : []
  check(
    "door: one source line calling two members of a class answers TWO caller edges (each naming its member), not one collapsed spelling variant",
    sameLine.ok && sameLine.json.callers.length === 2 && sameLineMembers.includes("a") && sameLineMembers.includes("b") && sameLine.json.summary.dedupedAtToolLayer.spellingVariantsCollapsed === 0,
    sameLine.ok ? `callers=${sameLine.json.callers.length} members=${JSON.stringify(sameLineMembers)} collapsed=${sameLine.json.summary.dedupedAtToolLayer.spellingVariantsCollapsed}` : sameLine.error,
  )

  // Not-found throws
  let threw = false
  try { await graphTraversal(projectId, "no_such_symbol_xyz", {}) } catch { threw = true }
  check("unknown symbol throws", threw)

  // ── GRPH-007: ONE OF N COPIES MUST NEVER READ AS THE WHOLE SET ────────────
  //
  // The fixture deliberately gains a SECOND `dupTarget` declaration (a symbol row
  // that shares a name with a real one). A bare-name question resolves to one by
  // gravity and, before GRPH-007, said nothing about the other — so "totalCallers"
  // was a fraction of the truth presented as a fact. Assert the DECLARATION, in
  // bb_impact's vocabulary, and that it is MEASURED rather than hardcoded.
  const dupRaw = await BrainDatabase.getRawInstance(projectId)
  // TWO copies from two real declarations, so the name is genuinely ambiguous in
  // the fixture (one insert would make the assertion vacuous, which is the
  // defect SYS-004 names).
  for (const [basis, suffix] of [["gammaJ", "12"], ["betaJ", "13"]] as const) {
    dupRaw
      .prepare(
        "INSERT INTO brain_symbol (id, project_id, file_id, name, symbol_type, line_start, line_end, complexity) " +
          "SELECT ?, s.project_id, s.file_id, 'dupTarget', s.symbol_type, s.line_start, s.line_end, 0 " +
          "FROM brain_symbol s WHERE s.project_id = ? AND s.name = ? LIMIT 1",
      )
      .run(`${projectId}:src/Chain.java:dupTarget:${suffix}`, projectId, basis)
  }
  const dupStoreCount = Number(
    (dupRaw.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ? AND name = 'dupTarget'").get(projectId) as any).c,
  )
  check("GRPH-007: the fixture really holds more than one copy (the assertion is not vacuous)", dupStoreCount > 1, `dupStoreCount=${dupStoreCount}`)
  const dupAnswer = await door({ symbol: "dupTarget", direction: "callers" })
  const dupSummary: any = dupAnswer.ok ? dupAnswer.json.summary : {}
  check(
    "GRPH-007: an ambiguous name publishes rootMatch in the shape bb_impact uses (requested/via/nameMatches)",
    dupSummary?.rootMatch?.requested === "dupTarget" &&
      typeof dupSummary?.rootMatch?.via === "string" &&
      dupSummary?.rootMatch?.nameMatches === dupStoreCount,
    JSON.stringify(dupSummary?.rootMatch),
  )
  check(
    "GRPH-007: the payload names the PICKED copy, so the answer is auditable and re-askable",
    typeof dupSummary?.rootMatch?.picked?.id === "string" && dupSummary.rootMatch.picked.id === dupSummary?.root?.id ||
      (dupAnswer.ok && dupSummary?.rootMatch?.picked?.id === dupAnswer.json.root?.id),
    JSON.stringify(dupSummary?.rootMatch?.picked),
  )
  check(
    "GRPH-007: scope declares the aggregation rule and that the name is ambiguous",
    dupSummary?.scope?.aggregation === "single-copy" && dupSummary?.scope?.ambiguousCrossCopies === true,
    JSON.stringify(dupSummary?.scope),
  )
  check(
    "GRPH-007: crossCopy publishes a denominator across copies (a count, never a silent union)",
    dupSummary?.crossCopy?.nameMatches === dupStoreCount &&
      typeof dupSummary?.crossCopy?.callersAcrossCopies === "number",
    JSON.stringify(dupSummary?.crossCopy),
  )
  // A unique name must NOT cry wolf: the declaration has to be quiet when there
  // is nothing to declare, or readers learn to ignore it.
  const uniqueAnswer = await door({ symbol: "gammaJ", direction: "callers" })
  const uniqueSummary: any = uniqueAnswer.ok ? uniqueAnswer.json.summary : {}
  check(
    "GRPH-007: a UNIQUE name declares nameMatches=1 and no cross-copy ambiguity",
    uniqueSummary?.rootMatch?.nameMatches === 1 &&
      uniqueSummary?.scope?.ambiguousCrossCopies === false &&
      uniqueSummary?.rootMatch?.disambiguatedBy === null,
    JSON.stringify({ rm: uniqueSummary?.rootMatch, scope: uniqueSummary?.scope }),
  )

  // ── GRPH-002: A KIND THAT WAS NEVER SEARCHED MUST NOT READ AS "NOTHING FOUND".
  //
  // The vocabulary validator accepts the stored ALIAS spellings (`call`,
  // `inherits`, `import`, `use`, `usage`, `reference`) because `canonicalKind`
  // deliberately folds them. That acceptance is right. The trap was that the SQL
  // then bound the RAW spelling, and no analyzer stores `call` — so
  // `relationshipTypes: ["call"]` validated, searched a spelling no row carries,
  // and answered `totalCallers: 0` while declaring it had searched `["call"]`.
  // The fixture below HAS a stored caller for the canonical kind, so a
  // raw-spelling binder is forced to answer 0 here: the assertion cannot pass by
  // the store being empty.
  const canonicalAliasAnswer = await door({ symbol: "gammaJ", direction: "callers", relationshipTypes: ["call"] })
  const aliasSummary: any = canonicalAliasAnswer.ok ? canonicalAliasAnswer.json.summary : {}
  const aliasEdgeCount = canonicalAliasAnswer.ok
    ? (canonicalAliasAnswer.json.data?.edges?.length ?? canonicalAliasAnswer.json.callers?.length ?? 0)
    : 0
  check(
    "GRPH-002: an alias kind is searched as its canonical kind (never answered as 'nothing found')",
    canonicalAliasAnswer.ok === true &&
      aliasSummary?.scope?.relationshipTypes?.includes("calls") === true &&
      aliasEdgeCount > 0,
    JSON.stringify({ scope: aliasSummary?.scope?.relationshipTypes, edges: aliasEdgeCount }),
  )
  // ── GRPH-004: A QUALIFIED SPELLING MUST RESOLVE, AND SAY WHICH STEP DID IT.
  //
  // The graph's resolver had three steps and no qualified one, so `Class.method`
  // — a spelling every sibling tool accepts and `resolveCrossLanguageName` has
  // five steps for — answered "Symbol not found" while the symbol was indexed and
  // its `qualified_name` was populated. The fixture's JVM chain declares its
  // calls inside classes, so a qualified spelling is expressible here.
  const qualifiedAnswer = await door({ symbol: "betaJ", direction: "callers" })
  const plainRoot = qualifiedAnswer.ok ? qualifiedAnswer.json.data?.root?.name ?? qualifiedAnswer.json.root?.name : null
  check(
    "GRPH-004: a bare name still resolves by the EXACT step (no regression)",
    qualifiedAnswer.ok === true && plainRoot === "betaJ",
    JSON.stringify({ root: plainRoot, via: qualifiedAnswer.ok ? qualifiedAnswer.json.summary?.rootMatch?.via : null }),
  )
  // A qualified spelling of the SAME symbol must reach the same root, and must
  // declare the `qualified` step rather than silently claiming `exact`.
  // The JVM analyzer stores `p.Chain.betaJ`, so THAT is the qualified spelling the
  // fixture can prove. The asked string must reach the bare-name root.
  const qualifiedDoor = await door({ symbol: "p.Chain.betaJ", direction: "callers" })
  const qualifiedVia = qualifiedDoor.ok ? qualifiedDoor.json.summary?.rootMatch?.via : null
  const qualifiedRoot = qualifiedDoor.ok ? qualifiedDoor.json.data?.root?.name ?? qualifiedDoor.json.root?.name : null
  check(
    "GRPH-004: a qualified spelling resolves to the owned symbol and DECLARES the qualified step",
    qualifiedDoor.ok === true && qualifiedRoot === "betaJ" && qualifiedVia === "qualified",
    JSON.stringify({ ok: qualifiedDoor.ok, root: qualifiedRoot, via: qualifiedVia }),
  )
  // And the OWNER#MEMBER form, which the shared splitter handles and a bare
  // `qualified_name` equality would not.
  const ownedDoor = await door({ symbol: "Chain#betaJ", direction: "callers" })
  const ownedVia = ownedDoor.ok ? ownedDoor.json.summary?.rootMatch?.via : null
  const ownedRoot = ownedDoor.ok ? ownedDoor.json.data?.root?.name ?? ownedDoor.json.root?.name : null
  check(
    "GRPH-004: an Owner#member spelling resolves through the ownership edge",
    ownedDoor.ok === true && ownedRoot === "betaJ" && ownedVia === "qualified",
    JSON.stringify({ ok: ownedDoor.ok, root: ownedRoot, via: ownedVia }),
  )

  // The refusal stays a REFUSAL: a name that is no kind at all must not come
  // back as an empty set that reads as evidence about the graph.
  const bogusKindAnswer = await door({ symbol: "gammaJ", direction: "callers", relationshipTypes: ["knex"] })
  check(
    "GRPH-002: a name that is not a relationship kind is REFUSED, never 'searched, nothing found'",
    bogusKindAnswer.ok === false && /not a relationship kind/i.test(bogusKindAnswer.error ?? ""),
    String(bogusKindAnswer.ok ? "accepted an unknown kind" : bogusKindAnswer.error).slice(0, 140),
  )
} catch (error) {
  check("graph session", false, error instanceof Error ? (error.stack ?? error.message) : String(error))
} finally {
  rmSync(root, { recursive: true, force: true })
  rmSync(path.dirname(BrainDatabase.getDbPath(projectId)), { recursive: true, force: true })
}

console.log(failures === 0 ? "\nGRAPH: PASS" : "\nGRAPH: " + failures + " FAILURES")
process.exit(failures > 0 ? 1 : 0)
