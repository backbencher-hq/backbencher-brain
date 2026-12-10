// Is the content-search index INCOMPLETE after an incremental edit+revert? That is a
// user-visible correctness bug: content search silently stops finding symbols.
import { readdirSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-fts"
const FIX = LANE + "/fixtures/fts"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root,{withFileTypes:true}).filter((x)=>x.isDirectory()).map((x)=>path.join(root,x.name,"brain.db"))[0] }
function census(label: string) {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const syms = Number((d.prepare("SELECT COUNT(*) c FROM brain_symbol").get() as any).c)
    const fts = Number((d.prepare("SELECT COUNT(*) c FROM brain_symbol_content_fts").get() as any).c)
    const names = (d.prepare("SELECT name FROM brain_symbol ORDER BY name").all() as any[]).map(r=>r.name)
    const missing: string[] = []
    for (const nm of names) {
      const c = Number((d.prepare("SELECT COUNT(*) c FROM brain_symbol_content_fts WHERE brain_symbol_content_fts MATCH ?").get(nm) as any).c)
      if (c === 0) missing.push(nm)
    }
    console.log(`${label}: symbols=${syms} ftsRows=${fts} unsearchable=[${missing.join(", ")}]`)
    return { syms, fts, missing }
  } finally { d.close() }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
if (existsSync(FIX)) rmSync(FIX, { recursive: true }); mkdirSync(FIX + "/src", { recursive: true })
if (existsSync(DATA)) rmSync(DATA, { recursive: true })
writeFileSync(FIX + "/src/one.ts", "export function one(x: number): number {\n  return x + 1\n}\n\nexport function oneCaller(x: number): number {\n  return one(x) * 2\n}\n")
writeFileSync(FIX + "/src/two.ts", "export function two(x: number): number {\n  return x - 1\n}\n")
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
census("A cold index        ")
call({ path: "src", mode: "dir" })
census("B after dir no-op   ")
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
writeFileSync(FIX + "/src/one.ts", ONE + "\nexport function extra(): void {}\n")
call({ path: "src/one.ts", mode: "file" })
census("C after adding symbol")
writeFileSync(FIX + "/src/one.ts", ONE)
call({ path: "src/one.ts", mode: "file" })
census("D after reverting   ")
call({ path: ".", mode: "post" })
census("E after mode:post   ")
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
census("F after --force     ")
