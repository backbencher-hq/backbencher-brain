// Are solidity's unresolved imports resolvable paths that simply never got resolved?
import Database from "better-sqlite3"
import * as path from "node:path"
import * as fs from "node:fs"
const db = new Database(process.argv[2]!, { readonly: true })
const ROOT = process.argv[3]!
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const rows = q(`SELECT r.target_external tgt, f.relative_path src
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='solidity' AND r.relationship_type='imports'`)

let exists = 0
let missing = 0
const sample: string[] = []
const indexed = new Set(q(`SELECT relative_path p FROM brain_file WHERE language='solidity'`).map((r: any) => r.p))
for (const r of rows) {
  const spec: string = r.tgt ?? ""
  if (!spec.endsWith(".sol")) continue
  const abs = path.posix.normalize(path.posix.join(path.posix.dirname(r.src), spec))
  const inIndex = indexed.has(abs)
  if (inIndex) exists++
  else {
    missing++
    if (sample.length < 5) sample.push(`${r.src} -> ${spec} => ${abs} (onDisk=${fs.existsSync(path.join(ROOT, abs))})`)
  }
}
console.log(`solidity .sol imports: ${rows.length} total, resolve-to-indexed-file ${exists}, fail ${missing}`)
for (const s of sample) console.log("  ", s)

console.log("\nbrain_import rows whose file_id is a solidity file:")
console.log(JSON.stringify(q(`SELECT COUNT(*) n FROM brain_import i JOIN brain_file f ON f.id=i.file_id WHERE f.language='solidity'`)[0]))
console.log("sample:", JSON.stringify(q(`SELECT i.import_path, i.resolved_symbol_id, f.relative_path FROM brain_import i JOIN brain_file f ON f.id=i.file_id WHERE f.language='solidity' LIMIT 3`), null, 1))
