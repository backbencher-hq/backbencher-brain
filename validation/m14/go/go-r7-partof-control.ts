// CONTROL for (b): the part_of result must be produced by the OWN-FILE TIE-BREAK, not by a
// unique package name. Two discriminating checks:
//   D1 with the tie-break OFF, >0 rows must become non-resolved (the rule is load-bearing).
//   D2 a NEGATIVE control: retarget a file's part_of to a package name the file does NOT
//      declare -> it must NOT resolve (the probe is not answering yes to everything).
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
let onRes=0, offNonRes=0, negRes=0, negNonRes=0, negTotal=0
const absent = "zzNoSuchPackageName"
for (const {f, pkg} of parsed) {
  if (!pkg) continue
  const own = (declPos.get(pkg) ?? []).filter(d => d.file === f)
  if (classifyEdge(declCount, kinds, pkg, null, undefined, false, own.length>0, undefined, f).outcome === "resolved") onRes++
  if (classifyEdge(declCount, kinds, pkg, null, undefined, false, false, undefined, f).outcome !== "resolved") offNonRes++
  // D2: the file does NOT declare this -> must not resolve
  negTotal++
  const n = classifyEdge(declCount, kinds, absent, null, undefined, false, false, undefined, f).outcome
  if (n === "resolved") negRes++; else negNonRes++
}
console.log(`D1 tie-break ON  resolved      : ${onRes}`)
console.log(`D1 tie-break OFF non-resolved  : ${offNonRes}   (must be >0: the rule is load-bearing)`)
console.log(`D2 NEGATIVE control on '${absent}' (not declared by the file): resolved=${negRes} non-resolved=${negNonRes} of ${negTotal}`)
