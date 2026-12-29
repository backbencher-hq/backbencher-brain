// ─────────────────────────────────────────────────────────────────────────────
// THE SHARED PAIRING PASS — the only writer of `brain_bridge_link`.
//
// Reads the analyzer-emitted facts from `brain_bridge_fact` (stored by the
// indexer from ParseResult.bridgeFacts), joins them on their CONTRACT KEY via
// `pairBridgeFacts` in bridge-contract.ts, and writes one link per
// define/request pair in DIFFERENT language families. Re-derived project-wide
// on every run so a removed fact disappears its link (idempotent, not an
// upgrade-only stamp).
//
// Also computes the CLUSTER COVERAGE report: which languages a project's stack
// contains, which clusters are in scope, and which cluster languages emitted no
// bridge fact. That is the answer to "we linked dart↔kotlin and missed swift":
// the report names every present language with zero facts instead of letting a
// partial sample look complete.
// ─────────────────────────────────────────────────────────────────────────────
import {
  pairBridgeFacts,
  clustersInScope,
  BRIDGE_MECHANISMS,
  type BridgeFact,
  type BridgeMechanism,
} from "./bridge-contract"

type RawDb = {
  prepare(sql: string): {
    all(...params: unknown[]): unknown[]
    get(...params: unknown[]): unknown
    run(...params: unknown[]): { changes?: number }
  }
  run(sql: string): { changes?: number } | undefined
}

export interface BridgePairOutcome {
  facts: number
  links: number
  byMechanism: Record<string, number>
  linksByCardinality: Record<string, number>
  /** Present languages that emitted no fact at all — the miss the cluster rule exists for. */
  languagesWithoutFacts: string[]
  /** Clusters in scope for this project, with per-cluster coverage. */
  clusters: Array<{
    id: string
    label: string
    languagesPresent: string[]
    mechanisms: string[]
    coveredLanguages: string[]
    missingLanguages: string[]
  }>
  unavailable?: string
  /** Stale facts removed by the project-scoped sweep before the join. */
  staleFactsRemoved?: number
}

/** Map one stored row back to the BridgeFact shape. */
function rowToFact(row: any): { id: string; fact: BridgeFact; language: string | null } {
  return {
    id: String(row.id),
    language: row.source_language ?? null,
    fact: {
      mechanism: row.mechanism as BridgeMechanism,
      role: row.role,
      evidenceKind: row.evidence_kind,
      certainty: row.certainty,
      contractKey: row.contract_key ?? undefined,
      from: { kind: row.from_kind, name: row.from_name, file: row.from_file ?? undefined, line: row.from_line ?? undefined, method: row.from_method ?? undefined },
      to: { kind: row.to_kind, name: row.to_name, file: row.to_file ?? undefined, line: row.to_line ?? undefined, method: row.to_method ?? undefined },
      witness: row.witness ?? undefined,
      line: row.line ?? undefined,
      sourceLanguage: row.source_language ?? undefined,
      targetLanguage: row.target_language ?? undefined,
    } as BridgeFact,
  }
}

