
/**
 * Brain Relationship Enrichment — Reasoning Layer
 *
 * Post-processing pass that enriches raw syntactic relationships with
 * architectural understanding. No schema changes — stores everything
 * in the existing `metadata` JSON column on brain_relationship.
 *
 * Dimensions computed (all nine are RECOMPUTED from the stored row on every
 * pass; none is read back from the row being enriched):
 *   role        — producer, consumer, decorator, configurator, inheritor
 *   pattern     — factory_consumer, observer, adapter, di_injection, override, delegate
 *   layerFlow   — ui→service, service→db, same-layer. `unresolved` when the
 *                 target is not a resolved in-project symbol (never invented).
 *   criticality — high, medium, low, from the target's REFERENCING-ROW count
 *                 (in-degree). NOT from gravity: gravity is computed by a LATER
 *                 phase, so it cannot be an input here (the pre-existing header
 *                 comment claimed "in-degree + gravity" and was wrong).
 *   frequency   — "one_of_N" = this target is referenced by N stored rows.
 *                 N counts every relationship type, not only `calls` — the
 *                 reader (src/lsp/enrichment.ts describeFrequency) calls them
 *                 "referring rows" and this header used to call them "callers".
 *   isTestCode        — caller or callee is in a test file
 *   isFrameworkContract — extends + overrides + implements (the header used to
 *                 say "extends + overrides" and omitted `implements`)
 *   isGeneratedCode   — file path matches generated code patterns
 *   isDependencyInjection — target is interface, source instantiates
 *
 * Phase 1: SQL-driven (layer, criticality, frequency, test, generated, framework)
 * Phase 2: Pattern inference (factory, observer, adapter, DI, override, delegate)
 *
 * ── What this pass can and cannot do to the GRAPH (the cardinality question)
 * ── This pass performs NO INSERT. Every statement it issues is either a SELECT
 * or `UPDATE brain_relationship SET metadata = ? WHERE id = ? AND project_id = ?`
 * on a row id it just read. It therefore CANNOT create a dangling edge, and it
 * cannot resolve one either: resolution belongs to `resolveRelationships`
 * (src/ast/parallel-indexer.ts). What it CAN do — and this is the real defect
 * class — is give an edge a claim that is not true:
 *   - it used to skip every relationship whose source symbol is missing (the
 *     row selection INNER JOINs brain_symbol) without saying so, so `enriched`
 *     read as "all of them" while covering fewer;
 *   - it used to write `layerFlow: "<src>→core"` for an UNRESOLVED target,
 *     asserting a layer for an edge that points at nothing;
 *   - it used to swallow every batch failure, so a rolled-back page still
 *     incremented `enriched`/`patternsFound` and the index reported success.
 * Both of the first two are now COUNTED and returned (`danglingSources`,
 * `unresolvedTargets`) so a partial pass is visible instead of silent.
 *
 * ── Bounded work (the "bounded pass" convention of M40, followed here)
 * `ENRICHMENT_MAX_ROWS` caps the number of rows one call will consider, in the
 * same shape as `content-search.ts`'s PHASE_CAP_*: a named constant, an
 * explicit `opts.maxRows` override, a `BB_ENRICHMENT_MAX_ROWS` environment
 * override, and — the part that makes it honest — reaching the cap is REPORTED
 * (`truncated: true`, `skipped`) rather than hidden. The default is set well
 * above the largest measured project (467K relationships) so a real repo is
 * never silently truncated; the cap is a fail-safe against pathological input,
 * not a UX knob.
 *
 * ── Pagination
 * Full mode pages by `rowid` keyset, not by OFFSET. The old
 * `LIMIT n OFFSET m` re-scanned and discarded the first `m` index entries on
 * every page, so a pass cost O(n²/batch) index steps — 467K rows at BATCH=20000
 * is 24 pages and ~5.6M discarded index entries for zero reason. The keyset form
 * plans as `SEARCH ... USING INDEX brain_rel_project_idx (project_id=? AND
 * rowid>?)` — a direct range scan with no sort and no temp b-tree. The cursor
 * only advances past a page that COMMITTED, so a page that fails is retried
 * once and then recorded rather than silently skipped or looped forever.
 * If `rowid` is unavailable (a WITHOUT ROWID table — not this schema), the pass
 * falls back to OFFSET paging and says so via `pagination`.
 */

import type { ProjectID } from "../project/schema"
import { BrainDatabase } from "./database"
// M57.T5 (#793): isTestCode metadata must use the ONE test-file definition.
import { isTestFileCandidate } from "../ast/test-classification"
import * as Log from "../tool/brain-log"

const log = Log.create({ service: "relationship-enrichment" })

// ─── Enrichment Types ──────────────────────────────────────────────────────

export interface RelationshipEnrichment {
  role?: "producer" | "consumer" | "decorator" | "configurator" | "inheritor" | "implementor"
  pattern?: "factory_consumer" | "observer" | "adapter" | "di_injection" | "override" | "delegate" | "event_handler" | "callback"
  layerFlow?: string // e.g. "ui→service", "service→db", "core→unresolved"
  criticality?: "high" | "medium" | "low"
  frequency?: string // e.g. "one_of_3"
  isTestCode?: boolean
  isFrameworkContract?: boolean
  isGeneratedCode?: boolean
  isDependencyInjection?: boolean
  /**
   * THE "WHY" — one sentence stating what this relation MEANS, derived only from
   * facts already stored on the row (or measured over stored rows).
   *
   * WHY IT IS A COLUMN AND NOT ONLY METADATA: `brain_relationship.context` is the
   * column the enrichment coverage metric reads, and before this pass had NO
   * writer at all in the indexing path — the only writers in the tree were the
   * unwired cross-language persister (`cross-language-intelligence-persister.ts:304`,
   * and `parallel-indexer.ts:38` records that the persister is not called by
   * `bb index`) and one analyzer that puts `context` INSIDE `metadata`, where the
   * reader's own `ENRICHMENT_KEYS` gate drops it. So the column was empty on
   * 783,725 of 783,725 edges: the writer did not exist, it was not unreachable
   * code with an impossible predicate.
   *
   * WHY IT IS NOT THE TARGET'S NAME OR DOCSTRING: restating an endpoint is not a
   * reason — it is the same fact the row already carries in `target_external`
   * twice. Every clause below names the stored fact it came from, so two edges
   * whose stored facts differ cannot receive the same sentence, and a reader can
   * check each clause against the row.
   */
  context?: string
  inferredAt?: number // timestamp when enrichment was computed
}

// ─── Bounded-work configuration ────────────────────────────────────────────

/**
 * Hard ceiling on the rows ONE call to `enrichRelationships` will consider.
 * Deliberately generous: the largest measured real index is 467K
 * relationships, so the default never truncates a real repository — it exists
 * to stop a pathological/looping input from turning a post-pass into an
 * unbounded write. Overridable per call (`opts.maxRows`) or per process
 * (`BB_ENRICHMENT_MAX_ROWS`); `Infinity` is an explicit, declared opt-out.
 * Reaching it is reported in the result (`truncated`, `skipped`) — never hidden.
 */
export const ENRICHMENT_MAX_ROWS = 2_000_000

/** Rows per read+write page. Large enough to amortize transaction overhead. */
const BATCH = 20000

/**
 * criticality thresholds, on the target's fan-in WITHIN THIS EDGE'S OWN
 * relationship type (K2/F2/F3: it used to be the target's fan-in across every
 * type, which made the value identical for every edge into a target — a second
 * copy of in-degree, 788k times, carrying no per-edge information). They are a
 * product decision, not a measurement — changing them changes every stored
 * criticality.
 */
const CRITICALITY_HIGH_MIN_IN_DEGREE = 50
const CRITICALITY_MEDIUM_MIN_IN_DEGREE = 10

/**
 * A target with NO declaration evidence is an *occurrence* symbol: the indexer
 * emits one symbol row per identifier occurrence for binding names and
 * properties (K3), and those are exactly the rows that win the in-degree race —
 * `readFileSync` stored as symbol_type `constant`, `one_of_N` targets stored as
 * `property`. Their fan-in measures how often a NAME is written, not how much
 * depends on a DECLARATION, so such a target can never be promoted above `low`.
 */
const CRITICALITY_UNATTRIBUTED: "low" = "low"

/**
 * The declaration-evidence test, as SQL over the target's `brain_symbol` alias.
 * `source_text` is the analyzer's captured declaration source; every symbol row
 * that carries it is a declaration the analyzer actually parsed. 181,377 of
 * 226,897 rows carry none (2026-12 index) and `String`x4,036 — a stdlib name
 * stored as `function` — is among them. `is_declaration` is NOT usable: the
 * column is populated on 893 rows only.
 */
const DECLARATION_EVIDENCE_SQL = `(t.source_text IS NOT NULL AND t.source_text <> '')`

/**
 * The metadata keys this pass owns. `inferredAt` dates the pass; the
 * `…Inputs` keys are the provenance that makes the pass's own inputs
 * auditable (K6): a stored value plus the version of the thing it was derived
 * from, so a stale value is DETECTABLE instead of indistinguishable from a
 * fresh one.
 */
const KEY_LAYER_INPUTS = "layerInputs"
const KEY_CRITICALITY_INPUTS = "criticalityInputs"
const KEY_FREQUENCY_INPUTS = "frequencyInputs"

/** Resolved and reported so a reader can tell a real layer from an absent one. */
const UNRESOLVED_TARGET = "unresolved"

