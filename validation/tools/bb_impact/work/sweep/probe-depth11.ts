// Is the published total the true size OF ITS DECLARED DEPTH SCOPE?
// Contract (impact.ts:173-177): the total is a total OF THIS SET — same kinds,
// same cascade, same noise policy, SAME DEPTH. So compare like with like:
// published total vs an independent BFS bounded at the tool's own declared depth.
import { join } from "node:path"
import { execFileSync } from "node:child_process"
const ROOT = process.cwd()
const { walk } = await import("./ground-truth")
const CORPUS = "<corpus-root>/bettercap"
function call(s: string) {
  return JSON.parse(execFileSync("node", ["bin/bb","tool","bb_impact","--dir",CORPUS,"--args",JSON.stringify({symbol:s})],
    { cwd: ROOT, env: { ...process.env, BB_NO_AUTO_REFRESH:"1", BB_DATA_DIR: ".bbdata-readonly" }, maxBuffer: 64*1024*1024, encoding:"utf8" }))
}
console.log("root            published  BFS@declaredDepth  exact?  depthCapped  complete  fullTruth")
for (const sym of ["get","String","NewBoolParameter","NewArpSpoofer","createMockLAN","NewWiFi","parse","New"]) {
  const p = call(sym); if (p?.isError) continue
  const s = p.summary
  const declared = s.traversal?.maxDepth ?? 5
  const atDepth = walk(p.data.root.id, { maxDepth: declared })
  const full = walk(p.data.root.id, { maxDepth: 64 })
  console.log(`${sym.padEnd(15)} ${String(s.totalCountIfKnown).padStart(9)} ${String(atDepth.dependents.length).padStart(18)}  ${String(s.totalCountIfKnown===atDepth.dependents.length).padEnd(6)} ${String(s.traversal?.depthCapped).padEnd(12)} ${String(s.countVerification?.complete).padEnd(9)} ${full.dependents.length}`)
}
