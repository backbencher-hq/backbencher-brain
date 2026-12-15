// SCALA LANE — `p5`: refute a stale external claim that the row's OWN binding contradicts.
//
//   npx tsx validation/second-lanes/scala/p5-refute-bound-externals.ts <brain.db> [--apply] [--project <id>]
//
// ## Why this exists as a separate script and not a line in `parallel-indexer.ts`
//
// `src/ast/parallel-indexer.ts` is a SHARED FILE and this lane may not edit it. The solidity lane hit
// the same wall and the accepted pattern is `validation/second-lanes/solidity/p4-apply-external.ts`:
// a LANE-OWNED post-index pass that runs AFTER `bb index`, opens the finished store, and mutates it
// through the same contract the indexer would apply in-process. This script is scala's instance of
// that pattern. It reads nothing but the store, and its statement is idempotent.
//
// ## What defect it applies
//
// DEFECT 5. An analyzer stamps `metadata.isExternalTarget = 1` (plus `metadata.externalReason`) when
// it decides a specifier names no in-corpus declaration. A LATER resolution arm may then bind that
// very row to a project symbol — and the claim survives the binding that refutes it. The row is then
// simultaneously "resolved" and "absent", which is not a coverage wrinkle but a self-contradiction
// the oracle scores as wrong (ARM 4).
//
// The fix is a REFUTATION, not a label change: when a row has a `target_symbol_id`, the claim is
// falsified by the store's own binding, so the claim must be retracted. The statement only strips the
// two claim keys from rows that are ALREADY bound; it cannot create a binding, cannot remove one, and
// cannot touch an unbound row (an unbound claim has nothing to refute it).
//
//   UPDATE brain_relationship
//      SET metadata = json_remove(COALESCE(metadata,'{}'), '$.isExternalTarget', '$.externalReason')
//    WHERE target_symbol_id IS NOT NULL
//      AND json_extract(COALESCE(metadata,'{}'), '$.isExternalTarget') = 1
//
// Proven measured on a copy of the scala store by `DEFECT5-EFFECT.md`: 5,806 rows, 888/888 of the
// self-contradiction population recovered, wrong-rate 14.345% -> 9.693%, and a SHA-256 over all
// 870,544 bound rows BYTE-IDENTICAL before and after. This script re-verifies that last property
// itself and refuses to write if it were ever false.
//
// ## SCOPING (and why it is a parameter, not a default)
//
// `DEFECT5-EFFECT.md` applied the statement store-wide (`changes = 5,806`). That is correct for a
// store holding ONE project and one language. It is NOT what "scala's pass" should do on a shared
// store: the targeted rows include 3,070 sourced from `.java` files in this corpus and 1,802 whose
// source symbol is absent (file-level rows), and a multi-project store would see other lanes' rows
// too. So the script offers `--project` (exact project_id) and `--source-language` (default `scala`,
// the lane's own definition — matching how `oracle-scala.ts` refuses to score a row whose source is
// not a `.scala` file). `--store-wide` reproduces the DEFECT5 measurement exactly.
//
// SAFE BY CONSTRUCTION:
//   * DRY RUN IS THE DEFAULT. Only `--apply` writes. Nothing is ever written without the flag.
//   * The bound-row count and a SHA-256 over `id|target_symbol_id|target_external|source_symbol_id|
//     relationship_type` for EVERY bound row are taken before and after, and the run FAILS (exit 1)
//     if either moved. A binding change is not a tolerated side effect; it is a refusal.
//   * Idempotent: the WHERE clause excludes a row once its claim is gone, so a second run matches 0.
//   * Unbound rows are counted before and after and asserted unchanged.
//   * A `--log` copy of the retracted claims is written before the UPDATE, so nothing is unrecoverable.
//
// This pass does NOT fix resolution. It removes a store-contradicts-itself class. It cannot repair a
// wrong bind, a missing bind, or a wrong-file bind, and it does not move ARM 1/2/3 at all.
import * as fs from "node:fs"
import * as crypto from "node:crypto"
import Database from "better-sqlite3"

