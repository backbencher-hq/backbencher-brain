// Author: Muhammad Ishaq Khan
// GRPH-008 DIAGNOSIS — before rewriting the walk, find WHERE the time is.
//
// The three candidate causes, and each predicts a different observable:
//   (A) N+1 per-node SQL            -> statements executed scales with NODES
//   (B) per-symbol prepared SQL     -> statements PREPARED scales with nodes, and
//                                      the SQL TEXT differs per node (so the
//                                      statement cache never hits)
//   (C) one expensive uncapped count -> a small number of statements dominate ms
//
// This wraps the db handle the engine opens and records both counts and total ms
// per statement, so the rewrite is aimed at a measurement rather than a guess.
// Run: BB_DATA_DIR=<ws> npx tsx <this> <projectDir> <symbol> [maxDepth]
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"

const DIR = process.argv[2]
const SYM = process.argv[3] ?? "New"
const MD = Number(process.argv[4] ?? 2)

async function main(): Promise<number> {
  const projectId = getProjectId(DIR)
  // Open the SAME read-only handle the engine will open, then wrap it in place:
  // `getRawInstance` memoises, so the engine receives this exact object.
  const raw: any = await BrainDatabase.getRawInstance(projectId, { readonly: true })

  const origPrepare = raw.prepare.bind(raw)
  let preparedCount = 0
  const distinctSql = new Set<string>()
  let executed = 0
  let execMs = 0
  const byShape = new Map<string, { n: number; ms: number }>()

  const shapeOf = (sql: string): string => {
    // Collapse the inlined cascade id-lists so two nodes' SQL compares by SHAPE.
    const head = sql.replace(/\(\?\s*(,\s*\?)*\)/g, "(…)")
    if (head.includes("brain_relationship r") && head.includes("LIMIT ?")) {
      return head.includes("r.target_symbol_id IS NULL") ? "unresolved-arm" : "edge-query"
    }
    return head.slice(0, 60).replace(/\s+/g, " ")
  }

  raw.prepare = (sql: string) => {
    preparedCount++
    distinctSql.add(sql)
    const stmt = origPrepare(sql)
    const origAll = stmt.all?.bind(stmt)
    if (origAll) {
      stmt.all = (...a: any[]) => {
        const t0 = performance.now()
        const out = origAll(...a)
        const ms = performance.now() - t0
        executed++
        execMs += ms
        const k = shapeOf(sql)
        const cur = byShape.get(k) ?? { n: 0, ms: 0 }
        cur.n++
        cur.ms += ms
        byShape.set(k, cur)
        return out
      }
    }
    return stmt
  }

  const t0 = performance.now()
  const r: any = await graphTraversal(projectId, SYM, { maxDepth: MD })
  const totalMs = performance.now() - t0

  console.log(`project=${DIR}\nsymbol=${SYM} maxDepth=${MD}`)
  console.log(`TOTAL ${totalMs.toFixed(0)}ms | nodes=${Object.keys(r.nodes).length} edges=${r.callers.length + r.callees.length}`)
  console.log(`statements PREPARED=${preparedCount} (distinct SQL text=${distinctSql.size})`)
  console.log(`statements EXECUTED=${executed} | time inside .all()=${execMs.toFixed(0)}ms (${((execMs / totalMs) * 100).toFixed(0)}% of total)`)
  console.log(`\nby statement shape:`)
  const rows = [...byShape.entries()].sort((a, b) => b[1].ms - a[1].ms)
  for (const [k, v] of rows.slice(0, 8)) {
    console.log(`  ${String(v.n).padStart(5)} calls  ${v.ms.toFixed(0).padStart(7)}ms  ${k.slice(0, 70)}`)
  }
  // The decision this prover exists to make.
  const perNodeExecuted = executed / Math.max(1, Object.keys(r.nodes).length)
  console.log(`\nexecuted statements per visited node: ${perNodeExecuted.toFixed(2)}`)
  console.log(
    perNodeExecuted > 1.5
      ? "VERDICT: (A) N+1 per-node SQL dominates -> a frontier-level IN batch is the right remedy."
      : "VERDICT: statements do NOT scale with nodes -> batching would not help; the cost is elsewhere.",
  )
  console.log(
    distinctSql.size > 10 && preparedCount > distinctSql.size * 0.9
      ? "         (B) ALSO: prepared SQL text varies per node, so the statement cache never hits."
      : "         (B) statement text is reused; prepare cost is not the issue.",
  )
  return 0
}
main().then((c) => process.exit(c)).catch((e) => { console.error(e); process.exit(1) })