export function pairStoredBridgeFacts(rawDb: RawDb, projectId: string): BridgePairOutcome {
  const byMechanism: Record<string, number> = {}
  const linksByCardinality: Record<string, number> = {}
  const out: BridgePairOutcome = {
    facts: 0,
    links: 0,
    byMechanism,
    linksByCardinality,
    languagesWithoutFacts: [],
    clusters: [],
  }
  try {
    // ── STALE-FACT SWEEP (PY-R3-04) ─────────────────────────────────────────
    // The indexer deletes a file's facts only when that file emits at least one
    // fact, so a file that stops emitting (or is deleted) leaves its old rows
    // behind and they keep pairing forever. Sweep project-scoped: any fact whose
    // `source_file` no longer names a `brain_file` row is removed before the join.
    // `source_file` is the project-relative path the indexer stored; compare on
    // `brain_file.relative_path`, falling back to `path` for hosts that store an
    // absolute path.
    let sweptStale = 0
    try {
      const stale = rawDb
        .prepare(
          `DELETE FROM brain_bridge_fact
            WHERE project_id = ?
              AND NOT EXISTS (
                SELECT 1 FROM brain_file f
                 WHERE f.project_id = brain_bridge_fact.project_id
                   AND (f.relative_path = brain_bridge_fact.source_file OR f.path = brain_bridge_fact.source_file)
              )`,
        )
        .run(projectId)
      sweptStale = Number((stale as any)?.changes ?? 0)
    } catch {
      // A store without brain_file (bare unit store) leaves facts untouched.
      sweptStale = 0
    }
    const rows = rawDb
      .prepare(
        `SELECT id, mechanism, role, evidence_kind, certainty, contract_key,
                from_kind, from_name, from_file, from_line, from_method,
                to_kind, to_name, to_file, to_line, to_method,
                witness, line, source_file, source_language, target_language
           FROM brain_bridge_fact WHERE project_id = ?`,
      )
      .all(projectId) as any[]
    out.facts = rows.length
    out.staleFactsRemoved = sweptStale
    for (const r of rows) byMechanism[r.mechanism] = (byMechanism[r.mechanism] ?? 0) + 1

    // ── TARGET-FILE EXISTENCE FOR SELF-PAIRS (RUST-W4-X-05/07) ─────────────────────────────
    // A `subprocess`/`generated-code`/`schema-contract` fact names a file on its `to` side
    // (`scripts/tool.py`, `proto/x.proto`). If that file is not a row in `brain_file`, the link is
    // a claim about a path the project does not hold — e.g. a `Command::new` argument that merely
    // ends in `.py`, or a `build.rs compile_protos("proto/ghost.proto")` for a missing proto. Keep
    // the FACT (it records what the source says) but do not materialise a link for a self-pair
    // whose target is absent. Only applies when the store has a `brain_file` table; a bare unit
    // store is left untouched.
    const existingFiles = new Set<string>()
    let hasFileTable = false
    try {
      const fr = rawDb
        .prepare(`SELECT relative_path AS rp, path AS p FROM brain_file WHERE project_id = ?`)
        .all(projectId) as Array<{ rp: string | null; p: string | null }>
      hasFileTable = fr.length > 0
      for (const f of fr) {
        if (typeof f.rp === "string" && f.rp) existingFiles.add(f.rp)
        if (typeof f.p === "string" && f.p) existingFiles.add(f.p)
      }
    } catch {
      hasFileTable = false
    }
    const selfPairTargetExists = (fact: BridgeFact): boolean => {
      if (!hasFileTable) return true
      if (fact.mechanism !== "subprocess" && fact.mechanism !== "generated-code" && fact.mechanism !== "schema-contract") return true
      const target = fact.to?.file ?? fact.to?.name ?? ""
      if (!target || fact.to?.kind !== "file") return true
      return existingFiles.has(target)
    }
    const mapped = rows.map(rowToFact)
    const pairings = pairBridgeFacts(mapped).filter((p) => {
      const df = mapped.find((m) => m.id === p.defineFactId)
      const rf = mapped.find((m) => m.id === p.requestFactId)
      if (!df || !rf) return true
      if (p.defineFactId !== p.requestFactId) return true
      return selfPairTargetExists(df.fact)
    })

    rawDb.prepare(`DELETE FROM brain_bridge_link WHERE project_id = ?`).run(projectId)
    const ins = rawDb.prepare(
      `INSERT OR IGNORE INTO brain_bridge_link
        (id, project_id, mechanism, contract_key, define_fact_id, request_fact_id,
         define_language, request_language, cardinality, time_created, time_updated)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    const now = Date.now()
    for (const p of pairings) {
      const id = `${projectId}:bridge-link:${p.mechanism}:${p.defineFactId}:${p.requestFactId}`
      ins.run(id, projectId, p.mechanism, p.contractKey, p.defineFactId, p.requestFactId,
        p.defineLanguage, p.requestLanguage, p.cardinality, now, now)
      linksByCardinality[p.cardinality] = (linksByCardinality[p.cardinality] ?? 0) + 1
    }
    out.links = pairings.length

    // ── Cluster coverage ───────────────────────────────────────────────────
    const files = rawDb
      .prepare(`SELECT DISTINCT COALESCE(language, '') AS language FROM brain_file WHERE project_id = ?`)
      .all(projectId) as Array<{ language: string }>
    const present = new Set(files.map((f) => String(f.language).toLowerCase()).filter((l) => l !== ""))
    const langsWithFacts = new Set<string>()
    for (const r of rows) {
      const l = String(r.source_language ?? r.to_file?.split(".").pop() ?? "").toLowerCase()
      if (l) langsWithFacts.add(l)
    }
    out.languagesWithoutFacts = [...present].filter((l) => !langsWithFacts.has(l)).sort()
    for (const cluster of clustersInScope([...present])) {
      const presentInCluster = cluster.languages
        .map((l) => l.toLowerCase())
        .filter((l) => present.has(l) || (l === "typescript" && present.has("tsx")) || (l === "javascript" && present.has("jsx")))
      const covered = presentInCluster.filter((l) => {
        const fam = l === "tsx" ? "typescript" : l === "jsx" ? "javascript" : l
        return [...langsWithFacts].some((f) => f === fam || f === l)
      })
      out.clusters.push({
        id: cluster.id,
        label: cluster.label,
        languagesPresent: presentInCluster,
        mechanisms: [...cluster.mechanisms],
        coveredLanguages: covered,
        missingLanguages: presentInCluster.filter((l) => !covered.includes(l)),
      })
    }
  } catch (err: any) {
    out.unavailable = `bridge pairing failed: ${err?.message ?? String(err)}`
  }
  return out
}

export { BRIDGE_MECHANISMS }
