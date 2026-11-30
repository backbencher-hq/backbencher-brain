// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the single owner of the evidence-tier vocabulary and the tier
//   derivation rule on the server side: one surface, one answer (§14 Truth Rule 1).
// WHICH TOOL IT SERVES — bb_graph, bb_impact, bb_analyze, bb_cross_language and the IDE
//   hover/navigation twins; every surface classifies stored relationship rows here.
// WHY SHAPED THIS WAY — before this module the same stored row was classified in three
//   places with three different answers, so one surface could read "indexed" while
//   another rendered "structural" and the legend declared a vocabulary without that word.
// WHERE ITS EVIDENCE LIVES — validation/m55/results (tiers), validation/m63 (cross-language
//   and wiring), validation/m28/results (union and surface parity).
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/lsp/hover.ts, src/lsp/cross_language_hover.ts,
//   src/intelligence/graph/graph-engine.ts, script/m26/graph-core.ts.
// CONTRACTS IT MUST NOT BREAK — the emitted vocabulary is EXACTLY the declared set;
//   derivation is one pure function; an unknown stored label never collapses silently.
// ─────────────────────────────────────────────────────────────────────────────
// one surface, one answer: the vocabulary and the derivation rule live here.
//
// The SINGLE owner of the evidence-tier vocabulary and the tier derivation
// rule on the server side. Before this module the same stored row was
// classified in three places with three different answers (found by a
// wire probe):
//
//   src/lsp/hover.ts               `imports` -> "indexed"   (legacy bucket)
//   src/lsp/cross_language_hover.ts `imports` -> "import_based" (W4 rule)
//   script/m26/graph-core.ts       `imports` -> "import_based" (W4 legend)
//
// so one symbol's hover card could read `evidence: indexed, structural` while
// the hub rendered the SAME rows as `structural · 0.9` and the legend declared
// a five-tier vocabulary that does not contain "indexed". A vocabulary that
// changes per surface is not a vocabulary.
//
// Two decisions, both declared:
//
//   VOCABULARY (one vocabulary, the legend's). The emitted set is EXACTLY the
//   legend's five tiers plus the declared `unknown` — no more. A stored
//   evidenceClass is a tier CLAIM only when it is one of those five; the
//   legacy labels the index still carries (`indexed`, `semantic_candidate`)
//   are then not claims at all, so the row's own kind decides (which is more
//   informative, and is what the strict fixture expectation already
//   declares). The pre-T5 hover emitted `indexed` for a stored legacy label,
//   which is a tier the legend does not contain — a badge vocabulary that
//   cannot be rendered is not a vocabulary. `unknown` is the declared answer
//   when a symbol carries no rows at all: a surface that cannot determine a
//   tier says so; it never guesses one.
//
//   RULE (one derivation, one place). The W4 rule — the SAME rule the
//   webview legend is built from:
//     1. a STORED legend-tier evidenceClass wins (the analyzer's own
//        classification; never re-derived, never re-upgraded);
//     2. the structural set at confidence >= 0.7 is `structural` — below the
//        floor the edge is a guess and MUST read `inferred` (the 0.7 floor
//        mirrors the inheritance threshold in src/intelligence/patterns.ts);
//     3. `import(s)` -> import_based, `reference(s)`/`use(s)`/`usage` ->
//        usage_contextual, `references_qualified` -> reference_qualified
//        (the W4 legend vocabulary — this is what removed the legacy
//        "indexed" answer the hover used to give for those kinds);
//     4. any other kind reads `inferred` — the legend's own wording for a
//        heuristic classification (see TIER_MEANINGS: "a guess … treat as a
//        hint, never as fact").
//
//   ORDER (one ranking, one primary). The declared order is the legend's
//   order (script/m26/graph-core.ts EDGE_TIERS, strongest first). A symbol's
//   tier LIST is deduplicated and sorted by that order, and its PRIMARY tier
//   (`provenance.evidenceClass`) is the first member of that list — so the
//   primary can never disagree with the list. The pre-T5 code sorted
//   alphabetically and took `tiers[0]`, which made `indexed` (alphabetically
//   first) the reported primary of a symbol whose only real evidence was
//   `structural` — the defect this module fixes.
//
// The webview core is import-pure by contract (script/m26/verify-webview-core
// P1: zero imports), so it cannot import this module; it mirrors the rule and
// the vocabulary, and script/m55/verify-tiers.ts drift-gates the mirror at
// SOURCE level (it extracts EDGE_TIERS from the core's source and compares it
// to EVIDENCE_TIERS here — the same pattern the W4 verifier uses for the
// hover gloss). The mirror is declared, asserted, and detected on drift; it
// is never a second opinion.

/** The declared vocabulary, in the legend's order (strongest first). Mirrors
 *  script/m26/graph-core.ts EDGE_TIERS — drift-gated by script/m55/
 *  verify-tiers.ts T5-P4 (source-level, not by duplication in the gate). */
