// THE HONEST TSX MEASUREMENT. A React component is RENDERED (<Foo />), not
// called (foo()). A calls-only census is therefore the WRONG instrument for the
// language, and measuring TSX with it is how "TSX 4.1%" came to look like a
// failure. This compares what a reader actually asks — "who uses this?" — under
// the DEFAULT kind set, against every textual use of the name.
import { execFileSync } from "node:child_process"
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/SampleApp/website/src"
function rgCount(p: string, g: string): number {
  try {
    const o = execFileSync("rg", ["--count-matches", "--no-messages", "-g", g, p, DIR], { encoding: "utf8", maxBuffer: 6e7 })
    return o.trim().split("\n").filter(Boolean).reduce((n, l) => n + Number(l.split(":").pop() ?? 0), 0)
  } catch (e: any) { return e.status === 1 ? 0 : -1 }
}
async function main() {
  const pid = getProjectId(DIR)
  const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
  // Incoming-edge hubs of ANY kind — the population a caller question is about.
  const hubs = raw.prepare(`
    SELECT b.name name, COUNT(*) n FROM brain_relationship r
      JOIN brain_symbol b ON b.id=r.target_symbol_id AND b.project_id=r.project_id
     WHERE r.project_id=? GROUP BY b.name ORDER BY n DESC LIMIT 60
  `).all(pid) as any[]
  const rows: any[] = []
  for (const h of hubs) {
    // A JSX use OR a call, and the declaration itself counted once by rg.
    const rg = rgCount(`\\b${h.name}\\b`, "*.tsx")
    if (rg < 3) continue
    let across = 0
    try {
      const r: any = await graphTraversal(pid, h.name, { direction: "callers", maxDepth: 1 })
      across = r.summary?.crossCopy?.callersAcrossCopies ?? r.callers.length
    } catch { continue }
    // A bare-name use count includes the declaration and imports, so subtract 1.
    rows.push({ symbol: h.name, rg: Math.max(1, rg - 1), across, ratio: across / Math.max(1, rg - 1) })
  }
  rows.sort((a, b) => a.ratio - b.ratio)
  console.log("symbol                    rgUses  graphCallers  ratio")
  for (const r of rows.slice(0, 16)) console.log(`${String(r.symbol).padEnd(24)} ${String(r.rg).padStart(6)}  ${String(r.across).padStart(12)}  ${r.ratio.toFixed(2).padStart(5)}`)
  const rs = rows.map((r) => r.ratio).sort((a, b) => a - b)
  console.log(`\nN=${rs.length} MEDIAN=${(rs[Math.floor(rs.length/2)] ?? 0).toFixed(3)} MEAN=${(rs.reduce((a,b)=>a+b,0)/Math.max(1,rs.length)).toFixed(3)}`)
  console.log(`covered (>=1 caller): ${rows.filter(r=>r.across>0).length}/${rows.length}`)
  process.exit(0)
}
main()
