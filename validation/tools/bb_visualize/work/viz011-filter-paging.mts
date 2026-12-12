// VIZ-011 GATE — paging stays prefix-stable when a filter REMOVES rows from the ordered set.
//
// WHY THE EXISTING PROVER MISSED THIS. `paging-integrity.mts` walks offsets on corpora where the
// noise filter removes NOTHING (`scopeMatches === totalNodesAvailable`, measured on bettercap:
// modules 49,217/49,217, packets 451/451, js 80/80). Every page then tiles and the property holds
// *by construction* — the SQL window and the declared total count the same population. The defect
// needs a filter whose removals fall INSIDE the order, i.e. `noiseRemoved > 0`. Neither existing
// prover ever asks for one, so a green walk proves paging over an UNFILTERED set only.
//
// WHAT IS ASSERTED (the property, not an example):
//   For a fixed scope+filter, a page read as pages of m EQUALS the slice [offset, offset+m) of the
//   SAME query read as one wide page. This is prefix stability, and it is what makes `nextOffset`
//   a cursor rather than a guess.
//
// The walk must also REACH the declared total: if it stops early, rows were lost silently — the
// failure VIZ-008 named for the no-filter case, here with a filter applied.
//
// Run:
//   export BB_DATA_DIR=<repo>/.bbdata-readonly BB_NO_AUTO_REFRESH=1
//   bun run validation/tools/bb_visualize/work/viz011-filter-paging.mts
// Exits 1 when the property is violated (RED), 0 when it holds (GREEN), 2 when the corpus makes
// the measurement vacuous (no filter removes anything — the state that hid the defect).
import { spawnSync } from "node:child_process"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const TARGET = process.env.VIZ011_TARGET ?? "<corpus-root>/bettercap"

const ask = (args: Record<string, unknown>): any => {
  const r = spawnSync(
    "node",
    ["bin/bb", "tool", "bb_visualize", "--dir", TARGET, "--args", JSON.stringify({ format: "json", ...args })],
    { cwd: REPO, encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1" }, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 },
  )
  const text = `${r.stdout ?? ""}`
  const start = text.indexOf("{")
  if (start < 0) throw new Error(`no JSON from bb_visualize (exit ${r.status}): ${text.slice(0, 300)}`)
  const parsed = JSON.parse(text.slice(start))
  // The tool answers with ONE bounded envelope ({ summary, data }); flatten for assertion,
  // exactly as the owner-fold gate does, so no predicate here is written against the shape.
  return parsed && "summary" in parsed && "data" in parsed
    ? { ...parsed.data, ...parsed.summary }
    : parsed
}
const idOf = (n: any): string => `${n.name}@${String(n.filePath ?? "").split("/").pop()}:${n.line}`

const failures: string[] = []
let checkedAny = false

// CASE A — `includeTests:false` on a module whose test files sit INSIDE the order.
// CASE B — `excludePatterns` removing a real subtree. Both are supported filters, not fixtures.
const CASES: Array<{ name: string; args: Record<string, unknown> }> = [
  { name: "includeTests=false (module/modules)", args: { scope: "module", target: "modules", includeTests: false } },
  { name: "excludePatterns=[_dev] (module/modules)", args: { scope: "module", target: "modules", excludePatterns: ["_dev"] } },
]

for (const c of CASES) {
  const wide = ask({ ...c.args, maxNodes: 400 })
  const recon = wide.considered?.page?.totalReconciliation ?? {}
  const removed = Number(recon.noiseRemoved ?? 0)
  const total = Number(wide.totalNodesAvailable ?? 0)
  console.log(`\n=== ${c.name}`)
  console.log(`    totalNodesAvailable=${total}  scopeMatches=${recon.scopeMatches}  noiseRemoved=${removed}`)

  if (removed <= 0) {
    console.log("    VACUOUS: this filter removed nothing, so it cannot expose an order/count mismatch")
    continue
  }
  checkedAny = true
  const wideIds = (wide.nodes ?? []).map(idOf)
  console.log(`    wide page returned ${wideIds.length} of ${total}`)

  let mismatches = 0
  const shown: string[] = []
  for (let off = 0; off < 30; off += 2) {
    const page = ask({ ...c.args, maxNodes: 2, offset: off })
    const got = (page.nodes ?? []).map(idOf)
    const want = wideIds.slice(off, off + 2)
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      mismatches++
      if (shown.length < 3) shown.push(`      off=${off}: got=[${got.join(",")}] want=[${want.join(",")}]`)
    }
  }
  console.log(`    tiling mismatches: ${mismatches}/15`)
  for (const s of shown) console.log(s)
  if (mismatches > 0) failures.push(`${c.name}: ${mismatches}/15 pages do not tile with the wide read`)

  // The walk must also not terminate early: follow nextOffset until null and count what it saw.
  let cursor: number | null = 0
  let seen = 0
  const walked: string[] = []
  for (let guard = 0; guard < 60 && cursor !== null; guard++) {
    const page = ask({ ...c.args, maxNodes: 2, offset: cursor })
    const got = (page.nodes ?? []).map(idOf)
    if (got.length === 0) {
      failures.push(`${c.name}: walk stopped at offset ${cursor} with 0 rows while ${total - seen} of ${total} were unseen`)
      break
    }
    walked.push(...got)
    seen += got.length
    cursor = page.considered?.page?.nextOffset ?? null
  }
  console.log(`    walk followed nextOffset: ${seen} rows reached, ${total} declared`)
  if (seen < total) {
    failures.push(`${c.name}: walk reached only ${seen} of ${total} declared symbols`)
  }
}

if (!checkedAny) {
  console.error("VIZ-011: VACUOUS — no case removed a row, so nothing was measured")
  process.exit(2)
}

console.log("")
if (failures.length) {
  console.error(`VIZ-011 FILTER PAGING: FAIL (${failures.length})`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log("VIZ-011 FILTER PAGING: PASS")
