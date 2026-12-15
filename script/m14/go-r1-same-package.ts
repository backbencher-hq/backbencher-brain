import Database from "better-sqlite3"

/**
 * THE REAL MECHANISM OF THE 36,880 `resolved` DROP.
 *
 * Diffing the pre/post stores by policy reconciles the drop EXACTLY:
 *     resolved 130,011 -> 93,131  = -36,880
 *     refused-r1-bare-leaf-unscoped  32,761 -> 69,688  = +36,927
 *     declared-external            21,023 -> 22,172  = +1,149   (my 1,150 claims, minus 1)
 *     (none)                       21,316 -> 20,167  = -1,149
 *     TOTAL unbound gain 36,880 = the drop, to the row.
 *
 * `withdrawn-go-*` is IDENTICAL pre and post (31,011 both). The withdrawal guards did not move a
 * single row this run. The drop is the R1 GAUGE.
 *
 * ## Why the R1 guard refuses valid Go same-package bindings
 *
 * `parallel-indexer.ts:4580` defines the package-namespace languages:
 *     kotlin, java, csharp, scala, php   — NOT GO
 * Those five get branch (a): "same directory => reachable, no import needed", because their package
 * IS the directory. Every other language takes the PATH branch, which requires an IMPORT whose
 * resolution reaches the target file.
 *
 * GO NEEDS BRANCH (a) FOR THE SAME REASON. A Go package is a directory, and — decisively — Go files
 * in one package DO NOT IMPORT EACH OTHER. There is no import statement that could ever make
 * `client/testing.go -> client/client.go` "reachable" by the path branch, so every same-package
 * bare-name binding in Go is refused no matter how correct it is.
 *
 * This script measures that population before any fix exists.
 */
const db = new Database(process.argv[2] ?? ".tmp-go-probe/post.db", { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

const dirOfFile = new Map<string, string>()
const pathOfFile = new Map<string, string>()
for (const r of db
  .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND COALESCE(language,'')='go'`)
  .all(pid) as any[]) {
  const p = String(r.relative_path ?? "")
  const i = p.lastIndexOf("/")
  dirOfFile.set(String(r.id), i < 0 ? "" : p.slice(0, i))
  pathOfFile.set(String(r.id), p)
}

// "dir\0name" -> files declaring it
const decls = new Map<string, string[]>()
for (const r of db
  .prepare(
    `SELECT s.file_id fid, s.name n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND COALESCE(f.language,'')='go'`,
  )
  .all(pid) as any[]) {
  const dir = dirOfFile.get(String(r.fid))
  if (dir === undefined) continue
  const k = `${dir}\u0000${String(r.n)}`
  if (!decls.has(k)) decls.set(k, [])
  decls.get(k)!.push(String(r.fid))
}

const rows = db
  .prepare(
    `SELECT r.target_external leaf, s.file_id fid
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file  f ON f.id = s.file_id
      WHERE f.project_id = ? AND COALESCE(f.language,'')='go'
        AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`,
  )
  .all(pid) as any[]

let unique = 0, ambiguous = 0, none = 0
const uniqueDir: string[] = []
for (const r of rows) {
  const dir = dirOfFile.get(String(r.fid))
  const leaf = String(r.leaf ?? "")
  if (dir === undefined) { none++; continue }
  const hits = decls.get(`${dir}\u0000${leaf}`) ?? []
  if (hits.length === 1) {
    unique++
    if (uniqueDir.length < 6) uniqueDir.push(`${pathOfFile.get(String(r.fid))}  ${leaf}  ->  ${pathOfFile.get(hits[0])}`)
  } else if (hits.length > 1) ambiguous++
  else none++
}

console.log(`GO — refused-r1-bare-leaf-unscoped, whole population: ${rows.length}`)
console.log("")
console.log(`  leaf declared EXACTLY ONCE in the source directory  ${String(unique).padStart(6)}  <- correct same-package binding, wrongly refused`)
console.log(`  leaf declared MORE THAN ONCE there (ambiguous)      ${String(ambiguous).padStart(6)}`)
console.log(`  leaf NOT declared in the source directory           ${String(none).padStart(6)}`)
if (uniqueDir.length) {
  console.log("")
  console.log("  samples (source file, leaf, the same-package declaration it should bind to):")
  for (const s of uniqueDir) console.log("   ", s)
}
console.log("")
console.log(`  ESTIMATED resolved recovery if Go takes branch (a): ${unique}`)
db.close()
