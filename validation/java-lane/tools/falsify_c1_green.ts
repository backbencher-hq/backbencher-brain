/** Falsification driver: run the guard, plant, re-run, count how many planted rows are caught. */
import Database from "better-sqlite3"
import { applyJavaUntypedReceiverRefusal } from "../../../src/ast/java-untyped-receiver-refusal"

const dbPath = process.argv[2]
const mode = process.argv[3]            // 'guard' (fix present) | 'noguard' (fix reverted)
const projectId = "4b7814a78b4e58e9ba73b03da7f0eec7f460d866"
const db = new Database(dbPath)

const refusedIds = (): string[] =>
  (db.prepare(
    `SELECT r.id AS id FROM brain_relationship r
       JOIN brain_symbol s ON s.id=r.source_symbol_id
       JOIN brain_file f ON f.id=s.file_id
      WHERE f.project_id=? AND f.language='java'
        AND json_extract(r.metadata,'$.bindingPolicy')='refused-java-untyped-receiver-member'`,
  ).all(projectId) as { id: string }[]).map((x) => x.id)

// pass 1: establish the guard's own positions
if (mode === "guard") applyJavaUntypedReceiverRefusal(db, projectId)
const before = new Set(refusedIds())
const sample = [...before].slice(0, 400)

// plant a known-wrong binding at each sampled position: re-point at a same-named declaration
// in the row's own source file (exactly the defect), and clear the policy so the guard must
// re-catch it. In 'noguard' mode we plant but never re-run the guard.
// refused rows have target_symbol_id = NULL, so the member name comes from the RECORDED
// refunded target, and the file from the source symbol.
const rowInfo = db.prepare(
  `SELECT f.relative_path AS sf,
          (SELECT name FROM brain_symbol WHERE id=json_extract(r.metadata,'$.refusedTargetSymbolId')) AS tn
     FROM brain_relationship r
     JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
    WHERE r.id=?`,
)
const wrongTarget = db.prepare(
  `SELECT ts.id AS id FROM brain_symbol ts JOIN brain_file tf ON tf.id=ts.file_id
    WHERE tf.relative_path=? AND ts.name=? LIMIT 1`,
)
const replant = db.prepare(
  `UPDATE brain_relationship
      SET target_symbol_id=?,
          metadata=json_set(COALESCE(metadata,'{}'),
            '$.bindingPolicy', json('null'),
            '$.bindingBasis','r2-bare-name-same-file')
    WHERE id=?`,
)
let planted = 0
for (const id of sample) {
  const info = rowInfo.get(id) as { sf: string; tn: string } | undefined
  if (!info) continue
  const w = wrongTarget.get(info.sf, info.tn) as { id: string } | undefined
  if (!w) continue
  replant.run(w.id, id)
  planted++
}

if (mode === "guard") applyJavaUntypedReceiverRefusal(db, projectId)
const after = new Set(refusedIds())

let caught = 0
for (const id of sample) if (after.has(id)) caught++

db.close()
console.log(
  JSON.stringify(
    { mode, guardPositions: before.size, sampled: sample.length, planted, recaught: caught,
      notCaught: sample.length - caught },
    null, 1,
  ),
)
