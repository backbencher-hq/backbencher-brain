// POSITIVE CONTROL. A 0 is only a measurement if the probe can report non-zero.
// Plant a synthetic `uses` edge naming a name the edge's own file declares EXACTLY ONCE.
// EXPECT: with the own-file tie-break ON it RESOLVES (so it is not a wall -> ownFileOnce 0);
//         with the tie-break OFF it becomes a wall whose own file declares it once (-> +N).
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
const plantTarget = process.argv[2] ?? ""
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
const run = (plant: boolean) => {
  let ownOnceOff = 0, ownOnceOn = 0, planted = 0
  for (const {f, rels} of parsed) {
    const rows = [...rels]
    if (plant) {
      // a name THIS file declares exactly once and the project declares more than once
      for (const [n, list] of declPos) {
        if (list.length === 1 && list[0].file === f && (declCount.get(n) ?? 0) > 1) {
          rows.push({ type: "uses", target: n, _planted: true, line_number: 1 }); planted++
          break
        }
      }
    }
    for (const e of rows) {
      if (String(e.type) !== "uses") continue
      const t = String(e.target ?? ""); if (!t) continue
      const md = (e as any).metadata ?? {}
      if (!(e as any)._planted && (md.isStdlib === true || md.languageNamespace !== undefined)) continue
      const own = (declPos.get(t) ?? []).filter(d => d.file === f)
      const on = classifyEdge(declCount, kinds, t, null, undefined, false, own.length>0, undefined, f, undefined, undefined, undefined, undefined)
      const off = classifyEdge(declCount, kinds, t, null, undefined, false, false, undefined, f, undefined, undefined, undefined, undefined)
      const isWallOff = off.outcome !== "resolved", isWallOn = on.outcome !== "resolved"
      if (isWallOff && own.length === 1) ownOnceOff++
      if (isWallOn && own.length === 1) ownOnceOn++
    }
  }
  return { ownOnceOff, ownOnceOn, planted }
}
const a = run(false), b = run(true)
console.log(`BASELINE  : walls w/ ownFileOnce  tiebreak-OFF=${a.ownOnceOff}  tiebreak-ON=${a.ownOnceOn}  planted=${a.planted}`)
console.log(`PLANTED   : walls w/ ownFileOnce  tiebreak-OFF=${b.ownOnceOff}  tiebreak-ON=${b.ownOnceOn}  planted=${b.planted}`)
console.log(`DELTA     : tiebreak-OFF ${b.ownOnceOff-a.ownOnceOff} (must equal planted ${b.planted}) · tiebreak-ON ${b.ownOnceOn-a.ownOnceOn} (must be 0: rule resolves it)`)