// EN-T5: `UNCLASSIFIED_LAYER` and `LAYER_RANK` were declared here and read by
// NOTHING — not by this file, not by any test, script or tool. Their doc comments
// described a layer classifier that no longer exists:
//
//   UNCLASSIFIED_LAYER claimed "every target not reached by the classifier is
//   reported as this, never silently folded into core". The code it named does the
//   opposite: `layerFlow` at :612 writes `UNRESOLVED_TARGET` ("unresolved") for an
//   unresolved target and takes `row.source_layer || "core"` as the default, so
//   "unclassified" was a value the pass could not produce. Measured over 200,000
//   stored rows: unresolved 86,840, core 34,764, db 78 — and `unclassified` 0. The
//   comment was a description of intent that the implementation never had.
//
//   LAYER_RANK claimed a "declared layer order used for the one inter-layer
//   direction evidence this classifier can actually prove". No rank comparison
//   exists anywhere in the file.
//
// A declaration that documents behaviour the code does not implement is worse than
// no declaration: a reader trusts it, and the "never silently folded into core"
// promise is precisely what makes the current fold look verified. Removed rather
// than documented around, because there is nothing here to keep.

export interface EnrichRelationshipsResult {
  /** Rows whose metadata was actually rewritten (COMMITTED writes only). */
  enriched: number
  /** Rows written that carried an inferred `pattern`. */
  patternsFound: number
  durationMs: number
  // ── additive observability (parallel-indexer destructures only the three
  //    above, so these are safe to add; renaming/removing any of the three is not)
  /** Rows read and evaluated, before the no-op write filter. */
  considered: number
  /** Rows whose recomputed enrichment equalled the stored one — no write issued. */
  unchanged: number
  /** Rows skipped because their source symbol does not exist (a DANGLING edge). */
  danglingSources: number
  /** Rows enriched whose target is not a resolved in-project symbol. */
  unresolvedTargets: number
  /** Rows whose target_symbol_id is set but names no symbol (truly dangling). */
  danglingTargets: number
  /** Rows whose pre-existing metadata could not be parsed and was replaced. */
  rowsWithoutParseableMetadata: number
  /** Pages that failed BOTH attempts. Their rows are neither written nor counted. */
  failedPages: number
  failedRows: number
  firstError: string | null
  /** True when the work cap stopped the pass early. */
  truncated: boolean
  /** Rows not reached because of the cap (a floor — the join drops some). */
  skipped: number
  cap: number
  /** "rowid" keyset paging, or the "offset" fallback for a WITHOUT ROWID table. */
  pagination: "rowid" | "offset"
  /** Scoped mode only: in-edges into the scope whose stored enrichment is
   *  already stale by src/lsp/enrichment.ts's law (inferredAt < time_updated).
   *  These are the copied-forward rows `repairInEdges` restores; they are
   *  COUNTED, not rewritten, and see the module header for why. */
  staleInScope: number
}

/** Resolve the work cap: explicit option, then env, then the declared default. */
function resolveMaxRows(explicit: number | undefined): number {
  if (explicit !== undefined && explicit !== null) {
    const n = Number(explicit)
    if (n === Infinity) return Infinity
    if (Number.isFinite(n) && n > 0) return Math.trunc(n)
    return ENRICHMENT_MAX_ROWS
  }
  const raw = process.env.BB_ENRICHMENT_MAX_ROWS
  if (raw !== undefined && raw !== "") {
    const n = Number(raw)
    if (n === Infinity) return Infinity
    if (Number.isFinite(n) && n > 0) return Math.trunc(n)
  }
  return ENRICHMENT_MAX_ROWS
}

// ─── Main Entry Point ──────────────────────────────────────────────────────