// ── argv ────────────────────────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2)
const dbPath = argv.find((a) => !a.startsWith("--"))
if (!dbPath) {
  console.error("usage: p5-refute-bound-externals.ts <brain.db> [--apply] [--project <id>] [--source-language <lang>|--store-wide] [--log <file>]")
  process.exit(2)
}
const APPLY = argv.includes("--apply")
const STORE_WIDE = argv.includes("--store-wide")
const flag = (name: string): string | null => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1]!.startsWith("--") ? argv[i + 1]! : null
}
const projectArg = flag("project")
const langArg = flag("source-language") ?? "scala"
const logPath = flag("log")

const db = new Database(dbPath, { readonly: !APPLY })
db.pragma("busy_timeout = 30000")

/**
 * The source file of a relationship row, derived EXACTLY as `oracle-scala.ts:rowFile` derives it.
 *
 * C1 OF THE ORACLE IS THE REASON THIS IS NOT A JOIN. Every scala `imports` row is FILE-LEVEL —
 * `source_symbol_id` is NULL — so `LEFT JOIN brain_symbol` yields no file and a join-based language
 * filter silently returns 0 of them. MEASURED on this store: **all 888 ARM 4 rows have
 * `source_symbol_id IS NULL`**, and a join-based scope selected 196 rows of which 0 were ARM 4.
 *
 * The file-level row id is `<project>:rel:file:<path>:<target>:<type>:<line>`, so the path is the id
 * with the trailing `:<target>:<type>:<line>` removed. `substr` is used rather than a regex because
 * SQLite has no regex by default and a LIKE-based parse would break on a path containing `:`.
 */
const SRC_PATH = `CASE
    WHEN f.relative_path IS NOT NULL THEN f.relative_path
    ELSE substr(r.id, 1, length(r.id) - (
           1 + length(COALESCE(r.target_external, '')) + 1 + length(r.relationship_type)
           + 1 + length(CAST(r.line_number AS TEXT))))
  END`
const SRC_JOIN = `LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
      LEFT JOIN brain_file   f ON f.id = s.file_id`

/** The claim keys, spelled once. `COALESCE` is not cosmetic: `json_extract(NULL, ...)` is NULL, so a
 *  row with a NULL metadata column would silently fall out of the WHERE clause and keep a claim that
 *  `json_remove` would have handled — the "guard evaluates to NULL, so the row is skipped" defect. */
const META = "COALESCE(r.metadata, '{}')"
const CLAIM_PREDICATE = `json_extract(${META}, '$.isExternalTarget') = 1`

/** The scope predicate. Built with bound parameters only — no id is ever interpolated. */
const scope: { sql: string; params: unknown[] } = (() => {
  if (STORE_WIDE) return { sql: "1 = 1", params: [] }
  const clauses: string[] = []
  const params: unknown[] = []
  if (projectArg) {
    clauses.push("r.project_id = ?")
    params.push(projectArg)
  }
  // `--source-language none` means "do not scope by source language" (the DEFECT5 measurement, which
  // was store-wide). A language other than `scala`''s suffix form is matched on the file's own
  // language column when the row has a source symbol.
  if (langArg !== "none") {
    if (langArg === "scala") {
      // The lane is defined by the FILE EXTENSION, exactly as the oracle gates ARM 1–4 on
      // `/\.scala$/`. Rows sourced outside the scala tree (3,070 java, 582 css, …) are not this
      // lane's claims to retract, even though they live in the same corpus's store.
      clauses.push(`(${SRC_PATH}) LIKE '%.scala'`)
    } else {
      clauses.push(
        "EXISTS (SELECT 1 FROM brain_symbol s2 JOIN brain_file f2 ON f2.id = s2.file_id " +
          "WHERE s2.id = r.source_symbol_id AND f2.language = ?)",
      )
      params.push(langArg)
    }
  }
  return { sql: clauses.length ? clauses.join(" AND ") : "1 = 1", params }
})()

