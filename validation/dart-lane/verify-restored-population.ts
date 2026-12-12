#!/usr/bin/env -S npx tsx
/**
 * VERIFY THE RESTORED POPULATION AGAINST THE CORPUS SOURCE — not a sample, a census.
 *
 * For every row the restore pass bound, two independent facts must hold in the REAL Dart source:
 *
 *   T1 the target file STRUCTURALLY DECLARES the name (regex over the target's own source text,
 *      not the store's symbol table — the store is what we are grading)
 *   T2 the source file TEXTUALLY NAMES it near the row's own line
 *
 * T2 is the load-bearing one: T1 is implied by the uniqueness requirement, but T2 is evidence the
 * rule never read. A restore that binds a name the source never mentions would be fabricating an
 * edge, and that is exactly what this census would catch.
 */
import Database from "better-sqlite3"
import { readFileSync, existsSync } from "node:fs"

const DB = process.argv[2]
if (!DB) { console.error("usage: verify-restored-population.ts <restored-copy.db>"); process.exit(2) }
const db = new Database(DB, { readonly: true })
const proj = (db.prepare("SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1").get() as any).p

const pathOf = new Map<string, string>()
for (const r of db.prepare("SELECT id, path FROM brain_file WHERE project_id = ?").all(proj) as any[])
  pathOf.set(String(r.id), String(r.path))

const textCache = new Map<string, string[] | null>()
const linesOf = (abs: string): string[] | null => {
  if (textCache.has(abs)) return textCache.get(abs)!
  let ls: string[] | null = null
  try { if (existsSync(abs)) ls = readFileSync(abs, "utf8").split("\n") } catch { /* unreadable */ }
  textCache.set(abs, ls); return ls
}

const rows = db.prepare(
  `SELECT r.target_external AS name, ss.file_id AS sf, ts.file_id AS tf, r.line_number AS ln,
          r.relationship_type AS typ
     FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id = r.source_symbol_id
     JOIN brain_symbol ts ON ts.id = r.target_symbol_id
     JOIN brain_file f ON f.id = ss.file_id
    WHERE r.project_id = ? AND lower(COALESCE(f.language,'')) = 'dart'
      AND json_extract(r.metadata,'$.bindingBasis') = 'dart-library-reachability'`).all(proj) as any[]

const DECL = (n: string) =>
  new RegExp(`(class|mixin|enum|extension|typedef|abstract class|const|final|var|void|Future|static|get|set)\\s+${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`)
const t1 = { ok: 0, no: 0, unreadable: 0 }
const t2 = { ok: 0, no: 0, unreadable: 0 }
const byKind = new Map<string, { n: number; t2ok: number }>()
const misses: any[] = []
// misses split by evidence strength: name present in the file (line drift) vs absent from the file
// entirely (which would be a genuinely fabricated edge and must be driven to zero).
const t2File: string[] = []
const t2Nowhere: any[] = []
for (const r of rows) {
  const tgtAbs = pathOf.get(String(r.tf)) ?? "", srcAbs = pathOf.get(String(r.sf)) ?? ""
  const name = String(r.name ?? "")
  const tLines = linesOf(tgtAbs), sLines = linesOf(srcAbs)
  // T1
  if (!tLines) t1.unreadable++
  else if (DECL(name).test(tLines.join("\n"))) t1.ok++; else t1.no++
  // T2 — the row's own line, +-1
  const kind = byKind.get(String(r.typ)) ?? { n: 0, t2ok: 0 }
  kind.n++
  let ok2 = false
  if (!sLines) t2.unreadable++
  else {
    const at = Math.max(0, Math.min(sLines.length - 1, Number(r.ln ?? 0) - 1))
    const win = sLines.slice(Math.max(0, at - 1), at + 2).join("\n")
    if (win.includes(name)) { t2.ok++; kind.t2ok++; ok2 = true }
    else {
      t2.no++
      // A LINE MISS IS NOT A BINDING MISS. The row's target and line were authored by the ANALYZER
      // (the restore only re-binds the name it was already pointed at), and Dart's `instantiates`
      // rows legitimately sit on a `super(...)` forwarding constructor while the class name is
      // written in the `extends` clause a few lines up. So a miss is graded twice: file-level
      // (does the name appear ANYWHERE in the source?) and line-level.
      const anywhere = (sLines ?? []).join("\n").includes(name)
      if (anywhere) { t2File.push(String(r.typ)); }
      else { t2Nowhere.push({ name, typ: r.typ, ln: r.ln, src: srcAbs }) }
      if (misses.length < 8) misses.push({ name, typ: r.typ, ln: r.ln, src: srcAbs, tgt: tgtAbs, anywhere })
    }
  }
  byKind.set(String(r.typ), kind)
}
const pct = (a: number, n: number) => (n ? (a / n) * 100 : 0).toFixed(2)
const N = rows.length
console.log(`RESTORED POPULATION: ${N.toLocaleString()} rows\n`)
console.log(`  T1 target file structurally declares the name   ${t1.ok.toLocaleString().padStart(7)} = ${pct(t1.ok, t1.ok + t1.no)}% of readable (${t1.no} no, ${t1.unreadable} unreadable)`)
console.log(`  T2 source names it at the row's line            ${t2.ok.toLocaleString().padStart(7)} = ${pct(t2.ok, t2.ok + t2.no)}% of readable (${t2.no} no, ${t2.unreadable} unreadable)`)
console.log(`\n  per kind (T2):`)
for (const [k, v] of [...byKind.entries()].sort((a, b) => b[1].n - a[1].n))
  console.log(`    ${k.padEnd(15)} ${String(v.n).padStart(8)}   T2 ${pct(v.t2ok, v.n).padStart(6)}%`)
console.log(`\n  of the ${t2.no.toLocaleString()} line-level misses:`)
console.log(`    name appears ELSEWHERE in the source file (line drift, analyzer-authored) ${t2File.length.toLocaleString()}`)
console.log(`    name appears NOWHERE in the source file (would be a fabricated edge)     ${t2Nowhere.length.toLocaleString()}`)
for (const m of t2Nowhere.slice(0, 8)) console.log(`      ${m.name} (${m.typ}) line ${m.ln}  ${m.src.split(".corpus3/flutter/")[1]}`)
if (misses.length) {
  console.log(`\n  sample T2 misses:`)
  for (const m of misses.slice(0, 6)) console.log(`    ${m.name} (${m.typ}) line ${m.ln}  ${m.src.split(".corpus3/flutter/")[1]}`)
}
db.close()
