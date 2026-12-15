import Database from "better-sqlite3"
import { existsSync, readdirSync, readFileSync } from "fs"

/**
 * CLASSIFY THE 5,119 `refused-go-import-names-a-package-with-no-entity` ROWS.
 *
 * The lead's hypothesis: these name an EXTERNAL module path the store has no symbol for — the same
 * shape as the 5,962 external-qualifier win, and therefore declarable `declared-external`.
 *
 * THE HYPOTHESIS IS FALSE IF the target is inside the project's OWN module path. `nomad/structs` is
 * nomad's own package: it is not an external dependency, and marking it external would inflate
 * coverage without resolving anything — the exact error this campaign rejected when the same 5,119
 * rows were first classified.
 *
 * This script answers, over ALL 5,119 (not a sample):
 *   1. how many name a package INSIDE the project module  (in-module -> NOT a disposition)
 *   2. how many name a module path OUTSIDE the project    (the lead's class, if any)
 *   3. of the external ones, how many have exactly ONE import path (the ambiguity rule)
 *   4. for the in-module ones: does the package directory actually EXIST in the corpus?
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/rb.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id
const ROOT = "<corpus-root>/mcp/backbencher-brain/.corpus/nomad/"

const rows = db
  .prepare(
    `SELECT r.target_external AS pkg, COUNT(*) AS n
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-go-import-names-a-package-with-no-entity'
      GROUP BY 1 ORDER BY 2 DESC`,
  )
  .all(pid) as any[]

const total = rows.reduce((a, r) => a + Number(r.n), 0)

// The project's own module path, from a Go file's import edges or the module line in go.mod.
let modulePath = "github.com/hashicorp/nomad"
try {
  const gomod = readFileSync(ROOT + "go.mod", "utf8")
  const m = /^module\s+(\S+)/m.exec(gomod)
  if (m) modulePath = m[1]!
} catch { /* keep default */ }
console.log(`project module path: ${modulePath}`)
console.log(`rows: ${total} distinct packages: ${rows.length}`)
console.log("")

let inModule = 0
let external = 0
const externalPkgs: Array<{ pkg: string; n: number }> = []
const inModulePkgs: Array<{ pkg: string; n: number; exists: boolean; goFiles: number }> = []

for (const r of rows) {
  const pkg = String(r.pkg ?? "")
  const n = Number(r.n)
  if (pkg === modulePath || pkg.startsWith(modulePath + "/")) {
    inModule += n
    const rel = pkg.slice(modulePath.length).replace(/^\//, "")
    const dir = ROOT + rel
    let goFiles = 0
    try {
      goFiles = readdirSync(dir).filter((f) => f.endsWith(".go")).length
    } catch { /* missing */ }
    inModulePkgs.push({ pkg: rel || "(module root)", n, exists: existsSync(dir), goFiles })
  } else {
    external += n
    externalPkgs.push({ pkg, n })
  }
}

console.log(`1. IN-MODULE (the project's OWN packages): ${inModule}`)
console.log(`   OUTSIDE the module path (the lead's class):  ${external}`)
console.log("")

if (externalPkgs.length > 0) {
  console.log("   EXTERNAL packages named (each is a candidate disposition):")
  for (const e of externalPkgs.slice(0, 20)) console.log(`     ${String(e.n).padStart(4)}  ${e.pkg}`)
  console.log("")
}

console.log(`2. The in-module packages, and whether the directory exists in the corpus:`)
let existsCount = 0
let missingCount = 0
for (const p of inModulePkgs.slice(0, 25)) {
  const tag = p.exists ? `EXISTS (${p.goFiles} go files)` : "MISSING FROM CORPUS"
  if (p.exists) existsCount += p.n
  else missingCount += p.n
  console.log(`     ${String(p.n).padStart(4)}  ${p.pkg.padEnd(30)} ${tag}`)
}
// accumulate the rest
for (const p of inModulePkgs.slice(25)) {
  if (p.exists) existsCount += p.n
  else missingCount += p.n
}
console.log("")
console.log(`   in-module rows whose package directory EXISTS : ${existsCount}`)
console.log(`   in-module rows whose package directory MISSING: ${missingCount}`)
console.log("")
console.log(
  external === 0
    ? "VERDICT: the lead's hypothesis does NOT hold. Every one of these names the project's own\n" +
        "module path, so `declared-external` would mark project-internal dependencies as external —\n" +
        "the error this campaign rejected the first time these 5,119 rows were classified."
    : `VERDICT: ${external} rows (${((external / total) * 100).toFixed(1)}%) name a path outside the module`,
)
db.close()
