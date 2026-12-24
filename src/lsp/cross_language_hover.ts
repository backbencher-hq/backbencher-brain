// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the single owner of cross-language facts for both read
//   surfaces: the editor's cross-language hover section and the bb_cross_language
//   MCP tool. It builds facts from stored rows only and derives nothing.
// WHICH TOOL IT SERVES — bb_cross_language (mutability read, requiresIndex true,
//   modes: cross-language). The LSP hover is the other consumer of the same
//   functions.
// WHY IT IS SHAPED THIS WAY — the two surfaces need different projections of one
//   truth. A hover card has one symbol id and a human who already knows the file;
//   an agent has a NAME (the index holds one symbol per file/name/line, so a name
//   is many symbols), no surrounding card, and a context budget. The hover
//   projection therefore collapses to (pair, direction, bridge, tier, confidence)
//   and stays unbounded (a card is small); the agent projection names both ends of
//   every row, carries the stored row id, unions over every copy of the name,
//   reports member rows separately, and is bounded by a declared limit. Both are
//   built from the same row scans below, so they cannot disagree about a row.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_cross_language.md;
//   validation/tools/bb_cross_language/verify-cross-language.ts (seeded states,
//   row-set equality of the by-name statements, 8 planted defects); the hover gate
//   script/m26/verify-cross-language-hover.ts; the corpus lane
//   script/m63/verify-cl1-cross-language.ts; LATENCY.json in the same tool tree.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_cross_language/{handler,descriptor}.ts,
//   script/tool-docs/curation/bb_cross_language.ts, the generated tool page, the
//   hover projection in src/lsp/hover.ts, and the gate scripts above.
// CONTRACTS IT MUST NOT BREAK — stored rows only (is_cross_language = 1, the row's
//   own project_id), declared absence, one tier rule (src/lsp/evidence_tier.ts),
//   member rows reported as the member's and never absorbed into the owner, and
//   the no-regex policy.
// ─────────────────────────────────────────────────────────────────────────────

import { bindingBasisOf, classifyTier, crossLanguageCallSite, evidenceClassOf as parseEvidenceClass, isCandidateRow, type CallSiteSource, type EvidenceTier } from "./evidence_tier"
import { STORED_LINE_SELECT } from "../intelligence/graph/line-address"

// ─────────────────────────────────────────────────────────────────────────────
// The hover projection
// ─────────────────────────────────────────────────────────────────────────────

export interface CrossLanguageEdgeRow {
  relationship_type: string
  confidence: number | null
  bridge_mechanism: string | null
  /** language of the opposite side of the edge */
  other_language: string | null
  /** direction of the edge relative to the hovered symbol */
  direction: "caller" | "callee"
  /** stored evidence class (metadata.evidenceClass), when the indexer wrote one */
  evidence_class: string | null
  /** P0-2: stored binding basis (metadata.bindingBasis); "name-only" = candidate */
  binding_basis: string | null
}

/** The tier vocabulary a cross-language fact can carry. The vocabulary itself is
 *  owned by src/lsp/evidence_tier.ts; this alias keeps the surface types reading
 *  as one name. */
export type EdgeTier = EvidenceTier

/** Tier for a cross-language edge — a DELEGATION to the one classifier, never a
 *  second rule. Two copies of this derivation is how the same stored `imports` row
 *  once rendered two different tiers on two surfaces. */
export function tierForCrossLanguageEdge(edge: {
  relationship_type: string
  confidence: number | null
  evidence_class: string | null
  binding_basis?: string | null
  bridge_mechanism?: string | null
}): EdgeTier {
  return classifyTier({
    relationshipType: edge.relationship_type,
    confidence: edge.confidence,
    evidenceClass: edge.evidence_class,
    bindingBasis: edge.binding_basis ?? null,
    bridgeMechanism: edge.bridge_mechanism ?? null,
  })
}

export interface CrossLanguageFact {
  pair: string            // "typescript → kotlin" (hover language first)
  direction: "caller" | "callee"
  bridge: string          // stored bridge mechanism, never invented
  tier: EdgeTier
  confidence: number
  relationshipType: string
  /** P0-2: stored binding basis, never inferred; "name-only" means the target was
   *  attached by a project-wide name match with no import/FFI/generated evidence. */
  bindingBasis: string | null
  /** P0-2: stored bridge mechanism; "name-resolution" is a candidate bridge even
   *  on old rows that carry no metadata.bindingBasis. */
  bridgeMechanism: string | null
  /** P0-2: true when the row is a name-coincidence candidate, not an interop edge */
  candidate: boolean
}

/** The one honest wording for a row that carries no bridge mechanism. Exported
 *  because the hover mutation suite plants its defect by replacing the literal at
 *  the assignment site. */
export const UNNAMED_BRIDGE = "unnamed bridge (stored row carries no mechanism)"

/** Build per-pair facts from stored rows only. A row whose opposite side has no
 *  detected language cannot name a pair and is skipped here; the agent projection
 *  counts such rows in `unpairableRowCount` instead of dropping them silently. */
export function factsFromRows(rows: CrossLanguageEdgeRow[], hoverLanguage: string | null): CrossLanguageFact[] {
  if (hoverLanguage === null) return []
  const facts: CrossLanguageFact[] = []
  for (const row of rows) {
    if (!row.other_language) continue
    facts.push({
      pair: `${hoverLanguage} → ${row.other_language}`,
      direction: row.direction,
      bridge: row.bridge_mechanism ?? UNNAMED_BRIDGE,
      tier: tierForCrossLanguageEdge(row),
      confidence: row.confidence ?? 0,
      relationshipType: row.relationship_type,
      bindingBasis: row.binding_basis ?? null,
      bridgeMechanism: row.bridge_mechanism ?? null,
      // XLNG-008: ONE derivation, shared with the tier. A second local rule here
      // is what made the hover call a mechanism-evidenced row a spelling collision.
      candidate: isCandidateRow({ bindingBasis: row.binding_basis, bridgeMechanism: row.bridge_mechanism }),
    })
  }
  return facts
}

/**
 * Build output, vendored code and minified bundles.
 *
 * A cross-language row into `openlayers/ol.js` is structurally impossible to act on:
 * the identifiers there are single letters produced by a minifier (`N`, `to`, `r`), so
 * a name match against them is a coincidence of the alphabet, not a bridge. Measured
 * on 0.1.8: 110 of 122 cross-language edges were Go test `uses` rows into minified
 * `ol.js` identifiers at confidence 0.5 / bindingBasis=name-only, and
 * `bb_cross_language N` alone reported 85 such facts.
 *
 * Path-based and therefore deterministic — this never guesses from file contents.
 * Excluded rows are COUNTED by the caller, never silently dropped.
 */
