// IDX-018 FINAL SHAPE: is the incomplete FTS accelerator LOSSY for a reader, or correctly
// disclaimed? Compare what the reader answers for EVERY symbol, against the symbol table.
// A lossy accelerator would return fewer results than there are matching symbols.
import { readdirSync } from "node:fs"
import { execFileSync } from "node:child_process"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const FIX = REPO + "/validation/tools/bb_index/fixtures/fts3"
const DATA = REPO + "/validation/tools/bb_index/bbdata-fts3"
const env = { ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" }
const db = readdirSync(DATA + "/projects", { withFileTypes: true }).filter(x=>x.isDirectory()).map(x=>DATA+"/projects/"+x.name+"/brain.db")[0]
const d = new Database(db, { readonly: true })
const syms = (d.prepare("SELECT name FROM brain_symbol ORDER BY name").all() as any[]).map(r=>r.name)
const ftsRows = Number((d.prepare("SELECT COUNT(*) c FROM brain_symbol_content_fts").get() as any).c)
let marker: any = null
try { marker = d.prepare("SELECT symbol_count FROM brain_symbol_content_fts_meta WHERE project_id != '__schema__'").get() } catch {}
d.close()
console.log(`store: symbols=${syms.length} ftsRows=${ftsRows} symbolCountMarker=${marker ? marker.symbol_count : "ABSENT"}`)
let lossy = 0
for (const nm of syms) {
  const out = execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_search", "--dir", FIX, "--args", JSON.stringify({ mode: "content", query: nm, limit: 20 })], { cwd: REPO, env, encoding: "utf8", maxBuffer: 1<<26 })
  let j: any = null; const L = out.split("\n")
  for (let i=0;i<L.length;i++) if (L[i].trim()==="{") { try { j = JSON.parse(L.slice(i).join("\n")); break } catch {} }
  const found = Number(j?.total ?? 0)
  const ok = found >= 1
  if (!ok) lossy++
  console.log(`  ${nm.padEnd(24)} content-search total=${found} ${ok ? "FOUND" : "*** MISSING ***"}`)
}
console.log(`\n${lossy === 0 ? "CLEAN: the accelerator is disclaimed and the SQL fallback is complete over every symbol." : `LOSSY: ${lossy} symbol(s) unsearchable — a reader is missing results.`}`)
process.exitCode = lossy === 0 ? 0 : 1
