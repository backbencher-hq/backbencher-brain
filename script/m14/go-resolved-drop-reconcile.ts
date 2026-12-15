import Database from "better-sqlite3"

/**
 * RECONCILE THE 38,176 `resolved` DROP.
 *
 * Post landed: resolved 131,307 -> 94,426 on the FLEET INSTRUMENT (source-attributed, includes
 * file-level rows). withdrawn-go-* totals 31,011. So ~7,165 is unaccounted for.
 *
 * This script answers, for the go population only, exactly where the drop came from:
 *
 *   A. how many go rows were withheld by EACH policy (withdrawn-*, refused-*)
 *   B. how many of those had a target BEFORE (cannot be read now; but a withdrawal by definition
 *      removed one, so the count of withdrawn rows IS the number of removed resolutions)
 *   C. whether the drop is fully explained by withdrawn-go-* alone
 *
 * The instrument counts resolved as `target_symbol_id IS NOT NULL` over source-attributed rows. So the
 * drop must equal the number of go rows whose target was cleared by ANY pass this run. If
 * withdrawn-go-* is 31,011 and the drop is 38,176, the remaining 7,165 must be on OTHER policies —
 * and this script finds which.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/post.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// Every policy on an UNBOUND go row, by policy string, sorted.
const rows = db
  .prepare(
    `SELECT json_extract(r.metadata,'$.bindingPolicy') pol, COUNT(*) n
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NOT NULL
      GROUP BY 1 ORDER BY 2 DESC`,
  )
  .all(pid) as any[]

let total = 0
console.log("UNBOUND GO ROWS BY POLICY (this is where the lost resolutions went)")
console.log("")
for (const r of rows) {
  console.log(`  ${String(r.n).padStart(7)}  ${r.pol}`)
  total += Number(r.n)
}
console.log(`  ${String(total).padStart(7)}  TOTAL unbound-with-policy`)

// The withdrawn-* subset that would have been RESOLVED before this run.
const wd = db
  .prepare(
    `SELECT COUNT(*) n FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND json_extract(r.metadata,'$.bindingPolicy') LIKE 'withdrawn-%'`,
  )
  .get(pid) as any

console.log("")
console.log(`  withdrawn-* (each removed exactly one resolution): ${wd.n}`)
console.log(`  the fleet-instrument drop was:                      38176`)
console.log(`  difference:                                         ${38176 - Number(wd.n)}`)
console.log("")
console.log("  A withdrawn row contributes to the drop only if it had a target before. The difference")
console.log("  therefore measures resolutions lost by passes that are NOT withdrawn-go-* — or a differing")
console.log("  population basis between the instrument (source-attributed + file-level) and this query.")
db.close()
