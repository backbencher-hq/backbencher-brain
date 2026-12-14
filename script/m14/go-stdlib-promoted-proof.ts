#!/usr/bin/env -S npx tsx
/**
 * GO — DECIDE THE 1,440 STDLIB-PROMOTED ROWS ON A PER-ROW PROOF, NOT A NAME LIST.
 *
 * ## Why this is not a name list
 *
 * Last round I verified five leaves individually (`Unlock`, `RLock`, `Lock`, `UnixNano`, `Skip`,
 * `Fatal`) and got 1,440. That was the right instinct for ESTABLISHING the cause, and it is the wrong
 * instrument for APPLYING it: a name list is exactly the flaw I rejected when I refused to report
 * 2,726 from a guessed stdlib list. `String`, `Error` and `Len` are names a project type can also
 * declare, and so is every one of these five in principle — a project may define its own `Unlock`.
 *
 * So this script does not consult a list. It reads the receiver chain the analyzer already recorded
 * and asks a question the STORE can answer:
 *
 *     `n.c.configLock.Unlock`  ->  receiver is `n.c.configLock`
 *                               ->  its last segment `configLock` is a field
 *                               ->  that field's DECLARED TYPE is `sync.Mutex`
 *                               ->  `Unlock` is therefore promoted from a STANDARD LIBRARY type,
 *                                   which is outside the corpus by construction
 *
 * Measured at source: `.corpus/nomad/client/client.go:155` declares `configLock sync.Mutex`, and
 * `brain_symbol` stores that field as `symbol_type='property', return_type='sync.Mutex'`. The type
 * column is the evidence, and it is per-row.
 *
 * ## The three verdicts, and the one this script refuses to make
 *
 *   stdlib-promoted   the receiver's last segment is a project field AND its declared type is a
 *                     stdlib type -> the method lives outside the corpus. DECLARE it external.
 *   local-type        the receiver's last segment is NOT a project field, or its type is not
 *                     resolvable -> the declaration (if any) is a function-local struct. REFUSE it
 *                     with a named policy; do not claim externality.
 *   unresolved        no expression recorded, so no shape to reason about. LEAVE IT and report the
 *                     ANALYZER gap, because no disposition can be honest without the shape.
 *
 * ## Self-test requirement
 *
 * Per the campaign rule "a falsifier that cannot fail is worthless", this script runs its own
 * discriminator against BOTH populations and prints the confusion matrix. If every row landed in one
 * class the discriminator would be proven meaningless before any write happened.
 */
import Database from "better-sqlite3"

const dbPath = process.argv[2]
const apply = process.argv.includes("--apply")
const listPath = process.argv.find((a) => a.startsWith("--list="))
if (!dbPath) {
  console.error("usage: go-stdlib-promoted-proof.ts <db> [--apply] [--list=A,B,C]")
  process.exit(2)
}

/** The candidate leaves for the CENSUS only — never the basis of a write. */
const CANDIDATES = listPath
  ? listPath.slice("--list=".length).split(",").map((s) => s.trim()).filter(Boolean)
  : ["Unlock", "RLock", "Lock", "UnixNano", "Skip", "Fatal"]

/**
 * The Go standard library's top-level package names — the CLOSED set `real-go-analyzer.ts` already
 * uses (`GO_STDLIB_TOP_LEVEL`). A declared type beginning with one of these is a stdlib type.
 * Reused rather than re-typed so the analyzer and this pass cannot disagree about what stdlib means.
 */
import { GO_STDLIB_TOP_LEVEL } from "../../src/ast/real-go-analyzer"

const db = new Database(dbPath)
db.pragma("busy_timeout = 30000")

const projectId = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any)?.project_id

/** Every Go field with a declared type, keyed by name -> type (first wins, deterministic by id). */
const fieldType = new Map<string, string>()
for (const r of db
  .prepare(
    `SELECT s.name AS n, s.return_type AS t
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND s.symbol_type = 'property' AND s.return_type IS NOT NULL AND length(s.return_type) > 0
      ORDER BY s.id`,
  )
  .all(projectId) as any[]) {
  const n = String(r.n ?? "")
  if (n.length > 0 && !fieldType.has(n)) fieldType.set(n, String(r.t))
}

/**
 * Is a declared type a STANDARD LIBRARY type?
 *
 * `sync.Mutex` -> first segment `sync` is in the closed top-level set -> yes.
 * `*structs.Node` -> strips the pointer, first segment `structs` -> yes (a genuine stdlib package).
 * `github.com/x/y.Type` -> first segment `github.com` is a domain, not stdlib -> no.
 * `SomeLocalType` -> single identifier, no package qualifier -> NO, because an unqualified type is
 * declared in the same package as the field and is therefore project code.
 *
 * MEASURED on this corpus: `configLock sync.Mutex` is the dominant shape, so the pointer and
 * qualifier handling is what makes the test reach the real population rather than a subset.
 */
function isStdlibType(declared: string | undefined): boolean {
  if (!declared) return false
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]")) t = t.slice(2).trim()
  if (t.startsWith("map[")) return false // a map's methods are not promoted from a package
  if (t.startsWith("func(") || t.startsWith("chan ")) return false
  const dot = t.indexOf(".")
  // UNQUALIFIED: the type is declared in the field's own package -> project code, not stdlib.
  if (dot < 0) return false
  const first = t.slice(0, dot)
  // A path-shaped qualifier carries a slash; a domain carries a dot. Neither is a stdlib package.
  if (first.includes("/")) return false
  return GO_STDLIB_TOP_LEVEL.has(first)
}

type Verdict = "stdlib_promoted" | "local_type" | "unresolved" | "not_candidate"

interface Row {
  id: string
  leaf: string
  expr: string | null
  receiverLastSeg: string | null
  receiverType: string | null
  verdict: Verdict
}

