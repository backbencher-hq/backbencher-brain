// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the handler for bb_graph: it validates the request,
// calls the graph engine, and renders the answer as one self-contained payload
// (root, edges with their evidence basis, summary declarations, provenance).
// WHICH TOOL IT SERVES — bb_graph (mutability read, requiresIndex true,
// modes: graph).
// WHY IT IS SHAPED THIS WAY — the engine answers with facts about stored rows;
// this file must not add claims the engine did not make and must not drop facts
// a reader needs to audit one. Every optional argument is validated here before
// it can reach SQL (an unknown direction or a fractional depth would otherwise
// produce a silently different traversal), defaults are the ones the descriptor
// and the docs publish, and each edge keeps its stored tier claim
// (`evidenceClass`) and resolution basis (`targetBasis`) beside the derived
// `tier` so a reader can tell a stored classification from a derived one.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_graph.md,
// validation/tools/bb_graph/** (AUDIT.md, LATENCY.json, probe.ts),
// gates: bun run script/verify-graph.ts,
//        bun run script/m65/verify-graph-blindspots.ts,
//        npx tsx script/m65/verify-graph-plan.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_graph/descriptor.ts
// (schema, defaults, prose), script/tool-docs/curation/bb_graph.ts, and the
// generated page (regenerate with `--only bb_graph --write`).
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, the
// read/write boundary (this tool reads and never writes), the graph engine's
// owner-cascade semantics, and the no-regex policy: no regex is used here.
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolHandler } from "../shared"
import { boundedResult, textResult } from "../shared"
import { graphTraversal } from "../../../intelligence/graph/graph-engine"
import { BrainDatabase } from "../../../brain/database"
import { resolveRowsFreshnessDetailed, buildStalenessEnvelope } from "../../../brain/freshness"
// The ONE owner of the evidence-tier vocabulary and derivation. The answer must
// call it rather than re-derive a tier, so the tool and the editor cannot
// disagree about the same stored row.
import { classifyTier, isDeclaredTier } from "../../../lsp/evidence_tier"

/** The tool's declared depth default. The engine's own default is the same
 *  number, so the agent door and the editor door answer the same graph when the
 *  caller omits the option: one engine, one default. */
const DEFAULT_MAX_DEPTH = 5
const MAX_DEPTH = 10
const MAX_EDGE_LIMIT = 5000
const MAX_EDGES = 5000

/** True when a value is a whole number inside [min, max]. A fractional depth or
 *  size is refused rather than floored: the editor door refuses the same value,
 *  and a silently floored bound is a bound the caller did not ask for. */
function wholeNumber(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max
}

/** Strip a symbol id's constant project prefix.
 *
 * A symbol id is `<projectHash40>:<path>:<name>:<line>`, and the hash is the
 * same for every symbol in one answer, so the per-edge copy would repeat it on
 * both endpoints of every edge. The rendered id stays a complete handle:
 * prepend the hash from `root.id` to recover the stored id. Only a first
 * segment that is exactly 40 lowercase hex characters is stripped, so an
 * `ext:` node and a foreign id shape come back untouched. Checked character by
 * character — a pattern match is not needed to compare one string to a
 * character set.
 */
const HEX_DIGITS = "0123456789abcdef"
function isFortyLowerHex(value: string): boolean {
  if (value.length !== 40) return false
  for (let i = 0; i < value.length; i++) {
    if (!HEX_DIGITS.includes(value[i]!)) return false
  }
  return true
}
function compactId(id: string): string {
  if (typeof id !== "string" || id.length <= 41) return id
  const at = id.indexOf(":")
  if (at !== 40 || !isFortyLowerHex(id.slice(0, at))) return id
  return id.slice(at + 1)
}

/** Strip a stored relationship id's constant prefix.
 *
 * A stored id is `<projectHash>:rel:<projectHash>:<sourceSymbolId>:<kind>:<n>`.
 * The leading `<projectHash>:rel:` is a constant within one answer and the hash
 * is already readable from every symbol id here, so it is dropped and the
 * remainder is still a complete handle: `<projectHash>:rel:` followed by this
 * string is the stored id. Anything not shaped that way is returned untouched. */
function compactRowId(rowId: unknown): string | null {
  if (typeof rowId !== "string" || rowId.length === 0) return null
  const marker = ":rel:"
  const at = rowId.indexOf(marker)
  if (at <= 0) return rowId
  const projectHash = rowId.slice(0, at)
  const rest = rowId.slice(at + marker.length)
  if (!rest.startsWith(projectHash + ":")) return rowId
  return rest
}

