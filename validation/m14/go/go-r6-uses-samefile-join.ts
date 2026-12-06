// DECISIVE: ask the GATE'S OWN classifyEdge (imported, not reimplemented) what it says about
// the 1,200 rows my round-5 instrument called DEFECT.
import { classifyEdge } from "../../../script/m14/incoming-rule"
import { parseFile } from "../../../src/ast/pool-worker"
import { readdirSync } from "node:fs"
import path from "node:path"
const repo = "caddy"
const root = path.join("<corpus-root>/bb_tests/repositories", repo)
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
const out: Record<string, number> = {}
const examples: string[] = []
for (const {f, rels} of parsed) for (const e of rels) {
  if (String(e.type) !== "uses") continue
  const t = String(e.target ?? ""); if (!t) continue
  const md = e.metadata ?? {}
  if (md.isStdlib === true || md.languageNamespace !== undefined) continue
  if ((declCount.get(t) ?? 0) === 1) continue                 // not a wall by either model
  const inFile = (declPos.get(t) ?? []).filter(d => d.file === f).length
  if (inFile !== 1) continue                                  // the DEFECT class
  const ownFileDeclares = (declPos.get(t) ?? []).some(d => d.file === f)
  const pc = classifyEdge(declCount, kinds, t, null, undefined, false, ownFileDeclares, undefined,
    f, undefined, undefined, undefined, undefined)
  out[pc.outcome] = (out[pc.outcome] ?? 0) + 1
  if (examples.length < 6) examples.push(`${t}  ${f.split("/repositories/")[1]}:${e.line_number}  -> ${pc.outcome}`)
}
console.log("1,200-row DEFECT class, judged by the GATE'S OWN classifyEdge:")
for (const [k,v] of Object.entries(out).sort((a,b)=>b[1]-a[1])) console.log(`  ${k.padEnd(20)} ${v}`)
console.log("\nexamples:"); for (const e of examples) console.log("  "+e)
