// (a) IS THERE A STATED OUTCOME FOR THE 161 INTERNAL IMPORT ROWS THAT IS NEITHER A RESOLUTION
// NOR A WALL? The gate already has one for exactly this shape: `moduleNamespace` — a claim that
// the module is OUR project's, verified against the project's own directory facts, which states
// a cause instead of pretending to resolve. Measured here against caddy's real imports.
import { classifyEdge } from "../../../script/m14/incoming-rule"
import { parseFile } from "../../../src/ast/pool-worker"
import { readdirSync, readFileSync, existsSync } from "node:fs"
import path from "node:path"
const repo = "caddy"
const root = path.join("<corpus-root>/bb_tests/repositories", repo)
const files: string[] = []
const walk = (d: string) => { let e; try { e = readdirSync(d,{withFileTypes:true}) } catch { return }
  for (const x of e) { const p = path.join(d,x.name)
    if (x.isDirectory()) { if (x.name==="testdata"||x.name==="vendor"||x.name.startsWith(".")) continue; walk(p) }
    else if (x.name.endsWith(".go")) files.push(p) } }
walk(root)

// module path from go.mod
let modulePath = ""
const gomod = path.join(root,"go.mod")
if (existsSync(gomod)) { const m = readFileSync(gomod,"utf8").match(/^module\s+(\S+)/m); if (m) modulePath = m[1] }
console.log("go.mod module =", JSON.stringify(modulePath))

// the project's OWN directories, as the gate's facts would hold them
const dirs = new Set<string>()
const dirsWithGo = new Set<string>()
for (const f of files) {
  const rel = path.relative(root, path.dirname(f)).replace(/\\/g,"/")
  dirs.add(rel); dirsWithGo.add(rel)
}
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
// ProjectFacts as classifyEdge reads it: files[] drives projectModulePaths
const facts: any = { files: files.map(f=>path.relative(root,f)), moduleNames: new Set<string>(), ownerMembers: new Map() }
for (const d of dirsWithGo) { const seg = d.split("/"); for (let i=1;i<=seg.length;i++) facts.moduleNames.add(seg.slice(0,i).join(".")) }

const out: Record<string, number> = {}
const ex: string[] = []
for (const {f, rels} of parsed) for (const e of rels) {
  if (String(e.type) !== "imports") continue
  const t = String(e.target ?? ""); if (!t) continue
  const internal = modulePath && t.startsWith(modulePath + "/")
  const stdlib = !t.includes(".")
  if (!internal || stdlib) continue
  const rel = t.slice(modulePath.length + 1)                 // internal/db
  const present = dirs.has(rel)
  // WOULD A moduleNamespace CLAIM STATE IT? (module = the project's own module path)
  const asModule = classifyEdge(declCount, kinds, t, { kind:"moduleNamespace", module: rel.split("/").join(".") }, facts as any, false, false, undefined, f)
  const base = classifyEdge(declCount, kinds, t, null, undefined, false, false, undefined, f)
  out.total = (out.total ?? 0) + 1
  out[`dirExists=${present}`] = (out[`dirExists=${present}`] ?? 0) + 1
  out[`baseline_${base.outcome}`] = (out[`baseline_${base.outcome}`] ?? 0) + 1
  out[`withModuleClaim_${asModule.outcome}`] = (out[`withModuleClaim_${asModule.outcome}`] ?? 0) + 1
  if (ex.length < 8) ex.push(`${t}  dir=${present}  base=${base.outcome}  claim=${asModule.outcome}`)
}
console.log("\nINTERNAL imports (real, whole-repo caddy):")
for (const [k,v] of Object.entries(out).sort((a,b)=>b[1]-a[1])) console.log(`  ${k.padEnd(36)} ${v}`)
console.log("\nexamples:"); for (const e of ex) console.log("  "+e)
