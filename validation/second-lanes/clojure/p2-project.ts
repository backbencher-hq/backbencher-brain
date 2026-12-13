// Store-level PROJECTION of the clojure S2-11 fix (S2-11b).
//
// The analyzer now stamps `bindingPolicy` on interop-receiver rows, so a re-index carries it. A re-index
// is blocked behind the fleet mutex (held by another agent since 03:09), so this applies the SAME
// predicate to a store COPY and re-measures. It is labelled a projection, not a result: the ledger says
// so, and the number only becomes real when the lead re-indexes.
import Database from "better-sqlite3"
import * as fs from "node:fs"
import { byDesignPolicySql, gapSql } from "../../../src/ast/binding-policy-taxonomy"

const [src, dst] = process.argv.slice(2)
fs.copyFileSync(src!, dst!)
const db = new Database(dst!)
const one = (s: string) => db.prepare(s).get() as any

const BD = byDesignPolicySql("json_extract(r.metadata, '$.bindingPolicy')")
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
// SCOPED TO THE LANE, deliberately: the by_design/GAP numbers below are clojure-attributed, so a
// store-wide predicate would move rows in OTHER languages and the assertion would fail on a correct
// fix (the first version did exactly that: 1,238 store-wide labels against 1,224 clojure rows).
const scope = `FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  JOIN brain_file sf ON sf.id = ss.file_id
  WHERE sf.language = 'clojure' AND r.target_symbol_id IS NULL
    AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
    AND (json_extract(r.metadata,'$.ownerAbsent') = 1
      OR json_extract(r.metadata,'$.owner') = 'interop-receiver-not-written')`

const before = one(`SELECT COUNT(*) n ${scope}`).n
const gapBefore = one(`SELECT COUNT(*) n FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='clojure' AND r.target_symbol_id IS NULL AND ${GAPS}`).n
const bdBefore = one(`SELECT COUNT(*) n FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='clojure' AND r.target_symbol_id IS NULL AND ${BD}`).n

const upd = db.prepare(`UPDATE brain_relationship
  SET metadata = json_set(metadata, '$.bindingPolicy', 'withdrawn-owner-without-provable-member')
  WHERE id = ?`)
const ids = db.prepare(`SELECT r.id ${scope}`).all() as any[]
for (const r of ids) upd.run(r.id)

const gapAfter = one(`SELECT COUNT(*) n FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='clojure' AND r.target_symbol_id IS NULL AND ${GAPS}`).n
const bdAfter = one(`SELECT COUNT(*) n FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='clojure' AND r.target_symbol_id IS NULL AND ${BD}`).n

console.log(`rows matching the interop predicate: ${before}`)
console.log(`  labeled by this projection         : ${ids.length}`)
console.log(`clojure by_design: ${bdBefore} -> ${bdAfter}`)
console.log(`clojure GAP      : ${gapBefore} -> ${gapAfter}`)
const closes = bdAfter - bdBefore === ids.length && gapBefore - gapAfter === ids.length
console.log(closes ? "CLOSES: every labeled row moved GAP -> by_design" : "FAILS: the movement does not match the labeled count")
db.close()
process.exit(closes ? 0 : 1)
