// End-to-end fact/link census on the bridge-contract fixture (re-indexed into a temp data dir).
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"

const ROOT = process.cwd()
const work = mkdtempSync(join(tmpdir(), "xl-facts-"))
const proj = join(work, "proj")
cpSync(join(ROOT, "validation/cross-language-fixtures/bridge-contract"), proj, { recursive: true })
const data = join(work, "data")
mkdirSync(data, { recursive: true })
execFileSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "src/cli/index.ts"), "index", proj, "--force"], {
  cwd: ROOT,
  env: { ...process.env, BB_DATA_DIR: data, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" },
  stdio: "pipe",
  timeout: 300000,
})
const id = readdirSync(join(data, "projects"))[0]!
const db = new Database(join(data, "projects", id, "brain.db"), { readonly: true })
const facts = db.prepare("SELECT mechanism, role, count(*) c FROM brain_bridge_fact GROUP BY 1,2 ORDER BY 1,2").all() as any[]
const links = db.prepare("SELECT mechanism, define_language, request_language, cardinality, count(*) c FROM brain_bridge_link GROUP BY 1,2,3,4").all() as any[]
console.log("facts:", JSON.stringify(facts))
console.log("links:", JSON.stringify(links))
db.close()
rmSync(work, { recursive: true, force: true })