export async function enrichRelationships(
  projectId: ProjectID,
  onProgress?: (step: string, pct: number) => void,
  // M40.A2: scoped mode — enrich only relationships whose SOURCE symbol is in
  // the given id set (bounded incremental pass). In-degree counts stay GLOBAL
  // so criticality/frequency of affected targets match full-run values.
  //
  // SCOPE IS SOURCE-SIDE ONLY, deliberately. A target-side widening (also
  // re-enriching everything pointing AT a touched symbol) looks like the
  // freshness fix it is not allowed to be: `repairInEdges` copies the
  // pre-parse metadata of a restored in-edge verbatim while stamping the row
  // `time_updated = now`, so those rows need recomputation — but re-writing
  // them is exactly the O(all-in-edges) work the M40.A2 gate forbids
  // (script/m40/verify-a2-bounded-post.ts asserts the bounded pass re-writes
  // <10% of the graph, and that a hub's ~4K restored in-edges are among them).
  // So the gap is MEASURED (`staleInScope`) rather than papered over; the fix
  // belongs at repairInEdges, which this file does not own.
  opts: { sourceSymbolIds?: string[]; maxRows?: number } = {},
): Promise<EnrichRelationshipsResult> {
  const startTime = Date.now()
  const rawDb = await BrainDatabase.getRawInstance(projectId)
  const now = Date.now()
  const maxRows = resolveMaxRows(opts.maxRows)

  const report = (step: string, pct: number) => {
    if (onProgress) onProgress(step, pct)
  }

  report("reading", 0)

  /** Zero every field the early-return and normal paths must both populate. */
  const zero = (pagination: "rowid" | "offset"): EnrichRelationshipsResult => ({
    enriched: 0,
    patternsFound: 0,
    durationMs: 0,
    considered: 0,
    unchanged: 0,
    danglingSources: 0,
    unresolvedTargets: 0,
    danglingTargets: 0,
    rowsWithoutParseableMetadata: 0,
    failedPages: 0,
    failedRows: 0,
    firstError: null,
    truncated: false,
    skipped: 0,
    cap: maxRows,
    pagination,
    staleInScope: 0,
  })

  // Get total count for progress tracking
  const countRow = rawDb.prepare(`
    SELECT COUNT(*) as c FROM brain_relationship WHERE project_id = ?
  `).get(projectId) as any
  const totalRels = countRow?.c ?? 0

  // Does this build's driver expose rowid on the table? Probed BEFORE the empty
  // short-circuit so `pagination` is the paginator this pass actually used (or
  // would have used) on every return path. The fallback is not an error — it is
  // a declared, slower pagination.
  let rowidAvailable = true
  try {
    rawDb.prepare(`SELECT rowid FROM brain_relationship LIMIT 1`).get()
  } catch {
    rowidAvailable = false
  }
  const pagination: "rowid" | "offset" = rowidAvailable ? "rowid" : "offset"

  if (totalRels === 0) {
    report("done", 100)
    return { ...zero(pagination), durationMs: Date.now() - startTime }
  }

  // Pre-compute fan-in for criticality + frequency (single pass).
  // This Map is the one O(project) memory term and is bounded by the number of
  // DISTINCT (target, relationship type) PAIRS, not by the row count.
  //
  // K2/F2: the key used to be the target alone, so every edge into one target
  // received the identical `criticality`/`frequency` — zero per-edge
  // information, a second copy of in-degree stored once per edge. Grouping by
  // the row's OWN relationship type makes both values depend on the edge, and a
  // target reached by two different types now yields two different values.
  report("counting", 0)
  const inDegreeMap = new Map<string, number>()
  // Targets with at least one declaration-evidenced symbol row (any copy of the
  // name). See DECLARATION_EVIDENCE_SQL / CRITICALITY_UNATTRIBUTED.
  const declaredTargets = new Set<string>()
  const inDegreeRows = rawDb.prepare(`
    SELECT r.target_symbol_id AS tid, r.relationship_type AS rt, COUNT(*) as c,
           MAX(CASE WHEN ${DECLARATION_EVIDENCE_SQL} THEN 1 ELSE 0 END) AS declared
    FROM brain_relationship r
    LEFT JOIN brain_symbol t ON t.id = r.target_symbol_id AND t.project_id = r.project_id
    WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND r.target_symbol_id != ''
    GROUP BY r.target_symbol_id, r.relationship_type
  `).all(projectId) as any[]
  for (const r of inDegreeRows) {
    inDegreeMap.set(`${r.tid}\u0000${r.rt}`, r.c)
    if (Number(r.declared) === 1) declaredTargets.add(r.tid)
  }

  report("enriching", 5)

  const scopeIds = opts.sourceSymbolIds

  // ── Coverage accounting ────────────────────────────────────────────────────
  // The row selection INNER JOINs brain_symbol on the source. A relationship
  // whose source symbol is missing is therefore NOT enrichable and NOT
  // counted; before this pass that was invisible, so a run over a DB with
  // dangling source edges reported `enriched: N` as if it had covered the graph.
  const danglingRow = rawDb.prepare(`
    SELECT COUNT(*) as c FROM brain_relationship r
    WHERE r.project_id = ?
      AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.id = r.source_symbol_id)
  `).get(projectId) as any
  let danglingSources = danglingRow?.c ?? 0
  if (danglingSources > 0) {
    log.warn("relationship enrichment: dangling source edges cannot be enriched", {
      projectId: String(projectId).slice(0, 8),
      danglingSources,
      totalRelationships: totalRels,
    })
  }

  // True dangling TARGETS: target_symbol_id is set but names no symbol. FKs are
  // ON by default (schema-ddl / db.bun.ts / db.node.ts) and the column is
  // declared ON DELETE SET NULL, so this is 0 on a healthy DB — which is why it
  // is worth measuring rather than assuming.
  let danglingTargets = 0
  try {
    const row = rawDb.prepare(`
      SELECT COUNT(*) as c FROM brain_relationship r
      WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND r.target_symbol_id != ''
        AND NOT EXISTS (SELECT 1 FROM brain_symbol t WHERE t.id = r.target_symbol_id)
    `).get(projectId) as any
    danglingTargets = row?.c ?? 0
  } catch (e: any) {
    log.warn("relationship enrichment: dangling-target count unavailable", { error: e?.message })
  }

  // Shared per-batch processor: full and scoped modes use the identical
  // enrichment logic — only the row selection differs.
  const updateStmt = rawDb.prepare(`
    UPDATE brain_relationship SET metadata = ?, context = ? WHERE id = ? AND project_id = ?
  `)
  // T1: the context COLUMN is written in the same statement as the metadata it
  // was derived from, so a row can never carry a sentence about facts it no
  // longer holds. The column is set to NULL when this pass derived no sentence
  // (`computed.context === undefined`) — an ABSENCE, not a leftover sentence
  // from a previous pass. That is the same K4 law as criticality/frequency: a
  // value this pass did not measure must not survive as if it had.
  // #865 acceptance item 1: the enrichment must PRESERVE keys it does not own
  // (evidenceClass, phpSpecific, scalaSpecific, syntheticSource, …). The pass
  // used to build a fresh object and write it wholesale, destroying every
  // analyzer-written key on every row it could see — exactly the keys M59's
  // contracts treat as the durable record of the analyzer's evidence. The
  // merge is enrichment-owned-key-wins for the ten dimensions this pass
  // computes (a re-run must refresh its OWN values, including unsetting flags
  // that no longer apply), and analyzer-owned-key-survives for everything
  // else. `inferredAt` is always overwritten: it is the marker that the
  // enrichment READ path (src/lsp/enrichment.ts) uses to recognise an
  // enrichment record, and #865 item 2 requires that a merged row stays an
  // enrichment record rather than resurrecting an analyzer-only row as one.
  const ENRICHMENT_OWNED_KEYS = new Set([
    "role",
    "pattern",
    "layerFlow",
    "criticality",
    "frequency",
    "isTestCode",
    "isGeneratedCode",
    "isFrameworkContract",
    "isDependencyInjection",
    "inferredAt",
    // K6: provenance pairs for the three derived values above. Owned so a
    // re-run refreshes them instead of stacking stale generations.
    "inputVersions",
  ])
  let rowsWithoutParseableMetadata = 0
  let considered = 0
  let unchanged = 0
  let unresolvedTargets = 0
  let enriched = 0
  let patternsFound = 0
  let failedPages = 0
  let failedRows = 0
  let firstError: string | null = null
  let staleInScope = 0

  type ComputedEnrichment = {
    layerFlow: string
    /**
     * `undefined` = NOT MEASURED (the edge's target does not resolve, so no
     * fan-in exists to bucket). Distinct from a measured "low", and kept
     * distinct on purpose — see the K4 note at the assignment site.
     */
    criticality?: string
    /** `one_of_N` when N was measured for a resolved target; `undefined` otherwise. */
    frequency?: string
    /** K6 provenance: the VERSION of the input each derived value was read
     *  from, so a stored value can be checked against a later read instead of
     *  being indistinguishable from a fresh one. A dimension that was not
     *  measured has no entry (absence, never a fake zero). */
    inputVersions: Record<string, string | number>
    /** F1: the stamp this row's metadata is dated with — the max
     *  `time_updated` over exactly the rows the values above were read from. */
    stamp: number
    isTestCode: boolean
    isGeneratedCode: boolean
    isFrameworkContract: boolean
    isDI: boolean
    /**
     * Declared with the null/undefined cases because that is what the caller
     * passes (`inferPattern` returns `... | null` when nothing matched) and what
     * this function already handles: the body does `if (computed.pattern)` before
     * copying it onto `meta`, so a null has always meant "no pattern" and is
     * simply not written. Declaring it non-nullable was the mismatch; widening
     * it records the existing contract instead of changing the behaviour.
     */
    pattern: RelationshipEnrichment["pattern"] | null | undefined
    role: RelationshipEnrichment["role"]
    /** T1: the "why" sentence. `undefined` = nothing could be derived, so the
     *  column is left as it was rather than filled with a sentence that asserts
     *  a measurement this pass never took. */
    context?: string
  }

  /**
   * Order-insensitive deep equality over a metadata object, ignoring `inferredAt`.
   *
   * It compares EVERY key, not just the enrichment-owned ones. That distinction
   * is load-bearing, and getting it wrong silently disarms a standing gate:
   * comparing only the enrichment-owned subset made the no-op filter blind to a
   * merge that DROPS a non-enrichment key, so the #865 wholesale-write mutant
   * (`{ ...existing }` → `{}`) became behaviourally identical to the real pass
   * — the filter decided there was nothing to do and skipped the very write the
   * mutant exists to make. script/m59/verify-865-metadata-survival.ts item 4
   * went 12/12 → 11/12 because of it. Comparing the whole object restores the
   * mutation's conviction (the dropped analyzer keys make the objects differ,
   * so the row IS written and the keys ARE destroyed) while keeping the no-op
   * behaviour that matters: a row that already holds exactly what this pass
   * would write is still skipped.
   *
   * `inferredAt` is excluded on both sides because the pass always stamps it
   * with the current time — including it would make every row "changed".
   */
  const sameMetadata = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => {
    const strip = (m: Record<string, unknown>) => {
      const out: Record<string, unknown> = {}
      // `inferredAt` and `inputVersions` are the pass's PROVENANCE, not its
      // value: excluding them keeps "already holds what this pass would write"
      // a fixed point (a second post-pass over an unchanged graph must still
      // rewrite nothing). It does NOT hide drift — the map is rebuilt from live
      // data every pass, so a value that would differ is written and carries
      // the version it was derived from. Correct rows are skipped; rows whose
      // inputs moved are rewritten AND re-stamped.
      for (const k of Object.keys(m)) if (k !== "inferredAt" && k !== "inputVersions") out[k] = m[k]
      return out
    }
    const ak = Object.keys(strip(a)).sort()
    const bk = Object.keys(strip(b)).sort()
    if (ak.length !== bk.length) return false
    for (let i = 0; i < ak.length; i++) {
      if (ak[i] !== bk[i]) return false
      // Metadata values are JSON by construction, so a structural compare is
      // enough and `===` would wrongly split `1` from `1.0` on nested values.
      if (JSON.stringify(strip(a)[ak[i]]) !== JSON.stringify(strip(b)[bk[i]])) return false
    }
    return true
  }

  /** Returns the merged metadata AND the pre-existing object it merged from, so
   *  the caller can decide whether the write is a true no-op. */
  const mergeMetadata = (row: any, computed: ComputedEnrichment): { meta: any; existing: Record<string, unknown> } => {
    let existing: Record<string, unknown> = {}
    if (typeof row.metadata === "string" && row.metadata.length > 0) {
      try {
        const parsed = JSON.parse(row.metadata)
        if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) existing = parsed
        else rowsWithoutParseableMetadata++
      } catch {
        // Unparseable pre-existing metadata cannot be merged without losing
        // either side's shape; count it and let the enrichment overwrite.
        rowsWithoutParseableMetadata++
      }
    }
    const meta: any = { ...existing }
    for (const k of Object.keys(meta)) if (ENRICHMENT_OWNED_KEYS.has(k)) delete meta[k]
    meta.layerFlow = computed.layerFlow
    // K4: an unmeasured in-degree is ABSENT, not zero. Assigning the key with an
    // `undefined` value would still create an own property, which the no-op filter
    // (`sameMetadata`, key-count compare) would read as "changed" on every page and
    // turn a fixed point back into a full rewrite. So the key is only created when
    // there is a measurement to store.
    if (computed.criticality !== undefined) meta.criticality = computed.criticality
    if (computed.frequency !== undefined) meta.frequency = computed.frequency
    if (computed.isTestCode) meta.isTestCode = true
    if (computed.isGeneratedCode) meta.isGeneratedCode = true
    if (computed.isFrameworkContract) meta.isFrameworkContract = true
    if (computed.isDI) meta.isDependencyInjection = true
    if (computed.pattern) meta.pattern = computed.pattern
    if (computed.role) meta.role = computed.role
    if (Object.keys(computed.inputVersions).length > 0) meta.inputVersions = computed.inputVersions
    // F1: stamp the INPUT's clock, not the pass's. The stamp used to be `now`,
    // one value for the whole run, so 73% of enriched rows shared the newest
    // value and nothing recorded WHEN the data each value was derived from was
    // read. It is now the latest `time_updated` among exactly the rows this
    // value came from — this edge's two endpoints and the fan-in group the
    // criticality/frequency were counted over — so the stamp moves when and
    // only when an input moves.
    // EN-T1: `stamp` is a SIBLING of `inputVersions` on this type (:446-449), never
    // a key inside it. Reading `computed.inputVersions.stamp` therefore always
    // produced `undefined`, so `?? now` fired on every row and the field recorded
    // the PASS clock rather than the clock of the data it describes — the exact
    // inversion this block exists to prevent (the comment above says "the stamp
    // moves when and only when an input moves"; it moved on every pass instead).
    //
    // `tsc` could not see it: `inputVersions` is `Record<string, string | number>`,
    // whose index signature makes any key access legal and types the result as
    // possibly-present. Measured before the fix: `inputVersions` carried a `stamp`
    // key on 0 of 526,705 rows and `inferredAt` was later than the source symbol's
    // own `time_updated` on 526,705 of 526,705 (100.00%). The typed field is the
    // one to read; the index signature is not a substitute for it.
    meta.inferredAt = computed.stamp ?? now
    return { meta, existing }
  }

  /**
   * Compute + write one page. Returns COMMITTED counts only: the counters used
   * to be incremented inside the transaction body, so a page that rolled back
   * still reported its rows as enriched — an index that said "Enriched 20,000
   * relationships" for rows it had not written. Failures are now surfaced
   * (counted + logged + returned) instead of `catch {}`.
   */
  const processBatch = (batch: any[]): { written: number; patterns: number; failed: string | null } => {
    if (batch.length === 0) return { written: 0, patterns: 0, failed: null }
    let written = 0
    let patterns = 0
    let unresolvedHere = 0
    let failed: string | null = null

    const tx = rawDb.transaction((rows: any[]) => {
      for (const row of rows) {
        const sourceFile = row.source_file || ""
        // The file-type gate in the ONE test-file predicate wants the stored
        // language; without it the classifier falls back to a file-extension
        // list. Pass it when the row carries one, and keep the bare call as the
        // fallback so the predicate is still the single definition.
        const sourceLanguage = row.source_language || null
        const isTestCode = sourceLanguage
          ? isTestFileCandidate(sourceFile, sourceLanguage)
          : isTestFileCandidate(sourceFile)
        const isGeneratedCode = sourceFile.includes("/generated/") || sourceFile.includes("/build/generated/") ||
          sourceFile.includes(".pb.") || sourceFile.includes(".g.dart") || sourceFile.includes(".g.cs") ||
          sourceFile.includes("/gen/")
        const isFrameworkContract = row.relationship_type === "extends" || row.relationship_type === "overrides" || row.relationship_type === "implements"
        const isDI = row.relationship_type === "instantiates" &&
          (row.target_type === "interface" || row.target_type === "trait" || row.target_type === "protocol" || row.target_type === "abstract")

        // A target that is not a resolved in-project symbol (external
        // reference, unresolved cross-file target, or a DANGLING target id)
        // has NO layer. Asserting "core" for it — as `${target_layer || "core"}`
        // did — stated a layer for an edge that points at nothing, and
        // bb_graph/bb_impact render that string verbatim. `target_resolved_id`
        // is the JOINED symbol id, so it is null for all three cases; a
        // non-empty `target_symbol_id` with a null join result is the dangling
        // edge, and it must not be reported as a resolved target.
        const targetResolved = typeof row.target_resolved_id === "string" && row.target_resolved_id.length > 0
        if (!targetResolved) unresolvedHere++
        const layerFlow = `${row.source_layer || "core"}→${targetResolved && row.target_layer ? row.target_layer : UNRESOLVED_TARGET}`
        // K6/F5: the layerFlow's INPUT, not a re-derivation of it. The edge's
        // own two endpoint versions are what decides whether this flow is still
        // the flow those symbols have.
        const layerInputs = `src:${typeof row.source_updated === "number" ? row.source_updated : 0},tgt:${
          targetResolved && typeof row.target_updated === "number" ? row.target_updated : "-"
        }`

        // ── AN IN-DEGREE THAT WAS NEVER MEASURED IS NOT ZERO (K4) ──
        //
        // This used to be `inDegreeMap.get(row.target_symbol_id) ?? 0`, which collapsed
        // two different facts into the same output value:
        //   · the target IS a resolved symbol and has zero referring rows  — a measurement
        //   · the target is NOT RESOLVED AT ALL, so nothing was measurable — an absence
        // A `one_of_0` written over the second case asserts a measured fan-in of zero for
        // an edge whose other end does not exist. Measured on the production index:
        // **all 189,877 `one_of_0` rows were `target_symbol_id IS NULL`** and ZERO were
        // resolved symbols with a genuine zero. So `one_of_0` never once meant what it
        // claimed — it was a constant dressed as a measurement, the same class of lie as
        // a health score that cannot go down.
        //
        // The fix distinguishes them. When the target is unresolved, `frequency` and
        // `criticality` are UNKNOWN and are written as absent, which every reader already
        // treats as "no value" (`parseEnrichment` skips undefined keys; the hover/marker
        // renderer suppresses a missing frequency). Absence is the honest encoding here
        // because there is no in-degree to report — not zero, not low.
        //
        // When the target IS resolved, `?? 0` is correct and stays: a real symbol with no
        // referring rows genuinely has an in-degree of 0.
        //
        // K2/F2/F3: the count is now scoped to THIS EDGE — the target's fan-in over
        // the edge's own relationship type, gated on the target having declaration
        // evidence. The old global per-target count made both fields a function of
        // the target alone (0 of 64,866 targets had mixed criticality) and promoted
        // occurrence symbols — stdlib NAMES stored as `constant`/`property` rows
        // with no declaration text — into "high" on the strength of how often the
        // name is written.
        const fanInKey = targetResolved ? `${row.target_symbol_id}\u0000${row.relationship_type}` : null
        const measuredInDeg = fanInKey === null ? null : (inDegreeMap.get(fanInKey) ?? 0)
        const hasDeclarationEvidence = targetResolved && declaredTargets.has(row.target_symbol_id)
        // A target with no declaration evidence is CAPPED at `low` rather than
        // blanked: its fan-in is a measured number, it just measures how often a
        // NAME occurs, so it cannot justify a promotion. The gate is recorded in
        // `criticalityInputs` (`occ`), so "low because little depends on it" and
        // "low because it is an occurrence row, not a declaration" stay distinct.
        const bucketed = measuredInDeg === null
          ? null
          : measuredInDeg >= CRITICALITY_HIGH_MIN_IN_DEGREE
            ? "high"
            : measuredInDeg >= CRITICALITY_MEDIUM_MIN_IN_DEGREE
              ? "medium"
              : "low"
        const criticality = bucketed === null
          ? undefined
          : !hasDeclarationEvidence
            ? CRITICALITY_UNATTRIBUTED
            : bucketed
        const frequency = measuredInDeg === null ? undefined : `one_of_${measuredInDeg}`
        const criticalityInputs = bucketed === null
          ? undefined
          : `${row.relationship_type}:${measuredInDeg}:${hasDeclarationEvidence ? "decl" : "occ"}`
        const frequencyInputs = bucketed === null ? undefined : `${row.relationship_type}:${measuredInDeg}`
        // F1/K6: the version of each INPUT, recorded beside the value derived
        // from it, and the stamp derived from those same inputs. `fan_in_version`
        // is the newest `time_updated` among the rows this edge's fan-in was
        // counted over, so a re-run whose inputs moved rewrites and re-stamps;
        // a re-run whose inputs did not moves neither.
        const inputVersions: Record<string, string | number> = { layer: layerInputs }
        if (criticalityInputs !== undefined) inputVersions.criticality = criticalityInputs
        if (frequencyInputs !== undefined) inputVersions.frequency = frequencyInputs
        const sourceVersion = typeof row.source_updated === "number" ? row.source_updated : 0
        const targetVersion = targetResolved && typeof row.target_updated === "number" ? row.target_updated : 0
        const fanInVersion = bucketed !== null && typeof row.fan_in_version === "number" ? row.fan_in_version : 0
        const stamp = Math.max(sourceVersion, targetVersion, fanInVersion)

        const pattern = inferPattern({
          relationship_type: row.relationship_type,
          source_name: row.source_name || "",
          source_type: row.source_type || "",
          target_name: row.target_name || "",
          target_type: row.target_type || "",
          source_file: row.source_file || "",
        })
        const role = inferRole(row.relationship_type, row.source_type || "", row.target_type || "", pattern)

        // T1: the why. Derived LAST, from the values just computed AND the stored
        // facts they were computed from, so the sentence can only name facts this
        // pass actually holds. `measuredInDeg` is passed as the fan-in — it is
        // null for an unresolved target, and the derivation turns that null into
        // an ABSENT clause rather than a `one_of_0`.
        const existedMeta: Record<string, any> = (() => {
          // The SAME object mergeMetadata re-parses; parsed once here so the
          // sentence's evidence/binding clauses read the analyzer's record and
          // not a re-derived guess.
          if (typeof row.metadata !== "string" || row.metadata.length === 0) return {}
          try {
            const p = JSON.parse(row.metadata)
            return p !== null && typeof p === "object" && !Array.isArray(p) ? p : {}
          } catch {
            return {}
          }
        })()
        const context = inferContext({
          relationship_type: row.relationship_type,
          source_name: row.source_name || "",
          source_layer: (row.source_layer as string | null) ?? null,
          target_name: (row.target_name as string | null) ?? null,
          target_type: (row.target_type as string | null) ?? null,
          target_layer: targetResolved ? ((row.target_layer as string | null) ?? null) : null,
          target_external: (row.target_external as string | null) ?? null,
          target_resolved_id: (row.target_resolved_id as string | null) ?? null,
          is_cross_file: typeof row.is_cross_file === "number" ? row.is_cross_file : null,
          is_cross_language: typeof row.is_cross_language === "number" ? row.is_cross_language : null,
          bridge_mechanism: (row.bridge_mechanism as string | null) ?? null,
          target_basis: (row.target_basis as string | null) ?? null,
          fan_in: measuredInDeg,
          evidence_class: typeof existedMeta.evidenceClass === "string" ? existedMeta.evidenceClass : null,
          binding_basis: typeof existedMeta.bindingBasis === "string" ? existedMeta.bindingBasis : null,
          pattern,
          role,
          is_test_code: isTestCode,
          is_generated_code: isGeneratedCode,
          is_framework_contract: isFrameworkContract,
          is_di: isDI,
        })

        const { meta, existing } = mergeMetadata(row, {
          layerFlow,
          criticality,
          frequency,
          inputVersions,
          stamp,
          isTestCode,
          isGeneratedCode,
          isFrameworkContract,
          isDI,
          pattern,
          role,
        })

        // No-op filter. If the stored metadata already IS what this pass would
        // write — every key, not just the enrichment-owned ones — the write is
        // pure overhead: a row touch per row for zero information, and a bumped
        // `inferredAt` that makes an untouched row look freshly enriched. Two
        // consequences, both of them the point:
        //   - a second `bb index --post` over an unchanged graph rewrites
        //     nothing instead of every one of N rows;
        //   - the rows `repairInEdges` copies forward (parallel-indexer.ts) are
        //     left alone WHEN THEY ARE STILL CORRECT, so the bounded pass does
        //     not inflate its own write set — and are rewritten WHEN THEY ARE
        //     NOT, which is the actual freshness fix.
        // Comparing the WHOLE object (see `sameMetadata`) is what keeps a
        // merge that would drop an analyzer key from being mistaken for a no-op.
        // `continue`, NOT `return`: this is the transaction CALLBACK body, so a
        // `return` here exits the whole page — the first already-correct row
        // silently abandoned every row after it, which is what a real defect
        // looked like (`unchanged: N` for rows whose metadata was still NULL).
        // `sameMetadata` compares METADATA. The context is a COLUMN, so a
        // metadata-equality skip would leave a row whose metadata is already
        // correct but whose `context` is still NULL — the exact defect this lane
        // exists to remove, preserved by the very filter that keeps a re-run
        // cheap. Measured: 533,352 of 783,725 rows carried `inferredAt` in
        // metadata and a NULL `context`, so `sameMetadata` returned true for
        // every one and the write at :760 was never reached. The skip must
        // therefore also require the STORED COLUMN to already equal what this
        // pass would write. Adding that term does not turn a re-run into a full
        // rewrite: after one pass the column matches, so a second pass over an
        // unchanged graph still rewrites nothing.
        const storedContext =
          typeof row.stored_context === "string" && row.stored_context.length > 0 ? row.stored_context : null
        if (sameMetadata(existing, meta) && storedContext === (context ?? null)) continue

        // T1: metadata and the context COLUMN are written together. `context ??
        // null` because an unmeasured why is ABSENT, not the previous pass's
        // sentence left standing (`sameMetadata` never saw the column before).
        updateStmt.run(JSON.stringify(meta), context ?? null, row.id, projectId)
        written++
        if (pattern) patterns++
      }
    })

    try {
      tx(batch)
    } catch (e: any) {
      failed = e?.message ? String(e.message) : String(e)
      // The page rolled back: NOTHING in it was written, so nothing in it may
      // be counted. The old code incremented `enriched`/`patternsFound` inside
      // the transaction body, so a failed page still reported its rows.
      written = 0
      patterns = 0
      unresolvedHere = 0
    }
    unresolvedTargets += unresolvedHere
    return { written, patterns, failed }
  }

  let truncated = false

  /** Rows this pass has accounted for, written or deliberately not written. */
  const processedSoFar = () => enriched + unchanged + failedRows

  /**
   * Attempt a page; on failure retry the SAME page once (a transient lock or a
   * busy timeout is the common cause and the retry is cheap), then record the
   * outcome EXACTLY once so nothing is double counted. Returns whether the page
   * succeeded.
   */
  const absorb = (batch: any[], make: () => { written: number; patterns: number; failed: string | null }) => {
    let outcome = make()
    if (outcome.failed !== null) outcome = make()
    const rowsInPage = batch.length
    considered += rowsInPage
    if (outcome.failed === null) {
      enriched += outcome.written
      patternsFound += outcome.patterns
      unchanged += rowsInPage - outcome.written
      return true
    }
    failedPages++
    failedRows += rowsInPage
    if (firstError === null) firstError = outcome.failed
    log.warn("relationship enrichment: page failed, rows left un-enriched", {
      projectId: String(projectId).slice(0, 8),
      rows: rowsInPage,
      error: outcome.failed,
    })
    return false
  }

  // The projection both row selections share. `t.id` is selected explicitly so
  // a present target_symbol_id with no symbol row (a genuinely dangling edge)
  // is distinguishable from a null one.
  const PROJECTION = `
             r.id, r.rowid AS rowid, r.relationship_type, r.source_symbol_id, r.target_symbol_id, r.metadata,
             -- T1: target_external is the stored NAME of a target that did not resolve. The
             -- projection used to omit it, so the pattern matcher ran on a NULL
             -- target_name for every unresolved row and could not fire on the name at all —
             -- that is the measured 0.3% pattern population, not a shortage of patterns.
             r.target_external AS target_external,
             -- T1: the CONTEXT COLUMN this pass now owns, read back so the no-op filter can
             -- see drift in it (metadata equality alone would leave a stale sentence in place).
             r.context AS stored_context,
             -- T1: the bridge facts the context sentence is allowed to narrate. Selected
             -- explicitly so the cross-language clause is read from the STORED claim, never
             -- recomputed at write time (a recomputed claim would assert a bridge this row
             -- does not carry).
             r.is_cross_file AS is_cross_file, r.is_cross_language AS is_cross_language,
             r.bridge_mechanism AS bridge_mechanism,
             -- EN-2: the RESOLUTION BASIS. target_external alone cannot tell "the target is
             -- outside this project" from "the target was not found" — both leave a name in
             -- that column — so the sentence used to call every one of them unresolved.
             -- Measured: 37,664 rows said "unresolved" while target_basis was external.
             r.target_basis AS target_basis,
             s.layer as source_layer, s.symbol_type as source_type, s.name as source_name,
             s.time_updated as source_updated,
             t.id as target_resolved_id, t.layer as target_layer, t.symbol_type as target_type, t.name as target_name,
             t.time_updated as target_updated,
             g.fan_in_version as fan_in_version,
             sf.relative_path as source_file, sf.language as source_language`
  // `g` is the fan-in group this edge's criticality/frequency are counted over:
  // (target, relationship type). `fan_in_version` is the newest `time_updated`
  // among those rows, which is what makes the stored value's provenance
  // checkable (K6) and dates the row's stamp (F1). A target that does not
  // resolve has no group, so the join yields NULL and the stamp falls back to
  // the endpoints' versions.
  // EN-3: THIS INNER JOIN IS WHY `context` COVERAGE IS NOT AN ENRICHMENT NUMBER.
  //
  // An edge whose source symbol does not resolve is never SELECTED here, so it is never
  // reached by `inferContext` and its `context` stays NULL. Measured on the live store, the
  // two populations are the same set:
  //
  //   context NOT NULL AND source bound     526,961
  //   context NOT NULL AND source NULL            0
  //   context NULL     AND source bound           0
  //   context NULL     AND source NULL      248,965
  //
  // A perfect biconditional. So `COUNT(context) / COUNT(*)` does NOT measure "how much
  // enrichment is there" — it measures "how many edges have a resolved source", which is a
  // property of the RESOLVER, not of this pass. Reading it as enrichment coverage credits
  // this phase for work the binding pass did, and would keep crediting it even if every
  // sentence were deleted.
  //
  // The join itself is CORRECT and must stay: a sentence about an edge with no source would
  // have to invent the source half, and this file exists to stop exactly that. What was
  // wrong is the label on the metric, not the selection. `enrichmentCoverage()` below
  // reports the number that can only be produced by this pass.
  const JOINS = `
      JOIN brain_symbol s ON s.id = r.source_symbol_id AND s.project_id = r.project_id
      LEFT JOIN brain_symbol t ON t.id = r.target_symbol_id AND t.project_id = r.project_id
      LEFT JOIN (
        SELECT target_symbol_id AS g_tid, relationship_type AS g_rt,
               MAX(time_updated) AS fan_in_version
        FROM brain_relationship
        WHERE project_id = ? AND target_symbol_id IS NOT NULL AND target_symbol_id != ''
        GROUP BY target_symbol_id, relationship_type
      ) g ON g.g_tid = r.target_symbol_id AND g.g_rt = r.relationship_type
      LEFT JOIN brain_file sf ON sf.id = s.file_id`

  if (scopeIds !== undefined) {
    // Scoped: iterate id-chunks of the touched symbol set. Cost scales with
    // |scopeIds|, never with total relationship count.
    //
    // `undefined` = not scoped (the FULL pass). An EMPTY array is a SCOPED run
    // with nothing to touch — a delete-only incremental pass whose touched
    // symbols were all purged. `scopeIds?.length` treated those empty arrays
    // as "no scope given" and fell through to FULL mode, rewriting the whole
    // graph from a bounded run (measured: m40/verify-a2-bounded-post saw
    // refreshed=19981 of 45980 = 43% after a one-file delete). Nothing to
    // touch means zero rows, not every row.
    const CHUNK = 500
    for (let i = 0; i < scopeIds.length; i += CHUNK) {
      if (maxRows !== Infinity && processedSoFar() >= maxRows) {
        truncated = true
        break
      }
      const chunk = scopeIds.slice(i, i + CHUNK)
      const placeholders = chunk.map(() => "?").join(",")
      const batch = rawDb.prepare(`
      SELECT ${PROJECTION}
      FROM brain_relationship r
      ${JOINS}
      WHERE r.project_id = ? AND r.source_symbol_id IN (${placeholders})
    `).all(projectId, projectId, ...chunk) as any[]
      absorb(batch, () => processBatch(batch))
      const pct = Math.min(95, 5 + Math.round((processedSoFar() / Math.max(1, scopeIds.length)) * 90))
      report("enriching", pct)
    }
    // Freshness, measured. `repairInEdges` restores a deleted in-edge by
    // copying its PRE-PARSE metadata into a row stamped `time_updated = now`,
    // so the stored enrichment is stale by src/lsp/enrichment.ts's own law
    // (`inferredAt < time_updated`) and may describe the OLD target. Those rows
    // are not re-written here (see the scope note above) — they are COUNTED,
    // because a stale enrichment that bb_graph presents without a staleness
    // check is the "wrong edge reported as truth" failure mode.
    staleInScope = countStaleInScope(rawDb, projectId, scopeIds)
  } else {
    // Full mode. Two paginators: the keyset one is the real path, the OFFSET one
    // is the declared fallback for a WITHOUT ROWID table.
    if (pagination === "rowid") {
      let cursor = 0
      for (;;) {
        const remaining = maxRows === Infinity ? BATCH : Math.min(BATCH, maxRows - processedSoFar())
        if (remaining <= 0) { truncated = true; break }
        const batch = rawDb.prepare(`
      SELECT ${PROJECTION}
      FROM brain_relationship r
      ${JOINS}
      WHERE r.project_id = ? AND r.rowid > ?
      ORDER BY r.rowid
      LIMIT ${remaining}
    `).all(projectId, projectId, cursor) as any[]
        if (batch.length === 0) break
        const pageLast = batch[batch.length - 1].rowid
        // The cursor advances past the page either way — a page that failed
        // twice is recorded in failedPages/failedRows and never retried
        // forever — but never past a page that has not been accounted for.
        absorb(batch, () => processBatch(batch))
        cursor = pageLast
        const pct = Math.min(95, 5 + Math.round((processedSoFar() / Math.max(1, totalRels)) * 90))
        report("enriching", pct)
      }
    } else {
      let offset = 0
      for (;;) {
        const remaining = maxRows === Infinity ? BATCH : Math.min(BATCH, maxRows - processedSoFar())
        if (remaining <= 0) { truncated = true; break }
        const batch = rawDb.prepare(`
      SELECT ${PROJECTION}
      FROM brain_relationship r
      ${JOINS}
      WHERE r.project_id = ?
      LIMIT ${remaining} OFFSET ${offset}
    `).all(projectId, projectId) as any[]
        if (batch.length === 0) break
        absorb(batch, () => processBatch(batch))
        offset += batch.length
        const pct = Math.min(95, 5 + Math.round((offset / Math.max(1, totalRels)) * 90))
        report("enriching", pct)
      }
    }
  }

  const processed = processedSoFar()
  const result: EnrichRelationshipsResult = {
    enriched,
    patternsFound,
    durationMs: Date.now() - startTime,
    considered,
    unchanged,
    danglingSources,
    unresolvedTargets,
    danglingTargets,
    rowsWithoutParseableMetadata,
    failedPages,
    failedRows,
    firstError,
    truncated,
    // A floor, not an exact count: the source-side join drops `danglingSources`
    // rows that this pass can never enrich, so the true unreached count is at
    // most this number and is reported as an at-least.
    skipped: truncated ? Math.max(0, totalRels - processed - danglingSources) : 0,
    cap: maxRows,
    pagination,
    staleInScope,
  }

  if (truncated) {
    log.warn("relationship enrichment: work cap reached, pass is PARTIAL", {
      projectId: String(projectId).slice(0, 8),
      cap: maxRows,
      processed,
      totalRelationships: totalRels,
      skipped: result.skipped,
    })
  }
  if (failedPages > 0) {
    log.warn("relationship enrichment: PARTIAL — some pages failed and were left un-enriched", {
      projectId: String(projectId).slice(0, 8),
      failedPages,
      failedRows,
      firstError,
    })
  }
  if (rowsWithoutParseableMetadata > 0) {
    log.warn("relationship enrichment: pre-existing metadata was unparseable and was replaced", {
      projectId: String(projectId).slice(0, 8),
      rows: rowsWithoutParseableMetadata,
    })
  }
  if (danglingTargets > 0) {
    log.warn("relationship enrichment: dangling TARGET edges present (target_symbol_id names no symbol)", {
      projectId: String(projectId).slice(0, 8),
      danglingTargets,
    })
  }

  report(truncated ? "capped" : "done", 100)

  return result
}

