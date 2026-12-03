// WHOLE-POPULATION heritage counterfactual. Every owner-carrying calls/uses row in every admitted
// javascript file, measured by the gate's OWN ownerChannelVerdict twice: as shipped, and with
// `superTypes` reconstructed per (file, class) from the `extends` edges the analyzer ALREADY emits.
// No source edit, no reimplementation of the rule.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = ["js","mjs","cjs","jsx"]
const CAP = 1048576
const repos = readdirSync(CR).filter(r=>{try{return statSync(path.join(CR,r)).isDirectory()}catch{return false}}).sort()
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()

const perRepo: any[] = []
let gEdges=0,gShipped=0,gPlanted=0,gMoved=0, gFiles=0
const gByBind: Record<string,number> = {}
const samples: string[] = []

for (const repo of repos) {
  const dir = path.join(CR, repo)
  let tracked: string[]
  try { execFileSync("git",["-C",dir,"rev-parse","--git-dir"],{stdio:"ignore"}) } catch { continue }
  try { tracked = execFileSync("git",["-C",dir,"ls-files"],{encoding:"utf8",maxBuffer:256*1024*1024}).split("\n") } catch { continue }
  const files = tracked.filter(f=>f && EXTS.includes(path.extname(f).slice(1)))
  const recs: any[] = []; const edges: any[] = []
  const h = new Map<string, Map<string,string[]>>()
  let parsed = 0
  for (const rel of files) {
    const abs = path.join(dir, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    let src=""; try { src = readFileSync(abs,"utf8") } catch { continue }
    let res:any; try { res = a.analyze(parser.parse(src).rootNode, src, abs, undefined) } catch { continue }
    parsed++
    for (const s of (res.symbols ?? []) as any[]) recs.push({
      file:abs, name:s.name, kind:s.kind, line:s.range?.startLine??0, endLine:s.range?.endLine??0,
      ownerName: s.ownerName ?? s.scope ?? null, superTypes: [] as string[] })
    for (const r of (res.relationships ?? []) as any[]) {
      if (r.type==="extends" && r.source) {
        // THE SEPARATOR STRIP IS LOAD-BEARING: a bound base is spelled `Modal\0BaseComponent`, and a
        // heritage list carrying it matches no class name, so an unstripped plant reads 0 moved.
        const base = String(r.target).split("\u0000").pop()!
        if (base.length > 0) {
          const fh = h.get(abs) ?? (h.set(abs, new Map()), h.get(abs)!)
          ;(fh.get(String(r.source)) ?? (fh.set(String(r.source),[]), fh.get(String(r.source))!)).push(base)
        }
      }
      if ((r.type==="calls"||r.type==="uses") && r.metadata?.owner) edges.push({
        type:r.type, target:String(r.target), owner:String(r.metadata.owner), srcFile:abs,
        line:r.metadata?.line ?? null, bindReason:String(r.metadata?.bindReason ?? "-") })
    }
  }
  if (parsed === 0) continue
  gFiles += parsed
  const planted = recs.map(r=>({...r, superTypes: h.get(r.file)?.get(r.name) ?? []}))
  const ps = buildOwnerProjectPools(recs), pp = buildOwnerProjectPools(planted)
  let sRes=0,fRes=0,moved=0; const byBind: Record<string,number> = {}
  for (const e of edges) {
    const arg = {type:e.type,target:e.target,owner:e.owner,srcFile:e.srcFile,line:e.line}
    const s = ownerChannelVerdict(ps,arg), f = ownerChannelVerdict(pp,arg)
    if (s.outcome==="resolved") sRes++
    if (f.outcome==="resolved") fRes++
    if (s.outcome!=="resolved" && f.outcome==="resolved") {
      moved++; byBind[e.bindReason]=(byBind[e.bindReason]??0)+1
      gByBind[e.bindReason]=(gByBind[e.bindReason]??0)+1
      if (samples.length<20) samples.push(`${repo}  ${e.target}  owner=${e.owner}  ${e.bindReason}  ${path.basename(e.srcFile)}:${e.line}`)
    }
  }
  gEdges+=edges.length; gShipped+=sRes; gPlanted+=fRes; gMoved+=moved
  if (edges.length>0) perRepo.push({repo, files:parsed, edges:edges.length, shipped:sRes, planted:fRes, moved, byBind})
  console.error(`  ${repo.padEnd(24)} files=${String(parsed).padStart(5)} ownerEdges=${String(edges.length).padStart(7)} moved=${moved}`)
}

const out = {
  population: { files: gFiles, repos: perRepo.length },
  ownerCarryingCallsUses: gEdges,
  asShipped: { resolved: gShipped, declined: gEdges-gShipped },
  heritagePlanted: { resolved: gPlanted, declined: gEdges-gPlanted },
  movedDeclinedToResolved: gMoved,
  movedRate: gEdges ? (100*gMoved/gEdges) : 0,
  movedByBindReason: gByBind,
  samples,
  perRepo: perRepo.filter(r=>r.moved>0).sort((a,b)=>b.moved-a.moved),
}
writeFileSync(".jsaudit/heritage-population.json", JSON.stringify(out,null,1))
console.log("=".repeat(70))
console.log(`files=${gFiles}  repos=${perRepo.length}  owner-carrying calls/uses edges=${gEdges}`)
console.log(`as shipped      : resolved=${gShipped}  declined=${gEdges-gShipped}`)
console.log(`heritage planted: resolved=${gPlanted}  declined=${gEdges-gPlanted}`)
console.log(`MOVED declined->resolved = ${gMoved}  (${out.movedRate.toFixed(2)}% of owner-carrying rows)`)
console.log(`by bindReason: ${JSON.stringify(gByBind)}`)
console.log(`repos with movement: ${perRepo.filter(r=>r.moved>0).length}`)
