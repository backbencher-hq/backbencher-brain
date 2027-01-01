import Database from "better-sqlite3"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const db = new Database(`.ts-store-r5/projects/${PID}/brain.db`, { readonly: true })
const q = (s: string, ...p: any[]) => db.prepare(s).all(...p) as any[]
const fam = (l: string | null | undefined) => { const x = String(l ?? "").toLowerCase(); if (x === "tsx" || x === "mts" || x === "cts") return "typescript"; if (x === "jsx" || x === "mjs" || x === "cjs") return "javascript"; return x }
const rows = q(`select r.id, r.relationship_type rt, r.bridge_mechanism bm, r.source_symbol_id ss, r.target_symbol_id ts,
  f1.language sl, f2.language tl, f1.relative_path sf, f2.relative_path tf, json_extract(r.metadata,'$.fileLevel') fileLevel
  from brain_relationship r
  left join brain_symbol s1 on s1.id=r.source_symbol_id left join brain_file f1 on f1.id=s1.file_id
  left join brain_symbol s2 on s2.id=r.target_symbol_id left join brain_file f2 on f2.id=s2.file_id
  where r.is_cross_language=1`)
console.log("flagged total", rows.length)
const both = rows.filter(r => r.ss && r.ts)
const srcNull = rows.filter(r => !r.ss && r.ts)
console.log("both symbols", both.length, "source null", srcNull.length, "target null", rows.filter(r => !r.ts).length)
console.log("both-symbol pair counts", Object.fromEntries(Object.entries(both.reduce((a: any, r: any) => { const k = `${r.sl}->${r.tl}`; a[k] = (a[k] ?? 0) + 1; return a }, {})).sort((a: any, b: any) => b[1] - a[1])))
console.log("both-symbol family-different", both.filter(r => fam(r.sl) !== fam(r.tl)).length, "same-family", both.filter(r => fam(r.sl) === fam(r.tl)).map(r => `${r.sl}->${r.tl}`).length)
console.log("source-null by rt", Object.fromEntries(Object.entries(srcNull.reduce((a: any, r: any) => { const k = `${r.rt} ${r.sl}->${r.tl}`; a[k] = (a[k] ?? 0) + 1; return a }, {})).sort((a: any, b: any) => b[1] - a[1])))
console.log("source-null fileLevel values", Object.fromEntries(Object.entries(srcNull.reduce((a: any, r: any) => { a[String(r.fileLevel)] = (a[String(r.fileLevel)] ?? 0) + 1; return a }, {}))))
console.log("same-symbol rows", both.filter(r => r.ss === r.ts).length)
// both-symbol same-family rows detail
console.log("same-family detail", both.filter(r => fam(r.sl) === fam(r.tl)).map(r => [r.sl, r.tl, r.sf, r.tf, r.rt]))
// count of family-different when including source-null? n/a
