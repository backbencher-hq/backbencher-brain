/**
 * POWERSHELL — `ext?` BY CLAIM KIND, at the whole admitted population.
 *
 * The incoming gate prints `ext? 160` as a COLUMN but does not break it down by claim kind, so
 * the lane's own doc carried a three-way split that it had never re-derived: `83 ownerMemberAbsent
 * / 54 owner / 13 moduleNamespace`, which sums to **150**, not 160. That is the failure this
 * instrument exists to prevent — a contributed breakdown that never adds up to its own total, in
 * something a reader quotes as a priced cause.
 *
 * It answers with the arbiter's OWN `classifyEdge` and `externalClaimOf` from
 * `script/m14/incoming-rule.ts`, imported rather than copied, swept over every admitted file in
 * its OWN PROJECT's key space (production's resolution scope). Every row it counts is one the gate
 * also counted as `externalUnverified`, so the totals are checkable against each other: if this
 * prints anything other than the gate's `ext?` column, one of the two is wrong and neither may be
 * quoted until they agree.
 *
 * Usage (BB_CORPUS_ROOT must be set):
 *   npx tsx validation/m14/fixtures/powershell/ext-question-census.ts [--out FILE]
 */
import { execFileSync } from "node:child_process"
import { readFileSync, existsSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"
import { classifyEdge, externalClaimOf, isMarkedExternal, type ProjectFacts } from "../../../../script/m14/incoming-rule"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const ADM = ["ps1","psm1","psd1"]
const repos = execFileSync("ls",[CR],{encoding:"utf8"}).split("\n").filter(Boolean)
const byKind = new Map<string, number>()
let extq=0
for (const repo of repos) {
  let ls:string[]=[]
  try { ls = execFileSync("git",["-C",path.join(CR,repo),"ls-files"],{encoding:"utf8",maxBuffer:1<<28}).split("\n") } catch { continue }
  const files=new Map<string,any>()
  for (const rel of ls) {
    if (!rel || !ADM.some(e=>rel.toLowerCase().endsWith("."+e))) continue
    const abs=path.join(CR,repo,rel)
    if (!existsSync(abs)) continue
    try { files.set(rel, await parseFile(abs,path.join(CR,repo))) } catch {}
  }
  const facts:ProjectFacts = { packages:new Set(), files:new Set(files.keys()), sdkLib:false }
  const dc=new Map<string,number>(); const kinds=new Map<string,Set<string>>(); const om=new Map<string,Set<string>>()
  for (const p of files.values()) for (const s of p.symbols??[]) {
    const n=String(s.name??""); if(!n) continue
    dc.set(n,(dc.get(n)??0)+1)
    const k=String(s.kind??""); if(k){ const st=kinds.get(n)??new Set(); st.add(k); kinds.set(n,st) }
    const o=String((s as any).ownerName??""); if(o){ const st=om.get(o)??new Set(); st.add(n); om.set(o,st) }
  }
  const f2:ProjectFacts={...facts, ownerMembers:om}
  for (const [rel,p] of files) for (const r of p.relationships??[]) {
    const t=String((r as any).target??""); if(!t) continue
    const claim=externalClaimOf(r as any)
    const out=classifyEdge(dc,kinds,t,claim,f2,undefined,undefined,undefined,rel)
    if (out.outcome==="externalUnverified") {
      extq++
      const k = claim ? claim.kind : "noClaim"
      byKind.set(k,(byKind.get(k)??0)+1)
    }
  }
}
console.log("ext? total:", extq)
for (const [k,v] of [...byKind.entries()].sort((a,b)=>b[1]-a[1])) console.log("  ", k, v)
