// Where the 137 rows live: instrument gap (1,864) minus census symbol GAP (1,727).
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const db = new Database(process.argv[2]!, { readonly: true })
const L = process.argv[3]!
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

const MARK = ":rel:file:"
const TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function pathFromId(id: string): string | null {
  const at = id.indexOf(MARK)
  if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const t = TAIL.exec(rest)
  if (!t) return null
  const before = rest.slice(0, t.index)
  const c = before.indexOf(":")
  return c > 0 ? before.slice(0, c) : null
}

const fl = (q(`SELECT r.id, r.target_symbol_id tgt, r.metadata md FROM brain_relationship r
  WHERE r.source_symbol_id IS NULL`) as any[]).filter((r) => {
  const p = pathFromId(r.id)
  return p != null && detectLanguageFromPath(p) === L
})
console.log(`file-level rows routed to ${L}: ${fl.length}`)
let unresolvedNoPolicy = 0
let unresolvedNoPolicyNoReason = 0
for (const r of fl) {
  let j: any = {}
  try { j = JSON.parse(r.md || "{}") } catch {}
  if (r.tgt == null && j.bindingPolicy === undefined) {
    unresolvedNoPolicy++
    if (j.isExternalTarget === undefined && j.externalReason === undefined) unresolvedNoPolicyNoReason++
  }
}
console.log(`  unresolved + no policy: ${unresolvedNoPolicy}`)
console.log(`  unresolved + no policy + no externalReason + no flag: ${unresolvedNoPolicyNoReason}`)
const symGap = q(`SELECT COUNT(*) n FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id WHERE f.language=? AND r.target_symbol_id IS NULL AND ${GAPS}`, L)[0].n
console.log(`  symbol-scoped gapSql: ${symGap}  (+ file ${unresolvedNoPolicyNoReason} = ${symGap + unresolvedNoPolicyNoReason})`)
