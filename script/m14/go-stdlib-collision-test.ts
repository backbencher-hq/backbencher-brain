import Database from "better-sqlite3"
import { GO_STDLIB_TOP_LEVEL } from "../../src/ast/real-go-analyzer"

/**
 * GO — IS THE JAVA "NAMESPACE SUFFIX IS NOT OWNERSHIP" DEFECT PRESENT HERE?
 *
 * The java finding: a guard refused a target as external when ANY declared package was a PREFIX of
 * it. Guava declares `com.google.common` (5 files directly in that dir), so every target under it was
 * refused — including `com.google.common.truth.*` and `.jimfs.*`, SEPARATE artifacts sharing a group
 * namespace. The rule that replaced it: a target is project code iff its OWN package is declared, or
 * some prefix is a project TYPE. A namespace suffix is not ownership.
 *
 * THE GO ANALOGUE IS DIFFERENT IN SHAPE AND THE SAME IN KIND.
 *
 * `isStdlibType("sync.Mutex")` asks: is the FIRST SEGMENT in `GO_STDLIB_TOP_LEVEL`? That is a
 * top-level set of Go standard-library package names. The question this script tests:
 *
 *     for every declared-external claim, is the type's first segment a stdlib top-level
 *     AND is that same name ALSO declared as a package in THIS project?
 *
 * If yes, the claim is decided by a NAME COLLISION rather than by ownership — a project package that
 * merely shares a spelling with a stdlib top-level. That is precisely "a namespace suffix is not
 * ownership" transposed: here it is "a shared first segment is not stdlib ownership".
 *
 * MEASURED ANSWER IS IN THE OUTPUT. This script changes nothing.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/fresh.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

// ── the project's own package names: last segment of every Go file's directory ────────────────
const projectPackages = new Map<string, number>() // name -> count of dirs bearing it
for (const r of db
  .prepare(`SELECT rtrim(rtrim(relative_path, replace(relative_path,'/','')),'/') d FROM brain_file WHERE language='go'`)
  .all() as any[]) {
  const d = String(r.d ?? "")
  const i = d.lastIndexOf("/")
  const last = i < 0 ? d : d.slice(i + 1)
  if (last) projectPackages.set(last, (projectPackages.get(last) ?? 0) + 1)
}

// ── every declared-external claim this pass made ──────────────────────────────────────────────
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

function firstSeg(declared: string): string | null {
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]")) t = t.slice(2).trim()
  const d = t.indexOf(".")
  return d < 0 ? null : t.slice(0, d)
}

let stdlibSeg = 0
let collision = 0
const collisions: Array<{ t: string; seg: string; dirs: number; expr: string }> = []

for (const c of claims) {
  const seg = firstSeg(String(c.t ?? ""))
  if (!seg) continue
  if (!GO_STDLIB_TOP_LEVEL.has(seg)) continue
  stdlibSeg++
  const dirs = projectPackages.get(seg)
  if (dirs !== undefined && dirs > 0) {
    collision++
    if (collisions.length < 30) collisions.push({ t: String(c.t), seg, dirs, expr: String(c.expr ?? "") })
  }
}

console.log("GO — STDlib TOP-LEVEL NAME COLLISION TEST")
console.log("")
console.log(`  GO_STDLIB_TOP_LEVEL entries: ${GO_STDLIB_TOP_LEVEL.size}`)
console.log(`  declared-external claims carrying a stdlib first segment: ${stdlibSeg} of ${claims.length}`)
console.log(`  of those, the FIRST SEGMENT is ALSO a package directory in this project: ${collision}`)
console.log("")
if (collisions.length) {
  console.log("  COLLIDING stdlib top-level names that this project also declares as packages:")
  const bySeg = new Map<string, number>()
  for (const c of collisions) bySeg.set(c.seg, (bySeg.get(c.seg) ?? 0) + 1)
  for (const [s, n] of [...bySeg.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${s.padEnd(14)} ${String(n).padStart(5)} claims   project dirs bearing that name: ${projectPackages.get(s)}`)
  }
  console.log("")
  console.log("  samples (the type, the colliding first segment, and the expression that produced it):")
  for (const c of collisions.slice(0, 12)) {
    console.log(`    ${c.expr.padEnd(30)} -> type ${c.t.padEnd(24)} seg '${c.seg}'`)
  }
}

// ── the control: every stdlib top-level that this project ALSO names as a package ─────────────
console.log("")
console.log("  CONTROL — every stdlib top-level name this project also uses as a directory name:")
let anyControl = false
for (const name of [...GO_STDLIB_TOP_LEVEL].sort()) {
  const n = projectPackages.get(name)
  if (n) {
    console.log(`    ${name.padEnd(14)} project dirs: ${n}`)
    anyControl = true
  }
}
if (!anyControl) console.log("    (none)")

db.close()
