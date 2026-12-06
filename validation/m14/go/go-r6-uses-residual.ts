// WHAT THE REAL RESIDUAL IS MADE OF. Not a retarget: a classification of the gate's own
// non-resolved `uses` rows, so the remaining work has a size and a name.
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
const cls = new Map<string, number>(); let tot=0
for (const {f, rels} of parsed) for (const e of rels) {
  if (String(e.type) !== "uses") continue
  const t = String(e.target ?? ""); if (!t) continue
  const md = e.metadata ?? {}
  if (md.isStdlib === true || md.languageNamespace !== undefined) continue
  const own = (declPos.get(t) ?? []).filter(d => d.file === f)
  const pc = classifyEdge(declCount, kinds, t, null, undefined, false, own.length>0, undefined, f, undefined, undefined, undefined, undefined)
  if (pc.outcome === "resolved") continue
  tot++
  const inProj = declCount.get(t) ?? 0
  // class by the declaration's LOCATION, which is what decides who could ever fix it
  const c = own.length > 1 ? "ambInFile(own file declares it MORE than once)"
    : inProj > 0 ? "crossFile(declared in another file of the project)"
    : "nothingAnywhere(declared nowhere in the project)"
  cls.set(c, (cls.get(c) ?? 0) + 1)
  const cause = String(md.unresolvedCause ?? Object.values(md).find(v=>typeof v==="string"&&String(v).includes("_")) ?? "-")
  const ck = `  cause: ${cause}`.slice(0, 90)
  cls.set(ck, (cls.get(ck) ?? 0) + 1)
}
console.log(`REAL non-resolved uses = ${tot}`)
for (const [k,v] of [...cls].filter(([k])=>!k.startsWith("  cause")).sort((a,b)=>b[1]-a[1])) console.log(`  ${k.padEnd(52)} ${v}`)
console.log("\ncause markers carried by those rows:")
for (const [k,v] of [...cls].filter(([k])=>k.startsWith("  cause")).sort((a,b)=>b[1]-a[1])) console.log(`  ${k.trim().padEnd(78)} ${v}`)
