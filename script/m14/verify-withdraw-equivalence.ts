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
 *      AND NOT (COALESCE(json_type(..ownerIdentity),'')='text'
 *               AND COALESCE(length(json_extract(..ownerIdentity)),0)>0))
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
 * ## THE ABSENT-KEY TRAP, AND WHY THIS FILE'S OWN PREDICATE HAD IT TOO (2026-12-17)
 *
 * The first replacement wrote `json_type(metadata, '$.ownerIdentity') = 'text'` with NO COALESCE.
 * `json_type` returns NULL when the key is ABSENT, so `NOT (NULL = 'text' AND ...)` is NULL, and a
 * WHERE predicate that is NULL does not match. The absent-key row is the DOMINANT shape, so the
 * first set-based withdrawal kept every row the JS loop withdrew — measured on the
 * `verify-php-trait-receivers` fixture (6 trait calls stayed bound where the loop nulled them).
 *
 * This file was supposed to catch that and did not, because it carried the SAME un-COALESCEd
 * predicate with the same NULL bug: two copies of one mistake agree. So the predicate is now a
 * single named constant below, and `--self-test` runs it against a data-free in-memory store that
 * includes the absent-key row BY CONSTRUCTION, on every invocation — not only where a real store
 * happens to have one.
 *
 * Usage: npx tsx script/m14/verify-withdraw-equivalence.ts <brain.db>
 *        npx tsx script/m14/verify-withdraw-equivalence.ts --self-test
 */
import Database from "better-sqlite3"

/**
 * THE SQL PREDICATE, AS THE PRODUCTION STATEMENT USES IT.
 *
 * Kept in one place so the prover and its self-test cannot drift: the earlier copy duplicated the
 * production text by hand, and when that text had the NULL bug the copy did too.
 */
const SQL_PREDICATE = `(
    (json_extract(metadata, '$.phpSpecific') = 1
       AND json_extract(metadata, '$.phpMemberReference') = 1
       AND NOT (COALESCE(json_type(metadata, '$.ownerIdentity'), '') = 'text'
                AND COALESCE(length(json_extract(metadata, '$.ownerIdentity')), 0) > 0))
    OR json_extract(metadata, '$.typescriptUnresolvedReceiver') = 1
    OR json_extract(metadata, '$.javascriptUnresolvedReceiver') = 1
  )`

/** The ORIGINAL JS predicate, as the loop applied it. */
function jsWouldWithdraw(meta: Record<string, unknown>): boolean {
  const unknownPhp =
    meta.phpSpecific === true &&
    meta.phpMemberReference === true &&
    !(typeof meta.ownerIdentity === "string" && meta.ownerIdentity.length > 0)
  const unknownJs = meta.javascriptUnresolvedReceiver === true
  if (!unknownPhp && meta.typescriptUnresolvedReceiver !== true && !unknownJs) return false
  return true
}

/**
 * DATA-FREE SELF-TEST — every tricky shape by construction, independent of any store.
 * Includes the ABSENT-KEY case that the un-COALESCEd predicate silently dropped.
 */
function selfTest(): number {
  const db = new Database(":memory:")
  db.exec(`CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, relationship_type TEXT, metadata TEXT)`)
  const ins = db.prepare(`INSERT INTO brain_relationship VALUES (?, 'P', ?, ?)`)
  const rows: Array<{ id: string; rel: string; meta: string; js: boolean; note: string }> = [
    { id: "absent-key", rel: "calls", meta: JSON.stringify({ phpSpecific: true, phpMemberReference: true }), js: true, note: "the dominant shape: NO ownerIdentity key (json_type -> NULL)" },
    { id: "empty", rel: "calls", meta: JSON.stringify({ phpSpecific: true, phpMemberReference: true, ownerIdentity: "" }), js: true, note: "empty-string ownerIdentity is absent" },
    { id: "json-null", rel: "calls", meta: JSON.stringify({ phpSpecific: true, phpMemberReference: true, ownerIdentity: null }), js: true, note: "JSON null is absent" },
    { id: "number", rel: "calls", meta: JSON.stringify({ phpSpecific: true, phpMemberReference: true, ownerIdentity: 7 }), js: true, note: "non-string is absent" },
    { id: "present", rel: "calls", meta: JSON.stringify({ phpSpecific: true, phpMemberReference: true, ownerIdentity: "a\\b" }), js: false, note: "a non-empty string ownerIdentity is present" },
    { id: "php-not-specific", rel: "calls", meta: JSON.stringify({ phpSpecific: false, phpMemberReference: true }), js: false, note: "not php-specific" },
    { id: "ts", rel: "calls", meta: JSON.stringify({ typescriptUnresolvedReceiver: true }), js: true, note: "typescript unresolved receiver" },
    { id: "js", rel: "uses", meta: JSON.stringify({ javascriptUnresolvedReceiver: true }), js: true, note: "javascript unresolved receiver" },
    { id: "string-true", rel: "calls", meta: JSON.stringify({ phpSpecific: "true", phpMemberReference: true }), js: false, note: "the STRING 'true' is not a JSON boolean" },
    { id: "none", rel: "calls", meta: JSON.stringify({ phpSpecific: true }), js: false, note: "phpSpecific only" },
  ]
  for (const r of rows) ins.run(r.id, r.rel, r.meta)
  const sqlIds = new Set(
    (db.prepare(`SELECT id FROM brain_relationship WHERE project_id = 'P' AND relationship_type IN ('calls','uses','instantiates','references') AND ${SQL_PREDICATE}`).all() as Array<{ id: string }>).map((r) => r.id),
  )
  let bad = 0
  for (const r of rows) {
    const sql = sqlIds.has(r.id)
    if (sql !== r.js) {
      bad++
      console.log(`  FAIL  ${r.id}: JS=${r.js} SQL=${sql} — ${r.note}`)
    } else {
      console.log(`  ok    ${r.id}: JS=${r.js} SQL=${sql} — ${r.note}`)
    }
  }
  db.close()
  console.log(bad === 0 ? `\nSELF-TEST PASS (${rows.length}/${rows.length})` : `\nSELF-TEST FAIL (${bad})`)
  return bad === 0 ? 0 : 1
}

if (process.argv.includes("--self-test")) process.exit(selfTest())

const dbPath = process.argv[2]
if (!dbPath) {
  console.error("usage: verify-withdraw-equivalence.ts <brain.db> | --self-test")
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
      WHERE project_id = ? AND relationship_type IN ('calls','uses','instantiates','references')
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
// NOTE: this loop is the historical reference and is kept verbatim so the comparison proves the
// SQL agrees with the ORIGINAL loop, not with a rewrite of it.

// ── the REPLACEMENT predicate, evaluated by sqlite itself ───────────────────────
// `SQL_PREDICATE` is the shared constant the `--self-test` also exercises, so the prover
// cannot drift from the tested predicate.
const sqlSet = new Set(
  (
    db
      .prepare(
        `SELECT id FROM brain_relationship
          WHERE project_id = ? AND relationship_type IN ('calls','uses','instantiates','references')
            AND ${SQL_PREDICATE}`,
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
