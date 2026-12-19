import fs from "node:fs"
const root = ".tmp-julia-stage"
const res = JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-residual.json","utf8")) as any[]
const facts = JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-facts.json","utf8")) as any[]
const linesOf = new Map<string,string[]>()
function lines(p: string) { let l = linesOf.get(p); if (!l) { try { l = fs.readFileSync(root+"/"+p,"utf8").split("\n") } catch { l = [] } linesOf.set(p,l) } return l! }
// reclassify quickly per facts fields
const bucket = (f: any): string => {
  if (f.inRuntime) return "1-runtime"
  if (f.isGenerated) return "2-generated"
  if (f.absentQual) return "3-absent-qual"
  if (f.absentImport) return "4-absent-explicit-import"
  if (f.declInErr) return "5-decl-in-parse-error"
  if (f.sameDecl) return "6-same-file-decl"
  if (f.decls) return "7-other-file-decl"
  if (f.kind==="exports") return "8-exports-no-decl"
  if (f.kind==="decorates") return "9-decorates"
  if (f.isQual) return "10-qualified-present-or-unknown"
  if (f.absentPkgImported) return "11-bare-absent-pkg-imported"
  return "12-none"
}
const by: Record<string, any[]> = {}
for (const f of facts) { const b = bucket(f); (by[b] ??= []).push(f) }
for (const b of Object.keys(by).sort()) {
  const rows = by[b]!
  const names = new Map<string, number>()
  for (const r of rows) names.set(r.leaf, (names.get(r.leaf)||0)+1)
  console.log("=====", b, rows.length, "distinct leaves", names.size)
  console.log("  top:", [...names].sort((a,b)=>b[1]-a[1]).slice(0,40).map(([k,v])=>k+":"+v).join(" "))
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(r.kind, (counts.get(r.kind)||0)+1)
  console.log("  kinds:", [...counts].map(([k,v])=>k+":"+v).join(" "))
}
// dump samples for 12-none and 10
for (const b of ["12-none","10-qualified-present-or-unknown","3-absent-qual","4-absent-explicit-import"]) {
  console.log("\n########", b)
  const seen = new Set<string>()
  for (const f of by[b] ?? []) {
    const key = f.leaf
    if (seen.has(key)) continue; seen.add(key)
    const ln = lines(f.p)[ (f.ln ?? 1) - 1 ] ?? ""
    console.log(`  ${f.kind} ${f.tgt} @ ${f.p}:${f.ln} :: ${ln.trim().slice(0,110)}`)
    if (seen.size >= 60) break
  }
}
