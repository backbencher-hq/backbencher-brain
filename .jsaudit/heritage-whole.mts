// WHOLE-REPO version. Stride sampling leaves a repo incomplete, so an owner class can be absent
// from the pools and every one of its member calls declines for the wrong reason (measured: the
// sampled arm read 0 moved rows on 26,869 edges — a broken arm, not a finding).
import { execFileSync } from "node:child_process"
import { readFileSync, existsSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const REPO = process.argv[2]!
const EXTS = ["js","mjs","cjs","jsx"]
const dir = path.join(CR, REPO)
const tracked = execFileSync("git",["-C",dir,"ls-files"],{encoding:"utf8",maxBuffer:64*1024*1024}).split("\n").filter(Boolean)
const files = tracked.filter(f=>EXTS.includes(path.extname(f).slice(1)))

const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const recs: any[] = []; const edges: any[] = []; const h = new Map<string,Map<string,string[]>>()
let parsed=0
for (const rel of files) {
  const abs = path.join(dir, rel)
  if (!existsSync(abs)) continue
  let src=""; try { src = readFileSync(abs,"utf8") } catch { continue }
  let res:any; try { res = a.analyze(parser.parse(src).rootNode, src, abs, undefined) } catch { continue }
  parsed++
  for (const s of (res.symbols ?? []) as any[]) recs.push({
    file:abs, name:s.name, kind:s.kind, line:s.range?.startLine??0, endLine:s.range?.endLine??0,
    ownerName: s.ownerName ?? s.scope ?? null, superTypes: [] as string[] })
  for (const r of (res.relationships ?? []) as any[]) {
    if (r.type==="extends" && r.source) {
      // THE TARGET MAY BE SPELLED AS A LOCAL BINDING (`Modal\u0000BaseComponent`). Strip that
      // separator for the base NAME only: the separator is the analyzer's local-identity marker,
      // not part of any declaration's name, and a heritage list carrying it can never match.
      const base = String(r.target).split("\u0000").pop()!
      const fh = h.get(abs) ?? (h.set(abs, new Map()), h.get(abs)!)
      ;(fh.get(String(r.source)) ?? (fh.set(String(r.source),[]), fh.get(String(r.source))!)).push(base)
    }
    if ((r.type==="calls"||r.type==="uses") && r.metadata?.owner) edges.push({
      type:r.type, target:String(r.target), owner:String(r.metadata.owner), srcFile:abs, line:r.metadata?.line ?? null,
      bindReason:String(r.metadata?.bindReason ?? "-") })
  }
}
const planted = recs.map(r=>({...r, superTypes: h.get(r.file)?.get(r.name) ?? []}))
const ps = buildOwnerProjectPools(recs), pp = buildOwnerProjectPools(planted)
let sRes=0,fRes=0,moved=0; const movedBy: Record<string,number> = {}; const samples: string[] = []
for (const e of edges) {
  const arg = {type:e.type,target:e.target,owner:e.owner,srcFile:e.srcFile,line:e.line}
  const s = ownerChannelVerdict(ps,arg), f = ownerChannelVerdict(pp,arg)
  if (s.outcome==="resolved") sRes++
  if (f.outcome==="resolved") fRes++
  if (s.outcome!=="resolved" && f.outcome==="resolved") { moved++; movedBy[e.bindReason]=(movedBy[e.bindReason]??0)+1
    if (samples.length<10) samples.push(`${e.target}  owner=${e.owner}  ${e.bindReason}  ${path.basename(e.srcFile)}:${e.line}`) }
}
console.log(`repo=${REPO}  files=${files.length} parsed=${parsed}  files-with-heritage=${h.size}`)
console.log(`owner-carrying calls/uses edges = ${edges.length}`)
console.log(`  as shipped      : resolved=${sRes}  declined=${edges.length-sRes}`)
console.log(`  heritage planted: resolved=${fRes}  declined=${edges.length-fRes}`)
console.log(`  ROWS THE MISSING superTypes COSTS = ${moved}${edges.length?`  (${(100*moved/edges.length).toFixed(1)}%)`:""}`)
if (moved) { console.log("  by bindReason:", JSON.stringify(movedBy)); console.log("  samples:"); for (const x of samples) console.log("   "+x) }