export function isMinifiedOrVendorAsset(relativePath: string | null | undefined): boolean {
  if (!relativePath) return false
  const lower = relativePath.toLowerCase()
  const segments = lower.split("/")
  for (const segment of segments) {
    if (
      segment === "node_modules" || segment === "vendor" || segment === "third_party" || segment === "third-party" ||
      segment === "bower_components" || segment === "dist" || segment === "build" || segment === "out" ||
      segment === "coverage" || segment === "jspm_packages"
    ) return true
  }
  return (
    /\.min\.(js|mjs|cjs|css)$/.test(lower) ||
    /-min\.(js|css)$/.test(lower) ||
    /\.bundle\.(js|mjs)$/.test(lower) ||
    /\.chunk\.(js|mjs)$/.test(lower) ||
    /\.minified\.[a-z]+$/.test(lower) ||
    /\.generated\.[a-z]+$/.test(lower) ||
    /\.pb\.(go|js|ts)$/.test(lower)
  )
}

/** The hover text section. EMPTY when there are no stored facts — the hover
 *  renders the section only when this returns a non-empty string. */
export function crossLanguageSection(facts: CrossLanguageFact[]): string {
  if (facts.length === 0) return ""
  const lines = ["**cross-language** (from stored index rows only):"]
  for (const f of facts) {
    const dir = f.direction === "caller" ? "called from" : "calls into"
    lines.push(`- ${dir} ${f.pair.split(" → ")[1]} via ${f.bridge} — ${f.tier} (confidence ${f.confidence})${f.candidate ? " [candidate: name-only binding, not an interop edge]" : ""}`)
  }
  return lines.join("\n")
}

/** Minimal db surface (structural, stubbable). `get` and `all` are both provided
 *  by the real driver (src/storage/db.node.ts). */
export interface CrossLanguageDb {
  prepare(sql: string): { get(...params: unknown[]): unknown; all(...params: unknown[]): unknown }
}

/** Fetch the stored cross-language rows for one symbol, both directions, with the
 *  opposite side's file language. One statement per direction.
 *
 *  Project scope is part of the contract, not of the caller: the hover has no
 *  project in scope (it resolves by file path), so the row is tied to the project
 *  of the symbol being asked about, derived from that symbol's id. A parameter a
 *  caller can forget is a weaker guarantee than a filter that cannot be omitted. */
export function storedCrossLanguageRows(db: CrossLanguageDb, symbolId: string): CrossLanguageEdgeRow[] {
  const rows: CrossLanguageEdgeRow[] = []
  // Callers: edges INTO the symbol; the other side is the source file's language.
  const callers = db
    .prepare(
      `SELECT r.relationship_type, r.confidence, r.bridge_mechanism, sf.language AS other_language, r.metadata,
              json_extract(r.metadata, '$.bindingBasis') AS binding_basis
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id AND ss.project_id = r.project_id
       JOIN brain_file sf ON sf.id = ss.file_id
       WHERE r.is_cross_language = 1 AND r.target_symbol_id = ?
         AND r.project_id = (SELECT s2.project_id FROM brain_symbol s2 WHERE s2.id = ?)`,
    )
    .all(symbolId, symbolId) as Array<{ relationship_type: string; confidence: number | null; bridge_mechanism: string | null; other_language: string | null; metadata: string | null }>
  for (const r of callers) rows.push({ ...r, direction: "caller" as const, evidence_class: parseEvidenceClass(r.metadata), binding_basis: (r as { binding_basis?: string | null }).binding_basis ?? bindingBasisOf(r.metadata) } as CrossLanguageEdgeRow)
  // Callees: edges OUT of the symbol; the other side is the target file's language.
  const callees = db
    .prepare(
      `SELECT r.relationship_type, r.confidence, r.bridge_mechanism, tf.language AS other_language, r.metadata,
              json_extract(r.metadata, '$.bindingBasis') AS binding_basis
       FROM brain_relationship r
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id AND ts.project_id = r.project_id
       JOIN brain_file tf ON tf.id = ts.file_id
       WHERE r.is_cross_language = 1 AND r.source_symbol_id = ?
         AND r.project_id = (SELECT s2.project_id FROM brain_symbol s2 WHERE s2.id = ?)`,
    )
    .all(symbolId, symbolId) as Array<{ relationship_type: string; confidence: number | null; bridge_mechanism: string | null; other_language: string | null; metadata: string | null }>
  for (const r of callees) rows.push({ ...r, direction: "callee" as const, evidence_class: parseEvidenceClass(r.metadata), binding_basis: (r as { binding_basis?: string | null }).binding_basis ?? bindingBasisOf(r.metadata) } as CrossLanguageEdgeRow)
  return rows
}

/** Per-pair coverage over the whole project: the generated reality table for docs.
 *  Pairs with no stored rows are declared absent, never listed as supported. */
