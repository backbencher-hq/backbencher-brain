// ─────────────────────────────────────────────────────────────────────────────
// READ SURFACE for the two-plane bridge model.
//
// `brain_bridge_fact` holds the analyzer-emitted contract facts and
// `brain_bridge_link` the cross-language pairings the shared pass derived from
// them (src/ast/bridge-pairing.ts). This module is the ONE reader for both read
// surfaces: `bb_cross_language` and the editor hover.
//
// It reads STORED FACTS ONLY — never infers a bridge, never re-pairs. Absence is
// declared as "no stored bridge facts" and kept separate from the legacy
// `brain_relationship` facts (is_cross_language), because the two are different
// planes: a link is a contract hand-off, not a call edge.
// ─────────────────────────────────────────────────────────────────────────────
import {
  clustersInScope,
  bridgeLanguageFamily,
  type BridgeMechanism,
} from "../ast/bridge-contract"

export const BRIDGE_DEFAULT_LIMIT = 200
export const BRIDGE_MAX_LIMIT = 1000

export interface BridgeFactRow {
  id: string
  mechanism: BridgeMechanism | string
  role: string
  evidenceKind: string
  certainty: string
  contractKey: string | null
  fromKind: string
  fromName: string
  fromFile: string | null
  fromLine: number | null
  fromMethod: string | null
  toKind: string
  toName: string
  toFile: string | null
  toLine: number | null
  toMethod: string | null
  witness: string | null
  line: number | null
  sourceFile: string
  sourceLanguage: string | null
  targetLanguage: string | null
}

export interface BridgeLinkRow {
  mechanism: string
  contractKey: string | null
  defineFactId: string
  requestFactId: string
  defineLanguage: string | null
  requestLanguage: string | null
  cardinality: string
}

export interface BridgeFactsForSymbol {
  /** Facts whose source symbol or source file is one of the asked symbol's copies. */
  facts: BridgeFactRow[]
  /** Links whose define/request fact is one of those facts. */
  links: BridgeLinkRow[]
  totalFacts: number
  totalLinks: number
  truncated: boolean
  declaredAbsent: boolean
  absenceNote: string | null
}

const FACT_COLUMNS = `id, mechanism, role, evidence_kind AS evidenceKind, certainty,
  contract_key AS contractKey,
  from_kind AS fromKind, from_name AS fromName, from_file AS fromFile, from_line AS fromLine, from_method AS fromMethod,
  to_kind AS toKind, to_name AS toName, to_file AS toFile, to_line AS toLine, to_method AS toMethod,
  witness, line, source_file AS sourceFile, source_language AS sourceLanguage, target_language AS targetLanguage`

/** Does a stored fact belong to the asked symbol? A fact's `from` is the thing
 *  that owns the behaviour (handler, caller, declaration, generated artifact).
 *  We match the symbol NAME against `from_name` OR the symbol's file against
 *  `source_file` — the same union-over-copies rule `bb_cross_language` uses, so
 *  a fact is never hidden because its copy is ambiguous. */
function factMatchesSymbol(
  fact: { fromName: string; fromFile: string | null; sourceFile: string },
  symbolName: string,
  copyFiles: readonly string[],
): boolean {
  if (fact.fromName === symbolName) return true
  if (copyFiles.length > 0 && (copyFiles.includes(fact.sourceFile) || (fact.fromFile !== null && copyFiles.includes(fact.fromFile)))) return true
  return false
}

/** Bridge facts and links touching one symbol. `copyFiles` are the project-relative
 *  files of the symbol's copies (from the caller's copy resolution). */
