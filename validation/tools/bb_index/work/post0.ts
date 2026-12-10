// Why does mode:post leave 1 unresolved relationship where it used to reach 0?
import { readdirSync, rmSync, mkdirSync, existsSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-post0"
const FIX = LANE + "/fixtures/post0"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root,{withFileTypes:true}).filter((x)=>x.isDirectory()).map((x)=>path.join(root,x.name,"brain.db"))[0] }
const q = (s:string)=> (() => { const d = new Database(dbPath(),{readonly:true}); try { return d.prepare(s).all() as any[] } finally { d.close() } })()
if (existsSync(FIX)) rmSync(FIX,{recursive:true}); mkdirSync(FIX+"/src",{recursive:true})
if (existsSync(DATA)) rmSync(DATA,{recursive:true})
writeFileSync(FIX+"/src/x.ts", `export function x1(n: number): number {\n  return n * 3\n}\n\nexport function x2(n: number): number {\n  return x1(n) + 1\n}\n`)
writeFileSync(FIX+"/src/y.ts", `import { x1 } from "./x"\n\nexport function y1(n: number): number {\n  return x1(n) - 2\n}\n`)
execFileSync("npx",["tsx",REPO+"/src/cli/index.ts","index",FIX,"--no-setup"],{cwd:REPO,env:env() as any,encoding:"utf8",maxBuffer:1<<26,stdio:["ignore","pipe","pipe"]})
const unr = () => JSON.stringify(q(`SELECT relationship_type t, target_external te, target_symbol_id ts FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`))
console.log("A clean: unresolved =", q("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL")[0].c, unr())
const d = new Database(dbPath()); d.prepare("UPDATE brain_relationship SET target_symbol_id = NULL WHERE target_symbol_id IS NOT NULL").run(); d.close()
console.log("B induced: unresolved =", q("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL")[0].c)
execFileSync("npx",["tsx",REPO+"/src/cli/index.ts","tool","bb_index","--dir",FIX,"--args",JSON.stringify({path:".",mode:"post"})],{cwd:REPO,env:env() as any,encoding:"utf8",maxBuffer:1<<26})
console.log("C after post: unresolved =", q("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL")[0].c, unr())
console.log("\nwas this 0 before my change? comparing against the same fixture with full --force:")
execFileSync("npx",["tsx",REPO+"/src/cli/index.ts","index",FIX,"--force","--no-setup"],{cwd:REPO,env:env() as any,encoding:"utf8",maxBuffer:1<<26,stdio:["ignore","pipe","pipe"]})
console.log("D after --force: unresolved =", q("SELECT COUNT(*) c FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL")[0].c, unr())
