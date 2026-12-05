// (b) PRICE THE `part_of` GAP, measured on the gate's REAL rule (which R128's figure predates
// the same mistake round 6 retracted: it counted declarations and ignored the own-file tie-break).
// A Go file declares its own package clause, so `part_of(file -> pkg)` is OWN-FILE-DECLARED by
// construction => the tie-break applies. Measure resolve/ambiguous under BOTH models.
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
  parsed.push({f, rels:r.relationships ?? [], pkg: (r.symbols??[]).find((s:any)=>String(s.kind)==="module")?.name ?? null})
}
// EMIT part_of(file -> packageName) as it would ship, and judge it BOTH ways.
const both: Record<string, number> = {}
let emitted = 0
for (const {f, pkg} of parsed) {
  if (!pkg) continue
  emitted++
  const own = (declPos.get(pkg) ?? []).filter(d => d.file === f)
  const on  = classifyEdge(declCount, kinds, pkg, null, undefined, false, own.length>0, undefined, f)
  const off = classifyEdge(declCount, kinds, pkg, null, undefined, false, false, undefined, f)
  both[`REAL_RULE_${on.outcome}`] = (both[`REAL_RULE_${on.outcome}`] ?? 0) + 1
  both[`R128_PROXY_${off.outcome}`] = (both[`R128_PROXY_${off.outcome}`] ?? 0) + 1
}
console.log(`files emitting part_of = ${emitted}`)
for (const [k,v] of Object.entries(both).sort()) console.log(`  ${k.padEnd(34)} ${v}`)
