// is_cross_file=1 makes enrichment write the sentence "across files" into the row's
// `context` — so the truth is measurable as a FALSE SENTENCE in the store, not as a
// flag preference. Measure the context strings.
import { readdirSync } from "node:fs"
import Database from "better-sqlite3"
import path from "node:path"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const DATA = REPO + "/validation/tools/bb_index/bbdata-cross"
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
const d = new Database(dbPath(), { readonly: true })
try {
  const rows = d.prepare(`
    SELECT relationship_type t, target_external te, is_cross_file cf, context
      FROM brain_relationship ORDER BY t, te`).all() as any[]
  console.log("row                                   cf  context")
  for (const r of rows) console.log(`  ${String(r.t).padEnd(10)} ${String(r.te).padEnd(11)}  ${r.cf}   ${r.context ?? "(null)"}`)
  const liars = rows.filter((r) => r.cf === 1 && /across files/.test(String(r.context ?? "")))
  console.log(`\nrows asserting "across files" while their target is in their OWN file: ${liars.length}`)
  for (const r of liars) console.log(`  -> ${r.t}/${r.te}: "${r.context}"`)
} finally { d.close() }
