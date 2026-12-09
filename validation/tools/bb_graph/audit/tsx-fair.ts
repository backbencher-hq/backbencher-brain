// TSX trustworthiness, with the OUTLIER named rather than letting one i18n
// function decide the aggregate. Reports the per-symbol ratios and a MEDIAN,
// because an aggregate over a 1338-site `t()` swallows everything else.
import { execFileSync } from "node:child_process"
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/SampleApp/website/src"
function rgCount(pattern: string, glob: string): number {
  try {
    const out = execFileSync("rg", ["--count-matches", "--no-messages", "-g", glob, pattern, DIR], { encoding: "utf8", maxBuffer: 6e7 })
    return out.trim().split("\n").filter(Boolean).reduce((n, l) => n + Number(l.split(":").pop() ?? 0), 0)
  } catch (e: any) { return e.status === 1 ? 0 : -1 }
}
async function main() {
  const pid = getProjectId(DIR)
  const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
  // Only symbols that RESOLVE as call targets with a meaningful site count.
  const hubs = raw.prepare(`
    SELECT b.name name, COUNT(*) n FROM brain_relationship r
      JOIN brain_symbol b ON b.id=r.target_symbol_id AND b.project_id=r.project_id
     WHERE r.project_id=? AND r.relationship_type='calls' GROUP BY b.name ORDER BY n DESC LIMIT 40
  `).all(pid) as any[]
  const rows: any[] = []
  for (const h of hubs) {
    const rg = rgCount(`\\b${h.name}\\s*\\(`, "*.tsx")
    if (rg < 3) continue
    let across = 0, copies = 1
    try {
      const r: any = await graphTraversal(pid, h.name, { direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
      across = r.summary?.crossCopy?.callersAcrossCopies ?? r.callers.length
      copies = r.summary?.crossCopy?.nameMatches ?? 1
    } catch { continue }
    rows.push({ symbol: h.name, copies, rg, across, ratio: across / rg })
  }
  rows.sort((a, b) => a.ratio - b.ratio)
  console.log("symbol              copies  rgSites  across  ratio")
  for (const r of rows) console.log(`${String(r.symbol).padEnd(19)} ${String(r.copies).padStart(6)}  ${String(r.rg).padStart(7)}  ${String(r.across).padStart(6)}  ${r.ratio.toFixed(2).padStart(5)}`)
  const ratios = rows.map((r) => r.ratio).sort((a, b) => a - b)
  const med = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 0
  const mean = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0
  console.log(`\nN=${ratios.length}  MEDIAN ratio=${med.toFixed(3)}  MEAN=${mean.toFixed(3)}`)
  console.log(`symbols the graph covers >=1 caller for: ${rows.filter((r) => r.across > 0).length}/${rows.length}`)
  process.exit(0)
}
main()
