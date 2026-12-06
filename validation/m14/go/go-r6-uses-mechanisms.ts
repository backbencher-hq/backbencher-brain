// MECHANISM TABLE for the 1,200 rows: group by relationshipType, and for each group show what
// the GATE'S OWN RULE does with them (own-file tie-break ON vs OFF). One run, grouped counts.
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
// the 1,200-row class, reproduced exactly as round 5 defined it
const mech = new Map<string, {n:number, on:string, off:string}>()
for (const {f, rels} of parsed) for (const e of rels) {
  if (String(e.type) !== "uses") continue
  const t = String(e.target ?? ""); if (!t) continue
  const md = e.metadata ?? {}
  if (md.isStdlib === true || md.languageNamespace !== undefined) continue
  if ((declCount.get(t) ?? 0) === 1) continue
  const own = (declPos.get(t) ?? []).filter(d => d.file === f)
  if (own.length !== 1) continue
  const rt = String(md.relationshipType ?? "-")
  const on = classifyEdge(declCount, kinds, t, null, undefined, false, true, undefined, f, undefined, undefined, undefined, undefined)
  const off = classifyEdge(declCount, kinds, t, null, undefined, false, false, undefined, f, undefined, undefined, undefined, undefined)
  const m = mech.get(rt) ?? { n:0, on:"", off:"" }
  m.n++; m.on = on.outcome; m.off = off.outcome
  mech.set(rt, m)
}
let tot=0
console.log("mechanism (metadata.relationshipType)   rows   gate WITH own-file tiebreak   gate WITHOUT")
for (const [k,v] of [...mech].sort((a,b)=>b[1].n-a[1].n)) { tot+=v.n
  console.log(`${k.padEnd(38)} ${String(v.n).padStart(5)}   ${v.on.padEnd(28)} ${v.off}`) }
console.log(`${"TOTAL".padEnd(38)} ${String(tot).padStart(5)}`)