/**
 * Why a walk bound floors the counts, expressed ONCE so a new bound cannot be
 * forgotten (GRPH-009, GRPH-012).
 *
 * `totalsAreLowerBounds` answers one question: "did anything cut the walk, so
 * that `totalCallers`/`totalCallees` are floors rather than censuses?" The
 * engine knows four answers and published two of them in this flag. Rather than
 * list the flags it does publish — a chain that silently omits the fifth bound
 * someone adds — this reads `truncationReasons`, the ONE list every bound already
 * appends to through the engine's `noteReason`. A bound that is not in this list
 * is not a truncation at all, so the list is the correct and complete source.
 *
 * Two exclusions, both deliberate:
 *
 *  - `payload-byte-budget-exhausted` cuts the TRANSPORT, not the walk. W20 keeps
 *    the engine total intact across a byte cut precisely so a reader can see
 *    "1,000 edges, 63 delivered"; treating it as a walk bound would turn every
 *    byte-truncated answer into a floor and erase the distinction that fix made.
 *  - An empty or absent reason list means nothing was cut, so the counts are
 *    exact and the flag must stay false. Everything here derives from that list,
 *    so a row with no bounds can never be promoted to a floor.
 */
function walkBoundFloorsCounts(summary: Record<string, any> | undefined): boolean {
  if (!summary) return false
  // A flag the engine set from a path it alone can see stays authoritative.
  if (summary.totalsAreLowerBounds === true) return true
  const reasons: unknown[] = Array.isArray(summary.truncationReasons) ? summary.truncationReasons : []
  for (const raw of reasons) {
    const reason = String(raw)
    // The byte budget is a transport bound: the engine's total survives it.
    if (reason === "payload-byte-budget-exhausted") continue
    // Every remaining reason names a WALK bound — the site clips
    // (`*-site-limit*`), the clock (`walk-time-budget-exhausted`), the fan-out
    // budgets (`*-budget-exhausted`) and the whole-answer cap
    // (`total-edge-limit`). Any of them withheld edges from the walk, so the
    // published totals are floors.
    return true
  }
  return false
}

