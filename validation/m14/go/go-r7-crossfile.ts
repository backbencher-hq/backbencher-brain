// (c) WHAT A CROSS-FILE CHANNEL WOULD BUY, PRICED. For every genuine non-resolved `uses` row,
// ask: if the channel could bind a declaration in ANOTHER file of the project, would it RESOLVE
// (exactly one candidate anywhere) or merely re-price (still >1 candidate => ambiguous)?
// Also: does the row carry metadata.owner at all — the precondition of the existing owner channel?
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
const out: Record<string, number> = {}
const byMech: Record<string, {n:number, oneCand:number, manyCand:number, hasOwner:number}> = {}
for (const {f, rels} of parsed) for (const e of rels) {
  if (String(e.type) !== "uses") continue
  const t = String(e.target ?? ""); if (!t) continue
  const md = e.metadata ?? {}
  if (md.isStdlib === true || md.languageNamespace !== undefined) continue
  const own = (declPos.get(t) ?? []).filter(d => d.file === f)
  const pc = classifyEdge(declCount, kinds, t, null, undefined, false, own.length>0, undefined, f, undefined, undefined, undefined, undefined)
  if (pc.outcome === "resolved") continue                      // genuine non-resolved
  const anywhere = (declPos.get(t) ?? []).length               // candidates a cross-file channel sees
  out.total = (out.total ?? 0) + 1
  if (own.length > 1) out.ambInFile = (out.ambInFile ?? 0) + 1
  else if (anywhere >= 1) {
    out.crossFile = (out.crossFile ?? 0) + 1
    if (anywhere === 1) out.crossFile_wouldRESOLVE = (out.crossFile_wouldRESOLVE ?? 0) + 1
    else out.crossFile_wouldAMBIGUOUS = (out.crossFile_wouldAMBIGUOUS ?? 0) + 1
  } else out.nothingAnywhere = (out.nothingAnywhere ?? 0) + 1
  // PRECONDITION OF THE EXISTING OWNER CHANNEL
  const hasOwner = typeof md.owner === "string" && md.owner.length > 0
  const mech = String(md.relationshipType ?? "-")
  const m = byMech[mech] ?? (byMech[mech] = {n:0, oneCand:0, manyCand:0, hasOwner:0})
  m.n++; if (anywhere === 1) m.oneCand++; else if (anywhere > 1) m.manyCand++; if (hasOwner) m.hasOwner++
}
console.log("GENUINE non-resolved `uses` (whole-repo caddy):")
for (const [k,v] of Object.entries(out).sort((a,b)=>b[1]-a[1])) console.log(`  ${k.padEnd(28)} ${v}`)
console.log("\nBY MECHANISM: rows · cross-file candidates==1 (would RESOLVE) · >1 (would AMBIGUOUS) · rows carrying metadata.owner")
for (const [k,v] of Object.entries(byMech).sort((a,b)=>b[1].n-a[1].n))
  console.log(`  ${k.padEnd(24)} ${String(v.n).padStart(5)} ${String(v.oneCand).padStart(8)} ${String(v.manyCand).padStart(8)} ${String(v.hasOwner).padStart(8)}`)
