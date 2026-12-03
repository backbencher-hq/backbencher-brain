// THE DENOMINATOR PROBLEM. The 1.40% is of OWNER-CARRYING calls/uses rows (47,486). The wall is
// 1,209,332 edges. Report the bridge, or the two numbers get silently equated.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const CAP = 1048576, EXTS=["js","mjs","cjs","jsx"]
const repos = readdirSync(CR).filter(r=>{try{return statSync(path.join(CR,r)).isDirectory()}catch{return false}}).sort()
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const byLabel: Record<string, number> = {}
let owner = 0, callsUses = 0, files = 0
const ownerByLabel: Record<string,number> = {}
for (const repo of repos) {
  const dir = path.join(CR, repo)
  try { execFileSync("git",["-C",dir,"rev-parse","--git-dir"],{stdio:"ignore"}) } catch { continue }
  let tracked: string[]
  try { tracked = execFileSync("git",["-C",dir,"ls-files"],{encoding:"utf8",maxBuffer:256*1024*1024}).split("\n") } catch { continue }
  for (const rel of tracked) {
    if (!rel || !EXTS.includes(path.extname(rel).slice(1))) continue
    const abs = path.join(dir, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    let src=""; try { src = readFileSync(abs,"utf8") } catch { continue }
    let res:any; try { res = a.analyze(parser.parse(src).rootNode, src, abs, undefined) } catch { continue }
    files++
    for (const r of (res.relationships ?? []) as any[]) {
      const t = String(r.type ?? "")
      byLabel[t] = (byLabel[t]??0)+1
      if (t==="calls"||t==="uses") {
        callsUses++
        if (r.metadata?.owner) { owner++; ownerByLabel[t]=(ownerByLabel[t]??0)+1 }
      }
    }
  }
}
const tot = Object.values(byLabel).reduce((x,y)=>x+y,0)
console.log(`files=${files}  ALL relationships=${tot}`)
console.log(`calls+uses=${callsUses}   of which owner-carrying=${owner} (${(100*owner/Math.max(1,callsUses)).toFixed(1)}%)`)
console.log("by owner label:", JSON.stringify(ownerByLabel))
console.log("all labels:", JSON.stringify(Object.fromEntries(Object.entries(byLabel).sort((x,y)=>y[1]-x[1]))))
