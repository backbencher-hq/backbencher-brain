// RE-DERIVES the php leaf-fallback counts on a REAL corpus (R2). The falsifier pins the RULE; this
// measures the POPULATION, so the "346 of 3,567 on a 300-file slice, 5,986 of 13,025 full" figures can be
// checked rather than quoted.
//
//   npx tsx validation/second-lanes/php/measure-fqn-imports.ts <corpus> [limit] [--full]
//
// It does NOT run the whole indexer: it parses each file with the analyzer, builds an in-memory store in
// the SAME shape `reconcilePhpTypeTargets` reads, runs the production pass, and reports how many `imports`
// rows moved from unbound to bound. A file slice is disclosed, never implied (R11).
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"
import { ASTEngine } from "../../../src/ast/engine"
import { reconcilePhpTypeTargets } from "../../../src/ast/php-type-resolution"

const root = process.argv[2]!
const args = process.argv.slice(3)
const full = args.includes("--full")
const limit = full ? Number.MAX_SAFE_INTEGER : Number(args.find((a) => /^\d+$/.test(a)) ?? 300)

const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try {
    es = fs.readdirSync(d, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".php")) files.push(p)
  }
}
walk(root)

const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file (id TEXT PRIMARY KEY, language TEXT, relative_path TEXT);
  CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, file_id TEXT, project_id TEXT, name TEXT,
    symbol_type TEXT, annotations TEXT);
  CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, relationship_type TEXT,
    source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, source_external TEXT,
    metadata TEXT, is_cross_file INTEGER, is_cross_language INTEGER, bridge_mechanism TEXT,
    time_updated INTEGER);
`)

const insFile = db.prepare("INSERT INTO brain_file VALUES (?,?,?)")
const insSym = db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?)")
const insRel = db.prepare(
  `INSERT INTO brain_relationship (id, project_id, relationship_type, source_symbol_id, target_symbol_id,
     target_external, source_external, metadata, is_cross_file, is_cross_language, bridge_mechanism, time_updated)
   VALUES (?, 'P', ?, NULL, NULL, ?, ?, ?, 0, 0, NULL, 0)`,
)

let importRows = 0
let symRows = 0
let fileIdx = 0
for (const f of files) {
  let content: string
  try {
    content = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  let out: any
  try {
    out = await ASTEngine.parseFile(f, content)
  } catch {
    continue
  }
  const rel = path.relative(root, f).split(path.sep).join("/")
  const fid = `F${fileIdx++}`
  insFile.run(fid, "php", rel)
  for (const s of out?.symbols ?? []) {
    const fqn =
      typeof s?.metadata?.fqn === "string" ? s.metadata.fqn
      : typeof s?.annotations?.fqn === "string" ? s.annotations.fqn
      : undefined
    insSym.run(`${fid}:sym:${symRows++}`, fid, "P", String(s.name ?? ""),
      String(s.kind ?? ""), JSON.stringify(fqn ? { fqn } : {}))
  }
  for (const r of out?.relationships ?? []) {
    if (String(r.type) !== "imports") continue
    importRows++
    const md = r.metadata ?? {}
    insRel.run(`${fid}:imp:${importRows}`, "imports", String(r.target ?? ""), null,
      JSON.stringify({ ...md, phpSpecific: true, isImport: true, fileLevel: true }))
  }
}

const before = (db.prepare(
  `SELECT COUNT(*) n FROM brain_relationship WHERE relationship_type='imports' AND target_symbol_id IS NOT NULL`,
).get() as any).n

const res = reconcilePhpTypeTargets(db, "P")

const after = (db.prepare(
  `SELECT COUNT(*) n FROM brain_relationship WHERE relationship_type='imports' AND target_symbol_id IS NOT NULL`,
).get() as any).n

// idempotence: a second run must change nothing
const second = reconcilePhpTypeTargets(db, "P")

console.log(`php leaf-fallback measurement over ${root}`)
console.log(`  files admitted ${files.length}${full ? "" : ` (SLICE — pass --full for the corpus)`}`)
console.log(`  imports rows            ${importRows}`)
console.log(`  bound BEFORE pass       ${before}`)
console.log(`  bound AFTER  pass       ${after}`)
console.log(`  gain                    ${after - before}`)
console.log(`  pass detail             ${JSON.stringify({ scanned: res.scanned, changed: res.changed, leafBound: res.leafBound, leafRefused: res.leafRefused })}`)
console.log(`  second run changed      ${second.changed}`)
console.log(second.changed === 0 ? `  IDEMPOTENT` : `  NOT IDEMPOTENT`)
db.close()
process.exit(second.changed === 0 ? 0 : 1)
