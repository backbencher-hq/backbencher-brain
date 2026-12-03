// HOW MUCH OF THE RESIDUAL IS THE MISSING HERITAGE PAYLOAD?
// No source edit: build the gate's owner pools from the analyzer, then run the gate's OWN
// ownerChannelVerdict twice — once as shipped, once with superTypes reconstructed from the
// `extends` edges the analyzer already publishes. The delta is the defect's size.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const CAP = Number(process.argv[2] ?? 300)
const EXTS = ["js","mjs","cjs","jsx"]

const repos = readdirSync(CR).filter(r=>{try{return statSync(path.join(CR,r)).isDirectory()}catch{return false}}).sort()
const flat: {repo:string, rel:string, abs:string}[] = []
for (const r of repos) {
  let out=""; try { out = execFileSync("git",["-C",path.join(CR,r),"ls-files"],{encoding:"utf8",maxBuffer:64*1024*1024}) } catch { continue }
  for (const f of out.split("\n")) if (EXTS.includes(path.extname(f).slice(1))) flat.push({repo:r, rel:f, abs:path.join(CR,r,f)})
}
flat.sort((a,b)=>(a.repo+"/"+a.rel<b.repo+"/"+b.rel?-1:1))
const stride = Math.max(1, Math.floor(flat.length/CAP))
const sample = flat.filter((_,i)=>i%stride===0)

const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const recsByRepo = new Map<string, any[]>()
const edgesByRepo = new Map<string, any[]>()
const heritageByRepo = new Map<string, Map<string,string[]>>() // repo -> class -> bases
let parsed = 0
for (const f of sample) {
  let src=""; try { src = readFileSync(f.abs,"utf8") } catch { continue }
  let res:any; try { res = a.analyze(parser.parse(src).rootNode, src, f.abs, undefined) } catch { continue }
  parsed++
  const rels = (res.relationships ?? []) as any[]
  const recs = ((res.symbols ?? []) as any[]).map(s=>({
    file:f.abs, name:s.name, kind:s.kind, line:s.range?.startLine??0, endLine:s.range?.endLine??0,
    ownerName: s.ownerName ?? s.scope ?? null,
    superTypes: [] as string[],
  }))
  ;(recsByRepo.get(f.repo) ?? (recsByRepo.set(f.repo,[]), recsByRepo.get(f.repo)!)).push(...recs)
  const h = heritageByRepo.get(f.repo) ?? (heritageByRepo.set(f.repo,new Map()), heritageByRepo.get(f.repo)!)
  for (const r of rels) {
    if (r.type === "extends" && r.source) {
      const list = h.get(String(r.source)) ?? (h.set(String(r.source),[]), h.get(String(r.source))!)
      list.push(String(r.target))
    }
    if ((r.type==="calls"||r.type==="uses") && r.metadata?.owner)
      ;(edgesByRepo.get(f.repo) ?? (edgesByRepo.set(f.repo,[]), edgesByRepo.get(f.repo)!)).push({
        type:r.type, target:String(r.target), owner:String(r.metadata.owner), srcFile:f.abs, line:r.metadata?.line ?? null,
        bindReason: String(r.metadata?.bindReason ?? "-"),
      })
  }
}

let total=0, shippedRes=0, plantedRes=0, moved=0
const movedByBind: Record<string,number> = {}
const movedSamples: string[] = []
for (const [repo, recs] of recsByRepo) {
  const edges = edgesByRepo.get(repo) ?? []
  const h = heritageByRepo.get(repo) ?? new Map<string,string[]>()
  const planted = recs.map(r => ({ ...r, superTypes: h.get(r.name) ?? [] }))
  const pShipped = buildOwnerProjectPools(recs)
  const pPlanted = buildOwnerProjectPools(planted)
  for (const e of edges) {
    total++
    const arg = { type:e.type, target:e.target, owner:e.owner, srcFile:e.srcFile, line:e.line }
    const s = ownerChannelVerdict(pShipped, arg)
    const p = ownerChannelVerdict(pPlanted, arg)
    if (s.outcome === "resolved") shippedRes++
    if (p.outcome === "resolved") plantedRes++
    if (s.outcome !== "resolved" && p.outcome === "resolved") {
      moved++
      movedByBind[e.bindReason] = (movedByBind[e.bindReason]??0)+1
      if (movedSamples.length < 8) movedSamples.push(`${e.target}  owner=${e.owner}  bindReason=${e.bindReason}  ${path.basename(e.srcFile)}`)
    }
  }
}
console.log(`parsed=${parsed} files   owner-carrying calls/uses edges=${total}`)
console.log(`as shipped      : resolved=${shippedRes}  declined=${total-shippedRes}`)
console.log(`heritage planted: resolved=${plantedRes}  declined=${total-plantedRes}`)
console.log(`ROWS THE MISSING superTypes COSTS = ${moved}  (${(100*moved/total).toFixed(2)}% of owner-carrying rows)`)
console.log(`  by bindReason: ${JSON.stringify(movedByBind)}`)
console.log(`  samples:`); for (const s of movedSamples) console.log("    " + s)
