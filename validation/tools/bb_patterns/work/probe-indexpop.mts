// Does indexProjectParallel populate brain_import the way `cli index` does?
process.env.BB_NO_AUTO_REFRESH = "1"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
const root = mkdtempSync(path.join(tmpdir(), "idxpop-"))
mkdirSync(path.join(root, "imported", "a"), { recursive: true })
mkdirSync(path.join(root, "imported", "b"), { recursive: true })
writeFileSync(path.join(root, "imported","a","leaf.ts"), "export const SETTINGS={r:3}\nexport function neverCalledA():number{return 7}\n")
writeFileSync(path.join(root, "imported","b","leaf.ts"), "export const OTHER={r:4}\nexport function neverCalledB():number{return 8}\n")
writeFileSync(path.join(root, "imported","user.ts"), 'import "./a/leaf"\nexport function usesLeaf():number{return 1}\n')
writeFileSync(path.join(root, "package.json"), '{"name":"x","private":true}')
const { getProjectId } = await import("../../../../src/cli/index")
const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
const pid = getProjectId(root)
await indexProjectParallel(pid, root, {})
const Database = (await import("better-sqlite3")).default
const db = new Database(`${process.env.BB_DATA_DIR}/projects/${pid}/brain.db`, { readonly: true })
const bi = db.prepare("SELECT import_path, file_id FROM brain_import").all() as any[]
console.log("brain_import rows:", bi.length)
for (const r of bi) console.log("  ", r.import_path, r.file_id ? "file=SET" : "file=NULL")
const rel = db.prepare("SELECT target_external, source_symbol_id FROM brain_relationship WHERE relationship_type='imports'").all() as any[]
console.log("imports relationship rows:", rel.length)
for (const r of rel) console.log("  ", JSON.stringify(r.target_external), r.source_symbol_id ? "src=SET" : "src=NULL")
