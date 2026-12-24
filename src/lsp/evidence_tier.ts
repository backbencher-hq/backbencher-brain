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

/** THE MECHANISM TIER — what a row's own stored `bridge_mechanism` proves, or
 *  `null` when it proves nothing.
 *
 *  WHY THIS EXISTS — the tier derivation above answers "how strong is this row's
 *  binding", and a `bindingBasis: "name-only"` stamp answers it too: the binding
 *  gate could not prove an import, so the row is `inferred`. But the two questions
 *  an agent actually asks about a cross-language row are different:
 *
 *    "was this edge ATTACHED by a name match?"   -> binding basis (unchanged)
 *    "what BRIDGE names it, and does that bridge carry evidence?"
 *
 *  A row whose stored `bridge_mechanism` is a member of the writer's admissible
 *  vocabulary (`CROSS_LANGUAGE_BRIDGE_MECHANISMS` — import-path, include-chain, ffi,
 *  subprocess, http-contract, generated-code) is an edge the evidence-backed writer
 *  MARKED because a stored record named the bridge: the source file's own import,
 *  a spawn whose argument names an in-project script, a generator's `generatedFrom`.
 *  That is evidence, and it outranks an enrichment pass's `name-only` stamp, which
 *  is a statement about the SYMBOL binding and not about the bridge.
 *
 *  The failure this repairs, measured on a 5,710-file project (SampleApp): one row
 *  carried `bridge_mechanism: "import-path"` AND `metadata.bindingBasis:
 *  "name-only"`, because the enrichment phase stamped the basis on a row the
 *  evidence phase had already marked. The ladder returned `inferred` and the tool
 *  reported `factCount: 0` beside `projectFlaggedEdges: 4` in the same payload.
 *
 *  DELIBERATELY ABSENT FROM THE TABLE: `name-resolution`. It is not in the writer's
 *  admissible vocabulary — it is the pre-flag name for a project-wide name match,
 *  i.e. the candidate case, not a bridge — so it keeps returning `null` and the
 *  ladder below it is unchanged for exactly the rows it was written for.
 *
 *  One table, one derivation: every surface that renders a cross-language row's
 *  tier reads this, never a second opinion. */
const MECHANISM_TIER: ReadonlyMap<string, LegendTier> = new Map([
  // The source file's own import/include row names the target file (transitively
  // for `include-chain`: a stored include row, read through a path the index holds).
  ["import-path", "import_based"],
  ["include-chain", "import_based"],
  // A native boundary (FFI declaration, `.node` addon, `.wasm` module) is a
  // structural link, the same as a call the analyzer bound.
  ["ffi", "structural"],
  // A spawn whose argument names an in-project script/program, and a generator's
  // output linked to its source by `generatedFrom`.
  ["subprocess", "structural"],
  ["generated-code", "structural"],
  // An analyzer-DECLARED remote contract: a record the analyzer read out of the
  // source, so it is a structural link rather than an inference.
  ["http-contract", "structural"],
])

/** The tier a row's own stored bridge mechanism evidences, or `null` when the
 *  mechanism proves nothing (no mechanism, an unnamed one, `name-resolution`). */
export function mechanismTier(bridgeMechanism: string | null | undefined): LegendTier | null {
  if (typeof bridgeMechanism !== "string") return null
  const normalized = bridgeMechanism.trim().toLowerCase()
  return MECHANISM_TIER.get(normalized) ?? null
}

/** XLNG-008: is this stored row a name-coincidence CANDIDATE, or an interop edge?
 *
 *  ONE derivation, and it is the same table the tier uses. Before this, two call
 *  sites (the hover's `factsFromRows`, the agent projection's `factFromRow`) each
 *  decided `candidate` from `bindingBasis` alone, while `classifyTier` had already
 *  learned that a stored mechanism OUTRANKS the enrichment phase's `name-only`
 *  stamp. The two rules then disagreed by construction about the same row, and the
 *  tool emitted
 *
 *      tier: "import_based", candidate: true
 *
 *  with the hover rendering "calls into javascript via import-path — import_based
 *  … [candidate: name-only binding, not an interop edge]": a fact that names an
 *  import path and then denies being one, in one sentence.
 *
 *  The rule, and why each half is where it is:
 *   - `mechanismTier(...) !== null` — the row's own stored record names the bridge
 *     (import path, include chain, FFI, subprocess, generated code, HTTP contract).
 *     That is evidence about the BRIDGE and it outranks a claim about the symbol
 *     binding, so it clears the candidate flag exactly as it wins the tier. This is
 *     the half that was missing; without it the flag contradicts the tier.
 *   - otherwise `bindingBasis === "name-only"` — the enrichment phase's stamp: the
 *     target was attached by a project-wide name match. A candidate.
 *   - otherwise `bridgeMechanism === "name-resolution"` — the pre-flag spelling of
 *     the same thing, still present on older rows that carry no metadata basis.
 *
 *  `name-resolution` is deliberately NOT in `MECHANISM_TIER`, which is what makes
 *  the first test the right guard rather than a second lookup table. */
