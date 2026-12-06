// THE TRAP: what happens if Go feeds metadata.owner against the CURRENT channel?
// A decline does not fall through — classifyEdge returns `unresolved` for a declined row
// EVEN IF its own file declares the name. Measure the damage over caddy.
import { classifyEdge } from "../../../script/m14/incoming-rule"
import { parseFile } from "../../../src/ast/pool-worker"
import { readdirSync } from "node:fs"
import path from "node:path"
const root = path.join("<corpus-root>/bb_tests/repositories", "caddy")
const files: string[] = []
const walk = (d: string) => { let e; try { e = readdirSync(d,{withFileTypes:true}) } catch { return }
  for (const x of e) { const p = path.join(d,x.name)
    if (x.isDirectory()) { if (x.name==="testdata"||x.name==="vendor"||x.name.startsWith(".")) continue; walk(p) }
    else if (x.name.endsWith(".go")) files.push(p) } }
walk(root)
const declCount = new Map<string, number>(); const kinds = new Map<string, Set<string>>()
const declPos = new Map<string, {file:string,line:number}[]>()
const parsed: any[] = []
for (const f of files) {
  let r: any; try { r = await parseFile(f, root, {}) } catch { continue }
  for (const s of r.symbols ?? []) { const n=String(s.name??""); if(!n) continue
    declCount.set(n,(declCount.get(n)??0)+1)
    let k=kinds.get(n); if(!k) kinds.set(n,(k=new Set())); k.add(String(s.kind))
    const at=declPos.get(n); const pos={file:f,line:Number(s.line_number??-1)}
    if(!at) declPos.set(n,[pos]); else if(!at.some(d=>d.file===f&&d.line===pos.line)) at.push(pos) }
  parsed.push({f, rels:r.relationships ?? []})
}
// For each uses row: today's outcome vs outcome IF it carried a DECLINED owner.
let todayRes=0, wouldUnres=0, todayNonRes=0, wouldStillNon=0
const flip: string[] = []
for (const {f, rels} of parsed) for (const e of rels) {
  if (String(e.type) !== "uses") continue
  const t = String(e.target ?? ""); if (!t) continue
  const md = e.metadata ?? {}
  if (md.isStdlib === true || md.languageNamespace !== undefined) continue
  const own = (declPos.get(t) ?? []).filter(d => d.file === f)
  const now  = classifyEdge(declCount, kinds, t, null, undefined, false, own.length>0, undefined, f)
  const declined = classifyEdge(declCount, kinds, t, null, undefined, false, own.length>0, { outcome:"declined" } as any, f)
  if (now.outcome === "resolved") { todayRes++
    if (declined.outcome !== "resolved") { wouldUnres++; if (flip.length<5) flip.push(`${t} ${f.split("/repositories/")[1]}:${e.line_number} ${now.outcome} -> ${declined.outcome}`) } }
  else { todayNonRes++; if (declined.outcome === "resolved") wouldStillNon++ }
}
console.log(`uses rows RESOLVED today                     : ${todayRes}`)
console.log(`  ...that a DECLINED owner would UN-resolve  : ${wouldUnres}   <-- the regression cost`)
console.log(`uses rows NON-RESOLVED today                 : ${todayNonRes}`)
console.log(`  ...that a declined owner would resolve     : ${wouldStillNon}`)
console.log("\nexamples of rows the key would DESTROY:"); for (const x of flip) console.log("  "+x)