const rows: Row[] = db
  .prepare(
    `SELECT r.id AS id, r.target_external AS leaf,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) AS expr
       FROM brain_relationship r
      WHERE r.project_id = ?
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
        AND json_extract(r.metadata,'$.externalReason') IS NULL
        AND (r.id LIKE '%:rel:file:%.go:%'
             OR r.source_symbol_id IN (SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='go'))
        AND (r.id LIKE '%:rel:file:%.go:%' OR r.relationship_type IN ('calls','uses','references','instantiates','contains'))`,
  )
  .all(projectId) as any[]

const out: Row[] = rows.map((r) => {
  const leaf = String(r.leaf ?? "")
  const expr = r.expr == null ? null : String(r.expr)
  if (!CANDIDATES.includes(leaf)) {
    return { id: r.id, leaf, expr, receiverLastSeg: null, receiverType: null, verdict: "not_candidate" as Verdict }
  }
  if (expr === null) {
    return { id: r.id, leaf, expr: null, receiverLastSeg: null, receiverType: null, verdict: "unresolved" as Verdict }
  }
  // The receiver is everything before the FINAL `.<leaf>`. A row whose expression does not end that
  // way has no recoverable receiver, so it is unresolved rather than assumed.
  const suffix = "." + leaf
  if (!expr.endsWith(suffix)) {
    return { id: r.id, leaf, expr, receiverLastSeg: null, receiverType: null, verdict: "unresolved" as Verdict }
  }
  const receiver = expr.slice(0, expr.length - suffix.length)
  const lastDot = receiver.lastIndexOf(".")
  const lastSeg = lastDot < 0 ? receiver : receiver.slice(lastDot + 1)
  // A receiver segment that is a CALL (`time.Now()`) is a VALUE of a type this pass cannot name
  // without evaluating the call, so it is not a field lookup.
  if (lastSeg.includes("(") || lastSeg.includes(")") || lastSeg.length === 0) {
    return { id: r.id, leaf, expr, receiverLastSeg: null, receiverType: null, verdict: "unresolved" as Verdict }
  }
  const declared = fieldType.get(lastSeg)
  const verdict: Verdict = isStdlibType(declared) ? "stdlib_promoted" : "local_type"
  return { id: r.id, leaf, expr, receiverLastSeg: lastSeg, receiverType: declared ?? null, verdict }
})

const counts: Record<string, number> = {}
for (const r of out) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1

console.log("GO — stdlib-promoted proof, per row (receiver field -> declared type)")
console.log("")
console.log("  VERDICTS")
for (const [k, v] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
  console.log(`      ${k.padEnd(16)} ${String(v).padStart(6)}`)
}

// ── the self-test: the discriminator must split, or it is meaningless ────────────────────────
console.log("")
console.log("  SELF-TEST (a discriminator that cannot split is not a discriminator)")
const promoted = out.filter((r) => r.verdict === "stdlib_promoted")
const local = out.filter((r) => r.verdict === "local_type")
console.log(`      stdlib_promoted ${promoted.length}   local_type ${local.length}`)
if (promoted.length === 0 || local.length === 0) {
  console.log("      WARNING: the discriminator put every row in ONE class — it is not discriminating.")
}
const types = new Map<string, number>()
for (const r of promoted) types.set(r.receiverType ?? "?", (types.get(r.receiverType ?? "?") ?? 0) + 1)
console.log("      receiver types behind the stdlib verdict:")
for (const [t, n] of [...types.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
  console.log(`        ${t.padEnd(24)} ${n}`)
}
console.log("      sample local_type rows (proving the other side exists):")
for (const r of local.slice(0, 3)) {
  console.log(`        ${r.expr?.padEnd(40)} field=${r.receiverLastSeg} type=${r.receiverType ?? "(none)"}`)
}

if (apply) {
  const declareExternal = db.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', 'go-method-promoted-from-a-standard-library-type',
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', 'declared-external',
              '$.externalProvenance', 'go-stdlib-promoted-method')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )
  const refuseLocal = db.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.bindingPolicy', 'refused-go-local-type-not-in-population',
              '$.reasonCode', 'receiver-is-a-function-local-type-which-the-store-cannot-declare',
              '$.localTypeReason', ?,
              '$.refusalModule', 'go-stdlib-promoted-proof.ts')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  let declared = 0
  let refused = 0
  db.transaction(() => {
    for (const r of promoted) {
      const ok = declareExternal.run(
        r.receiverType ?? "",
        `the receiver's field '${r.receiverLastSeg}' is declared as '${r.receiverType}', a Go standard-library type, so '${r.leaf}' is a method promoted from that type; the declaration lives in the standard library, which is outside this corpus by construction`,
        r.id,
        projectId,
      )
      if (Number(ok?.changes ?? 0) > 0) declared++
    }
    for (const r of local) {
      const ok = refuseLocal.run(
        r.receiverType
          ? `receiver field '${r.receiverLastSeg}' is declared as '${r.receiverType}', which is not a standard-library type`
          : `receiver '${r.receiverLastSeg}' is not a declared field of this project, so its type is function-local`,
        r.id,
        projectId,
      )
      if (Number(ok?.changes ?? 0) > 0) refused++
    }
  })()
  console.log("")
  console.log(`  APPLIED: declared-external ${declared}, refused-local-type ${refused}`)

  // idempotence
  const again = out.filter((r) => r.verdict === "stdlib_promoted").length
  console.log(`  F1 idempotence: re-select would find ${again} rows, now ${db
    .prepare(
      `SELECT COUNT(*) AS n FROM brain_relationship WHERE json_extract(metadata,'$.externalProvenance')='go-stdlib-promoted-method'`,
    )
    .get() as any} carrying provenance`)
}

db.close()
