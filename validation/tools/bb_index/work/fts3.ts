// Does the INCOMPLETE FTS actually harm a reader, or does the readiness marker route the
// read path to its complete SQL fallback? The difference decides whether IDX-018 is
// "silently missing results" (critical) or "an accelerator correctly disclaimed" (clean).
import { readdirSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-fts3"
const FIX = LANE + "/fixtures/fts3"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root,{withFileTypes:true}).filter((x)=>x.isDirectory()).map((x)=>path.join(root,x.name,"brain.db"))[0] }
function state(label: string) {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const fts = Number((d.prepare("SELECT COUNT(*) c FROM brain_symbol_content_fts").get() as any).c)
    let marker: any = null
    try { marker = d.prepare("SELECT symbol_count FROM brain_symbol_content_fts_meta WHERE project_id != '__schema__'").get() } catch (e:any) { marker = "THREW: "+e.message }
    console.log(`${label}: ftsRows=${fts} readinessMarker=${marker === null || marker === undefined ? "ABSENT" : JSON.stringify(marker)}`)
  } finally { d.close() }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
const search = (q: string) => { try { return execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_search", "--dir", FIX, "--args", JSON.stringify({ mode: "content", query: q, limit: 10 })], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 }) } catch (e:any) { return String(e.stdout ?? "")+String(e.stderr ?? "") } }
if (existsSync(FIX)) rmSync(FIX, { recursive: true }); mkdirSync(FIX + "/src", { recursive: true })
if (existsSync(DATA)) rmSync(DATA, { recursive: true })
writeFileSync(FIX + "/src/one.ts", "export function one(x: number): number {\n  return x + 1\n}\n\nexport function oneCaller(x: number): number {\n  return one(x) * 2\n}\n")
writeFileSync(FIX + "/src/two.ts", "export function distinctiveTokenZweig(x: number): number {\n  return x - 1\n}\n")
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
state("A cold")
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
writeFileSync(FIX + "/src/one.ts", ONE + "\nexport function extra(): void {}\n")
call({ path: "src/one.ts", mode: "file" })
state("C after incremental edit")
console.log("\ncontent search for a symbol in the EDITED file (oneCaller):")
const s1 = search("oneCaller")
console.log("  first lines:", s1.trim().split("\n").slice(0,3).join(" | "))
console.log("\ncontent search for a symbol in an UNTOUCHED file (distinctiveTokenZweig):")
const s2 = search("distinctiveTokenZweig")
console.log("  first lines:", s2.trim().split("\n").slice(0,3).join(" | "))
