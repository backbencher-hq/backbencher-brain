// Which is the TRUE value of is_cross_file for a FILE-LEVEL exports row whose target
// is declared in the SAME file? A full build says 1; the incremental path says 0.
// Measure the invariant instead of the paths: for EVERY file-level row, is the target's
// file the same as the row's own file?
import { readdirSync, rmSync, existsSync, utimesSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/gate"
const DATA = LANE + "/bbdata-cross"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
function probe(label: string) {
  const d = new Database(dbPath(), { readonly: true })
  try {
    // For every row, compute the GROUND TRUTH: does the target symbol live in the same
    // file as the row's source (resolving a FILE-LEVEL row's source through source_external)?
    const rows = d.prepare(`
      SELECT r.id, r.relationship_type t, r.source_external, r.source_symbol_id, r.target_external,
             r.is_cross_file claimed,
             tf.relative_path targetFile,
             COALESCE(
               (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id WHERE ss.id = r.source_symbol_id),
               r.source_external
             ) AS sourceFile
        FROM brain_relationship r
        LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        LEFT JOIN brain_file tf ON tf.id = ts.file_id
       ORDER BY t, r.target_external`).all() as any[]
    console.log(`\n${label}`)
    let bad = 0
    for (const r of rows) {
      const truth = r.targetFile != null && r.sourceFile != null ? (r.targetFile === r.sourceFile ? 0 : 1) : null
      const ok = truth === null ? "n/a" : String(truth) === String(r.claimed) ? "OK " : "WRONG"
      if (ok === "WRONG") bad++
      console.log(`   ${String(r.t).padEnd(10)} ${String(r.target_external).padEnd(11)} claimed=${r.claimed} truth=${truth} ${ok}  src=${r.sourceFile} tgt=${r.targetFile}`)
    }
    console.log(`   -> ${bad} rows where is_cross_file disagrees with the row's own files`)
    return bad
  } finally { d.close() }
}
if (existsSync(DATA)) rmSync(DATA, { recursive: true })
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
probe("A. after a FULL index")
utimesSync(FIX + "/src/one.ts", new Date(Date.now() - 5000), new Date(Date.now() - 5000))
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify({ path: "src/one.ts", mode: "file" })], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
probe("B. after a touch + incremental reindex")