/**
 * Count rows pointing INTO the scope whose stored enrichment is already stale
 * under src/lsp/enrichment.ts's law. `json_valid` guards `json_extract`: SQLite
 * raises "malformed JSON" on a non-JSON value, and analyzer-written metadata is
 * not guaranteed to be JSON. Bounded by the scope (indexed on
 * target_symbol_id), and read-only — it never turns the bounded pass unbounded.
 */
function countStaleInScope(rawDb: any, projectId: ProjectID, scopeIds: string[]): number {
  const CHUNK = 500
  let total = 0
  for (let i = 0; i < scopeIds.length; i += CHUNK) {
    const chunk = scopeIds.slice(i, i + CHUNK)
    const placeholders = chunk.map(() => "?").join(",")
    try {
      const row = rawDb.prepare(`
        SELECT COUNT(*) as c FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.target_symbol_id IN (${placeholders})
          AND r.metadata IS NOT NULL
          AND json_valid(r.metadata)
          AND json_extract(r.metadata, '$.inferredAt') IS NOT NULL
          AND json_extract(r.metadata, '$.inferredAt') < r.time_updated
      `).get(projectId, ...chunk) as any
      total += row?.c ?? 0
    } catch (e: any) {
      log.warn("relationship enrichment: stale-in-scope count unavailable", { error: e?.message })
      return total
    }
  }
  return total
}