export const EVIDENCE_TIERS = [
  "structural",
  "import_based",
  "usage_contextual",
  "reference_qualified",
  "inferred",
] as const

export type LegendTier = (typeof EVIDENCE_TIERS)[number]

/** Declared UNCLAIMED store labels: labels the index can still
 *  carry that are NOT tier claims — an analyzer that stored one declined to
 *  classify the row, so the row's kind decides (see the header). Declared
 *  here so the decision is visible and so script/m55/verify-tiers.ts can
 *  assert it is deliberate rather than an oversight. */
export const UNCLAIMED_STORE_LABELS = ["indexed", "semantic_candidate"] as const

export type EvidenceTier = LegendTier | "unknown"

/** The declared rank: legend order, then the declared unknown. One table —
 *  ordering and primary both read it. */
const TIER_RANK: Record<EvidenceTier, number> = {
  structural: 0,
  import_based: 1,
  usage_contextual: 2,
  reference_qualified: 3,
  inferred: 4,
  unknown: 5,
}

/** Relationship kinds that are parser-deterministic structure. The union of
 *  the W4 legend set and the containment/exports/instantiates facts the
 *  analyzers stamp structural. */
const STRUCTURAL_KINDS: ReadonlySet<string> = new Set([
  "call",
  "calls",
  "extends",
  "inherits",
  "implements",
  "overrides",
  "override",
  "contains",
  "exports",
  "instantiates",
  // EXTENDED 2026-10-18 (canonical vocabulary). These three are PARSER-DETERMINISTIC by the same
  // argument the set already carries for extends/implements: `mixes_in` reads the `with` clause,
  // `renders` reads a JSX element's tag, `decorates` reads a decorator node attached to a
  // declaration. Leaving them out is not neutral — every tier reader falls through to `inferred`,
  // so an edge the analyzer read straight off the grammar would be presented as a guess.
  "mixes_in",
  "renders",
  "decorates",
])

/** The declared 0.7 floor (see header). */
export const STRUCTURAL_FLOOR = 0.7

// `part_of` is a DIRECTIVE (a Dart `part`/`part of` statement) — module-level like imports, not a
// structural fact about a symbol, so it takes the import-based tier rather than the structural one.
const IMPORT_KINDS: ReadonlySet<string> = new Set(["import", "imports", "part_of"])
const USAGE_CONTEXT_KINDS: ReadonlySet<string> = new Set(["reference", "references", "use", "uses", "usage"])
const REFERENCE_QUALIFIED_KINDS: ReadonlySet<string> = new Set(["references_qualified", "reference_qualified"])

/** A stored evidence class is a CLAIM only when it is a legend tier. Any
 *  other stored value (the unclaimed labels, free text, an empty string) is
 *  not tier evidence and falls through to derivation — never a free-text
 *  tier, and never a tier the legend cannot render. */
export function isDeclaredTier(value: string): value is LegendTier {
  return (EVIDENCE_TIERS as readonly string[]).includes(value)
}

/** THE derivation rule. One row in, one tier out. Every server surface calls
 *  this (or `classifyStoredRow`) — there is no second derivation.
 *
 *  P0-2 (fix campaign): a row whose metadata records `bindingBasis: "name-only"`
 *  is a name-coincidence CANDIDATE, never a structural/import-based edge — the
 *  binding gate floors its confidence and stamps the basis, and this rule makes
 *  every read surface render it `inferred` even if a stored tier claim or a
 *  relationship kind would otherwise promote it. */
export function classifyTier(row: {
  relationshipType: string
  confidence: number | null
  /** stored metadata.evidenceClass, already parsed — null when none */
  evidenceClass: string | null
  /** stored metadata.bindingBasis — "name-only" is a candidate, not an edge */
  bindingBasis?: string | null
  /** stored brain_relationship.bridge_mechanism — "name-resolution" is a CANDIDATE
   *  bridge (triage ISSUE-02/L-2: every bettercap cross row was name-resolution),
   *  including on OLD indexes whose metadata predates metadata.bindingBasis. */
  bridgeMechanism?: string | null
}): EvidenceTier {
  if (row.bindingBasis === "name-only") return "inferred"
  // Retro-honesty (P0-2): a stored name-resolution bridge means the target was
  // attached by a project-wide name match. It is never structural/import_based,
  // whatever the stored evidenceClass or confidence says — that over-claim is the
  // exact defect the triage proved, and existing indexes carry it.
  if (row.bridgeMechanism === "name-resolution") return "inferred"

  const stored = row.evidenceClass
  if (stored !== null && isDeclaredTier(stored)) return stored

  const t = row.relationshipType.trim().toLowerCase()
  if (STRUCTURAL_KINDS.has(t)) return (row.confidence ?? 0) >= STRUCTURAL_FLOOR ? "structural" : "inferred"
  if (IMPORT_KINDS.has(t)) return "import_based"
  if (USAGE_CONTEXT_KINDS.has(t)) return "usage_contextual"
  if (REFERENCE_QUALIFIED_KINDS.has(t)) return "reference_qualified"
  return "inferred"
}

