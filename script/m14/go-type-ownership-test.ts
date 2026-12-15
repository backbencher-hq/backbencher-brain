import Database from "better-sqlite3"
import { GO_STDLIB_TOP_LEVEL } from "../../src/ast/real-go-analyzer"

/**
 * GO — APPLY THE JAVA RULE TO THE STDlib-PROMOTED CLAIMS: "A NAMESPACE SUFFIX IS NOT OWNERSHIP".
 *
 * ## The defect
 *
 * `isStdlibType("sync.Mutex")` asks whether the FIRST SEGMENT is in `GO_STDLIB_TOP_LEVEL`. That is a
 * set of Go standard-library PACKAGE NAMES, and Go projects can — and nomad does — declare their own
 * packages by those same names. Measured on this corpus: `structs` (117 project directories),
 * `testing` (2), `errors` (2), `crypto` (1). So a project type spelled `structs.AllocMetric` is read
 * as a standard-library type purely because the project happens to have a directory named `structs`
 * that shares a spelling with a stdlib top-level.
 *
 * At source: `nomad/structs/alloc.go:966` declares `type AllocMetric struct`, and the Go standard
 * library's `structs` package contains only `HostLayout`. The claim `metrics.NewInmemSink ->
 * *structs.AllocMetric` is therefore FALSE: it marks a PROJECT symbol call as an external dependency.
 *
 * ## The Java rule, transposed
 *
 * Java: project code iff the target's OWN package is declared, or some PREFIX is a project TYPE.
 * Go here: the stdlib verdict is trustworthy only if the TYPE NAME the qualifier refers to is NOT
 * declared in this project. `testing.TB` — nomad declares no `TB` → genuinely stdlib (claim stands).
 * `structs.AllocMetric` — nomad declares `AllocMetric` → project code (claim is wrong).
 *
 * The test is about the TYPE, not the namespace: a package named `structs` in the project does not by
 * itself make `structs.X` project code, and a stdlib top-level name does not by itself make it stdlib.
 * Ownership is decided by whether the project declares the TYPE.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/coll.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// Every type this project declares, by name.
const projectTypes = new Set<string>()
for (const r of db
  .prepare(
    `SELECT DISTINCT s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'') = 'go'
        AND s.symbol_type IN ('struct','interface','type','enum')`,
  )
  .all(pid) as any[]) {
  const n = String(r.n ?? "")
  if (n) projectTypes.add(n)
}

const claims = db
  .prepare(
    `SELECT r.id AS id, r.target_external AS leaf,
            json_extract(r.metadata,'$.externalSpecifier') AS t,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) AS expr
       FROM brain_relationship r
      WHERE r.project_id = ?
        AND json_extract(r.metadata,'$.externalProvenance') = 'go-stdlib-promoted-method'`,
  )
  .all(pid) as any[]

function typeName(declared: string): string | null {
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]")) t = t.slice(2).trim()
  const d = t.lastIndexOf(".")
  if (d < 0) return null
  return t.slice(d + 1)
}
function firstSeg(declared: string): string | null {
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]")) t = t.slice(2).trim()
  const d = t.indexOf(".")
  return d < 0 ? null : t.slice(0, d)
}

let sound = 0, falseClaim = 0
const bad: Array<{ t: string; tn: string; expr: string }> = []

for (const c of claims) {
  const t = String(c.t ?? "")
  const seg = firstSeg(t)
  const tn = typeName(t)
  // Only a claim whose first segment collides with a stdlib top-level can be wrong this way.
  if (!seg || !GO_STDLIB_TOP_LEVEL.has(seg) || !tn) { sound++; continue }
  if (projectTypes.has(tn)) {
    falseClaim++
    if (bad.length < 30) bad.push({ t, tn, expr: String(c.expr ?? "") })
  } else sound++
}

console.log("GO — TYPE-OWNERSHIP TEST ON THE STDLIB-PROMOTED CLAIMS (the java rule, transposed)")
console.log("")
console.log(`  project Go types indexed: ${projectTypes.size}`)
console.log(`  claims: ${claims.length}`)
console.log(`    SOUND  — the type name is NOT declared in this project: ${sound}`)
console.log(`    WRONG  — the type name IS declared in this project (a project symbol marked external): ${falseClaim}`)
if (bad.length) {
  const byType = new Map<string, number>()
  for (const b of bad) byType.set(b.t, (byType.get(b.t) ?? 0) + 1)
  console.log("")
  console.log("  the false claims, by declared type:")
  for (const [t, n] of [...byType.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${t.padEnd(26)} ${n}`)
  console.log("")
  console.log("  samples:")
  for (const b of bad.slice(0, 10)) console.log(`    ${b.expr.padEnd(30)} -> ${b.t.padEnd(24)} ('${b.tn}' is a project type)`)
}

// ── controls ─────────────────────────────────────────────────────────────────────────────────
console.log("")
console.log("  CONTROL 1 — a genuinely stdlib type must stay sound:")
for (const probe of ["testing.TB", "sync.Mutex", "time.Time", "net.Conn"]) {
  const tn = typeName(probe)!
  console.log(`    ${probe.padEnd(16)} type '${tn}' declared in project? ${projectTypes.has(tn)}`)
}
console.log("  CONTROL 2 — the project types that cause the collision:")
for (const probe of ["AllocMetric", "Evaluation", "CSIVolume", "TB"]) {
  console.log(`    ${probe.padEnd(16)} declared in project? ${projectTypes.has(probe)}`)
}
db.close()
