// Second TSX sample, different subdirectory, to test whether the 36-component
// result is corpus-specific. Same method, independent population.
import { execFileSync } from "node:child_process"
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/SampleApp/website/src"
function rgCount(p: string): number {
  try {
    const o = execFileSync("rg", ["--count-matches", "--no-messages", "-g", "*.tsx", p, DIR], { encoding: "utf8", maxBuffer: 6e7 })
    return o.trim().split("\n").filter(Boolean).reduce((n, l) => n + Number(l.split(":").pop() ?? 0), 0)
  } catch (e: any) { return e.status === 1 ? 0 : -1 }
}
async function main() {
  const pid = getProjectId(DIR)
  const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
  // DIFFERENT selection: smallest incoming-edge populations, not the top 40.
  const comps = raw.prepare(`
    SELECT b.name name, COUNT(*) n FROM brain_relationship r
      JOIN brain_symbol b ON b.id=r.target_symbol_id AND b.project_id=r.project_id
      JOIN brain_symbol bs ON bs.id=b.id AND bs.project_id=r.project_id
      JOIN brain_file f ON f.id=bs.file_id AND f.project_id=r.project_id
     WHERE r.project_id=? AND f.language='tsx' AND b.name GLOB '[A-Z]*'
       AND r.relationship_type IN ('renders','instantiates','references','calls')
     GROUP BY b.name HAVING n BETWEEN 1 AND 4 ORDER BY b.name LIMIT 40
  `).all(pid) as any[]
  const rows: any[] = []
  for (const c of comps) {
    const uses = rgCount(`<${c.name}[\\s/>]`) + rgCount(`\\b${c.name}\\s*\\(`)
    if (uses < 2) continue
    let across = 0
    try { const r: any = await graphTraversal(pid, c.name, { direction: "callers", maxDepth: 1 }); across = r.summary?.crossCopy?.callersAcrossCopies ?? r.callers.length } catch { continue }
    rows.push({ symbol: c.name, denom: Math.max(1, uses - 1), across, ratio: across / Math.max(1, uses - 1) })
  }
  rows.sort((a, b) => a.ratio - b.ratio)
  for (const r of rows.slice(0, 12)) console.log(`${String(r.symbol).padEnd(26)} denom=${String(r.denom).padStart(4)} graph=${String(r.across).padStart(4)} ratio=${r.ratio.toFixed(2)}`)
  const rs = rows.map((r) => r.ratio).sort((a, b) => a - b)
  console.log(`\nSECOND SAMPLE N=${rs.length} MEDIAN=${(rs[Math.floor(rs.length/2)] ?? 0).toFixed(3)}`)
  console.log(`covered: ${rows.filter(r=>r.across>0).length}/${rows.length}`)
  process.exit(0)
}
main()
