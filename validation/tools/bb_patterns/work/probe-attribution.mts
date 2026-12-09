// ATTRIBUTION: for every candidate the fix clears, WHICH segment name matched it,
// and is that name at the BINDING end (last) or the CALLABLE end (first)?
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync, writeFileSync } from "node:fs"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(() => "?").join(",")
const decls = db.prepare(`SELECT name, COUNT(*) n FROM brain_symbol WHERE project_id=? GROUP BY name`).all(PROJ) as any[]
const unique = new Set(decls.filter((d:any)=>d.n===1).map((d:any)=>d.name))

const rows = db.prepare(
  `SELECT r.target_external ext FROM brain_relationship r
   WHERE r.project_id=? AND r.relationship_type IN (${types})
     AND r.target_external IS NOT NULL AND instr(r.target_external, char(0))>0
     AND r.confidence >= 0.7 AND COALESCE(r.evidence_class,'') <> 'inferred' GROUP BY r.target_external`
).all(PROJ, ...USAGE) as any[]

// name -> {asFirst, asLast, samples}
const idx = new Map<string, {first:number, last:number, firstSamples:string[], lastSamples:string[]}>()
const leafOf=(v:string)=>{const a=v.includes(":")?v.slice(v.lastIndexOf(":")+1):v;const d=a.lastIndexOf(".");return d>0?a.slice(d+1):a}
for (const r of rows) {
  const parts = String(r.ext).split("\u0000")
  const firstLeaf = leafOf(parts[0]), lastLeaf = leafOf(parts[parts.length-1])
  for (const [pos, leaf] of [["first", firstLeaf],["last", lastLeaf]] as const) {
    let e = idx.get(leaf); if (!e) { e = {first:0,last:0,firstSamples:[],lastSamples:[]}; idx.set(leaf,e) }
    if (pos==="first") { e.first++; if (e.firstSamples.length<2) e.firstSamples.push(String(r.ext).replace(/\u0000/g,"<NUL>")) }
    else { e.last++; if (e.lastSamples.length<2) e.lastSamples.push(String(r.ext).replace(/\u0000/g,"<NUL>")) }
  }
}

const cens = JSON.parse(readFileSync("validation/tools/bb_patterns/work/census-none.json","utf8")).findings
const fixed = new Set(JSON.parse(readFileSync("validation/tools/bb_patterns/work/census-all.json","utf8")).findings.map((f:any)=>`${f.file}:${f.line}:${f.symbol}`))
const cleared = cens.filter((f:any)=>!fixed.has(`${f.file}:${f.line}:${f.symbol}`))
const out: any[] = []
for (const c of cleared) {
  const e = idx.get(c.symbol)
  if (!e) { out.push({ ...c, attribution: "no-compound-row" }); continue }
  const uniq = unique.has(c.symbol)
  out.push({ file:c.file, line:c.line, symbol:c.symbol, rule:c.rule, uniqueDecl: uniq,
    asFirst: e.first, asLast: e.last,
    attribution: e.last>0 && e.first===0 ? "LAST-only" : e.first>0 && e.last===0 ? "FIRST-only" : "BOTH",
    sample: (e.lastSamples[0]??e.firstSamples[0]??"") })
}
const tally: Record<string,number> = {}
for (const o of out) tally[o.attribution]=(tally[o.attribution]||0)+1
console.log("cleared:", out.length, JSON.stringify(tally))
const uniqTally: Record<string,number> = {}
for (const o of out) if (o.uniqueDecl) uniqTally[o.attribution]=(uniqTally[o.attribution]||0)+1
console.log("of those, the name is a UNIQUE declaration (so it can actually clear):", JSON.stringify(uniqTally))
writeFileSync("validation/tools/bb_patterns/work/attribution.json", JSON.stringify(out,null,1))
console.log("\nFIRST-only samples:")
for (const o of out.filter((x:any)=>x.attribution==="FIRST-only").slice(0,12)) console.log(" ", o.symbol.padEnd(28), o.sample.slice(0,64))
console.log("\nLAST-only samples:")
for (const o of out.filter((x:any)=>x.attribution==="LAST-only").slice(0,12)) console.log(" ", o.symbol.padEnd(28), o.sample.slice(0,64))
