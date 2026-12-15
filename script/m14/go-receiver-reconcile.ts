import Database from "better-sqlite3"
import { GO_STDLIB_TOP_LEVEL } from "../../src/ast/real-go-analyzer"

/**
 * RECONCILE THE TWO RECEIVER COUNTS.
 *
 * The lead's fixed pass declares 1,163 (I measure 1,164 — one row to explain).
 * My receiver-shape classification said 1,113 rows have exactly ONE declared type project-wide and
 * need no new evidence. If the passes agree on the rule, these should be the same set or one should
 * contain the other. This script measures the overlap directly rather than reasoning about it.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/coll.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// name -> every distinct declared type the project gives it
const typesByName = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT s.name n, s.return_type t FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE f.project_id=? AND COALESCE(f.language,'')='go' AND s.symbol_type='property'
        AND s.return_type IS NOT NULL AND length(s.return_type)>0`,
  )
  .all(pid) as any[]) {
  const n = String(r.n), t = String(r.t)
  if (!typesByName.has(n)) typesByName.set(n, new Set())
  typesByName.get(n)!.add(t)
}
function isStdlibType(declared: string): boolean {
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]")) t = t.slice(2).trim()
  if (t.startsWith("map[") || t.startsWith("func(") || t.startsWith("chan ")) return false
  const d = t.indexOf(".")
  if (d < 0) return false
  const first = t.slice(0, d)
  if (first.includes("/")) return false
  return GO_STDLIB_TOP_LEVEL.has(first)
}

// CLAIMED = rows the pass actually declared.
const claimed = new Set<string>()
for (const r of db
  .prepare(
    `SELECT r.id id FROM brain_relationship r
      WHERE r.project_id=? AND json_extract(r.metadata,'$.externalProvenance')='go-stdlib-promoted-method'`,
  )
  .all(pid) as any[]) claimed.add(String(r.id))

// CANDIDATES = every unbound Go row carrying a receiver, i.e. the population both counts draw from.
const rows = db
  .prepare(
    `SELECT r.id id, r.target_external leaf,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) expr
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file  sf ON sf.id = ss.file_id
      WHERE r.project_id = ? AND COALESCE(sf.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
        AND COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) IS NOT NULL`,
  )
  .all(pid) as any[]

let uniqueStdlib = 0, uniqueNonStdlib = 0, ambiguous = 0, undeclared = 0
const uniqueStdlibIds = new Set<string>()
for (const r of rows) {
  const expr = String(r.expr ?? ""), leaf = String(r.leaf ?? "")
  const suf = "." + leaf
  if (!expr.endsWith(suf)) { undeclared++; continue }
  const recv = expr.slice(0, expr.length - suf.length)
  if (recv.includes("(")) { undeclared++; continue }
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  const set = typesByName.get(seg)
  if (!set || set.size === 0) { undeclared++; continue }
  if (set.size > 1) { ambiguous++; continue }
  const only = [...set][0]
  if (isStdlibType(only)) { uniqueStdlib++; uniqueStdlibIds.add(String(r.id)) } else uniqueNonStdlib++
}

// also count claims that are NOT in the receiver population at all (file-level rows etc.)
let claimedNotInPop = 0
for (const id of claimed) if (!uniqueStdlibIds.has(id)) claimedNotInPop++

console.log("RECONCILIATION — my 1,113 vs the pass's 1,163/1,164")
console.log("")
console.log(`  rows the pass DECLARED:                                     ${claimed.size}`)
console.log(`  receiver population (unbound, has a selector):              ${rows.length}`)
console.log(`    receiver name has EXACTLY ONE declared type:              ${uniqueStdlib + uniqueNonStdlib}`)
console.log(`      ... and that type is stdlib  [my "no new evidence"]:    ${uniqueStdlib}`)
console.log(`      ... and that type is NOT stdlib:                        ${uniqueNonStdlib}`)
console.log(`    receiver name has MULTIPLE declared types (ambiguous):    ${ambiguous}`)
console.log(`    receiver not a declared field (undeclared/call-result):   ${undeclared}`)
console.log("")
console.log(`  claimed rows that my unique-stdlib set does NOT contain:    ${claimedNotInPop}`)
const missing = [...uniqueStdlibIds].filter((id) => !claimed.has(id)).length
console.log(`  my unique-stdlib rows the pass did NOT declare:             ${missing}`)
db.close()
