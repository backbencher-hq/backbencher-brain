// WHOLE-POPULATION BUCKET CENSUS, mirroring incoming-gate's own discovery + key space.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { classifyEdge } from "../script/m14/incoming-rule"
import { BINDING_SEP } from "../src/ast/types"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = ["js","mjs","cjs","jsx"]
const CAP = Number(process.argv[2] ?? 400)

const repos = readdirSync(CR).filter(r => { try { return statSync(path.join(CR,r)).isDirectory() } catch { return false } }).sort()
const perRepo: Record<string,string[]> = {}
for (const r of repos) {
  try {
    const out = execFileSync("git", ["ls-files"], { cwd: path.join(CR,r), encoding:"utf8", maxBuffer: 64*1024*1024 })
    perRepo[r] = out.split("\n").filter(f => EXTS.includes(path.extname(f).slice(1)) && f.length>0)
  } catch { perRepo[r] = [] }
}
const totalFiles = Object.values(perRepo).reduce((a,b)=>a+b.length,0)

// STRIDE SAMPLE across the whole sorted population (same shape the gate uses).
const flat: {repo:string,rel:string}[] = []
for (const r of Object.keys(perRepo)) for (const f of perRepo[r]) flat.push({repo:r, rel:f})
flat.sort((a,b)=> (a.repo+"/"+a.rel < b.repo+"/"+b.rel ? -1 : 1))
const stride = Math.max(1, Math.floor(flat.length / CAP))
const sample = flat.filter((_,i)=> i % stride === 0)

const parser = await getParser("javascript")
const analyzer = new RealJavaScriptAnalyzer()
const analyze = (fp:string, src:string) => { const t = parser.parse(src); return analyzer.analyze(t.rootNode, src, fp, undefined) as any }

// PASS 1: project key space
const declCount = new Map<string, Map<string, number>>()   // repo -> key -> n
const kinds = new Map<string, Map<string, Set<string>>>()
const sources: {repo:string, rel:string, src:string}[] = []
for (const f of sample) {
  const abs = path.join(CR, f.repo, f.rel)
  let src = ""; try { const st = statSync(abs); if (st.size > 1024*1024) continue; src = readFileSync(abs,"utf8") } catch { continue }
  sources.push({repo:f.repo, rel:f.rel, src})
  const res = analyze(f.rel, src)
  const dc = declCount.get(f.repo) ?? new Map(); declCount.set(f.repo, dc)
  const kd = kinds.get(f.repo) ?? new Map(); kinds.set(f.repo, kd)
  for (const s of res.symbols ?? []) for (const k of new Set([s.name, s.qualifiedName].filter(Boolean) as string[])) {
    dc.set(k, (dc.get(k)??0)+1)
    const set = kd.get(k) ?? new Set(); set.add(s.kind); kd.set(k, set)
  }
}
// PASS 2: classify
const bucket: Record<string, Record<string, number>> = {}
const detail: Record<string, Record<string, number>> = {}
let edges = 0
for (const f of sources) {
  const res = analyze(f.rel, f.src)
  const dc = declCount.get(f.repo)!, kd = kinds.get(f.repo)!
  for (const r of res.relationships ?? []) {
    const tgt = String(r.target ?? r.to ?? "")
    const c = classifyEdge(dc, kd, tgt, null, undefined, r.type === "contains")
    edges++
    bucket[r.type] ??= {}
    bucket[r.type][c.outcome] = (bucket[r.type][c.outcome] ?? 0) + 1
    // sub-split of non-resolved by SHAPE
    if (c.outcome !== "resolved") {
      const shape = tgt.includes(BINDING_SEP) ? "binding-spelled"
        : (dc.has(tgt) ? "name-declared-in-project" : "name-not-declared-anywhere")
      detail[r.type] ??= {}
      detail[r.type][shape] = (detail[r.type][shape] ?? 0) + 1
      if (shape === "name-declared-in-project" && ((globalThis as any).shown ?? 0) < 30) {
        ;(globalThis as any).shown = ((globalThis as any).shown ?? 0) + 1
        console.log(`DECLARED-BUT-UNRESOLVED ${r.type} tgt=${JSON.stringify(tgt)} kind=${JSON.stringify([...kd.get(tgt)??[]])} n=${dc.get(tgt)} meta=${JSON.stringify(r.metadata ?? {}).slice(0,220)} file=${f.repo}/${f.rel}`)
      }
      const k = `${r.type}|${c.outcome}|${shape}`
      detail[k] = (detail[k]??0) as any
    }
  }
}
console.log(`POPULATION sample=${sources.length} of ${totalFiles} files (stride ${stride}), repos=${repos.length}, edges=${edges}`)
const order = ["resolved","ambiguousByDecl","unresolved","bindingVerified","externalVerified","causeDeclared"]
console.log("BUCKETS")
for (const t of Object.keys(bucket).sort((a,b)=> Object.values(bucket[b]).reduce((x,y)=>x+y,0) - Object.values(bucket[a]).reduce((x,y)=>x+y,0))) {
  const tot = Object.values(bucket[t]).reduce((x,y)=>x+y,0)
  console.log(`  ${t.padEnd(13)} edges=${String(tot).padEnd(8)} ${JSON.stringify(bucket[t])}`)
}
console.log("NON-RESOLVED SUB-SPLIT")
for (const t of Object.keys(detail).filter(k=>!k.includes("|"))) {
  console.log(`  ${t.padEnd(13)} ${JSON.stringify(detail[t])}`)
}