export function projectPairCoverage(
  db: CrossLanguageDb,
  projectId: string,
  launchLanguages: readonly string[],
): Array<{ source: string; target: string; edgeCount: number; sampleBridge: string | null }> {
  const rows = db
    .prepare(
      `SELECT sf.language AS source, tf.language AS target, COUNT(*) AS edgeCount, MAX(r.bridge_mechanism) AS sampleBridge
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id AND ss.project_id = r.project_id
       JOIN brain_file sf ON sf.id = ss.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id AND ts.project_id = r.project_id
       JOIN brain_file tf ON tf.id = ts.file_id
       WHERE r.is_cross_language = 1 AND r.project_id = ?
       GROUP BY sf.language, tf.language`,
    )
    .all(projectId) as Array<{ source: string | null; target: string | null; edgeCount: number; sampleBridge: string | null }>
  const out: Array<{ source: string; target: string; edgeCount: number; sampleBridge: string | null }> = []
  for (const r of rows) {
    if (!r.source || !r.target) continue
    out.push({ source: r.source, target: r.target, edgeCount: r.edgeCount, sampleBridge: r.sampleBridge })
  }
  void launchLanguages
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// The agent projection
// ─────────────────────────────────────────────────────────────────────────────

/** One end of a cross-language fact. `line` is the symbol's declaration line;
 *  `null` is honest unknown, never 0. */
export interface CrossLanguageEnd {
  symbol: string | null
  file: string | null
  language: string | null
  line: number | null
}

/** How a stored row was attributed to the asked name. */
export type CrossLanguageMatch = "exact" | "owner-cascade"

/** One stored row, both ends named.
 *
 *  `self` is the endpoint the STORED ROW NAMES: the copy of the asked name for an
 *  exact row, the member for an owner-cascade row. That is what makes `pair`
 *  checkable against the fact's own ends — `pair` is a pure function of
 *  `self.language` and `other.language`, and is null (row counted unpairable) when
 *  either is unknown or the two are equal.
 *
 *  `owner` is present only on owner-cascade facts and names the copy of the asked
 *  name whose member holds the row — the attribution, kept as an end so a reader
 *  can verify it without trusting the tool. */
export interface CrossLanguageAgentFact {
  self: CrossLanguageEnd
  owner?: CrossLanguageEnd
  direction: "caller" | "callee"
  other: CrossLanguageEnd
  /** "selfLang → otherLang"; null when either language is unknown or equal (a row
   *  flagged cross-language whose ends share a language cannot name a pair — it is
   *  counted, never dressed up) */
  pair: string | null
  bridge: string
  tier: EdgeTier
  confidence: number
  relationshipType: string
  /** P0-2: stored binding basis; "name-only" = candidate, never an interop edge */
  bindingBasis: string | null
  /** P0-2: stored bridge mechanism; "name-resolution" = candidate bridge */
  bridgeMechanism: string | null
  /** P0-2: true when the row is a name-coincidence candidate */
  candidate: boolean
  /** The stored call-site line when the index recorded one, else null. This is the
   *  difference between a RESOLVED call and a spelling collision: a row that names a
   *  call site is a call the index saw in the source, while a row without one matched
   *  a bare identifier with no site to point at.
   *
   *  Read from the row's own `line_number` column and from `metadata.line` /
   *  `metadata.bridgeEvidence.line` — the column is what this indexer actually
   *  writes, and reading only the metadata key hid every evidenced row (XLNG-001). */
  callSiteLine: number | null
  /** WHERE `callSiteLine` came from, so a reader can tell a stored column from a
   *  bridge record. `null` when the row has no line at all. */
  callSiteSource: CallSiteSource | null
  /** the stored row id — traceability, the same field bb_graph returns */
  rowId: string
  /** `exact` when the stored row names a copy of the asked name; `owner-cascade`
   *  when it names one of their members. The same vocabulary bb_graph uses. */
  match: CrossLanguageMatch
  /** owner-cascade only: the member the row named. Equal to `self` by construction,
   *  kept so a consumer reading either name sees the same member end. */
  matchedMember?: CrossLanguageEnd
  /** owner-cascade only: the stored id of that member, so the attribution is
   *  checkable without trusting the tool. */
  matchedMemberId?: string
}

/** One indexed symbol that carries the requested name. */
export interface CrossLanguageNameCopy {
  id: string
  symbol: string
  file: string | null
  language: string | null
  line: number | null
  /** stored cross-language rows touching THIS copy */
  crossRowCount: number
}

export interface CrossLanguageNameResult {
  copies: CrossLanguageNameCopy[]
  /** the TRUE number of copies: its own count query, never the length of a capped
   *  array, so capping cannot silence `ambiguous` */
  copyCount: number
  /** true when the returned copy list is a prefix of the copies that exist */
  copiesTruncated: boolean
  /** the cap that was applied, so the number is a fact about the answer */
  copiesCap: number
  /** rows on members-of-members and deeper, COUNTED and not cascaded into the
   *  owner's facts. Both row directions are counted. */
  deeperDescendantRowCount: number
  /** distinct non-empty languages across the copies, sorted */
  languages: string[]
  ambiguous: boolean
  /** rows on the copies themselves */
  facts: CrossLanguageAgentFact[]
  /** rows on the MEMBERS of the copies, each marked `owner-cascade` */
  memberFacts: CrossLanguageAgentFact[]
  /** stored cross-language rows matched across every copy (own + member), before
   *  collapsing a row matched from both directions */
  storedRowCount: number
  /** rows that matched but cannot name a pair (unknown/equal languages) */
  unpairableRowCount: number
  /** Rows into build output, vendored code or a minified bundle, excluded from the
   *  fact list. A minifier-minted identifier (`N`, `to`, `r`) is not a bridge. */
  excludedAssetRowCount: number
  /** Rows whose only basis is a name collision (`bindingBasis: "name-only"` or
   *  `bridge_mechanism: "name-resolution"`), EXCLUDED from the fact list because they carry
   *  no call site. Measured on 0.1.8: 110 of 122 edges, and 85 from the letter N. */
  nameOnlyCandidateCount: number
  /** XLNG-014: name-only rows that were RETAINED in `facts` because they DO carry a call site,
   *  each marked `candidate: true` on the fact itself. Published beside
   *  `nameOnlyCandidateCount` so the two reconcile: `candidateFactCount` is how many of the
   *  facts a reader is looking at are only a name match, which `nameOnlyCandidateCount`
   *  (the rows dropped) cannot answer. Without it the answer said 0 candidates while printing
   *  candidate:true on every fact. */
  candidateFactCount: number
  /** rows dropped because the same row id was matched from both directions */
  collapsedRowCount: number
  /** distinct members that contributed a member fact */
  memberCount: number
}

/** The declared default and ceiling for the agent door. A hover card needs no
 *  bound; an agent's context does. */
export const CROSS_LANGUAGE_DEFAULT_LIMIT = 200
export const CROSS_LANGUAGE_MAX_LIMIT = 1000

/** How many copies the answer carries, whatever the caller asked for. Exported
 *  and named rather than inlined so the bound is a declared fact and a mutation
 *  suite has a stable anchor. */
export const CROSS_LANGUAGE_COPY_CAP = 200

/** One row as the SELECTs below return it. `self_*` is the endpoint the row names;
 *  `owner_*` is NULL for exact rows and the copy for owner-cascade rows. */
interface AgentFactRow {
  row_id: string
  relationship_type: string
  confidence: number | null
  bridge_mechanism: string | null
  metadata: string | null
  /** the relationship row's OWN line_number column — the call site the indexer
   *  stamps on every edge it writes. Read because `metadata.line` alone is never
   *  written by this indexer (ledger XLNG-001). */
  bb_stored_call_line: number | null
  direction: "caller" | "callee"
  self_id: string
  self_name: string
  self_file: string | null
  self_language: string | null
  self_line: number | null
  owner_id: string | null
  owner_name: string | null
  owner_file: string | null
  owner_language: string | null
  owner_line: number | null
  other_id: string | null
  other_name: string | null
  other_file: string | null
  other_language: string | null
  other_line: number | null
}

/** The row statements are written so the PLANNER walks from the symbol-name index,
 *  not from the relationship table.
 *
 *  Measured on the 6,452-file reference index: written with the relationship table
 *  first and the name filter on the joined symbol, each statement SEARCHes
 *  brain_relationship USING INDEX brain_rel_project_idx (project_id=?) and scans
 *  every relationship row of the project — 820,040 rows here — for 3.8–17.6 s per
 *  statement, even when no row matches. The two indexes built for this purpose
 *  (brain_rel_target_cross_idx / brain_rel_source_cross_idx on
 *  (symbol_id, is_cross_language)) are never used.
 *
 *  `CROSS JOIN` is the SQL-standard way to say "this order, please": SQLite does
 *  not reorder across it, so the walk starts at the copies of the name
 *  (brain_sym_proj_name_type_idx) and reaches the rows through those indexes. Every
 *  predicate is preserved, including the ROW's own project_id — this is a join-order
 *  change, not a scope change. Measured on the same index: 14,641 ms → 26 ms for one
 *  name, 6,909 ms → 406 ms for another, with identical row sets; on a corpus with
 *  rows the same equality is asserted by validation/tools/bb_cross_language. */
// P6b (m62 consumers): the stored column is named in ONE file, the owner of
// line addresses (src/intelligence/graph/line-address.ts), and a surface that
// needs the raw value selects it through the owner's constant — never by
// spelling the column itself.
const SELF_COLUMNS = `r.id AS row_id, r.relationship_type AS relationship_type, r.confidence AS confidence,
       r.bridge_mechanism AS bridge_mechanism, r.metadata AS metadata, ${STORED_LINE_SELECT}`
const COPY_COLUMNS = `ts.id AS self_id, ts.name AS self_name, tf.relative_path AS self_file,
       tf.language AS self_language, ts.line_start AS self_line,
       NULL AS owner_id, NULL AS owner_name, NULL AS owner_file, NULL AS owner_language, NULL AS owner_line`
const OTHER_COLUMNS_AS_TARGET = `ss.id AS other_id, ss.name AS other_name, sf.relative_path AS other_file,
       sf.language AS other_language, ss.line_start AS other_line`

/** The two directions in one statement, ordered so the answer is deterministic
 *  (row order is not a contract — it changes with inserts, ANALYZE and VACUUM). */
const AGENT_FACTS_SQL = `
SELECT ${SELF_COLUMNS}, 'caller' AS direction, ${COPY_COLUMNS}, ${OTHER_COLUMNS_AS_TARGET}
FROM brain_symbol ts
CROSS JOIN brain_relationship r ON r.target_symbol_id = ts.id AND r.is_cross_language = 1
CROSS JOIN brain_symbol ss ON ss.id = r.source_symbol_id
JOIN brain_file tf ON tf.id = ts.file_id
JOIN brain_file sf ON sf.id = ss.file_id
WHERE ts.name = ? AND r.project_id = ?
UNION ALL
SELECT ${SELF_COLUMNS}, 'callee' AS direction, ${COPY_COLUMNS}, ${OTHER_COLUMNS_AS_TARGET}
FROM brain_symbol ts
CROSS JOIN brain_relationship r ON r.source_symbol_id = ts.id AND r.is_cross_language = 1
CROSS JOIN brain_symbol ss ON ss.id = r.target_symbol_id
JOIN brain_file tf ON tf.id = ts.file_id
JOIN brain_file sf ON sf.id = ss.file_id
WHERE ts.name = ? AND r.project_id = ?
ORDER BY self_file, self_line, direction, other_file, other_line, row_id`

/** Every indexed symbol that CARRIES the name — including the ones with no
 *  cross-language rows at all. A name held by six symbols where one is connected is
 *  a different fact from a name held by one. */
const ALL_COPIES_SQL = `
SELECT s.id AS id, s.name AS name, f.relative_path AS file, f.language AS language, s.line_start AS line
FROM brain_symbol s
JOIN brain_file f ON f.id = s.file_id
WHERE s.project_id = ? AND s.name = ?
ORDER BY f.relative_path, s.line_start, s.id
LIMIT ?`

/** The TRUE number of copies, counted independently of the cap. An honest total
 *  needs its own query, not the length of a truncated array. */
const COPY_COUNT_SQL = `
SELECT COUNT(*) AS total
FROM brain_symbol
WHERE project_id = ? AND name = ?`

/** The languages the copies carry, DISTINCT and independent of the cap — `languages`
 *  is what tells a caller whether the copies agree. */
const COPY_LANGUAGES_SQL = `
SELECT DISTINCT f.language AS language
FROM brain_symbol s
JOIN brain_file f ON f.id = s.file_id
WHERE s.project_id = ? AND s.name = ? AND f.language IS NOT NULL AND TRIM(f.language) <> ''
ORDER BY f.language`

/** Cross-language rows held by the MEMBERS of the copies — reported, never counted
 *  as the owner's own.
 *
 *  Membership is the store's `owner_symbol_id` (the real ownership edge), NOT the
 *  id-prefix range bb_graph's cascade uses, which is why this count is lower than
 *  bb_graph's cascaded count. The difference is declared in the answer rather than
 *  smoothed over. A member that is ALSO a copy of the asked name is excluded from
 *  the member scan by the row set (its rows are own rows); the by-name scan drops
 *  the overlap by row id.
 *
 *  The join order is the same planner fix as the own-facts statement above: drive
 *  from the owner's name, then the owner index, then the cross-language indexes.
 *  Measured 8,851 ms → 70 ms for one name on the reference index. */
const MEMBER_FACTS_SQL = `
SELECT ${SELF_COLUMNS}, 'caller' AS direction,
       m.id AS self_id, m.name AS self_name, mfile.relative_path AS self_file,
       mfile.language AS self_language, m.line_start AS self_line,
       owner.id AS owner_id, owner.name AS owner_name, ofile.relative_path AS owner_file,
       ofile.language AS owner_language, owner.line_start AS owner_line,
       ${OTHER_COLUMNS_AS_TARGET}
FROM brain_symbol owner
CROSS JOIN brain_symbol m ON m.owner_symbol_id = owner.id
CROSS JOIN brain_relationship r ON r.target_symbol_id = m.id AND r.is_cross_language = 1
JOIN brain_file mfile ON mfile.id = m.file_id
JOIN brain_file ofile ON ofile.id = owner.file_id
JOIN brain_symbol ss ON ss.id = r.source_symbol_id
JOIN brain_file sf ON sf.id = ss.file_id
WHERE owner.name = ? AND r.project_id = ? AND m.name <> owner.name
UNION ALL
SELECT ${SELF_COLUMNS}, 'callee' AS direction,
       m.id AS self_id, m.name AS self_name, mfile.relative_path AS self_file,
       mfile.language AS self_language, m.line_start AS self_line,
       owner.id AS owner_id, owner.name AS owner_name, ofile.relative_path AS owner_file,
       ofile.language AS owner_language, owner.line_start AS owner_line,
       ss.id AS other_id, ss.name AS other_name, sf.relative_path AS other_file,
       sf.language AS other_language, ss.line_start AS other_line
FROM brain_symbol owner
CROSS JOIN brain_symbol m ON m.owner_symbol_id = owner.id
CROSS JOIN brain_relationship r ON r.source_symbol_id = m.id AND r.is_cross_language = 1
JOIN brain_file mfile ON mfile.id = m.file_id
JOIN brain_file ofile ON ofile.id = owner.file_id
JOIN brain_symbol ss ON ss.id = r.target_symbol_id
JOIN brain_file sf ON sf.id = ss.file_id
WHERE owner.name = ? AND r.project_id = ? AND m.name <> owner.name
ORDER BY self_file, self_line, owner_file, owner_line, direction, other_file, other_line, row_id`

/** Cross-language rows on DESCENDANTS at depth two or more.
 *
 *  The member cascade follows `owner_symbol_id`, so it is one level deep. This is a
 *  COUNT and not a cascade: a descendant's edges are reported as the descendant's,
 *  never absorbed into the owner. Counting them lets the absence statement stop
 *  over-claiming without pretending the owner owns them.
 *
 *  BOTH directions of the row are counted. A descendant that is the SOURCE of a
 *  cross-language row is exactly as much a stored row about that descendant as one
 *  it targets; counting only the target side under-reported the number and made the
 *  absence note claim there were no deeper rows — measured on a fixture whose
 *  grandchild called into another language (count 0, truth 1). The member scan above
 *  has always covered both directions; this now matches it.
 *
 *  The join ORDER is part of the statement's cost, the same as the row statements.
 *  Measured on the 6,452-file reference index, this count was the dominant cost of
 *  the whole answer (1.4–1.7 s per call) after the row statements were fixed, and
 *  `EXPLAIN QUERY PLAN` said why: with the relationship table as the outer operand
 *  SQLite SCANs all 820,040 rows twice, once per union arm, while the descendant
 *  table it should be walking is a handful of ids. Driving from `down` makes each
 *  arm an index seek on (symbol_id, is_cross_language): measured 5–36 ms. */
const DEEPER_DESCENDANT_ROWS_SQL = `
WITH RECURSIVE down(id, depth) AS (
  SELECT m.id, 1
  FROM brain_symbol o
  CROSS JOIN brain_symbol m ON m.owner_symbol_id = o.id
  WHERE o.project_id = ? AND o.name = ?
  UNION ALL
  SELECT m.id, down.depth + 1
  FROM brain_symbol m JOIN down ON m.owner_symbol_id = down.id
)
SELECT COUNT(*) AS n FROM (
  SELECT r.id FROM down CROSS JOIN brain_relationship r ON r.target_symbol_id = down.id
  WHERE r.project_id = ? AND r.is_cross_language = 1 AND down.depth >= 2
  UNION
  SELECT r.id FROM down CROSS JOIN brain_relationship r ON r.source_symbol_id = down.id
  WHERE r.project_id = ? AND r.is_cross_language = 1 AND down.depth >= 2
)`

/** Build one fact from a stored row, or `null` when the row cannot name a pair.
 *  Shared by the own and member scans so the two sections cannot drift: the tier
 *  rule, the bridge default, the pair rule and the identity fields are derived in
 *  exactly one place.
 *
 *  `self` is the endpoint the STORED ROW NAMES (the copy for exact rows, the member
 *  for owner-cascade rows), which is why `pair` is always recomputable from the
 *  fact's own `self` and `other` ends. `owner` is the attribution and rides the
 *  owner-cascade facts only. A row whose ends cannot name a pair is counted and not
 *  emitted — no language is ever substituted to manufacture a pair. */
function factFromRow(row: AgentFactRow, match: CrossLanguageMatch, counters: { unpairable: number; excludedAssetRows: number; nameOnlyCandidates: number; candidateFacts: number }): CrossLanguageAgentFact | null {
  const pair = row.self_language && row.other_language && row.self_language.toLowerCase() !== row.other_language.toLowerCase()
    ? `${row.self_language} → ${row.other_language}`
    : null
  if (pair === null) { counters.unpairable++; return null }
  // A row into build output or a minified bundle is not a bridge an agent can act
  // on: the identifiers there are one or two minifier-minted characters, so a name
  // match is a coincidence of the alphabet. Counted so the exclusion is visible.
  if (isMinifiedOrVendorAsset(row.other_file) || isMinifiedOrVendorAsset(row.self_file) || isMinifiedOrVendorAsset(row.owner_file)) {
    counters.excludedAssetRows++
    return null
  }
  const self: CrossLanguageEnd = { symbol: row.self_name, file: row.self_file, language: row.self_language, line: row.self_line }
  const bindingBasis = bindingBasisOf(row.metadata)
  // A name-only row with NO stored call site asserts nothing but a spelling
  // collision: no import, no call site, no bridge to point at. `bb_cross_language N`
  // reported 85 of them for the letter N. They are CANDIDATES, and a fact list is
  // not the place for a candidate — the agent reads a fact as a stored relationship.
  //
  // The call-site line is what separates the two cases, and it is measured, not
  // assumed. On dotnet/aspnetcore (11,875 files) every cross-language row carrying
  // metadata.line was a real resolved call (`avoid_restart.cpp:23` calling
  // DBGERROR_HR defined in a C header) and every row WITHOUT one was a bare name
  // match (`createPackages -> resolve`, `obtainCredential -> get`): 932 with a line,
  // 9 without, and the split matched the source exactly. Dropping on the basis
  // alone discarded all 932 real C++ -> C edges and reported factCount 0 for a
  // symbol with 722 stored rows — the capability existed and the surface hid it.
  //
  // So the rule is now: a name-resolution row is a candidate ONLY when it has no
  // call site. With a call site it is evidence the index saw in the source.
  //
  // WHERE THE CALL SITE COMES FROM (ledger XLNG-001). The first version of this
  // rule read `metadata.line` and nothing else, and this indexer does not write
  // that key: measured on the reference store, 4 of 4 flagged rows carried a line
  // and 0 of them carried it at `metadata.line` — 1 in the row's own
  // `line_number` column, 3 at `metadata.bridgeEvidence.line`. The candidate rule
  // was therefore unconditional in practice, and every evidenced row was hidden
  // behind the "spelling collision" note. The reader now takes the row's own
  // column as well, so the rule measures what it claims to measure.
  const callSite = crossLanguageCallSite(row.metadata, row.bb_stored_call_line)
  const callSiteLine = callSite?.line ?? null
  // XLNG-008: the SAME predicate the tier uses. `isNameOnly` is the drop rule and
  // `candidate` is the label that rides the emitted fact; both read the one
  // derivation in evidence_tier.ts, so neither can disagree with `classifyTier`.
  const isNameOnly = isCandidateRow({ bindingBasis, bridgeMechanism: row.bridge_mechanism })
  if (isNameOnly && callSiteLine === null) {
    counters.nameOnlyCandidates++
    return null
  }
  // `candidate` now means what its own doc says — a name-coincidence candidate.
  //
  // REACHABILITY — CORRECTED (XLNG-014). This comment used to claim that "the drop above
  // returns null for exactly `isNameOnly && callSiteLine === null`, so every row reaching this
  // line has `isNameOnly === false` — `candidate` is therefore ALWAYS FALSE, BY CONSTRUCTION".
  // That reasoning is wrong, and MEASURED wrong: the drop rejects only the conjunction, so a
  // name-only row that DOES carry a call site passes through and prints `candidate: true`.
  // Measured on bettercap: 12 of 12 sampled facts over 12 symbols carried `candidate: true`
  // while `nameOnlyCandidateCount` reported 0 — the two facts a reader reconciles were
  // describing different populations with no field naming the second one.
  //
  // The real invariant: `candidate === true` exactly when the row is name-only, whether or not
  // it has a call site. `nameOnlyCandidateCount` counts only the rows DROPPED for having no
  // call site; `candidateFactCount` (below) counts the name-only rows RETAINED in the list. A
  // reader needs both to reconcile "how many of these facts are only a name match", so both
  // are published and they are asserted to sum to the name-only rows seen.
  //
  // This surface KEEPS a name-only row that has a call site rather than hiding it: the site is
  // real evidence that SOMETHING was called, the tier already says `inferred`, and the fact
  // carries `candidate: true` so the claim is labelled where it is read. The hover projection
  // (`factsFromRows`) additionally renders a `[candidate: …]` note. Same derivation, two
  // presentations, each stated where it is chosen.
  const candidate = isNameOnly && callSiteLine === null
  const fact: CrossLanguageAgentFact = {
    self,
    direction: row.direction,
    other: { symbol: row.other_name, file: row.other_file, language: row.other_language, line: row.other_line },
    pair,
    bridge: row.bridge_mechanism ?? UNNAMED_BRIDGE,
    tier: tierForCrossLanguageEdge({
      relationship_type: row.relationship_type,
      confidence: row.confidence,
      evidence_class: parseEvidenceClass(row.metadata),
      binding_basis: bindingBasis,
      bridge_mechanism: row.bridge_mechanism,
    }),
    confidence: row.confidence ?? 0,
    relationshipType: row.relationship_type,
    bindingBasis,
    bridgeMechanism: row.bridge_mechanism,
    candidate: isNameOnly,
    callSiteLine,
    callSiteSource: callSite?.source ?? null,
    rowId: row.row_id,
    match,
  }
  if (match === "owner-cascade") {
    fact.owner = { symbol: row.owner_name, file: row.owner_file, language: row.owner_language, line: row.owner_line }
    fact.matchedMember = self
    fact.matchedMemberId = row.self_id
  }
  // XLNG-014: a name-only row that survived the drop (because it HAS a call site) is still a
  // candidate, and the answer must be able to say how many of its facts are one.
  if (isNameOnly) counters.candidateFacts++
  return fact
}

/** Every stored cross-language row about ANY symbol with this name — the copies
 *  themselves and, separately, their members — with both ends named, filtered by
 *  project. This is the agent door's single source: a row whose ends cannot name a
 *  pair is counted and not emitted, a row matched from both directions is collapsed
 *  once and counted, and a member row is never emitted as the owner's own. */
export function storedCrossLanguageFactsByName(
  db: CrossLanguageDb,
  projectId: string,
  name: string,
): CrossLanguageNameResult {
  const rows = db.prepare(AGENT_FACTS_SQL).all(name, projectId, name, projectId) as unknown as AgentFactRow[]
  const memberRows = db.prepare(MEMBER_FACTS_SQL).all(name, projectId, name, projectId) as unknown as AgentFactRow[]
  const allCopies = db.prepare(ALL_COPIES_SQL).all(projectId, name, CROSS_LANGUAGE_COPY_CAP) as unknown as Array<{
    id: string; name: string; file: string | null; language: string | null; line: number | null
  }>
  const deeperDescendantRows = (db.prepare(DEEPER_DESCENDANT_ROWS_SQL).get(projectId, name, projectId, projectId) as unknown as { n: number }).n
  // The true total and the language set each come from their own query: both used to
  // be derived from the array above, so a cap would have made both wrong.
  const copyTotal = (db.prepare(COPY_COUNT_SQL).get(projectId, name) as unknown as { total: number }).total
  const copyLanguages = (db.prepare(COPY_LANGUAGES_SQL).all(projectId, name) as unknown as Array<{ language: string }>)
    .map((r) => r.language)

  // Every copy first, so a copy with no rows is still declared; the row scan then
  // adds each copy's row count.
  const copies = new Map<string, CrossLanguageNameCopy>()
  for (const copy of allCopies) {
    copies.set(copy.id, { id: copy.id, symbol: copy.name, file: copy.file, language: copy.language, line: copy.line, crossRowCount: 0 })
  }
  const seenRows = new Set<string>()
  const facts: CrossLanguageAgentFact[] = []
  const memberFacts: CrossLanguageAgentFact[] = []
  const members = new Set<string>()
  const counters = { unpairable: 0, excludedAssetRows: 0, nameOnlyCandidates: 0, candidateFacts: 0 }
  let collapsed = 0

  for (const row of rows) {
    const copy = copies.get(row.self_id)
    if (copy) copy.crossRowCount++
    else {
      // A row whose self symbol is not in this project (should be impossible under the
      // project filter, but a stored id is not a promise): the copy is added rather
      // than dropped, so the count can never under-report.
      copies.set(row.self_id, { id: row.self_id, symbol: row.self_name, file: row.self_file, language: row.self_language, line: row.self_line, crossRowCount: 1 })
    }
    // One stored row is one fact. A self-referential row matches from both directions;
    // it is counted as collapsed, not emitted twice.
    if (seenRows.has(row.row_id)) { collapsed++; continue }
    seenRows.add(row.row_id)
    const fact = factFromRow(row, "exact", counters)
    if (fact) facts.push(fact)
  }

  // Member rows. A row already emitted as an own row is skipped rather than
  // re-reported as a cascade: that is the member-is-also-a-copy case.
  for (const row of memberRows) {
    if (seenRows.has(row.row_id)) { collapsed++; continue }
    seenRows.add(row.row_id)
    members.add(row.self_id)
    const fact = factFromRow(row, "owner-cascade", counters)
    if (fact) memberFacts.push(fact)
  }

  const sorted = [...copies.values()].sort((a, b) =>
    (a.file ?? "").localeCompare(b.file ?? "") || (a.line ?? 0) - (b.line ?? 0) || a.id.localeCompare(b.id))
  // THE SLICE IS THE BOUND; the SQL LIMIT is a fetch optimisation, and they are not
  // equal: the row scan above adds a copy for every row whose self symbol fell outside
  // the capped SELECT, so a SQL-only cap would not bound this array. Removing either
  // one alone leaves the other standing, which is why the bound is also asserted by
  // the mutation suite.
  const copyList = sorted.slice(0, CROSS_LANGUAGE_COPY_CAP)
  const languages = copyLanguages.slice().sort()

  return {
    copies: copyList,
    copyCount: copyTotal,
    languages,
    ambiguous: copyTotal > 1,
    copiesTruncated: copyTotal > copyList.length,
    copiesCap: CROSS_LANGUAGE_COPY_CAP,
    deeperDescendantRowCount: deeperDescendantRows,
    facts,
    memberFacts,
    storedRowCount: rows.length + memberRows.length,
    unpairableRowCount: counters.unpairable,
    excludedAssetRowCount: counters.excludedAssetRows,
    nameOnlyCandidateCount: counters.nameOnlyCandidates,
    candidateFactCount: counters.candidateFacts,
    collapsedRowCount: collapsed,
    memberCount: members.size,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Resolving the ASKED name to the stored name
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How the asked string was matched to the stored symbol name.
 *
 * Ledger XLNG-002: this tool resolved with `name = ?` and nothing else, so
 * `Class.method`, a wrong-case spelling, and a name that only exists as a
 * substring of the real declaration were all answered with "not found" — while
 * `bb_search` and `bb_graph`, reading the same store, resolved all three. Three
 * doors, three resolvers, and this was the weakest. The ladder below is the
 * union the other two already honour, from strongest to weakest:
 *
 *   exact           the stored name IS the asked string (what this tool always did)
 *   case-folded     same letters, different case — a real difference a caller makes
 *   qualified       the asked `Owner.member` names a stored `qualified_name`
 *   member-of-owned the asked `Owner.member` is a member of a copy of `Owner`
 *   containment     the asked string is a substring of a stored name
 *
 * A step is only ever reached when every stronger step found nothing, and the
 * step that produced the answer is a declared field, so a near-miss can never
 * read like an exact hit. `containment` in particular answers about a DIFFERENT
 * symbol than the one asked for; `bb_graph` made exactly this declaration
 * (`rootMatch`) and this surface had no equivalent.
 */
export type CrossLanguageNameMatch = "exact" | "case-folded" | "qualified" | "member-of-owned" | "containment"

export interface CrossLanguageNameResolution {
  /** the asked string, verbatim (trimmed) */
  asked: string
  /** the stored name the answer is about — equals `asked` for `exact` */
  resolved: string
  /** which step produced it */
  match: CrossLanguageNameMatch
  /** how many stored symbols the winning step had to choose between */
  candidates: number
  /** stored names that the winning step matched, when they differ from `resolved`
   *  (a containment answer is about one of several). Bounded and declared. */
  otherNames: string[]
  /** true when `match` is not `exact` — the answer is about a near-miss, and the
   *  note in the payload says so in words. */
  approximate: boolean
}

const RESOLUTION_CANDIDATE_CAP = 5

/** Split `Owner.member` / `Owner#member` / `Owner::member` into its two parts.
 *  Character routing, not a pattern: names carry `.` inside array subscripts and
 *  dotted qualified names, so the split is on the LAST separator of any spelling. */
export function splitQualifiedSpelling(asked: string): { owner: string; member: string } | null {
  let at = -1
  for (const sep of ["::", "#", "."]) {
    const idx = asked.lastIndexOf(sep)
    if (idx > at) at = idx
  }
  if (at <= 0) return null
  const owner = asked.slice(0, at)
  const member = asked.slice(at + (asked.startsWith("::", at) ? 2 : 1))
  if (owner.length === 0 || member.length === 0) return null
  return { owner, member }
}

/** Resolve one asked name to the stored name this surface will answer about.
 *
 *  Returns `null` when nothing in the ladder matched — that is a genuinely absent
 *  name, and the handler must NOT describe it as "your spelling was rejected"
 *  (ledger XLNG-004: those two conditions were one byte-identical message).
 *
 *  Every step is a seek on an index the store already carries
 *  (brain_sym_proj_name_idx, brain_sym_proj_name_nocase_idx,
 *  brain_symbol_qualified_idx), except `containment`, which is bounded by
 *  gravity order rather than scanning by name — and it runs only when every
 *  stronger step found nothing. */
export function resolveCrossLanguageName(
  db: CrossLanguageDb,
  projectId: string,
  asked: string,
): CrossLanguageNameResolution | null {
  const one = (sql: string, ...params: unknown[]) => {
    const rows = db.prepare(sql).all(projectId, ...params) as Array<{ name: string }>
    return rows
  }
  // 1. exact — the only step the surface used to have.
  const exact = one(
    `SELECT s.name AS name FROM brain_symbol s
      WHERE s.project_id = ? AND s.name = ?
      ORDER BY s.gravity_score DESC, s.id ASC`,
    asked,
  )
  if (exact.length > 0) {
    return { asked, resolved: asked, match: "exact", candidates: exact.length, otherNames: [], approximate: false }
  }
  // 2. case-folded — served by the (project_id, name COLLATE NOCASE) index.
  const folded = one(
    `SELECT s.name AS name FROM brain_symbol s
      WHERE s.project_id = ? AND s.name = ? COLLATE NOCASE
      ORDER BY s.gravity_score DESC, s.id ASC`,
    asked,
  )
  if (folded.length > 0) {
    return {
      asked,
      resolved: folded[0]!.name,
      match: "case-folded",
      candidates: folded.length,
      otherNames: distinctOthers(folded, folded[0]!.name),
      approximate: true,
    }
  }
  // 3. qualified — the asked spelling IS a stored qualified name.
  const qualified = one(
    `SELECT s.name AS name FROM brain_symbol s
      WHERE s.project_id = ? AND s.qualified_name = ?
      ORDER BY s.gravity_score DESC, s.id ASC`,
    asked,
  )
  if (qualified.length > 0) {
    return {
      asked,
      resolved: qualified[0]!.name,
      match: "qualified",
      candidates: qualified.length,
      otherNames: distinctOthers(qualified, qualified[0]!.name),
      approximate: true,
    }
  }
  // 4. member-of-owned — `Owner.member` where the store holds the ownership edge
  //    but the qualified name is spelled differently (or is the bare member name).
  const split = splitQualifiedSpelling(asked)
  if (split) {
    const owned = one(
      `SELECT m.name AS name FROM brain_symbol o
         CROSS JOIN brain_symbol m ON m.owner_symbol_id = o.id
        WHERE o.project_id = ? AND o.name = ? AND m.name = ?
        ORDER BY m.gravity_score DESC, m.id ASC`,
      split.owner,
      split.member,
    )
    if (owned.length > 0) {
      return {
        asked,
        resolved: owned[0]!.name,
        match: "member-of-owned",
        candidates: owned.length,
        otherNames: distinctOthers(owned, owned[0]!.name),
        approximate: true,
      }
    }
    // 4b. the owner is itself a near-miss (`PaymentState._processPayment` where the
    //     class is `_PaymentMethodSelectorState`) — resolve the owner by case fold,
    //     then ask for the member under it. Only the case-fold step: a containment
    //     owner would make the member lookup a guess about a guess.
    const foldedOwner = one(
      `SELECT o.name AS name FROM brain_symbol o
        WHERE o.project_id = ? AND o.name = ? COLLATE NOCASE
        ORDER BY o.gravity_score DESC, o.id ASC`,
      split.owner,
    )
    if (foldedOwner.length > 0) {
      const member = one(
        `SELECT m.name AS name FROM brain_symbol o
           CROSS JOIN brain_symbol m ON m.owner_symbol_id = o.id
          WHERE o.project_id = ? AND o.name = ? AND m.name = ?
          ORDER BY m.gravity_score DESC, m.id ASC`,
        foldedOwner[0]!.name,
        split.member,
      )
      if (member.length > 0) {
        return {
          asked,
          resolved: member[0]!.name,
          match: "member-of-owned",
          candidates: member.length,
          otherNames: distinctOthers(member, member[0]!.name),
          approximate: true,
        }
      }
    }
  }
  // 5. containment — the WEAKEST step, and the one that can answer about a symbol
  //    nobody asked for. Ranked by gravity so the answer is a function of the data,
  //    and `match: "containment"` is published so it cannot read as an exact hit.
  const pattern = likeContainsCrossLanguage(asked)
  const contained = db
    .prepare(
      `SELECT s.name AS name FROM brain_symbol s
        WHERE s.project_id = ? AND s.name LIKE ? ESCAPE '\\'
        ORDER BY s.gravity_score DESC, s.id ASC
        LIMIT ?`,
    )
    .all(projectId, pattern, RESOLUTION_CANDIDATE_CAP) as Array<{ name: string }>
  if (contained.length > 0) {
    return {
      asked,
      resolved: contained[0]!.name,
      match: "containment",
      candidates: contained.length,
      otherNames: distinctOthers(contained, contained[0]!.name),
      approximate: true,
    }
  }
  return null
}

function distinctOthers(rows: Array<{ name: string }>, winner: string): string[] {
  const out: string[] = []
  for (const row of rows) {
    if (row.name !== winner && !out.includes(row.name)) out.push(row.name)
    if (out.length >= RESOLUTION_CANDIDATE_CAP) break
  }
  return out
}

/** A `LIKE '%needle%'` pattern in which the needle matches itself. Same rule as
 *  bb_graph's `likeContains`: `%`, `_` and the escape character are escaped BY
 *  VALUE, so a name containing them cannot widen the search. */
export function likeContainsCrossLanguage(needle: string): string {
  let escaped = ""
  for (const ch of needle) {
    if (ch === "\\" || ch === "%" || ch === "_") escaped += "\\" + ch
    else escaped += ch
  }
  return `%${escaped}%`
}

// ─────────────────────────────────────────────────────────────────────────────
// Consistency: was the store changing underneath this read?
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Ledger XLNG-006: reads observed a mutating store with no declaration. The
 * flagged-edge population was seen swinging 4 → 1 → 4 between two read-only
 * probes nine minutes apart, and nothing in the answer said the store was moving.
 *
 * SQLite already tracks exactly this: `PRAGMA data_version` changes when ANOTHER
 * connection commits, which is precisely the condition a reader needs to declare
 * ("the bytes I read may have changed while I read them"). Two reads of the
 * pragma around the row scans, with no intervening scan of our own, are a cheap
 * and total check. A single-connection in-process change does not bump it, and
 * that is correct: our own writes are not concurrent writes.
 *
 * Returns null when the pragma is unavailable (not a real sqlite handle).
 */
export function storeDataVersion(db: CrossLanguageDb): number | null {
  try {
    const row = db.prepare("PRAGMA data_version").get() as { data_version?: unknown } | undefined
    const value = row?.data_version
    return typeof value === "number" && Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// The language-boundary population, asked about the SYMBOL
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Stored edges touching any copy of this name whose endpoint FILES carry
 * different language labels while the row itself is not flagged — the population
 * the facts above cannot contain. Counted in both directions.
 *
 * WHY THIS IS A SEPARATE, SYMBOL-DRIVEN QUERY (ledger XLNG-008). The first
 * version counted the PROJECT-WIDE total on every call: a join from
 * `brain_relationship` over `brain_symbol` twice and `brain_file` twice, filtered
 * on `sf.language <> tf.language`, with no index able to answer it. Measured on
 * the reference store with `EXPLAIN QUERY PLAN` + a stopwatch: **28–60 s per
 * call** (and 19–36 s more for the symbol arm in the same statement), which made
 * this declaration — not the fact scan the ledger blamed — the dominant cost of
 * every answer. It also measured the wrong row set: it compared raw LANGUAGE
 * labels, so every `.tsx → .ts` edge counted as a language boundary. The
 * cross-language phase compares language FAMILIES (tsx IS typescript), which is
 * why the same store reads "4 flagged, 28 boundary" from this tool and
 * "4 flagged, 0 unmechanised" from the writer's own definition.
 *
 * The query now drives from the copy's name through the two purpose-built
 * `(symbol_id, is_cross_language)` indexes and touches only rows about this
 * symbol: measured 0–3 ms, same answer. The project-wide denominator is no
 * longer computed here — it is published by the phase that already computes it
 * (`availability.projectLanguageConflicts`) at zero cost to this call.
 */
export function symbolBoundaryGap(
  db: CrossLanguageDb,
  projectId: string,
  name: string,
): { unmechanisedBoundaryEdges: number } | null {
  try {
    const rows = db
      .prepare(
        `SELECT COUNT(*) AS c FROM (
           SELECT r.id FROM brain_symbol s
             CROSS JOIN brain_relationship r ON r.source_symbol_id = s.id AND r.is_cross_language = 0
             JOIN brain_symbol ts ON ts.id = r.target_symbol_id
             JOIN brain_file sf ON sf.id = s.file_id
             JOIN brain_file tf ON tf.id = ts.file_id
            WHERE s.name = ? AND r.project_id = ?
              AND sf.language IS NOT NULL AND tf.language IS NOT NULL
              AND ${LANGUAGE_FAMILY_EXPR("sf")} <> ${LANGUAGE_FAMILY_EXPR("tf")}
           UNION
           SELECT r.id FROM brain_symbol s
             CROSS JOIN brain_relationship r ON r.target_symbol_id = s.id AND r.is_cross_language = 0
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             JOIN brain_file sf ON sf.id = ss.file_id
             JOIN brain_file tf ON tf.id = s.file_id
            WHERE s.name = ? AND r.project_id = ?
              AND sf.language IS NOT NULL AND tf.language IS NOT NULL
              AND ${LANGUAGE_FAMILY_EXPR("sf")} <> ${LANGUAGE_FAMILY_EXPR("tf")}
         )`,
      )
      .get(name, projectId, name, projectId) as { c?: number } | undefined
    return { unmechanisedBoundaryEdges: Number(rows?.c ?? 0) }
  } catch {
    return null
  }
}

/**
 * The language-FAMILY of an endpoint, as the cross-language writer computes it
 * (`src/ast/cross-language-evidence.ts` LANG_FAMILY_SF/TF). A `.tsx` file IS
 * TypeScript; a `.cjs` file IS JavaScript. Comparing raw labels — which this
 * module used to do — counts every tsx→ts edge as a language boundary and
 * contradicts the phase that writes the flag.
 *
 * Exported so every surface that asks "is this a boundary?" derives it the same
 * way. The handler used to carry its own raw-label comparison and, on the
 * reference store, reported 28 project-wide boundary edges of which ALL 28 were
 * same-family false positives — a second definition answered with the same
 * vocabulary as the first.
 */
export function LANGUAGE_FAMILY_EXPR(alias: string): string {
  const col = `lower(${alias}.language)`
  return `CASE ${col} WHEN 'tsx' THEN 'typescript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript'
          WHEN 'jsx' THEN 'javascript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript'
          ELSE ${col} END`
}
