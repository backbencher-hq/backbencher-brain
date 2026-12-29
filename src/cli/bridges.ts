/**
 * `bb bridges [dir] [--json]` — the one-command cross-language report.
 *
 * Read-only. It derives the bridge census from the two stored planes
 * (`brain_bridge_fact` and `brain_bridge_link`) through the shared read helpers
 * rather than re-querying them by hand:
 *   - `bridgeClusterCoverage` (src/lsp/bridge_facts.ts) — facts by mechanism,
 *     link count, active clusters, covered vs MISSING languages, and the
 *     project-wide `languagesWithoutFacts`;
 *   - `getBridgeLinkCounts` (src/brain/bridge-links.ts) — per-mechanism link
 *     counts and the readable/unreadable distinction.
 *
 * Absence is declared, never zeroed: a store without the bridge tables reports
 * `available: false` with the counts as `null` (not established), because
 * `0 facts` and `could not read the table` are different answers.
 */
import { existsSync, statSync } from "node:fs"
import path from "node:path"
import { BrainDatabase } from "../brain/database"
import { getBridgeLinkCounts } from "../brain/bridge-links"
import { bridgeClusterCoverage, type ClusterCoverageReport } from "../lsp/bridge_facts"
import { getProjectId } from "../util/project-id"

export interface BridgeClusterRow {
  id: string
  label: string
  languagesPresent: string[]
  mechanisms: string[]
  coveredLanguages: string[]
  /** Present on disk in a cluster in scope, but emitted no bridge fact. */
  missingLanguages: string[]
}

export interface BridgesReport {
  dir: string
  projectId: string
  hasIndex: boolean
  /** False when the store has no readable bridge tables — counts are null, not zero. */
  available: boolean
  absentReason?: string
  bridgeFacts: {
    byMechanism: Record<string, number> | null
    total: number | null
  }
  bridgeLinks: {
    byMechanism: Record<string, number> | null
    /** `{ [mechanism]: { [cardinality]: count } }` — cardinality is the link's own column. */
    byMechanismAndCardinality: Record<string, Record<string, number>> | null
    total: number | null
  }
  clusters: BridgeClusterRow[] | null
  /** Present languages (family-normalized) with no stored bridge fact at all. */
  languagesWithoutFacts: string[] | null
}

function requireDir(p: string): string {
  const abs = path.resolve(p)
  if (!existsSync(abs) || !statSync(abs).isDirectory()) {
    console.error(`✗ not a directory: ${abs}`)
    process.exit(1)
  }
  return abs
}

/** Group `brain_bridge_link` by mechanism + cardinality. Guarded: a store without the
 *  table returns null rather than a fabricated empty map. */
function linkCardinalityCounts(
  raw: { prepare(sql: string): { all(...p: unknown[]): unknown[] } },
  projectId: string,
): Record<string, Record<string, number>> | null {
  try {
    const rows = raw
      .prepare(
        `SELECT mechanism, COALESCE(cardinality, '') AS cardinality, COUNT(*) AS c
           FROM brain_bridge_link WHERE project_id = ? GROUP BY mechanism, cardinality`,
      )
      .all(projectId) as Array<{ mechanism: string; cardinality: string; c: number }>
    const out: Record<string, Record<string, number>> = {}
    for (const r of rows) {
      const mechanism = String(r.mechanism)
      if (!out[mechanism]) out[mechanism] = {}
      out[mechanism]![String(r.cardinality)] = Number(r.c ?? 0)
    }
    return out
  } catch {
    return null
  }
}

