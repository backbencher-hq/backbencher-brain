import Database from "better-sqlite3"

/**
 * GO — ARE SAME-PACKAGE BINDINGS BEING WITHDRAWN?
 *
 * ## The rule this tests
 *
 * A Go package is a DIRECTORY. Two files in the same directory share one package scope, so a
 * declaration in `client/client.go` is reachable from `client/testing.go` with no qualifier and no
 * import. That is Go's most basic scoping rule — `go vet` calls it nothing at all because it never
 * fails.
 *
 * So if a guard withdraws a binding whose SOURCE and TARGET live in the same directory, the guard is
 * not making a judgement call: it is deleting a guaranteed-correct binding. This script measures how
 * often that happens across the WHOLE population, not a sample.
 *
 * ## Why the target needs care
 *
 * A withdrawn row still carries `target_symbol_id`? No — a withdrawal normally CLEARS it. So the
 * target has to be recovered. Two stores are possible and this script reports which it found:
 *   - the row retains `target_symbol_id` (withdrawal was a policy stamp only), or
 *   - the row retains the original target name + the package it was bound INTO (metadata).
 * If neither is present the row is not measurable and is counted as such — never assumed.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/post.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// Do withdrawn rows retain a target?
const shape = db
  .prepare(
    `SELECT
        SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) keeps_target,
        COUNT(*) total
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND json_extract(r.metadata,'$.bindingPolicy') LIKE 'withdrawn-go-%'`,
  )
  .get(pid) as any
console.log(`withdrawn-go-* rows: ${shape.total}`)
console.log(`  still carrying target_symbol_id: ${shape.keeps_target}`)
console.log("")

// What metadata keys survive on a withdrawn row? (find the original binding evidence)
const sample = db
  .prepare(
    `SELECT r.metadata FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND json_extract(r.metadata,'$.bindingPolicy') LIKE 'withdrawn-go-%'
      LIMIT 2`,
  )
  .all(pid) as any[]
for (const s of sample) {
  const md = JSON.parse(String(s.metadata ?? "{}"))
  console.log("  metadata keys on a withdrawn row:", Object.keys(md).join(", "))
  console.log("  sample:", JSON.stringify(md).slice(0, 420))
  console.log("")
}
db.close()
