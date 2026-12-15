import Database from "better-sqlite3"

/**
 * GO — WHOLE-POPULATION MEASUREMENT OF SAME-PACKAGE OVER-WITHDRAWAL.
 *
 * ## The discriminator
 *
 * A Go package is a DIRECTORY. For each withdrawn row:
 *   - the SOURCE file gives the source package = its directory
 *   - the row's target leaf name (`target_external` survives withdrawal) identifies the declaration
 *   - if that leaf is declared in a file in the SAME directory, the binding was SAME-PACKAGE and the
 *     withdrawal is wrong: Go resolves it with no qualifier and no import.
 *
 * ## Why leaf-in-directory is the right test and not a guess
 *
 * The alternative would be "any symbol named X anywhere", which is what made the guards too coarse in
 * the first place. Restricting to the same directory is exactly the scoping rule the guards should
 * have applied, so measuring it this way measures the guard's own error and nothing else.
 *
 * When a leaf name is declared in the same directory MORE THAN ONCE, the row is counted separately —
 * it is still same-package, but the specific declaration is not unique.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/post.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

/** file id -> directory (the Go package). "" is the module root, which is itself a package. */
const dirOfFile = new Map<string, string>()
for (const r of db
  .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND COALESCE(language,'')='go'`)
  .all(pid) as any[]) {
  const p = String(r.relative_path ?? "")
  const i = p.lastIndexOf("/")
  dirOfFile.set(String(r.id), i < 0 ? "" : p.slice(0, i))
}

/** directory -> leaf name -> set of files declaring it */
const declByDir = new Map<string, Map<string, Set<string>>>()
for (const r of db
  .prepare(
    `SELECT s.file_id fid, s.name n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND COALESCE(f.language,'')='go'`,
  )
  .all(pid) as any[]) {
  const fid = String(r.fid)
  const dir = dirOfFile.get(fid)
  if (dir === undefined) continue
  const n = String(r.n ?? "")
  if (!n) continue
  if (!declByDir.has(dir)) declByDir.set(dir, new Map())
  const m = declByDir.get(dir)!
  if (!m.has(n)) m.set(n, new Set())
  m.get(n)!.add(fid)
}

const rows = db
  .prepare(
    `SELECT r.id id, r.target_external leaf,
            json_extract(r.metadata,'$.bindingPolicy') pol,
            s.file_id fid
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND json_extract(r.metadata,'$.bindingPolicy') LIKE 'withdrawn-go-%'`,
  )
  .all(pid) as any[]

const byPol = new Map<string, { total: number; samePkg: number; samePkgUnique: number; otherPkg: number; unknown: number }>()
const samples: string[] = []

for (const r of rows) {
  const pol = String(r.pol ?? "?")
  if (!byPol.has(pol)) byPol.set(pol, { total: 0, samePkg: 0, samePkgUnique: 0, otherPkg: 0, unknown: 0 })
  const t = byPol.get(pol)!
  t.total++
  const dir = dirOfFile.get(String(r.fid))
  const leaf = String(r.leaf ?? "")
  if (dir === undefined || !leaf) { t.unknown++; continue }
  const hits = declByDir.get(dir)?.get(leaf)
  if (hits && hits.size > 0) {
    t.samePkg++
    if (hits.size === 1 || (hits.size === 1 && hits.has(String(r.fid)))) t.samePkgUnique++
    if (samples.length < 10) samples.push(`${pol.padEnd(36)} ${leaf.padEnd(26)} dir=${dir || "(root)"} files=${hits.size}`)
  } else {
    t.otherPkg++
  }
}

console.log("GO — SAME-PACKAGE WITHDRAWAL, WHOLE POPULATION")
console.log("")
let gTotal = 0, gSame = 0, gUniq = 0
for (const [pol, t] of [...byPol.entries()].sort((a, b) => b[1].total - a[1].total)) {
  console.log(`  ${pol}`)
  console.log(`    withdrawn rows                         ${String(t.total).padStart(7)}`)
  console.log(`    leaf declared in the SAME directory     ${String(t.samePkg).padStart(7)}   ${((t.samePkg / Math.max(t.total, 1)) * 100).toFixed(1)}%  <- WRONGLY withdrawn`)
  console.log(`      (that name is declared exactly once there) ${String(t.samePkgUnique).padStart(5)}`)
  console.log(`    leaf NOT declared in the same directory ${String(t.otherPkg).padStart(7)}   ${((t.otherPkg / Math.max(t.total, 1)) * 100).toFixed(1)}%`)
  console.log(`    unmeasurable (no dir/leaf)              ${String(t.unknown).padStart(7)}`)
  gTotal += t.total
  gSame += t.samePkg
  gUniq += t.samePkgUnique
}
console.log("")
console.log(`  TOTAL withdrawn-go-*: ${gTotal}`)
console.log(`  SAME-PACKAGE (wrongly withdrawn): ${gSame}  ${((gSame / Math.max(gTotal, 1)) * 100).toFixed(1)}%`)
console.log(`  of those, the leaf is declared EXACTLY ONCE in that directory: ${gUniq}`)
if (samples.length) {
  console.log("")
  console.log("  samples:")
  for (const s of samples) console.log("   ", s)
}
db.close()