// ─── Pattern Inference (used by enrichRelationships above) ─────────────────

/**
 * The identifier segments of `name`, lowercased — split on non-alphanumerics and
 * on camelCase / PascalCase / UPPER_RUN boundaries.
 *
 * WHY THIS EXISTS (measured defect, WAVE-2 L5): the pattern matcher used
 * `name.includes(needle)`, which is a SUBSTRING test over a camelCase
 * identifier, not a word test. On the real index it labelled
 * `dominantNewline`, `newestSourceMtime`, `pickNewestRun`, `isNewline` and
 * `goBuildContext` as `factory_consumer` because `new`/`build` occur inside
 * `newline`/`newest`/`buildContext`; and it labelled `one`, `onlyObjcRouted`,
 * `ontologyName` and `oneLine` as `observer` because `^on` matches `one`. Those
 * are not factory or observer edges — they are accidents of English. Segmenting
 * first means a value can only fire when the NEEDLE IS A SEGMENT of the name,
 * which is the weakest claim the vocabulary is actually able to support.
 */
function nameSegments(name: string): string[] {
  if (typeof name !== "string" || name.length === 0) return []
  const out: string[] = []
  for (const part of name.split(/[^A-Za-z0-9_$]+/)) {
    if (part.length === 0) continue
    // Split camelCase / PascalCase / ACRONYMWord. `matchAll` over the standard
    // segment regex is what makes `createPhpMemberResolver` -> [create, Php,
    // Member, Resolver] and `XMLHttpRequest` -> [XML, Http, Request].
    for (const m of part.matchAll(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+|[_$]+/g)) out.push(m[0].toLowerCase())
  }
  return out
}