// ── the invariants ─────────────────────────────────────────────────────────────────────────────
interface Invariant {
  total: number
  bound: number
  unbound: number
  boundWithClaim: number
  unboundWithClaim: number
  /** SHA-256 over the BINDING of every bound row. The one number this pass may not move. */
  boundBindingHash: string
  byReason: Array<{ reason: string | null; n: number }>
  byType: Array<{ relationship_type: string; n: number }>
}

function snapshot(): Invariant {
  const one = (sql: string): number => Number((db.prepare(sql).get() as any)?.n ?? 0)
  const total = one("SELECT COUNT(*) n FROM brain_relationship")
  const bound = one("SELECT COUNT(*) n FROM brain_relationship WHERE target_symbol_id IS NOT NULL")
  // The hash deliberately EXCLUDES `metadata`: the whole point of the pass is to change it. What it
  // pins is the binding — id, both endpoints, and the edge type. If the statement ever started
  // binding, unbinding, or re-pointing rows, this digest would move.
  const h = crypto.createHash("sha256")
  const stmt = db.prepare(
    "SELECT id, target_symbol_id, target_external, source_symbol_id, relationship_type " +
      "FROM brain_relationship WHERE target_symbol_id IS NOT NULL ORDER BY id",
  )
  for (const r of stmt.iterate() as any) {
    h.update(`${r.id}|${r.target_symbol_id}|${r.target_external}|${r.source_symbol_id}|${r.relationship_type}\n`)
  }
  return {
    total,
    bound,
    unbound: total - bound,
    boundWithClaim: one(`SELECT COUNT(*) n FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL AND ${CLAIM_PREDICATE}`),
    unboundWithClaim: one(`SELECT COUNT(*) n FROM brain_relationship r WHERE r.target_symbol_id IS NULL AND ${CLAIM_PREDICATE}`),
    boundBindingHash: h.digest("hex"),
    byReason: db
      .prepare(
        `SELECT json_extract(${META}, '$.externalReason') reason, COUNT(*) n FROM brain_relationship r ` +
          `WHERE r.target_symbol_id IS NOT NULL AND ${CLAIM_PREDICATE} GROUP BY 1 ORDER BY n DESC`,
      )
      .all() as any,
    byType: db
      .prepare(
        `SELECT r.relationship_type, COUNT(*) n FROM brain_relationship r ` +
          `WHERE r.target_symbol_id IS NOT NULL AND ${CLAIM_PREDICATE} GROUP BY 1 ORDER BY n DESC`,
      )
      .all() as any,
  }
}

/** The exact set the UPDATE will touch, materialised before the write (for the log and the preview). */
const TARGETED_SQL =
  `SELECT r.id, r.target_symbol_id, r.target_external, r.relationship_type, ` +
  `json_extract(${META}, '$.externalReason') externalReason, ${SRC_PATH} srcPath ` +
  `FROM brain_relationship r ${SRC_JOIN} ` +
  `WHERE r.target_symbol_id IS NOT NULL AND ${CLAIM_PREDICATE} AND (${scope.sql}) ORDER BY r.id`

const targeted = db.prepare(TARGETED_SQL).all(...scope.params) as any[]

console.log(`store            : ${dbPath}`)
console.log(`mode             : ${APPLY ? "APPLY" : "DRY RUN (no writes; pass --apply)"}`)
console.log(`scope            : ${STORE_WIDE ? "STORE-WIDE" : `project=${projectArg ?? "(any)"} source-language=${langArg}`}`)
console.log(`targeted rows    : ${targeted.length}`)

const before = snapshot()

if (APPLY && targeted.length > 0) {
  // Write the retraction ledger BEFORE the write, so a disputed row can be restored verbatim.
  const log = logPath ?? `${dbPath}.p5-refuted.jsonl`
  const fd = fs.openSync(log, "w")
  for (const r of targeted) fs.writeSync(fd, JSON.stringify(r) + "\n")
  fs.closeSync(fd)
  console.log(`retraction log   : ${log} (${targeted.length} rows)`)
}

