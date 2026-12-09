// Does the bindingBasis loss reproduce across a MANY-FILE corpus, or is it an
// artifact of a one-file fixture? Counts every row, not a sample.
import { readFileSync, writeFileSync, readdirSync, rmSync, mkdirSync, existsSync, utimesSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/basis2"
const DATA = LANE + "/bbdata-basis2"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
function stats(label: string) {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const total = Number((d.prepare(`SELECT COUNT(*) c FROM brain_relationship`).get() as any).c)
    const missing = Number((d.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE json_extract(metadata,'$.bindingBasis') IS NULL`).get() as any).c)
    const unknown = Number((d.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE binding_quality = 200`).get() as any).c)
    const dist = d.prepare(`SELECT json_extract(metadata,'$.bindingBasis') b, COUNT(*) c FROM brain_relationship GROUP BY b ORDER BY c DESC`).all() as any[]
    console.log(`${label}: total=${total} missingBasis=${missing} bq200=${unknown}`)
    console.log(`   bases: ${dist.map((r) => `${r.b ?? "NULL"}=${r.c}`).join(" ")}`)
    return { total, missing, unknown }
  } finally { d.close() }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
const full = () => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
if (existsSync(FIX)) rmSync(FIX, { recursive: true }); mkdirSync(FIX + "/src", { recursive: true })
if (existsSync(DATA)) rmSync(DATA, { recursive: true })
for (let i = 0; i < 12; i++) {
  writeFileSync(FIX + `/src/m${i}.ts`, `import { f${(i + 1) % 12} } from "./m${(i + 1) % 12}"\n\nexport function f${i}(x: number): number {\n  return x + ${i}\n}\n\nexport function g${i}(x: number): number {\n  return f${(i + 1) % 12}(x) + f${i}(x)\n}\n`)
}
full()
const a = stats("A full index       ")
// touch only ONE file's mtime (identical bytes) and reindex just it
utimesSync(FIX + "/src/m3.ts", new Date(Date.now() - 5000), new Date(Date.now() - 5000))
call({ path: "src/m3.ts", mode: "file" })
const b = stats("B after 1-file touch")
console.log(`\nDELTA: missingBasis ${a.missing} -> ${b.missing} (+${b.missing - a.missing}), bq200 ${a.unknown} -> ${b.unknown} (+${b.unknown - a.unknown}) of ${b.total} rows`)
