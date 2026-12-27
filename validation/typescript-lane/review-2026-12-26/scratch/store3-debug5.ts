import Database from "better-sqlite3"
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
const root = mkdtempSync(join(tmpdir(), "s3-da3-"))
mkdirSync(join(root, "src/lib"), { recursive: true })
writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } } }))
writeFileSync(join(root, "src/lib/f.ts"), "export default function helper(){}\n")
writeFileSync(join(root, "src/c.ts"), "import { default as X } from '@/lib/f'\nX()\n")
const data = join(root, "data"); mkdirSync(data, { recursive: true })
execFileSync("npx", ["tsx", "src/cli/index.ts", "index", root, "--force"], { cwd: process.cwd(), env: { ...process.env, BB_DATA_DIR: data, BB_EMBEDDING_DISABLED: "1" }, stdio: "pipe", timeout: 120000 })
const dbp = join(data, "projects", readdirSync(join(data, "projects"))[0]!, "brain.db")
const db = new Database(dbp)
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
console.log("ROWS:")
for (const r of db.prepare("SELECT relationship_type t, target_external te, target_symbol_id ts, metadata FROM brain_relationship WHERE relationship_type IN ('calls','imports','exports')").all() as any[]) console.log(" ", r.t, r.te, r.ts ? String(r.ts).slice(-24) : null)
console.log("meta alias:", db.prepare("SELECT value FROM brain_project_meta WHERE key='path_aliases'").get())
const { applyTypeScriptPathAliasResolution } = await import("../../../../src/ast/typescript-path-alias-resolution")
console.log("pass:", JSON.stringify(applyTypeScriptPathAliasResolution(db, pid)))
console.log("after:", (db.prepare("SELECT relationship_type t, target_external te, target_symbol_id ts FROM brain_relationship WHERE relationship_type IN ('calls','imports')").all() as any[]))