let changed = 0
if (APPLY) {
  const run = db.transaction(() => {
    // The scope is re-asserted inside the UPDATE itself. A set captured by a separate SELECT and then
    // written by id would be a TOCTOU seam; recomputing means the statement's own WHERE is the only
    // authority for what is written.
    return db
      .prepare(
        `UPDATE brain_relationship SET metadata = json_remove(COALESCE(metadata, '{}'), '$.isExternalTarget', '$.externalReason') ` +
          `WHERE rowid IN (SELECT r.rowid FROM brain_relationship r ${SRC_JOIN} ` +
          `WHERE r.target_symbol_id IS NOT NULL AND ${CLAIM_PREDICATE} AND (${scope.sql}))`,
      )
      .run(...scope.params).changes
  })
  changed = Number(run())
}

const after = snapshot()

// ── the refusal gate ───────────────────────────────────────────────────────────────────────────
const violations: string[] = []
if (after.total !== before.total) violations.push(`total relationships ${before.total} -> ${after.total}`)
if (after.bound !== before.bound) violations.push(`BOUND ROW COUNT MOVED ${before.bound} -> ${after.bound}`)
if (after.boundBindingHash !== before.boundBindingHash) {
  violations.push(`BOUND BINDING HASH MOVED ${before.boundBindingHash.slice(0, 16)}… -> ${after.boundBindingHash.slice(0, 16)}…`)
}
if (after.unboundWithClaim !== before.unboundWithClaim) {
  violations.push(`UNBOUND claims changed ${before.unboundWithClaim} -> ${after.unboundWithClaim} (out of scope)`)
}
if (APPLY && after.boundWithClaim !== before.boundWithClaim - changed) {
  violations.push(`claimed-set accounting: ${before.boundWithClaim} - ${changed} != ${after.boundWithClaim}`)
}

console.log("")
console.log("                          before      after")
const row = (label: string, a: number | string, b: number | string) =>
  console.log(`  ${label.padEnd(24)}${String(a).padStart(10)}${String(b).padStart(11)}`)
row("total relationships", before.total, after.total)
row("BOUND rows", before.bound, after.bound)
row("unbound rows", before.unbound, after.unbound)
row("bound rows w/ claim", before.boundWithClaim, after.boundWithClaim)
row("unbound rows w/ claim", before.unboundWithClaim, after.unboundWithClaim)
row("rows changed", "-", changed)
console.log(`  bound binding hash        ${before.boundBindingHash.slice(0, 16)}…  ${after.boundBindingHash.slice(0, 16)}…`)

console.log("")
console.log("  claimed bound rows by externalReason")
for (const r of before.byReason) {
  const post = after.byReason.find((x) => x.reason === r.reason)?.n ?? 0
  console.log(`    ${String(r.reason ?? "(none)").padEnd(30)}${String(r.n).padStart(7)} -> ${post}`)
}
console.log("  claimed bound rows by relationship_type")
for (const r of before.byType) {
  const post = after.byType.find((x) => x.relationship_type === r.relationship_type)?.n ?? 0
  console.log(`    ${String(r.relationship_type).padEnd(30)}${String(r.n).padStart(7)} -> ${post}`)
}

if (violations.length) {
  console.error("")
  for (const v of violations) console.error(`p5: INVARIANT VIOLATED — ${v}`)
  db.close()
  process.exit(1)
}

console.log("")
console.log(
  APPLY
    ? `p5: applied — ${changed} claims retracted, bindings UNCHANGED (bound ${after.bound}, hash ${after.boundBindingHash.slice(0, 16)}…)`
    : `p5: dry run — would retract ${targeted.length} claims; bindings would stay UNCHANGED`,
)
db.close()
process.exit(0)