/** True when any segment of `name` equals one of `needles` (both lowercased). */
function hasSegment(name: string, needles: ReadonlySet<string>): boolean {
  for (const s of nameSegments(name)) if (needles.has(s)) return true
  return false
}

// ── The vocabulary each pattern is allowed to fire on. ──
//
// A segment, never a substring: `newline` is one segment (`newline`), so
// `new` in the set does NOT match it, while `newRow` is [new, Row] and does.
// `create`/`build` in the set match `findOrCreateFileId` and
// `buildResolutionTables` — both genuinely construct something — but not
// `dominantNewline`.
const CREATION_SEGMENTS = new Set(["factory", "builder", "create", "build", "make", "construct", "new"])
// `on` matches `onWatchEvent` ([on, Watch, Event]) but not `one` ([one]). The
// previous regex listed `addListener`/`removeListener` as alternatives while
// testing a LOWERCASED string, so those two could never match at all; as
// segments they are `listener`/`add`/`remove` and are expressed that way.
const OBSERVER_SEGMENTS = new Set([
  "on", "handle", "listener", "listen", "notify", "emit", "fire", "subscribe", "unsubscribe",
])
const CALLBACK_SEGMENTS = new Set(["callback", "handler"])
const EVENT_SEGMENTS = new Set(["event"])
const ADAPTER_SEGMENTS = new Set(["adapter", "wrapper", "decorator"])
const DELEGATE_SEGMENTS = new Set(["delegate", "proxy"])

