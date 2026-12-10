/** RED control: plant at the SAME positions but never re-run the guard.
 *  A healthy instrument must report notCaught == planted here. */
import Database from "better-sqlite3"
import { applyJavaUntypedReceiverRefusal } from "../../../src/ast/java-untyped-receiver-refusal"
const dbPath = process.argv[2]
const projectId = "4b7814a78b4e58e9ba73b03da7f0eec7f460d866"
const db = new Database(dbPath)
applyJavaUntypedReceiverRefusal(db, projectId)   // establish the SAME positions as GREEN
const ids = (db.prepare(
  `SELECT r.id AS id FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
     JOIN brain_file f ON f.id=s.file_id WHERE f.project_id=? AND f.language='java'
     AND json_extract(r.metadata,'$.bindingPolicy')='refused-java-untyped-receiver-member'`,
).all(projectId) as { id: string }[]).map((x) => x.id)
const sample = ids.slice(0, 400)
const rowInfo = db.prepare(
  `SELECT f.relative_path AS sf,
          (SELECT name FROM brain_symbol WHERE id=json_extract(r.metadata,'$.refusedTargetSymbolId')) AS tn
     FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
     JOIN brain_file f ON f.id=s.file_id WHERE r.id=?`)
const wrongTarget = db.prepare(
  `SELECT ts.id AS id FROM brain_symbol ts JOIN brain_file tf ON tf.id=ts.file_id
    WHERE tf.relative_path=? AND ts.name=? LIMIT 1`)
const replant = db.prepare(
  `UPDATE brain_relationship SET target_symbol_id=?,
     metadata=json_set(COALESCE(metadata,'{}'),'$.bindingPolicy',json('null'),
       '$.bindingBasis','r2-bare-name-same-file') WHERE id=?`)
let planted = 0
for (const id of sample) {
  const info = rowInfo.get(id) as { sf: string; tn: string } | undefined
  if (!info) continue
  const w = wrongTarget.get(info.sf, info.tn) as { id: string } | undefined
  if (!w) continue
  replant.run(w.id, id); planted++
}
// the fix is REVERTED for this measurement: no second guard pass.
let stillRefused = 0
for (const id of sample) {
  const r = db.prepare(`SELECT target_symbol_id t FROM brain_relationship WHERE id=?`).get(id) as any
  if (r && r.t === null) stillRefused++
}
db.close()
console.log(JSON.stringify({ mode: "noguard(RED)", sampled: sample.length, planted,
  recaught: stillRefused, notCaught: sample.length - stillRefused }, null, 1))
