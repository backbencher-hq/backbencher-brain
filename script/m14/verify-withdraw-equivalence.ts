#!/usr/bin/env -S npx tsx
/**
 * PROVE the set-based withdrawal selects EXACTLY the rows the per-row JS loop selected.
 *
 * ## Why this exists
 *
 * `member-owner-resolution.ts` withdraws an "unproven receiver" binding. It used to do it with a
 * per-row `UPDATE` in a JS loop; that loop ran 545,228 times and cost **483.0 s** on one phase-1
 * pass, measured on an isolated typescript snapshot. The replacement is one set-based UPDATE.
 *
 * A performance change that also changes WHICH ROWS are touched is not a performance change, it is
 * a correctness change wearing a performance change's clothes. So the two predicates are compared
 * over EVERY row in the store, not a sample and not an argument.
 *
 * ## The two predicates
 *
 * JS (the original loop):
 *   unknownPhp = phpSpecific === true && phpMemberReference === true &&
 *                !(typeof ownerIdentity === "string" && ownerIdentity.length > 0)
 *   unknownJs  = javascriptUnresolvedReceiver === true
 *   withdraw  <=> unknownPhp || typescriptUnresolvedReceiver === true || unknownJs
 *
 * SQL (the replacement, inside the statement):
 *   (json_extract(..phpSpecific)=1 AND json_extract(..phpMemberReference)=1
 *      AND NOT (json_type(..ownerIdentity)='text' AND length(json_extract(..ownerIdentity))>0))
 *   OR json_extract(..typescriptUnresolvedReceiver)=1
 *   OR json_extract(..javascriptUnresolvedReceiver)=1
 *
 * The traps this checks for:
 *   - `json_extract(...) = 1` must not be satisfied by the STRING "true" (JSON typed booleans only)
 *   - a missing `ownerIdentity` key and a JSON `null` must BOTH count as absent
 *   - an empty-string ownerIdentity must count as absent
 *   - a non-string ownerIdentity (number, object) must count as absent
 *   - unparseable metadata: the JS loop SKIPS it (the catch), so the SQL must not match it
 *
 * Usage: npx tsx script/m14/verify-withdraw-equivalence.ts <brain.db>
 */
import Database from "better-sqlite3"

const dbPath = process.argv[2]
if (!dbPath) {
  console.error("usage: verify-withdraw-equivalence.ts <brain.db>")
  process.exit(2)
}
const db = new Database(dbPath, { readonly: true })

const projectId = (db.prepare("SELECT project_id p FROM brain_file LIMIT 1").get() as any)?.p
if (!projectId) {
  console.error("store has no project_id")
  process.exit(2)
}

const rows = db
  .prepare(
    `SELECT id, metadata FROM brain_relationship
      WHERE project_id = ? AND relationship_type IN ('calls','uses')
        AND (metadata LIKE '%"phpMemberReference":true%'
          OR metadata LIKE '%"typescriptUnresolvedReceiver":true%'
          OR metadata LIKE '%"javascriptUnresolvedReceiver":true%')`,
  )
  .all(projectId) as Array<{ id: string; metadata: string }>

// ── the ORIGINAL predicate, as the loop applied it ──────────────────────────────
const jsSet = new Set<string>()
let jsUnparseable = 0
for (const row of rows) {
  let meta: Record<string, unknown>
  try {
    meta = JSON.parse(row.metadata)
  } catch {
    jsUnparseable++
    continue // the original loop's `catch { continue }`
  }
  const unknownPhp =
    meta.phpSpecific === true &&
    meta.phpMemberReference === true &&
    !(typeof meta.ownerIdentity === "string" && meta.ownerIdentity.length > 0)
  const unknownJs = meta.javascriptUnresolvedReceiver === true
  if (!unknownPhp && meta.typescriptUnresolvedReceiver !== true && !unknownJs) continue
  jsSet.add(row.id)
}

// ── the REPLACEMENT predicate, evaluated by sqlite itself ───────────────────────
const sqlSet = new Set(
  (
    db
      .prepare(
        `SELECT id FROM brain_relationship
          WHERE project_id = ? AND relationship_type IN ('calls','uses')
            AND (
              (json_extract(metadata, '$.phpSpecific') = 1
                 AND json_extract(metadata, '$.phpMemberReference') = 1
                 AND NOT (json_type(metadata, '$.ownerIdentity') = 'text'
                          AND length(json_extract(metadata, '$.ownerIdentity')) > 0))
              OR json_extract(metadata, '$.typescriptUnresolvedReceiver') = 1
              OR json_extract(metadata, '$.javascriptUnresolvedReceiver') = 1
            )`,
      )
      .all(projectId) as Array<{ id: string }>
  ).map((r) => r.id),
)

const onlyJs = [...jsSet].filter((id) => !sqlSet.has(id))
const onlySql = [...sqlSet].filter((id) => !jsSet.has(id))

console.log(`store                 : ${dbPath}`)
console.log(`rows the LIKE select  : ${rows.length.toLocaleString()}`)
console.log(`  unparseable metadata: ${jsUnparseable.toLocaleString()} (the JS loop SKIPS these)`)
console.log(`JS predicate selects  : ${jsSet.size.toLocaleString()}`)
console.log(`SQL predicate selects : ${sqlSet.size.toLocaleString()}`)
console.log(`only in JS            : ${onlyJs.length}`)
console.log(`only in SQL           : ${onlySql.length}`)
for (const id of onlyJs.slice(0, 5)) console.log(`  JS-ONLY ${id}`)
for (const id of onlySql.slice(0, 5)) console.log(`  SQL-ONLY ${id}`)

if (onlyJs.length === 0 && onlySql.length === 0) {
  console.log(`\nEQUIVALENT — both predicates select exactly ${jsSet.size.toLocaleString()} rows`)
  process.exit(0)
}
console.log(`\nNOT EQUIVALENT — the set-based withdrawal would change ${onlyJs.length + onlySql.length} row decisions`)
process.exit(1)