/** The stored shape every surface reads (`brain_relationship` columns). The
 *  metadata parse lives HERE so no caller re-implements it — unreadable
 *  metadata is not evidence and falls through to derivation. */
export interface StoredTierRow {
  relationship_type: string
  confidence: number | null
  metadata?: string | null
  /** brain_relationship.bridge_mechanism, when the caller selected it */
  bridge_mechanism?: string | null
}

export function evidenceClassOf(metadata: string | null | undefined): string | null {
  if (!metadata) return null
  try {
    const parsed = JSON.parse(metadata) as unknown
    if (typeof parsed !== "object" || parsed === null) return null
    const { evidenceClass, method } = parsed as { evidenceClass?: unknown; method?: unknown }
    if (method === "regex") return "inferred"
    return typeof evidenceClass === "string" ? evidenceClass : null
  } catch {
    return null
  }
}

/** P0-2: the STORED binding basis (`metadata.bindingBasis`). "name-only" means the
 *  target was attached by a project-wide name match with no import/FFI/generated
 *  evidence; read surfaces publish it instead of implying `targetBasis: symbol`. */
export function bindingBasisOf(metadata: string | null | undefined): string | null {
  if (!metadata) return null
  try {
    const parsed = JSON.parse(metadata) as unknown
    if (typeof parsed !== "object" || parsed === null) return null
    const { bindingBasis } = parsed as { bindingBasis?: unknown }
    return typeof bindingBasis === "string" ? bindingBasis : null
  } catch {
    return null
  }
}

/**
 * The stored CALL-SITE line for a relationship row (metadata.line), or null.
 *
 * WHY THIS EXISTS — a stored cross-language row can mean two very different things:
 *
 *   a RESOLVED CALL — the indexer saw an expression at a line and bound it to a
 *     declaration. `metadata.line` is that call site. Example, verified on
 *     dotnet/aspnetcore: `avoid_restart.cpp:23` calls `DBGERROR_HR`, defined at
 *     `IIS-Common/Include/dbgutil.h:96`. The edge is a real C++ -> C call.
 *
 *   A SPELLING COLLISION — a bare identifier matched a name elsewhere with no call
 *     site recorded. Examples from the same index: `createPackages -> resolve`,
 *     `obtainCredential -> get`. There is nothing to point at.
 *
 * Measured on that 11,875-file index: 932 cross-language rows carried a call site,
 * 9 did not, and the split matched the source exactly on inspection. The surfaces
 * therefore use this field — not the bridge mechanism alone — to decide whether a
 * row is a candidate or evidence. Classifying on `bridge_mechanism ===
 * "name-resolution"` alone discarded all 932 real edges and reported an empty fact
 * list for a symbol with 722 stored rows.
 *
 * Same parse discipline as bindingBasisOf: untrusted metadata, never throws.
 */
export function crossLanguageCallSiteLine(metadata: string | null | undefined): number | null {
  if (!metadata) return null
  try {
    const parsed = JSON.parse(metadata) as unknown
    if (typeof parsed !== "object" || parsed === null) return null
    const { line } = parsed as { line?: unknown }
    return typeof line === "number" && Number.isFinite(line) ? line : null
  } catch {
    return null
  }
}

export function classifyStoredRow(row: StoredTierRow): EvidenceTier {
  return classifyTier({
    relationshipType: row.relationship_type,
    confidence: row.confidence,
    evidenceClass: evidenceClassOf(row.metadata),
    bindingBasis: bindingBasisOf(row.metadata),
    bridgeMechanism: row.bridge_mechanism ?? null,
  })
}

/** Deduplicate + order a tier collection by the declared rank. The order is
 *  stable and declared — never alphabetical, never insertion-order. */
export function orderTiers(tiers: Iterable<EvidenceTier>): EvidenceTier[] {
  const set = new Set<EvidenceTier>()
  for (const t of tiers) set.add(t)
  return [...set].sort((a, b) => TIER_RANK[a] - TIER_RANK[b])
}

/** The declared primary: the strongest tier the symbol actually carries, by
 *  the declared rank. Always a member of the list it describes (empty list ->
 *  the declared `unknown`), so a primary can never contradict its list. */
export function primaryTier(tiers: readonly EvidenceTier[]): EvidenceTier {
  if (tiers.length === 0) return "unknown"
  return orderTiers(tiers)[0]!
}

/** A symbol's tier set: derived once from its stored rows. This is the whole
 *  of the symbol-tier decision — hover's `evidenceTiers`, the hub row chips
 *  and the legend all describe this same set. */
export function symbolTierSet(rows: readonly StoredTierRow[]): EvidenceTier[] {
  return orderTiers(rows.map(classifyStoredRow))
}