export function storedBridgeFactsForSymbol(
  raw: { prepare(sql: string): { all(...p: unknown[]): unknown[]; get(...p: unknown[]): unknown } },
  projectId: string,
  symbolName: string,
  copyFiles: readonly string[],
  limit = BRIDGE_DEFAULT_LIMIT,
): BridgeFactsForSymbol {
  const cap = Math.max(1, Math.min(BRIDGE_MAX_LIMIT, limit))
  let allFacts: BridgeFactRow[] = []
  try {
    // PUSH THE SYMBOL FILTER INTO SQL. The previous read loaded EVERY fact in the project and
    // filtered in JS (`rows.filter(factMatchesSymbol)`), so one hover or `bb_cross_language` call
    // on a large project read the whole `brain_bridge_fact` table. The predicate is the same
    // union-over-copies rule: from_name = symbolName OR source_file / from_file IN (copyFiles).
    // The `source_file` arm is indexed (`brain_bridge_fact_source_idx`).
    const files = copyFiles.filter((f) => f.length > 0)
    const params: unknown[] = [projectId, symbolName]
    let where = `project_id = ? AND from_name = ?`
    if (files.length > 0) {
      const ph = files.map(() => "?").join(",")
      where += ` OR (project_id = ? AND (source_file IN (${ph}) OR from_file IN (${ph})))`
      params.push(projectId, ...files, ...files)
    }
    const rows = raw
      .prepare(`SELECT ${FACT_COLUMNS} FROM brain_bridge_fact WHERE ${where}`)
      .all(...params) as BridgeFactRow[]
    allFacts = rows.filter((f) => factMatchesSymbol(f, symbolName, copyFiles))
  } catch {
    // A store written before the bridge tables existed has no fact plane; that is
    // declared absence of the NEW surface, not an error.
    return {
      facts: [], links: [], totalFacts: 0, totalLinks: 0, truncated: false,
      declaredAbsent: true,
      absenceNote: "this index has no bridge-fact table yet — re-run the indexer to populate bridge facts (two-plane model)",
    }
  }
  const totalFacts = allFacts.length
  const shownFacts = allFacts.slice(0, cap)
  const ids = new Set(shownFacts.map((f) => f.id))
  let links: BridgeLinkRow[] = []
  try {
    const allLinks = raw
      .prepare(
        `SELECT mechanism, contract_key AS contractKey, define_fact_id AS defineFactId, request_fact_id AS requestFactId,
                define_language AS defineLanguage, request_language AS requestLanguage, cardinality
           FROM brain_bridge_link WHERE project_id = ?`,
      )
      .all(projectId) as BridgeLinkRow[]
    links = allLinks.filter((l) => ids.has(l.defineFactId) || ids.has(l.requestFactId))
  } catch {
    links = []
  }
  return {
    facts: shownFacts,
    links,
    totalFacts,
    totalLinks: links.length,
    truncated: totalFacts > shownFacts.length,
    declaredAbsent: totalFacts === 0,
    absenceNote: totalFacts === 0
      ? "no stored bridge fact names this symbol in this project (the bridge-fact plane is empty for it — absent, not an error)"
      : null,
  }
}

/** Render the hover's bridge section from stored facts. Kept SEPARATE from the
 *  legacy cross-language section (resolved rows) so a contract hand-off is never
 *  read as a call edge. Empty when there is no stored bridge fact — the hover
 *  then renders nothing, same declared-absence rule as the existing section. */
export function bridgeSection(facts: readonly BridgeFactRow[], links: readonly BridgeLinkRow[]): string {
  if (facts.length === 0) return ""
  const lines = ["**bridge facts** (contract hand-offs from stored bridge facts, not call edges):"]
  const linkById = new Map<string, BridgeLinkRow>()
  for (const l of links) {
    linkById.set(l.defineFactId, l)
    linkById.set(l.requestFactId, l)
  }
  for (const f of facts) {
    const link = linkById.get(f.id)
    const otherLang = link
      ? f.id === link.defineFactId ? link.requestLanguage : link.defineLanguage
      : f.targetLanguage
    const dir = f.role === "requests" || f.role === "spawns" ? "requests" : f.role === "defines" || f.role === "binds" ? "defines" : f.role
    const toWhat = `${f.toKind} ${f.toName}`
    const card = link ? ` (${link.cardinality})` : ""
    lines.push(`- ${f.mechanism}: ${dir} ${toWhat}${f.toMethod ? ` [${f.toMethod}]` : ""}${otherLang ? ` → ${otherLang}` : ""}${card}${f.witness ? ` — witness: ${f.witness}` : ""}`)
  }
  return lines.join("\n")
}