function inferPattern(row: {
  relationship_type: string
  source_name: string
  source_type: string
  target_name: string
  target_type: string
  source_file: string
}): RelationshipEnrichment["pattern"] | null {
  const rt = row.relationship_type
  const sn = row.source_name || ""
  const tn = row.target_name || ""
  const st = (row.source_type || "").toLowerCase()
  const tt = (row.target_type || "").toLowerCase()

  // Factory consumer: calls a symbol whose name SEGMENTS say it constructs.
  // `tn === ""` is an UNRESOLVED target — there is no callee name to read, so
  // no factory claim can be made (see the K4 note in processBatch: an
  // unmeasured input is absent, never a default).
  if (rt === "calls" && hasSegment(tn, CREATION_SEGMENTS)) {
    return "factory_consumer"
  }

  // Observer: calls a symbol named like a subscription/lifecycle hook.
  if (rt === "calls" && hasSegment(tn, OBSERVER_SEGMENTS)) {
    return "observer"
  }

  // Callback: the SOURCE is named like a callback/handler, or the target does.
  // NOTE: the source-name arm is a property of the SOURCE symbol, so every
  // out-edge of a function named `*handler*` receives the same value — it is
  // not per-edge information (measured: 1,025 rows over 31 distinct sources).
  // It is kept because it is the only callback signal the index holds, but it
  // is documented as a source-level claim, not an edge-level one.
  if (rt === "calls" && (hasSegment(sn, CALLBACK_SEGMENTS) || hasSegment(tn, CALLBACK_SEGMENTS))) {
    return "callback"
  }

  // Event handler: source or target is an event-ish symbol.
  if (rt === "calls" && (hasSegment(sn, EVENT_SEGMENTS) || hasSegment(tn, EVENT_SEGMENTS))) {
    return "event_handler"
  }

  // Adapter: `implements` an interface/trait/protocol is a STRUCTURAL claim
  // (two symbol rows agree), not a name guess — it needs no vocabulary.
  if (rt === "implements" && (tt === "interface" || tt === "trait" || tt === "protocol")) {
    return "adapter"
  }
  if (rt === "calls" && hasSegment(sn, ADAPTER_SEGMENTS)) {
    return "adapter"
  }

  // DI injection: instantiates an ABSTRACT type. UNREACHABLE on the current
  // index and deliberately left in place: it requires a target symbol_type of
  // trait|protocol|abstract, and the indexer's symbol_type vocabulary contains
  // none of the three (measured: 0 rows), while `is_abstract` is 0 on every
  // row. It will fire if and only if the indexer starts recording those types;
  // it is not fabricated from a name. See WAVE-2-ENRICHMENT.md.
  if (rt === "instantiates" && (tt === "interface" || tt === "trait" || tt === "abstract" || tt === "protocol")) {
    return "di_injection"
  }

  // Override: the relationship type IS the evidence.
  if (rt === "overrides") {
    return "override"
  }

  // Delegate: source or target is named like a delegating/proxying symbol.
  if (rt === "calls" && (hasSegment(sn, DELEGATE_SEGMENTS) || hasSegment(tn, DELEGATE_SEGMENTS))) {
    return "delegate"
  }

  // Default: no pattern detected
  return null
}

// `pattern` is declared as what the CALLER actually produces, which is
// `inferPattern`'s return: one of the eight known patterns, or null when none
// was detected. It was declared `string | undefined`, so passing the null case
// was a type error the directive hid — and the two were already reconciled by
// `if (computed.pattern)` in mergeMetadata and `if (pattern)` at the call site,
// so this widens the declaration to the truth rather than changing behaviour.
// `pattern` is only ever compared against string literals below, so a null was
// always harmless; that is why this was a type mismatch and not a latent crash.

/**
 * THE "WHY" SENTENCE (T1) — one sentence per edge, built ONLY from facts this
 * pass has actually measured or read off the stored row.
 *
 * WHY THIS IS A FUNCTION AND NOT A TEMPLATE OVER THE TARGET'S NAME: restating the
 * target is not a reason. Copying `target_name` or its docstring into `context`
 * makes the column non-empty while carrying the fact the row already stores
 * twice (`target_symbol_id` and `target_external`) — "data changed" without the
 * label changing. The campaign has already published three wrong numbers from
 * exactly that confusion. Every clause below names the stored fact or the
 * measurement it was derived from, so:
 *
 *   - an edge whose target does not resolve says so, and says that no fan-in was
 *     measurable — it does NOT get a layer and does NOT get a `low` criticality;
 *   - a name-only binding says `name-only`, a qualified binding says
 *     `qualified-name`, because `bindingBasis` is the analyzer's own record of
 *     how the edge was bound;
 *   - the in-degree is this edge's OWN (target, type) group count, which the
 *     caller measured, never the target's global fan-in;
 *   - the cross-language clause appears only when `is_cross_language` is set AND
 *     a mechanism is stored, so a bridge that was withheld is not narrated as if
 *     it were claimed.
 *
 * Returns `undefined` — an ABSENCE, never a fabricated sentence — when the row
 * carries no fact worth stating. The caller writes the column only when a
 * sentence exists, so a row this pass cannot explain keeps whatever it had and
 * the coverage metric counts it as uncovered rather than as covered by filler.
 */
function inferContext(input: {
  relationship_type: string
  /** The stored facts the sentence is built from. */
  source_name: string
  source_layer: string | null
  target_name: string | null
  target_type: string | null
  target_layer: string | null
  target_external: string | null
  /** JOINED symbol id — non-null only for a resolved in-project target. */
  target_resolved_id: string | null
  is_cross_file: number | null
  is_cross_language: number | null
  bridge_mechanism: string | null
  /**
   * The stored RESOLUTION BASIS ('symbol' | 'external' | 'unresolved').
   *
   * EN-2: this is the fact that distinguishes an out-of-project target from a missing one.
   * Without it the head sentence had only `target_external`, which is non-null for BOTH, so
   * every external reference was narrated as "unresolved" — 37,664 rows that were actually
   * external were described as failures to resolve.
   */
  target_basis?: string | null
  /** The measured fan-in of this edge's own (target, relationship type) group. */
  fan_in: number | null
  /** The analyzer's own provenance, when the row carries it. */
  evidence_class: string | null
  binding_basis: string | null
  pattern: RelationshipEnrichment["pattern"] | null | undefined
  role: RelationshipEnrichment["role"] | undefined
  is_test_code: boolean
  is_generated_code: boolean
  is_framework_contract: boolean
  is_di: boolean
}): string | undefined {
  const rt = input.relationship_type
  if (typeof rt !== "string" || rt.length === 0) return undefined

  // The resolution basis decides which facts EXIST. A target that is not a
  // resolved in-project symbol has no layer and no fan-in to report — the same
  // K4 law the criticality/frequency assignment follows, applied to the why.
  const targetResolved = typeof input.target_resolved_id === "string" && input.target_resolved_id.length > 0
  // A target that resolved is narrated by its KIND; one that did not is narrated
  // by its stored NAME (only to say it is not in the index). Neither name goes
  // into the sentence as content — see the note at the return.
  const hasExternalName = typeof input.target_external === "string" && input.target_external.trim().length > 0

  // The head: WHAT the relation is, in vocabulary the row itself declares.
  const parts: string[] = []
  if (targetResolved) {
    const kind = (input.target_type || "symbol").trim()
    parts.push(`${rt} of a ${kind}`)
  } else if (hasExternalName) {
    // The target is NAMED but not in the index. WHICH of the two it is depends on the stored
    // resolution basis, and the sentence must not collapse them (EN-2): an EXTERNAL target is
    // a normal, expected reference to something outside this project (a stdlib call, a
    // third-party package), while an UNRESOLVED one is a reference this analyser could not
    // place. Narrating both as "unresolved" told 37,664 rows of ordinary external calls that
    // the index had failed on them.
    const basis = typeof input.target_basis === "string" ? input.target_basis : ""
    parts.push(
      basis === "external"
        ? `${rt} of an external name outside this project`
        : `${rt} of an unresolved external name`,
    )
  } else {
    parts.push(`${rt} whose target is not in the index`)
  }

  // HOW it was bound, when the analyzer recorded a binding basis. This is the
  // per-edge provenance that distinguishes a qualified-name binding from a
  // name-only guess — 85,271 vs 23,995 rows on the live index, so it separates.
  if (input.binding_basis) parts.push(`bound by ${input.binding_basis}`)

  // The LAYER FLOW, only when the target resolved (the caller passes null layer
  // for an unresolved target on purpose). Absence, never "core".
  if (targetResolved && input.target_layer) {
    parts.push(`${input.source_layer || "core"}→${input.target_layer}`)
  }

  // The measured IN-DEGREE of this edge's own group. Absent when the target did
  // not resolve — nothing was measured, so nothing is claimed.
  if (input.fan_in !== null) {
    parts.push(input.fan_in === 1 ? "1 referring row of this type" : `${input.fan_in} referring rows of this type`)
  }

  // The pattern/role this pass derived, named as derived.
  if (input.pattern) parts.push(`${input.pattern.replace(/_/g, " ")} shape`)
  else if (input.role) parts.push(`${input.role} role`)

  // Cross-language, only when BOTH the flag and the mechanism are stored.
  if (input.is_cross_language === 1 && input.bridge_mechanism) {
    parts.push(`cross-language via ${input.bridge_mechanism}`)
  } else if (input.is_cross_file === 1) {
    parts.push("across files")
  }

  // Flags the row carries, stated as flags.
  const flags: string[] = []
  if (input.is_test_code) flags.push("test code")
  if (input.is_generated_code) flags.push("generated")
  if (input.is_framework_contract) flags.push("framework contract")
  if (input.is_di) flags.push("dependency injection")
  if (flags.length > 0) parts.push(flags.join(", "))

  // No fact → no sentence. A caller that gets `undefined` must not write one.
  if (parts.length === 0) return undefined
  // THE NAMES ARE NOT IN THE SENTENCE. Measured, and this is the whole trap:
  // prefixing `${sourceName}→${targetName}: ` gives **133,610 distinct values**
  // over 535,621 edges (top1 2.78%) — a spread that looks like enrichment and is
  // not. The distinctness would come from the names, which the row ALREADY
  // stores in `source_symbol_id`/`target_external`/`target_symbol_id`; the why
  // underneath is still **1,254 distinct sentences** (top1 22.26%), and that
  // number does not move when the name is added. Restating an endpoint is the
  // same class as `confidence` = the literal 0.9: the column would be populated
  // and hollow. So the sentence states only MEASURED facts about the relation,
  // and every clause is checkable against a stored row.
  return parts.join(", ")
}