export function isCandidateRow(row: {
  bindingBasis?: string | null
  bridgeMechanism?: string | null
}): boolean {
  const mechanism = typeof row.bridgeMechanism === "string" ? row.bridgeMechanism.trim().toLowerCase() : null
  if (mechanismTier(mechanism) !== null) return false
  if (row.bindingBasis === "name-only") return true
  return mechanism === "name-resolution"
}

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
  // A row the evidence-backed writer MARKED because a stored record named its
  // bridge (import-path / include-chain / ffi / subprocess / http-contract /
  // generated-code) is stronger than an enrichment pass's `bindingBasis:
  // "name-only"` stamp, which is a claim about the SYMBOL binding and not about
  // the BRIDGE. Measured on the reference store: one row carries
  // `bridge_mechanism: "import-path"` AND `bindingBasis: "name-only"`, because
  // the enrichment phase stamped the basis on a row the evidence phase had
  // already marked. Without this step the ladder answers `inferred`, the tool
  // reads the row as a candidate, and an evidenced fact is hidden behind a
  // "spelling collision" note — ledger XLNG-001.
  //
  // It is placed BEFORE the `bindingBasis` floor on purpose and it does not
  // weaken that floor: the floor still fires for every row whose mechanism is
  // `name-resolution` (returned below) or absent — which is the whole population
  // the P0-2 rule was written for. `mechanismTier` returns null for exactly
  // those rows, so a name-coincidence candidate can never be promoted by this.
  const mechanism = mechanismTier(row.bridgeMechanism)
  if (mechanism !== null) return mechanism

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
 * WHERE THE LINE ACTUALLY IS (ledger XLNG-001 / XLNG-007). This function used to
 * read `metadata.line` only, and `metadata.line` is not the field the writers of
 * `is_cross_language` write. Measured on the reference store: of 4 flagged rows,
 * 0 carried `metadata.line`, while ALL 4 carried a line somewhere else — 1 in the
 * relationship row's own `line_number` column (written by the indexer for every
 * edge) and 3 at `metadata.bridgeEvidence.line` (written by the derived-bridge
 * pass). Returning null for those hid four evidenced rows behind the
 * spelling-collision note. The vocabulary is now read in one place, strongest
 * first, and every candidate is the SAME kind of fact: a line the writer saw.
 *
 *   metadata.line              the historical spelling (still honoured, never removed)
 *   bridgeEvidence.line        what the derived-bridge writer stores today
 *   bridgeEvidence.declaredAtLine  the declaration line of the call for a derived edge
 *   rowLineNumber              the relationship row's OWN line_number column
 *
 * The two `bridgeEvidence` fields describe a call the writer resolved through a
 * stored record, which is evidence; `rowLineNumber` is the universal fallback
 * because the indexer stamps it on every relationship it writes.
 *
 * Same parse discipline as bindingBasisOf: untrusted metadata, never throws.
 */
export function crossLanguageCallSiteLine(
  metadata: string | null | undefined,
  /** brain_relationship.line_number — the row's own stored call site. Passed as a
   *  second argument so every caller keeps a signature it can satisfy, and an
   *  absent value is honest null rather than 0. */
  rowLineNumber?: number | null,
): number | null {
  return crossLanguageCallSite(metadata, rowLineNumber)?.line ?? null
}

/** The same read as `crossLanguageCallSiteLine`, plus WHERE the line came from.
 *  The surfaces publish the source because "the indexer recorded a call site" and
 *  "a derived-bridge record named the call" are different evidence, and a reader
 *  that cannot tell them apart cannot audit the fact. One parse, two views. */
/** Where a cross-language call-site line came from. The stored-column member
 *  is spelled here (and in the owner's SQL constants) so a display surface can
 *  carry the token without naming the column itself. */
export type CallSiteSource = "metadata.line" | "bridgeEvidence.line" | "bridgeEvidence.declaredAtLine" | "line_number"

export function crossLanguageCallSite(
  metadata: string | null | undefined,
  rowLineNumber?: number | null,
): { line: number; source: CallSiteSource } | null {
  const finite = (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) ? value : null
  if (metadata) {
    try {
      const parsed = JSON.parse(metadata) as unknown
      if (typeof parsed === "object" && parsed !== null) {
        const { line, bridgeEvidence } = parsed as { line?: unknown; bridgeEvidence?: unknown }
        const direct = finite(line)
        if (direct !== null) return { line: direct, source: "metadata.line" }
        if (typeof bridgeEvidence === "object" && bridgeEvidence !== null) {
          const be = bridgeEvidence as { line?: unknown; declaredAtLine?: unknown }
          const evidenceLine = finite(be.line)
          if (evidenceLine !== null) return { line: evidenceLine, source: "bridgeEvidence.line" }
          const declared = finite(be.declaredAtLine)
          if (declared !== null) return { line: declared, source: "bridgeEvidence.declaredAtLine" }
        }
      }
    } catch {
      // Unreadable metadata is not evidence; fall through to the column.
    }
  }
  const column = finite(rowLineNumber)
  return column === null ? null : { line: column, source: "line_number" }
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
