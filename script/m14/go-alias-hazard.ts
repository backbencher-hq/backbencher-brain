import Database from "better-sqlite3"
import { GO_STDLIB_TOP_LEVEL } from "../../src/ast/real-go-analyzer"

/**
 * THE ALIAS HAZARD — and whether it has already poisoned the claims this lane landed.
 *
 * Go lets a file rename an import: `log "github.com/hashicorp/go-hclog"`. So the qualifier in
 * `logger.Named` / `log.Logger` is NOT necessarily the standard-library package of that name. This
 * project aliases `log` -> hclog in 110 files while genuinely importing stdlib `log` in 6.
 *
 * A pass that decides "the type's first segment is a stdlib top-level" from the SPELLING alone is
 * therefore relying on a coincidence of names — precisely the defect the java lane found and the
 * defect this lane already fixed once at the field table (`*structs.AllocMetric`).
 *
 * This script answers three questions with numbers:
 *   1. how many import bindings are ALIASED at all
 *   2. of those, how many alias a stdlib TOP-LEVEL name onto a NON-stdlib path (the dangerous kind)
 *   3. do any of the ALREADY-LANDED 'go-stdlib-promoted-method' claims depend on such an alias
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/fresh.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any)?.project_id
const goDb = process.argv[2] === ".tmp-go-probe/coll.db"

function lastSeg(p: string): string {
  const i = p.lastIndexOf("/")
  return i < 0 ? p : p.slice(i + 1)
}

// ── 1 & 2: alias census over every Go import binding ─────────────────────────────────────────
const bindings = db
  .prepare(
    `SELECT i.file_id fid,
            COALESCE(NULLIF(i.imported_as,''), NULLIF(i.imported_name,'')) q,
            i.import_path p
       FROM brain_import i JOIN brain_file f ON f.id = i.file_id
      WHERE COALESCE(f.language,'')='go'`,
  )
  .all() as any[]

let total = 0, aliased = 0
const dangerous = new Map<string, { to: string; n: number }>()
for (const b of bindings) {
  const q = String(b.q ?? "")
  const p = String(b.p ?? "")
  if (!q || !p) continue
  total++
  const natural = lastSeg(p)
  if (q === natural) continue
  aliased++
  // The dangerous shape: the qualifier SPELLS a stdlib top-level but the path is NOT that package.
  if (GO_STDLIB_TOP_LEVEL.has(q) && p !== q && !p.startsWith(q + "/")) {
    const key = `${q} -> ${p}`
    const cur = dangerous.get(key) ?? { to: p, n: 0 }
    cur.n++
    dangerous.set(key, cur)
  }
}

console.log("THE ALIAS HAZARD IN GO IMPORTS")
console.log("")
console.log(`  go import bindings: ${total}`)
console.log(`  aliased (qualifier != path's last segment): ${aliased}`)
console.log(`  DANGEROUS — alias spells a stdlib top-level but the path is not that package: ${dangerous.size} distinct`)
for (const [k, v] of [...dangerous.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12)) {
  console.log(`    ${k.padEnd(44)} ${v.n} file(s)`)
}

// ── 3: do the landed claims depend on a dangerous alias? ────────────────────────────────────
const provCount = Number(
  (db
    .prepare(
      `SELECT COUNT(*) AS n FROM brain_relationship
        WHERE json_extract(metadata,'$.externalProvenance')='go-stdlib-promoted-method'`,
    )
    .get() as any)?.n ?? 0,
)
console.log("")
console.log(`  landed 'go-stdlib-promoted-method' claims in this store: ${provCount}`)
if (provCount > 0) {
  // Build qualifier -> true path per file, then test each claim's type qualifier.
  const byFile = new Map<string, Set<string>>() // fid -> "qualifier -> path"
  for (const b of bindings) {
    const q = String(b.q ?? ""), p = String(b.p ?? "")
    if (!q || !p) continue
    const fid = String(b.fid)
    if (!byFile.has(fid)) byFile.set(fid, new Set())
    byFile.get(fid)!.add(`${q}\u0000${p}`)
  }
  const claims = db
    .prepare(
      `SELECT r.id id, json_extract(r.metadata,'$.externalSpecifier') t, sf.id fid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE json_extract(r.metadata,'$.externalProvenance')='go-stdlib-promoted-method'`,
    )
    .all() as any[]
  let tainted = 0
  const taintedEx: string[] = []
  for (const c of claims) {
    let t = String(c.t ?? "").trim()
    while (t.startsWith("*")) t = t.slice(1).trim()
    if (t.startsWith("[]")) t = t.slice(2).trim()
    const d = t.indexOf(".")
    if (d < 0) continue
    const qual = t.slice(0, d)
    if (!GO_STDLIB_TOP_LEVEL.has(qual)) continue
    const set = byFile.get(String(c.fid))
    if (!set) continue
    // Every binding of this qualifier in the claiming file:
    const paths = [...set].filter((s) => s.startsWith(qual + "\u0000")).map((s) => s.split("\u0000")[1])
    if (paths.length === 0) continue
    const allStdlibPath = paths.every((p) => p === qual || p.startsWith(qual + "/"))
    if (!allStdlibPath) {
      tainted++
      if (taintedEx.length < 10) taintedEx.push(`${c.t.padEnd(24)} qualifier '${qual}' binds to ${paths.join(", ")}`)
    }
  }
  console.log(`  claims whose qualifier ACTUALLY binds to a non-stdlib path (FALSE): ${tainted}`)
  for (const e of taintedEx) console.log(`    ${e}`)
} else {
  console.log("  (no claims in this store — run against the applied copy for question 3)")
}
db.close()
