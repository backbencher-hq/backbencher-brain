import Database from "better-sqlite3"

/**
 * THE CLASS I ALMOST MISSED: 2,015 rows whose receiver IS a declared field with a KNOWN TYPE.
 *
 * The composition pass found 2,015 unbound selector rows whose receiver segment is a declared project
 * field — so `brain_symbol.return_type` already names its type. The stdlib arm (`go-stdlib-promoted-
 * method`) already consumes exactly this evidence, so why are these still unbound?
 *
 * Because their field type is NOT a Go standard-library type. `a.nodePools` is
 * `*iradix.Tree[capabilitySet]` — `iradix` is `github.com/hashicorp/go-immutable-radix/v2`, an
 * EXTERNAL module that is not the standard library. The stdlib arm correctly declines it (it is not
 * stdlib), and no other pass looks, so the row sits unbound.
 *
 * THAT IS A PROVABLE CLASS, and it is the same proof shape as the external-qualifier win:
 *
 *     field declared type `*iradix.Tree[...]`
 *       -> first segment `iradix`
 *       -> is `iradix` an import of this FILE?            (brain_import)
 *       -> is that import EXTERNAL?                       (is_external = 1)
 *       -> then the method lives outside the project      (declared-external)
 *
 * This script measures it, and applies the same ambiguity guard used everywhere else: exactly ONE
 * candidate type for the field name, and exactly ONE external import path for the qualifier.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/final.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id
const GO_STDLIB = new Set([
  "archive","bufio","bytes","cmp","compress","container","context","crypto","database","debug","embed",
  "encoding","errors","expvar","flag","fmt","go","hash","html","image","index","io","iter","log","maps",
  "math","mime","net","os","path","plugin","reflect","regexp","runtime","slices","sort","strconv",
  "strings","structs","sync","syscall","testing","text","time","unicode","unique","unsafe","weak",
])

// Field name -> EVERY declared type, plus the file that declares it (for ambiguity detection).
const fieldTypes = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT s.name n, s.return_type t FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE s.project_id=? AND COALESCE(f.language,'')='go' AND s.symbol_type='property'
        AND s.return_type IS NOT NULL AND length(trim(s.return_type))>0`,
  )
  .all(pid) as any[]) {
  const n = String(r.n), t = String(r.t).trim()
  if (!fieldTypes.has(n)) fieldTypes.set(n, new Set())
  fieldTypes.get(n)!.add(t)
}

// per-file qualifier -> {external paths, internal paths}
const imp = new Map<string, Map<string, { ext: string[]; int: string[] }>>()
for (const r of db
  .prepare(
    `SELECT i.file_id fid, COALESCE(NULLIF(i.imported_as,''),NULLIF(i.imported_name,'')) q,
            i.import_path p, i.is_external e
       FROM brain_import i JOIN brain_file f ON f.id=i.file_id
      WHERE f.project_id=? AND COALESCE(f.language,'')='go'`,
  )
  .all(pid) as any[]) {
  const q = String(r.q ?? ""), p = String(r.p ?? "")
  if (!q || !p) continue
  const fid = String(r.fid)
  if (!imp.has(fid)) imp.set(fid, new Map())
  const m = imp.get(fid)!
  let e = m.get(q)
  if (!e) { e = { ext: [], int: [] }; m.set(q, e) }
  if (Number(r.e ?? 0) === 1) e.ext.push(p); else e.int.push(p)
}

const rows = db
  .prepare(
    `SELECT r.id id, r.target_external leaf,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) expr,
            s.file_id fid
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE r.project_id = ? AND COALESCE(f.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
        AND COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) IS NOT NULL`,
  )
  .all(pid) as any[]

let declaredField = 0
let provableExternal = 0
let stdlibAlready = 0
let ambiguousType = 0
let noImportProof = 0
let internalType = 0
let stdlibSub = 0
let thirdParty = 0
const byPkg = new Map<string, number>()
const samples: string[] = []

for (const r of rows) {
  const expr = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suf = "." + leaf
  if (!expr.endsWith(suf)) continue
  const recv = expr.slice(0, expr.length - suf.length)
  if (!recv || recv.includes("(")) continue
  const i = recv.lastIndexOf(".")
  const seg = i < 0 ? recv : recv.slice(i + 1)
  if (!seg) continue
  const set = fieldTypes.get(seg)
  if (!set || set.size === 0) continue
  declaredField++
  if (set.size > 1) { ambiguousType++; continue }
  const t = [...set][0]!
  let x = t.trim()
  while (x.startsWith("*")) x = x.slice(1).trim()
  if (x.startsWith("[]")) x = x.slice(2).trim()
  if (x.startsWith("map[") || x.startsWith("func(") || x.startsWith("chan ")) { noImportProof++; continue }
  const d = x.indexOf(".")
  if (d < 0) { internalType++; continue } // unqualified => declared in the field's own package
  const pkg = x.slice(0, d)
  if (pkg.includes("/")) { noImportProof++; continue }
  if (GO_STDLIB.has(pkg)) { stdlibAlready++; continue }
  const entry = imp.get(String(r.fid))?.get(pkg)
  if (!entry) { noImportProof++; continue }
  if (entry.int.length > 0) { internalType++; continue }
  if (entry.ext.length !== 1) { noImportProof++; continue }
  // `is_external = 1` in brain_import means "outside this project", which INCLUDES standard-library
  // sub-packages (`os/exec`, `net/rpc`, `crypto/x509`). Both are genuinely external to nomad, so both
  // are provable — but they are DIFFERENT claims and are counted separately rather than conflated.
  const firstSeg = entry.ext[0]!.split("/")[0]!
  const isStdlibPath = !firstSeg.includes(".")
  if (isStdlibPath) stdlibSub++; else thirdParty++
  provableExternal++
  const label = `${pkg} -> ${entry.ext[0]}${isStdlibPath ? " [stdlib]" : " [third-party]"}`
  byPkg.set(label, (byPkg.get(label) ?? 0) + 1)
  if (samples.length < 8) samples.push(`${expr.padEnd(30)} field '${seg}' : ${t}  [${pkg} is external]`)
}

console.log(`GO — rows whose receiver IS a declared field (whole population ${rows.length})`)
console.log(`  declared field with a type in the store:            ${declaredField}`)
console.log(`    of those, field name has >1 type (ambiguous):     ${ambiguousType}`)
console.log(`    field type is a Go STDLIB package (other arm):    ${stdlibAlready}`)
console.log(`    field type is an unqualified/project type:        ${internalType} + ${noImportProof} no-proof`)
console.log("")
console.log(`  PROVABLE EXTERNAL (field type belongs to a package this file imports from outside the project): ${provableExternal}`)
console.log(`    of those, STANDARD-LIBRARY sub-package (os/exec, net/rpc, crypto/x509...): ${stdlibSub}`)
console.log(`    of those, THIRD-PARTY module (google.golang.org/grpc, hashicorp/raft...):  ${thirdParty}`)
if (byPkg.size) {
  console.log("")
  console.log("  by package (qualifier -> external import path):")
  for (const [k, n] of [...byPkg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) {
    console.log(`    ${String(n).padStart(4)}  ${k}`)
  }
  console.log("")
  console.log("  samples:")
  for (const s of samples) console.log(`    ${s}`)
}
db.close()
