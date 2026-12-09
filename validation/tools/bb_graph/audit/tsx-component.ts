// TSX, measured on the population that actually matters: REACT COMPONENTS
// (capitalized functions/classes declared in .tsx). A component is used as JSX
// (<Foo />), so its uses are `renders`/`instantiates`/`references` edges, and a
// calls-only census cannot see them. This asks the question a reader asks —
// "who uses this component?" — under the DEFAULT kind set.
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
  // Components: capitalized, declared in a tsx file, with at least one stored
  // incoming edge of a JSX-ish kind.
  const comps = raw.prepare(`
    SELECT b.name name, COUNT(*) n FROM brain_relationship r
      JOIN brain_symbol b ON b.id=r.target_symbol_id AND b.project_id=r.project_id
      JOIN brain_symbol bs ON bs.id=b.id AND bs.project_id=r.project_id
      JOIN brain_file f ON f.id=bs.file_id AND f.project_id=r.project_id
     WHERE r.project_id=? AND f.language='tsx' AND b.symbol_type IN ('function','class')
       AND r.relationship_type IN ('renders','instantiates','references','calls')
       AND b.name GLOB '[A-Z]*'
     GROUP BY b.name ORDER BY n DESC LIMIT 40
  `).all(pid) as any[]
  const rows: any[] = []
  for (const c of comps) {
    // A JSX use is `<Name` or `<Name>` or `<Name `; a plain call is `Name(`.
    const jsx = rgCount(`<${c.name}[\\s/>]`)
    const call = rgCount(`\\b${c.name}\\s*\\(`)
    const uses = jsx + call
    if (uses < 2) continue
    let across = 0, picked = 0
    try {
      const r: any = await graphTraversal(pid, c.name, { direction: "callers", maxDepth: 1 })
      across = r.summary?.crossCopy?.callersAcrossCopies ?? r.callers.length
      picked = r.callers.length
    } catch { continue }
    // The declaration itself is one of the rg hits, so remove it.
    const denom = Math.max(1, uses - 1)
    rows.push({ symbol: c.name, jsx, call, denom, across, ratio: across / denom })
  }
  rows.sort((a, b) => a.ratio - b.ratio)
  console.log("component            jsxUses callUses  denom  graphCallers  ratio")
  for (const r of rows.slice(0, 18)) console.log(`${String(r.symbol).padEnd(20)} ${String(r.jsx).padStart(7)} ${String(r.call).padStart(8)} ${String(r.denom).padStart(6)}  ${String(r.across).padStart(12)}  ${r.ratio.toFixed(2).padStart(5)}`)
  const rs = rows.map((r) => r.ratio).sort((a, b) => a - b)
  console.log(`\nN=${rs.length} MEDIAN=${(rs[Math.floor(rs.length/2)] ?? 0).toFixed(3)} MEAN=${(rs.reduce((a,b)=>a+b,0)/Math.max(1,rs.length)).toFixed(3)}`)
  console.log(`components with >=1 caller: ${rows.filter(r=>r.across>0).length}/${rows.length}`)
  process.exit(0)
}
main()