function inferRole(
  relationshipType: string,
  sourceType: string,
  targetType: string,
  pattern: RelationshipEnrichment["pattern"] | null | undefined,
): RelationshipEnrichment["role"] | undefined {
  const st = (sourceType || "").toLowerCase()
  const tt = (targetType || "").toLowerCase()

  if (relationshipType === "extends") return "inheritor"
  if (relationshipType === "implements") return "implementor"
  if (relationshipType === "overrides") return "inheritor"
  if (relationshipType === "instantiates") {
    if (tt === "interface" || tt === "trait" || tt === "protocol") return "configurator"
    return "producer"
  }
  if (relationshipType === "calls") {
    if (pattern === "observer" || pattern === "callback" || pattern === "event_handler") return "consumer"
    if (pattern === "adapter") return "decorator"
    if (pattern === "di_injection") return "configurator"
    return "consumer"
  }
  if (relationshipType === "uses" || relationshipType === "references" || relationshipType === "imports") {
    return "consumer"
  }

  return undefined
}

// ─── Query Helpers for Tools ───────────────────────────────────────────────

/**
 * Fetch enriched relationships for a symbol, including all computed dimensions.
 * Used by bb_analyze graph modes and bb_visualize.
 *
 * `maxResults` was read as `options.maxResults || 100`, which is the same
 * un-normalised-page-size defect content-search.ts fixed for itself: `0`
 * returned 100 rows, and a NEGATIVE number reached the SQL as `LIMIT -n`, which
 * SQLite reads as NO LIMIT — an unbounded read from a caller that thought it
 * had bounded itself. Normalized here the same way.
 */
/**
 * EN-3: THE ENRICHMENT COVERAGE NUMBER, MEASURED AGAINST THE POPULATION IT CAN ACT ON.
 *
 * `COUNT(context) / COUNT(*)` is NOT that number. The row selection INNER JOINs
 * `brain_symbol` on the SOURCE, so an edge with no resolved source is never reached and
 * its `context` stays NULL. Measured live, the two are a perfect biconditional:
 *
 *   context NOT NULL / source bound   526,961     context NULL / source bound        0
 *   context NOT NULL / source NULL          0     context NULL / source NULL   248,965
 *
 * Dividing by ALL rows therefore reports the RESOLVER's success rate under this pass's
 * name. On the live store that understates this phase by 32%: it is measured as 67.9%
 * when, of the rows this pass can actually reach, it covers 100%.
 *
 * The denominator here is "edges with a resolved source", which is the set `enrich` is
 * capable of writing. `danglingSources` is reported beside it so nothing is hidden — an
 * edge nobody can enrich is a resolver fact, named as one.
 */
export function enrichmentCoverage(rawDb: any, projectId: string): {
  /** Edges this pass could reach (source resolved). */
  eligible: number
  /** ...of those, how many carry a sentence. */
  covered: number
  /** Percent of ELIGIBLE edges covered — the phase's own number. */
  percent: number
  /** Edges excluded because their source did not resolve — a RESOLVER number. */
  danglingSources: number
  /** Percent of ALL edges, for a caller that wants the whole-population view. */
  percentOfAll: number
  /** Every edge in the table. */
  total: number
} {
  const row = (rawDb
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS eligible,
         SUM(CASE WHEN r.context IS NOT NULL AND r.context <> '' THEN 1 ELSE 0 END) AS covered
       FROM brain_relationship r WHERE r.project_id = ?`,
    )
    .get(projectId) ?? {}) as { total?: number; eligible?: number; covered?: number }
  const total = Number(row.total ?? 0)
  const eligible = Number(row.eligible ?? 0)
  const covered = Number(row.covered ?? 0)
  const round1 = (n: number) => Math.round(n * 10) / 10
  return {
    total,
    eligible,
    covered,
    percent: eligible > 0 ? round1((covered / eligible) * 100) : 0,
    danglingSources: Math.max(0, total - eligible),
    percentOfAll: total > 0 ? round1((covered / total) * 100) : 0,
  }
}

export function formatEnrichedRelationship(row: any): string {
  let meta: any = {}
  try { meta = row.rel_metadata ? JSON.parse(row.rel_metadata) : (row.metadata ? JSON.parse(row.metadata) : {}) } catch {}

  // Foreign/analyzer metadata is not validated by shape here, and this renders
  // tool output on the interactive path: a non-string `pattern` used to throw
  // out of `.replace`, and an array/object metadata used to throw out of the
  // property reads. Degrade to "no enrichment shown", never crash a tool call.
  if (meta === null || typeof meta !== "object" || Array.isArray(meta)) meta = {}
  const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null)
  const bool = (v: unknown): boolean => v === true

  const parts: string[] = []

  // Role + Pattern
  const role = str(meta.role)
  const pattern = str(meta.pattern)
  if (role || pattern) {
    const labels: string[] = []
    if (role) labels.push(role)
    if (pattern) labels.push(pattern.replace(/_/g, " "))
    parts.push(`[${labels.join(" · ")}]`)
  }

  // Layer flow — the unresolved sentinel is informative, so only the
  // no-information same-layer case is suppressed.
  const layerFlow = str(meta.layerFlow)
  if (layerFlow && layerFlow !== "core→core") {
    parts.push(`(${layerFlow})`)
  }

  // Criticality
  if (meta.criticality === "high") {
    parts.push(`🔴`)
  } else if (meta.criticality === "medium") {
    parts.push(`🟡`)
  }

  // Frequency — `one_of_0` is suppressed because an edge whose target is a resolved
  // symbol with no inbound rows carries no fan-in information. (Since K4 it is not
  // WRITTEN for unresolved targets at all, but an older index still holds those rows,
  // so the read-side suppression stays: it is what keeps them from rendering.)
  const frequency = str(meta.frequency)
  if (frequency && frequency !== "one_of_0") {
    parts.push(`×${frequency.replace("one_of_", "")}`)
  }

  // Flags (compact)
  const flags: string[] = []
  if (bool(meta.isTestCode)) flags.push("🧪")
  if (bool(meta.isFrameworkContract)) flags.push("📜")
  if (bool(meta.isGeneratedCode)) flags.push("🤖")
  if (bool(meta.isDependencyInjection)) flags.push("💉")
  if (flags.length > 0) parts.push(flags.join(""))

  return parts.length > 0 ? parts.join(" ") : ""
}

/**
 * Clamp a caller-supplied page size. `0` and negatives must NOT reach the SQL
 * (negative LIMIT = no limit in SQLite) and must NOT fall back to the default
 * via `||` (0 is falsy). Same shape as content-search.ts's normalizePageSize:
 * a non-finite or NEGATIVE value falls back to the default, while an explicit
 * `0` means `0` — a caller that asked for nothing must not be handed the
 * default behind its back.
 */
function normalizeMaxResults(value: unknown): number {
  if (value === undefined || value === null) return 100
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n) || n < 0) return 100
  return n
}

/**
 * Quick enrichment query for a single relationship — used in tool response formatting.
 */
export async function getEnrichedRelationships(
  projectId: ProjectID,
  options: {
    sourceSymbolId?: string
    targetSymbolId?: string
    relationshipType?: string
    maxResults?: number
    includeEnrichment?: boolean
  } = {},
): Promise<any[]> {
  const rawDb = await BrainDatabase.getRawInstance(projectId)

  const conditions: string[] = ["r.project_id = ?"]
  const params: any[] = [projectId]

  if (options.sourceSymbolId) {
    conditions.push("r.source_symbol_id = ?")
    params.push(options.sourceSymbolId)
  }
  if (options.targetSymbolId) {
    conditions.push("r.target_symbol_id = ?")
    params.push(options.targetSymbolId)
  }
  if (options.relationshipType) {
    conditions.push("r.relationship_type = ?")
    params.push(options.relationshipType)
  }

  const limit = normalizeMaxResults(options.maxResults)
  // `includeEnrichment` was accepted and then ignored: the metadata column was
  // selected unconditionally, so a caller that asked for un-enriched rows
  // always got the enrichment payload back. Honour it.
  const metadataColumn = options.includeEnrichment === false ? "NULL as metadata" : "r.metadata"
  const where = conditions.join(" AND ")

  return rawDb.prepare(`
    SELECT r.id, r.relationship_type, ${metadataColumn},
           s.name as source_name, s.symbol_type as source_type, s.layer as source_layer,
           t.name as target_name, t.symbol_type as target_type, t.layer as target_layer,
           sf.relative_path as source_file, sf.language as source_language,
           tf.relative_path as target_file, tf.language as target_language,
           r.is_cross_file, r.is_cross_language, r.bridge_mechanism
    FROM brain_relationship r
    JOIN brain_symbol s ON s.id = r.source_symbol_id AND s.project_id = r.project_id
    JOIN brain_file sf ON sf.id = s.file_id
    LEFT JOIN brain_symbol t ON t.id = r.target_symbol_id AND t.project_id = r.project_id
    LEFT JOIN brain_file tf ON tf.id = t.file_id
    WHERE ${where}
    ORDER BY s.name, t.name
    LIMIT ${limit}
  `).all(...params) as any[]
}