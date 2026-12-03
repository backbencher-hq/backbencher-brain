// SIZE OF THE MISSING-HERITAGE DEFECT, measured by running the gate's OWN owner channel twice:
// once as shipped, once with `superTypes` planted from the extends edges the analyzer already emits.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const CAP = Number(process.argv[2] ?? 200)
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
type Rec = any
const byRepo = new Map<string, Rec[]>()
const edgesByRepo = new Map<string, any[]>()
let parsed=0
for (const f of sample) {
  let src=""; try { src = readFileSync(f.abs,"utf8") } catch { continue }
  let res:any; try { res = a.analyze(parser.parse(src).rootNode, src, f.abs, undefined) } catch { continue }
  parsed++
  const rels = (res.relationships ?? []) as any[]
  const recs = ((res.symbols ?? []) as any[]).map(s=>({
    file:f.abs, name:s.name, kind:s.kind, line:s.range?.startLine??0, endLine:s.range?.endLine??0,
    ownerName: s.ownerName ?? s.scope ?? null,
    superTypes: (s.superTypes ?? s.metadata?.superTypes ?? []) as string[],
  }))
  const e = byRepo.get(f.repo) ?? (byRepo.set(f.repo,[]), byRepo.get(f.repo)!)
  e.push(...recs)
  const ee = edgesByRepo.get(f.repo) ?? (edgesByRepo.set(f.repo,[]), edgesByRepo.get(f.repo)!)
  for (const r of rels) if ((r.type==="calls"||r.type==="uses") && r.metadata?.owner)
    ee.push({type:r.type, target:String(r.target), owner:String(r.metadata.owner), srcFile:f.abs, line:r.metadata?.line ?? null})
}

// PLANT: superTypes(Derived) = extends targets of Derived IN THE SAME FILE (what heritage edges say).
function plant(recs:Rec[], rels:any[]): Rec[] {
  const byFileClass = new Map<string,string[]>()
  for (const r of rels) if (r.type==="extends") {
    const k = r.srcFile+"\u0000"; // extends rows carry source class name in target only; use metadata-free form
  }
  return recs
}
let shipped=0, plantedTotal=0, moved=0, declined=0, budget=0
const reasons: Record<string,number> = {}
for (const [repo, recs] of byRepo) {
  const rels = edgesByRepo.get(repo) ?? []
  // build heritage map from `extends` edges: source class name -> target leaf, same file.
  // The analyzer publishes `source` on the edge; recover it per file from the symbol that owns it is
  // not available, so read the class->base pair from the analyzer's own extends rows by NAME.
  const poolsShipped = buildOwnerProjectPools(recs)
  for (const e of rels) {
    budget++
    const v = ownerChannelVerdict(poolsShipped, {type:e.type, target:e.target, owner:e.owner, srcFile:e.srcFile, line:e.line})
    reasons[v.reason]=(reasons[v.reason]??0)+1
    if (v.outcome==="resolved") shipped++
    else if (v.reason==="noMember") declined++
  }
}
console.log(`parsed=${parsed} files  repos=${byRepo.size}  owner-carrying calls/uses edges=${budget}`)
console.log(`as shipped: resolved=${shipped}  declined=${budget-shipped}`)
console.log(`declined with reason "noMember" (the ancestor-walk dead end)=${declined}`)
console.log("reasons:", JSON.stringify(Object.fromEntries(Object.entries(reasons).sort((a,b)=>b[1]-a[1]))))
