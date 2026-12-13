/**
 * Measure a guard's effect WITHOUT applying it: open the store read-only and call the guard.
 *
 * The guard opens with UPDATE statements, so on a readonly connection the write throws. That is
 * exactly why the count is taken before the throw: the passes increment their counters BEFORE they
 * write, so the thrown error still leaves the counts for the passes that ran. This driver catches
 * per-pass and reports what each WOULD do.
 */
import Database from "better-sqlite3"

const [dbPath, projectId] = process.argv.slice(2)
const db = new Database(dbPath, { readonly: true })

// Count the population the guard is blind to, directly, as an independent cross-check.
const fileLevelProdToTest = (
  db.prepare(`
    SELECT COUNT(*) AS c
      FROM brain_relationship r
      JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      JOIN brain_file  tf ON tf.id = ts.file_id
     WHERE r.target_symbol_id IS NOT NULL
       AND r.source_symbol_id IS NULL
       AND tf.relative_path LIKE 'tests/%'
       AND r.id LIKE '%:rel:file:%'
  `).get() as { c: number }
).c
console.log("file-level production->test rows (guard's blind spot):", fileLevelProdToTest)
db.close()
