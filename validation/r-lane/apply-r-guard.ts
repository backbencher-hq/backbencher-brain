/**
 * Apply ONE guard to a store: `applyMultiLangTypeRefusals` (production -> test declaration).
 *
 * WHY A DEDICATED DRIVER. `script/apply-guards.ts` exists for exactly this purpose but does not
 * run: it imports `../src/ast/r1-scoping-refusal`, and that module does not exist —
 * `applyR1ScopingRefusal` lives in `parallel-indexer.ts`. So the tool intended to apply guards
 * without an index run fails at import. That file is also UNTRACKED (not in HEAD), so it is
 * someone's in-flight work and not mine to fix; this driver is scoped to the one guard the R lane
 * needs and calls it directly.
 *
 * Running the guard directly is legitimate because it is a STORE-SIDE RELABEL: it selects rows by
 * `target_symbol_id IS NOT NULL` plus a direction predicate and clears the target. It reads no
 * file and re-resolves nothing. That is the same work the post-processing phase does.
 *
 * Usage: npx tsx validation/r-lane/apply-r-guard.ts <store.db> <projectId> [--apply]
 */
import Database from "better-sqlite3"
import { applyMultiLangTypeRefusals } from "../../src/ast/multi-lang-type-refusals"

const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const apply = process.argv.includes("--apply")
const [dbPath, projectId] = positional
if (!dbPath || !projectId) {
  console.error("usage: apply-r-guard.ts <store.db> <projectId> [--apply]")
  process.exit(2)
}

const db = new Database(dbPath)
const before = (
  db
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship r
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file  tf ON tf.id = ts.file_id
        WHERE r.target_symbol_id IS NOT NULL
          AND r.source_symbol_id IS NULL
          AND tf.relative_path LIKE 'tests/%'
          AND r.id LIKE '%:rel:file:%'`,
    )
    .get() as { c: number }
).c

if (apply) {
  const res = applyMultiLangTypeRefusals(db, projectId)
  console.log(JSON.stringify(res, null, 2))
} else {
  console.log("dry run — pass --apply. File-level test-targeted rows before:", before)
}
db.close()