/** Compute the report for one project. Pure read: opens the store read-only. */
export async function buildBridgesReport(dir: string | undefined): Promise<BridgesReport> {
  const abs = dir ? requireDir(dir) : process.cwd()
  const pid = getProjectId(abs)
  // Read-only handle: a read command must not open the store writable.
  const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
  const coverage: ClusterCoverageReport = bridgeClusterCoverage(raw as any, pid)
  const linkCounts = getBridgeLinkCounts(raw as any, pid)

  if (!coverage.available) {
    return {
      dir: abs,
      projectId: pid,
      hasIndex: true,
      available: false,
      absentReason:
        linkCounts.unavailable ??
        "this index has no bridge tables yet — re-run the indexer to populate bridge facts (two-plane model)",
      bridgeFacts: { byMechanism: null, total: null },
      bridgeLinks: { byMechanism: null, byMechanismAndCardinality: null, total: null },
      clusters: null,
      languagesWithoutFacts: null,
    }
  }

  const factsByMechanism = { ...coverage.factsByMechanism }
  const factsTotal = Object.values(factsByMechanism).reduce((a, b) => a + b, 0)
  const card = linkCardinalityCounts(raw as any, pid)
  return {
    dir: abs,
    projectId: pid,
    hasIndex: true,
    available: true,
    bridgeFacts: { byMechanism: factsByMechanism, total: factsTotal },
    bridgeLinks: {
      byMechanism: linkCounts.storeReadable ? { ...linkCounts.byMechanism } : null,
      byMechanismAndCardinality: card,
      total: linkCounts.storeReadable ? linkCounts.total : null,
    },
    clusters: coverage.clusters as BridgeClusterRow[],
    languagesWithoutFacts: coverage.languagesWithoutFacts,
  }
}

function renderText(r: BridgesReport): void {
  console.log(`bridge report for ${r.dir} (project ${r.projectId}):`)
  if (!r.available) {
    console.log("  bridge plane: NOT AVAILABLE — the counts below are not established, not zero")
    console.log(`  reason: ${r.absentReason ?? "store has no bridge tables"}`)
    return
  }
  const facts = r.bridgeFacts.byMechanism ?? {}
  console.log(`  bridge facts: ${r.bridgeFacts.total ?? 0}`)
  const mechs = Object.keys(facts)
  if (mechs.length === 0) console.log("    (no stored bridge fact)")
  for (const m of mechs) console.log(`    ${m}: ${facts[m]}`)

  const links = r.bridgeLinks.byMechanism
  console.log(`  bridge links: ${r.bridgeLinks.total ?? 0}`)
  if (links === null) {
    console.log("    link counts not established (link table unreadable)")
  } else if (Object.keys(links).length === 0) {
    console.log("    (no stored bridge link)")
  } else {
    for (const m of Object.keys(links)) {
      const card = r.bridgeLinks.byMechanismAndCardinality?.[m] ?? {}
      const cardText = Object.keys(card).map((c) => `${c}×${card[c]}`).join(", ")
      console.log(`    ${m}: ${links[m]}${cardText ? ` (${cardText})` : ""}`)
    }
  }

  console.log("  cluster coverage:")
  if (!r.clusters || r.clusters.length === 0) {
    console.log("    (no stack cluster is in scope for the languages on disk)")
  } else {
    for (const c of r.clusters) {
      console.log(`    ${c.id} — ${c.label}`)
      console.log(`      present:  ${c.languagesPresent.join(", ") || "(none)"}`)
      console.log(`      covered:  ${c.coveredLanguages.join(", ") || "(none)"}`)
      console.log(`      MISSING:  ${c.missingLanguages.join(", ") || "(none)"}`)
    }
  }
  const without = r.languagesWithoutFacts ?? []
  console.log(`  languages without bridge facts: ${without.length === 0 ? "(none)" : without.join(", ")}`)
}

export async function cmdBridges(dir: string | undefined, opts: { json?: boolean } = {}): Promise<void> {
  const abs = dir ? requireDir(dir) : process.cwd()
  const pid = getProjectId(abs)
  let report: BridgesReport
  try {
    report = await buildBridgesReport(abs)
  } catch (err: any) {
    // No index for the project: same contract as `bb stats` — exit non-zero, never print
    // an empty-looking report that reads as "no bridges".
    if (opts.json) console.log(JSON.stringify({ dir: abs, projectId: pid, hasIndex: false }, null, 2))
    else console.error(`no index for ${abs}. Run: bb index "${abs}"`)
    process.exitCode = 1
    return
  }
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  renderText(report)
}