export const handler: ToolHandler = async (args, { projectId }) => {
    const symbol = String(args.symbol ?? "").trim()
    if (!symbol) return textResult("bb_graph requires symbol", true)

    const maxDepth = args.maxDepth === undefined ? DEFAULT_MAX_DEPTH : Number(args.maxDepth)
    if (!wholeNumber(maxDepth, 1, MAX_DEPTH)) {
      return textResult(`bb_graph maxDepth must be a whole number between 1 and ${MAX_DEPTH}`, true)
    }
    const edgeLimitArg = args.edgeLimit === undefined ? undefined : Number(args.edgeLimit)
    if (edgeLimitArg !== undefined && !wholeNumber(edgeLimitArg, 1, MAX_EDGE_LIMIT)) {
      return textResult(`bb_graph edgeLimit must be a whole number between 1 and ${MAX_EDGE_LIMIT}`, true)
    }
    const directionArg = args.direction === undefined ? undefined : String(args.direction)
    if (directionArg !== undefined && directionArg !== "callers" && directionArg !== "callees" && directionArg !== "both") {
      return textResult("bb_graph direction must be one of: callers, callees, both", true)
    }
    const relTypesArg = args.relationshipTypes === undefined ? undefined : (args.relationshipTypes as unknown[]).map((t) => String(t))
    if (relTypesArg !== undefined && relTypesArg.length === 0) {
      return textResult("bb_graph relationshipTypes must name at least one relationship kind", true)
    }
    const crossLangArg = args.includeCrossLanguage === undefined ? undefined : args.includeCrossLanguage !== false
    // OPT-IN bridge plane. A non-boolean is REFUSED (like includeTests in
    // bb_analyze), not coerced: `includeBridges: "false"` must not silently
    // mean true.
    if (args.includeBridges !== undefined && typeof args.includeBridges !== "boolean") {
      return textResult("bb_graph includeBridges must be a boolean", true)
    }
    const includeBridgesArg = args.includeBridges === true
    // The one bound that is a function of the clock. It is exposed because it is
    // the one bound that can be turned off: 0 is how a caller says "I accept the
    // runtime and I need a reproducible answer".
    const timeBudgetArg = args.timeBudgetMs === undefined ? undefined : Number(args.timeBudgetMs)
    if (timeBudgetArg !== undefined && (!Number.isFinite(timeBudgetArg) || timeBudgetArg < 0)) {
      return textResult("bb_graph timeBudgetMs must be a non-negative number (0 disables the bound)", true)
    }
    const maxEdgesArg = args.maxEdges === undefined ? undefined : Number(args.maxEdges)
    if (maxEdgesArg !== undefined && !wholeNumber(maxEdgesArg, 1, MAX_EDGES)) {
      return textResult(`bb_graph maxEdges must be a whole number between 1 and ${MAX_EDGES}`, true)
    }

    let result
    try {
      result = await graphTraversal(projectId as any, symbol, {
        rootFile: typeof args.file === "string" ? args.file.trim() || undefined : undefined,
        maxDepth,
        edgeLimit: edgeLimitArg,
        maxEdges: maxEdgesArg,
        timeBudgetMs: timeBudgetArg,
        direction: directionArg as any,
        relationshipTypes: relTypesArg,
        includeCrossLanguage: crossLangArg,
        includeBridges: includeBridgesArg,
      })
    } catch (error) {
      return textResult(`bb_graph: ${error instanceof Error ? error.message : String(error)}`, true)
    }

    // ── GRPH-006: THE TIER IS THE OWNER'S ANSWER, FROM THE OWNER'S INPUTS ───
    //
    // The tier used to be derived here from `(kind, confidence, evidenceClass)`
    // only, while `classifyTier` — the ONE derivation every other surface calls —
    // also reads `bindingBasis` and `bridgeMechanism`. Those two are not
    // decoration: a stored bridge mechanism (import-path, include-chain, ffi,
    // subprocess, generated-code, http-contract) OUTRANKS a `name-only` binding
    // stamp, and `bindingBasis: "name-only"` floors a row to `inferred` whatever
    // its kind says. Deriving from a subset therefore produced a DIFFERENT tier
    // for the same stored row, which is the two-derivations bug class (§0.8b).
    //
    // Measured on the SampleApp index before this fix: of 4,000 sampled rows, the
    // 4 cross-language rows were ALL tiered differently — `bb_graph` said
    // `inferred` where `bb_cross_language` said `import_based` / `structural`,
    // because the mechanism that proved the bridge never reached the rule. A
    // caller choosing between two answers about one edge had no way to know
    // which surface was right.
    //
    // `storedTierClaim` is published beside the derived tier so a reader can see
    // WHICH STEP decided it: a declared vocabulary member that the derivation
    // used, or null when the row's own kind/confidence/mechanism decided.
    // The declared vocabulary lives in src/lsp/evidence_tier (EVIDENCE_TIERS +
    // isDeclaredTier) — not in a second Set here. A local copy drifts from the
    // owner the moment the vocabulary is extended, which is exactly what U2 P1
    // (script/m28/verify-surface-parity) convicts: "inline tier-vocabulary array".
    const STORED_TIER_CLAIM = { has: (label: string) => isDeclaredTier(label) }
    const tierFor = (e: {
      relationshipType: string
      confidence: number | null
      bridgeMechanism?: string | null
      metadata?: { evidenceClass?: string | null; bindingBasis?: string | null }
    }): string =>
      classifyTier({
        relationshipType: e.relationshipType,
        confidence: e.confidence ?? null,
        evidenceClass: e.metadata?.evidenceClass ?? null,
        // The two inputs the rule needs and this call used to omit. Undefined is
        // "not stored", which is what `classifyTier` is written to accept.
        bindingBasis: e.metadata?.bindingBasis ?? null,
        bridgeMechanism: e.bridgeMechanism ?? null,
      })

    // ENDPOINTS ARE A NODE TABLE, NOT A PER-EDGE COPY. Every edge used to inline
    // a full `{id,name,symbolType,file,line,isExternal}` object for BOTH endpoints,
    // so a hub answer repeated the same symbol once per incident edge (measured:
    // 466-caller + 377-callee = 822,916 bytes of edge JSON). The edge now carries
    // the endpoint's id and the answer carries one `data.nodes` table; the EDGE SET
    // and its order are unchanged — only the representation is deduped.
    const nodesById: Record<string, { name: string; symbolType: string; file: string; line: number; isExternal: boolean }> = {}
    const describeId = (id: string): string | null => {
      const n = (result.nodes as Record<string, any> | undefined)?.[id]
      if (!n) return null
      const compact = compactId(n.id)
      if (!nodesById[compact]) nodesById[compact] = { name: n.name, symbolType: n.symbolType, file: n.file, line: n.line, isExternal: n.isExternal === true }
      return compact
    }

    const edgesOf = (list: any[], direction: "caller" | "callee") =>
      list.map((e) => ({
        direction,
        from: describeId(e.from),
        to: describeId(e.to),
        relationshipType: e.relationshipType,
        confidence: e.confidence,
        tier: tierFor(e),
        // The stored classification when the index made one. Null means the tier
        // above was DERIVED from the stored kind and confidence — a reader can
        // tell a stored claim from a derivation without a second query.
        evidenceClass: e.metadata?.evidenceClass ?? null,
        // ── GRPH-006: WHICH STEP DECIDED THE TIER, so the tier is auditable ──
        //
        // `classifyTier` has four inputs and a precedence order; a bare tier
        // string does not say which one won. These three say:
        //   storedTierClaim   the stored evidenceClass, but only when it IS a
        //                     member of the declared vocabulary (a legacy
        //                     `indexed` label is not a tier claim and this is
        //                     null for it, matching the derivation).
        //   bindingBasis      the stored P0-2 basis; `name-only` is why a row
        //                     floors to `inferred` whatever else it carries.
        //   resolutionBasis   the stored resolution basis of the endpoint this
        //                     direction is about (the descriptor's "resolution
        //                     basis behind each tier"), read from the row.
        ...((e.metadata?.evidenceClass && STORED_TIER_CLAIM.has(e.metadata.evidenceClass))
          ? { storedTierClaim: e.metadata.evidenceClass }
          : { storedTierClaim: null }),
        bindingBasis: e.metadata?.bindingBasis ?? null,
        resolutionBasis: e.targetBasis ?? null,
        // The mechanism that PROVED the bridge when one did, which is the input
        // that outranks everything else in the ladder and was invisible before.
        tierMechanism: e.bridge ?? e.bridgeMechanism ?? null,
        // The stored enrichment "why" (role, pattern, layerFlow, criticality,
        // frequency and the inferredAt marker), nested exactly as the graph engine
        // parsed it. Absent when the row carries no enrichment; nothing is inferred
        // at read time.
        ...(e.metadata?.enrichment ? { enrichment: e.metadata.enrichment } : {}),
        ...(e.metadata?.method === "regex" ? { extractionMethod: "regex" } : {}),
        isCrossLanguage: e.isCrossLanguage === true,
        bridgeMechanism: e.bridge ?? e.bridgeMechanism ?? null,
        depth: e.depth,
        callSite: e.callSite ?? null,
        ...(e.metadata?.callSiteStartIndex !== undefined ? { callSiteStartIndex: e.metadata.callSiteStartIndex } : {}),
        // Whether the edge is about the symbol that was asked for, or about one of
        // its members folded on by the owner cascade. `matchedMember` names the
        // member the stored row actually referenced, which is what makes the
        // documented superset reducible to the exact set.
        match: e.targetMatch ?? e.sourceMatch ?? null,
        matchedMember: e.matchedMember ?? null,
        // Why the target may claim this identity, from the stored row:
        // `symbol` = a stored declaration, `external`/`unresolved` = a name the
        // index could not attach. Never inferred here.
        targetBasis: e.targetBasis ?? null,
        // The stored brain_relationship row this edge traces to, so every claim is
        // auditable against the index.
        rowId: compactRowId(e.rowId),
        // ── OPT-IN BRIDGE PLANE ────────────────────────────────────────────
        //
        // Present ONLY on a `bridge` edge (includeBridges: true). A bridge
        // edge traces to a stored `brain_bridge_link` row, not to
        // `brain_relationship`, and carries the link's own columns: mechanism,
        // contract key, cardinality, the matched endpoint and the fact witness.
        // Absent on every call-graph edge, so a consumer can subtract bridge
        // edges by `relationshipType === "bridge"` or by these fields' presence.
        ...(e.relationshipType === "bridge"
          ? {
              bridgeLinkId: e.bridgeLinkId ?? null,
              contractKey: e.contractKey ?? null,
              cardinality: e.cardinality ?? null,
              bridgeEndpoint: e.bridgeEndpoint ?? null,
              bridgeFactId: e.bridgeFactId ?? null,
              bridgeWitness: e.bridgeWitness ?? null,
              bridgeFactLine: e.bridgeFactLine ?? null,
            }
          : {}),
      }))

    const callerEdges = edgesOf(result.callers as any[], "caller")
    const calleeEdges = edgesOf(result.callees as any[], "callee")
    const root = {
        id: result.root?.id,
        name: result.root?.name,
        symbolType: result.root?.symbolType ?? null,
        file: result.root?.file ?? null,
        line: result.root?.line ?? null,
        filePath: result.root?.filePath ?? null,
        // How many stored symbols this name resolved among. A name is not a unique
        // identifier, and when this is > 1 the graph below is about ONE of them.
        candidates: result.rootCandidates ?? 1,
        // WHICH step resolved the name: `containment` means the answer is about a
        // symbol whose name CONTAINS the one asked for, so the name was not itself
        // a symbol.
        match: result.rootMatch ?? null,
    }
    const summary = {
        // ── GRPH-007 (SYS-010): WHICH SYMBOL THIS ANSWER IS ABOUT ─────────────
        //
        // Every count below describes ONE stored symbol. Measured on the
        // SampleApp index before this row: `{symbol:"dispose"}` answered
        // `totalCallers: 242` for one of **222** stored symbols named `dispose`,
        // with no field anywhere saying so — while `bb_impact` on the same index
        // published `nameMatches: 222` and `bb_doc` said "union of 199 indexed
        // symbols: their claims are not interchangeable".
        //
        // `rootMatch` uses `bb_impact`'s vocabulary (`requested`/`via`/
        // `nameMatches`) rather than inventing a second one: two tools answering
        // "which symbol did this name mean?" must answer in the same words. It
        // adds `picked` (which copy, so the answer is auditable and re-askable
        // with `file`) and `disambiguatedBy` (whether the request or the
        // ranking made the choice).
        //
        // `scope` names the aggregation rule, so "242" is never read as the
        // name's total. `crossCopy` gives the denominator across copies: the
        // number the answer was silently a fraction of. Neither unions the other
        // copies' edges into `callers`/`callees` — 222 unrelated `dispose`
        // methods are not one dependent set, and summing them would present a
        // symbol that does not exist.
        rootMatch: result.rootResolution ?? null,
        // RETURNED counts; `truncated`, `edgeLimit` and `callersIfUncapped` are
        // what tell a reader whether they hold the whole set.
        totalCallers: result.summary?.totalCallers ?? result.callers.length,
        totalCallees: result.summary?.totalCallees ?? result.callees.length,
        // What the walk actually reached, beside the cap it was allowed. A leaf
        // with no edges did not reach depth 3 just because 3 was permitted.
        maxDepthReached: result.summary?.maxDepthReached ?? null,
        maxDepth: result.summary?.maxDepth ?? null,
        // SYS-004/GRPH-001 — the engine computed this and the projection DROPPED
        // it, so a `maxDepth:1` answer could not say "the store goes deeper".
        // It is the property of the QUESTION, not of the answer's completeness:
        // nothing inside the requested scope was withheld, so it is published
        // beside `maxDepth`/`maxDepthReached` and never as `truncated`.
        // Measured on SampleApp: 54 callers at maxDepth:1 vs 195 at maxDepth:3,
        // both answering `truncated:false` with no way to tell which was capped.
        depthCapped: result.summary?.depthCapped === true,
        crossLanguageEdges: result.summary?.crossLanguageEdges ?? 0,
        // Rows removed by the noise policy and by the includeCrossLanguage request.
        // Filters, not bounds: they leave a number so an empty set beside a
        // non-zero count is read as a policy or a request, never as an empty store.
        noiseFiltered: result.summary?.noiseFiltered ?? { callers: 0, callees: 0 },
        // Rows that NAME this symbol but carry no source symbol, so no traversal
        // can show them in either direction. `null` = not counted, never zero.
        unattributed: result.summary?.unattributed ?? null,
        crossLanguageExcluded: result.summary?.crossLanguageExcluded ?? { callers: 0, callees: 0 },
        // OPT-IN BRIDGE PLANE declarations. `bridgesIncluded: false` means the
        // plane was NOT searched (the default), so `bridgeEdges: 0` is not "no
        // bridges exist" — `bridgeEdgesExcluded.notSearched` says so.
        bridgesIncluded: result.summary?.bridgesIncluded === true,
        bridgeEdges: result.summary?.bridgeEdges ?? 0,
        bridgeEdgesExcluded: result.summary?.bridgeEdgesExcluded ?? { notSearched: true, noMatchingLink: false, bridgesInStore: null, bridgesNotEmitted: 0, storeReadable: false },
        // A DECLARED BOUND bit only: a filter is a request and reports through
        // filterNarrowed/filterReason below, never here.
        truncated: result.summary?.truncated === true,
        truncationReason: result.summary?.truncationReason ?? null,
        truncationReasons: result.summary?.truncationReasons ?? [],
        filterNarrowed: result.summary?.filterNarrowed === true,
        filterReason: result.summary?.filterReason ?? null,
        // The per-query site limit and the whole-answer limit in force, and which
        // fired. A requested maxEdges below edgeLimit is honored, not raised.
        edgeLimit: result.summary?.edgeLimit ?? null,
        maxEdges: result.summary?.maxEdges ?? null,
        // The walk-time bound and whether it fired: the one bound whose result can
        // legitimately differ between two identical calls.
        timeBudgetMs: result.summary?.timeBudgetMs ?? null,
        timeBudgetExhausted: result.summary?.timeBudgetExhausted === true,
        totalEdgeLimitReached: result.summary?.totalEdgeLimitReached === true,
        cappedQueries: result.summary?.cappedQueries ?? 0,
        callersIfUncapped: result.summary?.callersIfUncapped ?? null,
        calleesIfUncapped: result.summary?.calleesIfUncapped ?? null,
        // A CLOCK THAT FIRED MAKES THE COUNTS FLOORS. `totalsAreLowerBounds`
        // says "a bound fired, so the counts are floors", and a walk that
        // stopped on `timeBudgetMs` returns a SAMPLE — so the clock belongs in
        // this flag exactly like a site clip does. It was missing: measured on
        // the 1,981-file bettercap index, `{"symbol":"Run","timeBudgetMs":1}`
        // published `totalCallers: 1` against an unbounded 425 with
        // `totalsAreLowerBounds: false`, i.e. a sample presented as a census,
        // and the same on 4 of 4 further symbols. The engine derives the flag
        // from its clip paths only, so the fact is completed here, at the
        // surface that publishes it, rather than by reaching into a shared
        // engine three other tools also call.
        // ── ANY BOUND THAT CUT THE WALK MAKES THE COUNTS FLOORS ─────────────
        //
        // `totalsAreLowerBounds` means "a bound fired, so these counts are
        // floors, not censuses". FOUR things can cut the walk, and the engine
        // reported only two of them in this flag — it sets it from its site
        // clips and the counting-scan ceiling, and left three out (`graph-engine.ts`
        // writes it at :1176, :1365 and :1640 only):
        //
        //   site clip        caller-site-limit / callee-site-limit(-at-depth)  set by the engine
        //   wall clock       walk-time-budget-exhausted                        MISSED (GRPH-009)
        //   fan-out budget   caller-budget-exhausted / callee-budget-exhausted MISSED (GRPH-012)
        //   whole-answer cap total-edge-limit                                  MISSED (GRPH-012)
        //
        // Measured on the 1,981-file bettercap index, each presented a floor as a
        // census: the clock answered `totalCallers: 1` against an unbounded 425;
        // the fan-out budget answered 554 against 2,072; `maxEdges: 20` answered
        // exactly 20 and `maxEdges: 500` exactly 500, tracking the cap.
        //
        // The derivation below is ONE predicate over the reasons the answer
        // ALREADY publishes, not a chain of `||` flags. That is the point: a
        // fifth bound joins this rule by publishing its truncation reason, and
        // cannot be forgotten here the way these three were. `truncationReasons`
        // is the single list every bound already writes to (the engine's
        // `noteReason`), so it is the one channel that cannot disagree with
        // itself.
        //
        // `payload-byte-budget-exhausted` is deliberately EXCLUDED: it cuts the
        // TRANSPORT, not the walk, and W20 exists precisely so the engine total
        // survives it. Counting it would make every byte-cut answer a floor and
        // destroy the distinction that fix established — a truncation is not a
        // reason to distrust a number that was computed in full.
        totalsAreLowerBounds: walkBoundFloorsCounts(result.summary),
        // DEPTH 0 only: how much of the answer is about the symbol that was asked
        // for, and how much the owner cascade folded in from its members. Edges at
        // depth >= 1 are about discovered symbols and are counted as `deeper*`, so
        // exact + cascaded + deeper is the edges returned for that direction.
        exactCallers: result.summary?.exactCallers ?? 0,
        cascadedCallers: result.summary?.cascadedCallers ?? 0,
        exactCallees: result.summary?.exactCallees ?? 0,
        cascadedCallees: result.summary?.cascadedCallees ?? 0,
        deeperCallers: result.summary?.deeperCallers ?? 0,
        deeperCallees: result.summary?.deeperCallees ?? 0,
        // The fan-out bound in force and whether it bit.
        callerBudget: result.summary?.callerBudget ?? 0,
        calleeBudget: result.summary?.calleeBudget ?? 0,
        callerBudgetExhausted: result.summary?.callerBudgetExhausted === true,
        calleeBudgetExhausted: result.summary?.calleeBudgetExhausted === true,
        // Rows present in BOTH lists: one relationship seen from two ends, so
        // totalCallers + totalCallees overstates distinct rows by exactly this.
        edgesInBothDirections: result.summary?.edgesInBothDirections ?? 0,
        // The composition of the returned edges, the order kinds survive a cap in,
        // and — through scope below — the kinds actually searched.
        edgesByType: result.summary?.edgesByType ?? {},
        edgeKindPriority: result.summary?.edgeKindPriority ?? [],
        dedupedAtToolLayer: result.summary?.dedupedAtToolLayer ?? { cascadeRepeatsCollapsed: 0, spellingVariantsCollapsed: 0 },
        scope: {
          direction: directionArg ?? "both",
          // The engine's RESOLVED list, not a copy of a default kept here.
          relationshipTypes: result.summary?.relationshipTypesUsed ?? [],
          includeCrossLanguage: crossLangArg !== false,
          includeBridges: includeBridgesArg,
          // GRPH-007: WHOSE edges these are, and how much of the name they cover.
          // `aggregation` names the rule (`single-copy` = the picked root's own
          // edge sets; the copies are counted, never unioned), and
          // `ambiguousCrossCopies` says whether the name had more than one
          // stored symbol. A reader that sees `true` knows every total here is
          // one copy's before reading any of them.
          aggregation: result.summary?.scope?.aggregation ?? "single-copy",
          ambiguousCrossCopies: result.summary?.scope?.ambiguousCrossCopies === true,
        },
        // The denominator: what the other copies hold, over the same kinds and
        // the same depth-0 rule. A COUNT, never a union.
        crossCopy: result.summary?.crossCopy ?? null,
      }
    // RETURNED counts are the rows this answer carries; the node table is the
    // deduped endpoint set. Both are declared in the summary so the representation
    // change (per-edge endpoint copies -> node table) cannot change what a reader
    // counts: the edge SET and order are unchanged, only the encoding is deduped.
    Object.assign(summary, {
      // ── W20: WHICH COUNT IS WHICH, DECLARED ─────────────────────────────
      //
      // `totalCallers` used to be `callerEdges.length` — the RETURNED edges after
      // dedup and pruning — while `exactCallers`/`cascadedCallers`/`deeperCallers`
      // came from the engine's emission loop. The contract in contracts.ts
      // promised `exact + cascaded + deeper === totalCallers` and the payload
      // broke it: bb_graph on UniversalSymbol returned totalCallers 117 beside
      // exactCallers 200 and deeperCallers 800.
      //
      // The engine now publishes the sum it actually counted, and it wins. The
      // returned-edge count keeps its own honest name, because it is a different
      // and also useful number: how many rows THIS answer carries.
      totalCallers: result.summary?.totalCallers ?? callerEdges.length,
      totalCallees: result.summary?.totalCallees ?? calleeEdges.length,
      returnedCallers: callerEdges.length,
      returnedCallees: calleeEdges.length,
      returnedEdges: callerEdges.length + calleeEdges.length,
      nodes: Object.keys(nodesById).length,
    })
    const nodes: Record<string, any> = {}
    for (const edge of [...callerEdges, ...calleeEdges]) {
      for (const endpoint of [edge.from, edge.to]) {
        if (typeof endpoint === "string" && nodesById[endpoint] && !nodes[endpoint]) nodes[endpoint] = nodesById[endpoint]
      }
    }
    // ── L9: DECLARE FRESHNESS ON THE ANSWER ──────────────────────────────────
    //
    // This was the ONE read tool that declared no freshness at all — its payload
    // had exactly two top-level keys, `summary` and `data`, and the string "stale"
    // did not appear in this file (measured; docs/index-integrity/DEFECT-LEDGER.md
    // L9). So a graph answer computed from a file that has changed on disk since it
    // was indexed was byte-indistinguishable from a fresh one, on precisely the tool
    // an agent reaches for to answer a BINDING question ("who calls this"), whose
    // correctness is the most sensitive to a stale parse.
    //
    // The engine already knows which files the answer touches (every node carries
    // its `file`), so this costs a stat per distinct file — the same work
    // `bb_impact` and `bb_analyze` pay on the same rows, using the same resolver and
    // the same envelope shape, so the three tools cannot disagree about staleness of
    // the same file.
    //
    // A failure here must never fail the graph: freshness is a declaration ABOUT the
    // answer, and an answer that cannot be dated is still an answer (it is reported
    // as `null`, which is the declared "could not check" state, never "fresh").
    let freshness: ReturnType<typeof buildStalenessEnvelope> | null = null
    let staleEdges = 0
    try {
      const raw = await BrainDatabase.getRawInstance(projectId as any, { readonly: true })
      const files = new Map<string, string | null>()
      for (const node of Object.values(nodesById)) {
        const p = node.file
        if (!p) continue
        if (!files.has(p)) files.set(p, null)
      }
      const paths = [...files.keys()]
      if (paths.length > 0) {
        const rows = raw
          .prepare(
            // BOTH spellings are matched, because the graph engine's nodes carry the
            // RELATIVE path (`src/util.ts`) while `brain_file` keys `path` as an
            // ABSOLUTE one. Matching only `path` marked every touched file "missing"
            // — measured on a 2-file fixture: freshness said `missing: 2, staleRatio:
            // 1` for a freshly indexed project. A staleness block that says everything
            // is missing on a clean index is worse than no block: it trains the reader
            // to ignore it.
            `SELECT id, path, relative_path FROM brain_file WHERE project_id = ? AND (path IN (${paths.map(() => "?").join(",")}) OR relative_path IN (${paths.map(() => "?").join(",")}))`,
          )
          .all(projectId, ...paths, ...paths) as Array<{ id: string; path: string; relative_path: string }>
        const idByPath = new Map<string, string>()
        for (const r of rows) {
          idByPath.set(r.path, r.id)
          idByPath.set(r.relative_path, r.id)
        }
        const fileRows = paths.map((p) => ({ fileId: idByPath.get(p) ?? null, filePath: p }))
        const detail = resolveRowsFreshnessDetailed(raw as any, projectId as string, fileRows)
        freshness = buildStalenessEnvelope(detail.summary, { kind: "dir" })
        // Per-edge staleness, and the graph-engine edges carry the node's file, so
        // an edge touching a stale file is flagged rather than silently included.
        const stalePaths = new Set(paths.filter((p) => {
          const id = idByPath.get(p)
          return id ? detail.statuses.get(id) !== "fresh" : true
        }))
        const flag = (list: any[]) => {
          for (const e of list) {
            const toFile = (id: string | null) => (id ? nodesById[id]?.file ?? null : null)
            const touched = [toFile(e.from), toFile(e.to)].filter(Boolean) as string[]
            ;(e as any).stale = touched.length > 0 ? touched.some((f) => stalePaths.has(f)) : null
            if ((e as any).stale === true) staleEdges++
          }
        }
        flag(callerEdges)
        flag(calleeEdges)
      }
    } catch {
      // Declared unknown, not fresh. `null` is the third state this product already
      // uses for "we could not check".
      freshness = null
    }
    // The block rides `summary`, beside `truncated`/`edgeLimit`, because it is a
    // DECLARATION about the answer rather than content of it — the same placement
    // `bb_impact` uses.
    ;(summary as any).freshness = freshness
    ;(summary as any).staleEdges = staleEdges
    return boundedResult(summary, { root, callers: callerEdges, callees: calleeEdges, nodes, provenance: result.provenance ?? null }, {
      onTruncate: (data) => {
        // Rebuild the node table from the rows that survived: a dropped edge must
        // not leave its endpoints counted as returned symbols.
        const kept = [...((data.callers as any[]) ?? []), ...((data.callees as any[]) ?? [])]
        const keepIds = new Set<string>()
        for (const edge of kept) {
          if (typeof edge.from === "string") keepIds.add(edge.from)
          if (typeof edge.to === "string") keepIds.add(edge.to)
        }
        const pruned: Record<string, any> = {}
        for (const id of keepIds) if ((data.nodes as any)?.[id]) pruned[id] = (data.nodes as any)[id]
        const keptCallers = ((data.callers as any[]) ?? []).length
        const keptCallees = ((data.callees as any[]) ?? []).length
        // ── W20 ROOT CAUSE ───────────────────────────────────────────────────
        //
        // This callback OVERWROTE `totalCallers` with the post-cut row count. The
        // intent stated above was right — the counts must not describe rows the
        // answer dropped — but the fix chose the wrong field. `totalCallers` is the
        // ENGINE's count of the edges the traversal produced, which the sibling
        // `exactCallers`/`cascadedCallers`/`deeperCallers` are components of; the
        // number of rows surviving a byte budget is a different quantity with a
        // different meaning.
        //
        // Measured consequence on UniversalSymbol, which exceeds the byte budget:
        // the engine counted totalCallers 1,000 (exact 200 + cascaded 0 + deeper
        // 800), and this line replaced it with 117 — the returned rows. So one
        // payload said "1,000 caller edges, 117 of them returned" and also "117
        // caller edges" and also "exact 200, deeper 800", and the contract in
        // contracts.ts (`exact + cascaded + deeper === totalCallers`) was false by
        // 8.5x. A blast-radius question read "117 call sites" for a symbol the same
        // answer described as having a thousand.
        //
        // Both numbers are real and both are now published under names that say
        // which is which: the engine's total is preserved, and the post-cut count
        // is `returnedCallers`/`returnedCallees`.
        return {
          data: { ...data, nodes: pruned },
          summary: {
            totalCallers: (summary as any)?.totalCallers ?? keptCallers,
            totalCallees: (summary as any)?.totalCallees ?? keptCallees,
            exactCallers: (summary as any)?.exactCallers,
            cascadedCallers: (summary as any)?.cascadedCallers,
            deeperCallers: (summary as any)?.deeperCallers,
            exactCallees: (summary as any)?.exactCallees,
            cascadedCallees: (summary as any)?.cascadedCallees,
            deeperCallees: (summary as any)?.deeperCallees,
            returnedCallers: keptCallers,
            returnedCallees: keptCallees,
            returnedEdges: keptCallers + keptCallees,
            nodes: Object.keys(pruned).length,
          },
        }
      },
    })
  }