export interface ClusterCoverageReport {
  /** Clusters activated by the languages present on disk. */
  clusters: Array<{
    id: string
    label: string
    languagesPresent: string[]
    mechanisms: string[]
    coveredLanguages: string[]
    missingLanguages: string[]
  }>
  /** Present languages that emitted no bridge fact at all. */
  languagesWithoutFacts: string[]
  factsByMechanism: Record<string, number>
  linkCount: number
  /** Never claimed as zero when the table cannot be read: null = not established. */
  available: boolean
}

/** Project-level cluster coverage: which stack clusters are in scope, which
 *  present languages have facts, and which are missing a hand-off. This is the
 *  "we linked dart↔kotlin and missed swift" report — a language with no facts is
 *  NAMED, never left to look like "no bridges exist". */
export function bridgeClusterCoverage(
  raw: { prepare(sql: string): { all(...p: unknown[]): unknown[]; get(...p: unknown[]): unknown } },
  projectId: string,
): ClusterCoverageReport {
  const out: ClusterCoverageReport = {
    clusters: [], languagesWithoutFacts: [], factsByMechanism: {}, linkCount: 0, available: false,
  }
  let files: Array<{ language: string | null }> = []
  try {
    files = raw.prepare(`SELECT DISTINCT COALESCE(language, '') AS language FROM brain_file WHERE project_id = ?`).all(projectId) as Array<{ language: string | null }>
  } catch {
    return out
  }
  const present = [...new Set(files.map((f) => String(f.language ?? "").toLowerCase()).filter((l) => l !== ""))]
  const presentFamilies = [...new Set(present.map(bridgeLanguageFamily).filter((l) => l !== ""))]
  try {
    const factRows = raw
      .prepare(`SELECT mechanism, COALESCE(source_language, '') AS lang FROM brain_bridge_fact WHERE project_id = ?`)
      .all(projectId) as Array<{ mechanism: string; lang: string }>
    const linkCount = Number(
      (raw.prepare(`SELECT COUNT(*) AS c FROM brain_bridge_link WHERE project_id = ?`).get(projectId) as { c?: number } | undefined)?.c ?? 0,
    )
    out.available = true
    out.linkCount = linkCount
    const langsWithFacts = new Set<string>()
    for (const r of factRows) {
      out.factsByMechanism[r.mechanism] = (out.factsByMechanism[r.mechanism] ?? 0) + 1
      const fam = bridgeLanguageFamily(r.lang)
      if (fam) langsWithFacts.add(fam)
    }
    out.languagesWithoutFacts = presentFamilies.filter((l) => !langsWithFacts.has(l)).sort()
    // A hand-off is COVERED when the language participates in it on EITHER side: a target
    // language that only receives facts (an html→css link whose css file emits no fact of its
    // own) HAS a hand-off and must not be named `missingLanguages` ("missing a hand-off"). The
    // pinned gate case (swift in the flutter fixture: a language with no fact of its own AND no
    // link) stays missing, because it is in neither set. (js-wave3, 2026-12-28)
    const langsInLinks = new Set<string>()
    try {
      const linkRows = raw
        .prepare(`SELECT COALESCE(define_language, '') AS dl, COALESCE(request_language, '') AS rl FROM brain_bridge_link WHERE project_id = ?`)
        .all(projectId) as Array<{ dl: string; rl: string }>
      for (const l of linkRows) {
        for (const x of [l.dl, l.rl]) {
          const fam = bridgeLanguageFamily(x)
          if (fam) langsInLinks.add(fam)
        }
      }
    } catch {
      // A store without brain_bridge_link: fall back to fact-sourced coverage only.
    }
    for (const cluster of clustersInScope(present)) {
      const presentInCluster = [...new Set(cluster.languages.map((l) => bridgeLanguageFamily(l)))].filter((l) => presentFamilies.includes(l))
      const covered = presentInCluster.filter((l) => langsWithFacts.has(l) || langsInLinks.has(l))
      out.clusters.push({
        id: cluster.id,
        label: cluster.label,
        languagesPresent: presentInCluster,
        mechanisms: [...cluster.mechanisms],
        coveredLanguages: covered,
        missingLanguages: presentInCluster.filter((l) => !covered.includes(l)),
      })
    }
  } catch {
    // No bridge tables yet: available stays false (not established), never zero.
  }
  return out
}
