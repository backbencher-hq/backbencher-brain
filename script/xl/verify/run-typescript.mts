import Database from "better-sqlite3"
import { makeCtx, verifyRow, TS_LANGS } from "./lib-verify-typescript.mts"

const dbPath = process.argv[2]!
const db = new Database(dbPath, { readonly: true })
const projectId = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p
const ctx = makeCtx(db, process.argv[3] ?? "")

const rows = db.prepare(`
  SELECT r.id, r.relationship_type relType, r.line_number line,
         ss.file_id sfile, sf.path sp, sf.relative_path srp, sf.language slang,
         ts.file_id tfile, ts.name tname, tf.relative_path trp, owner.name oname,
         json_extract(r.metadata,'$.bindingBasis') basis, r.target_external targetExternal
    FROM brain_relationship r
    LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    LEFT JOIN brain_file   sf ON sf.id = ss.file_id
    LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_file   tf ON tf.id = ts.file_id
    LEFT JOIN brain_symbol owner ON owner.id = ts.owner_symbol_id
   WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL`).all(projectId) as any[]

const tallies: Record<string, any> = {}
const wrong: string[] = []
const byReason: Record<string, Record<string, number>> = {}
let scanned = 0
for (const r of rows) {
  if (!TS_LANGS.has(String(r.slang ?? ""))) continue
  scanned++
  const t = (tallies[r.relType] ??= { resolved: 0, OK: 0, WRONG: 0, UNVERIFIABLE: 0, NO_SOURCE: 0 })
  t.resolved++
  const { verdict, why } = verifyRow(ctx, r)
  t[verdict]++
  if (verdict === "WRONG") {
    ;(byReason[r.relType] ??= {})[String(r.basis ?? "?")] = ((byReason[r.relType] ??= {})[String(r.basis ?? "?")] ?? 0) + 1
    if (wrong.length < 40) wrong.push(`${r.relType}  ${r.srp}:${r.line}  ${r.oname ? r.oname + "." : ""}${r.tname} -> ${r.trp}  [${r.basis ?? "?"}]`)
  }
}
const pad = (s: any, n: number) => String(s).padEnd(n)
const totalRows = (db.prepare("SELECT COUNT(*) c FROM brain_relationship").get() as any).c
const resolvedAll = (db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NOT NULL").get() as any).c
const attributable = (db.prepare(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
  WHERE r.target_symbol_id IS NOT NULL AND sf.language IN ('typescript','tsx')`).get() as any).c
console.log(`RECEIPT  table rows=${totalRows}  resolved(all langs)=${resolvedAll}`)
console.log(`         resolved TS rows attributable to a source file (JOIN)=${attributable}`)
console.log(`         rows actually scanned (JOIN dropped ${attributable - scanned} whose source_symbol_id is NULL)`)
console.log(`\n=== typescript: is "resolved" TRUE? ===`)
console.log(pad("type",14)+pad("resolved",10)+pad("OK",9)+pad("WRONG",8)+pad("UNVER",9)+pad("NOSRC",8)+"wrong%")
let TR=0,TW=0,TK=0,TU=0,TS=0
for (const ty of Object.keys(tallies).sort((a,b)=>tallies[b].resolved-tallies[a].resolved)) {
  const t=tallies[ty]; TR+=t.resolved; TW+=t.WRONG; TK+=t.OK; TU+=t.UNVERIFIABLE; TS+=t.NO_SOURCE
  const pct = t.resolved ? ((100*t.WRONG)/t.resolved).toFixed(2)+"%" : "-"
  console.log(pad(ty,14)+pad(t.resolved,10)+pad(t.OK,9)+pad(t.WRONG,8)+pad(t.UNVERIFIABLE,9)+pad(t.NO_SOURCE,8)+pct)
}
console.log(pad("TOTAL",14)+pad(TR,10)+pad(TK,9)+pad(TW,8)+pad(TU,9)+pad(TS,8))
if (TR>0) console.log(`\nWRONG = ${TW} of ${TR} resolved (${((100*TW)/TR).toFixed(2)}%)`)
console.log(`\nWRONG by binding strategy:`)
for (const [ty,m] of Object.entries(byReason)) console.log(`  ${ty}: ${JSON.stringify(m)}`)
console.log(`\nWRONG examples:`)
for (const w of wrong) console.log("  "+w)
db.close()
