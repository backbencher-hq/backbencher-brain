/**
 * PY-R7-01 — a Python `overrides` row bound by `r2-bare-name-same-file` can name its OWN
 * declaration (the overriding method itself): the nearest same-named declaration in the same
 * file is the method being emitted. An override edge asserts an ANCESTOR's member, and a
 * declaration cannot be its own ancestor, so the edge is impossible and must be refused.
 *
 * The portable guard (`applyOverrideSelfEdgeRefusal`) already ran for kotlin/scala/java; it
 * did not include python, so 50 such self-edges survived on requests and every re-index.
 *
 * Usage: bun run validation/python-lane/review-2026-12-26/verify-python-override-self-edge.mts <brain.db>
 * Runs against an indexed Python store (pass the DB path as argv[2]).
 */
import { Database } from "bun:sqlite"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: verify-python-override-self-edge.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })

const rows = db.prepare(`
  SELECT r.id, r.source_symbol_id = r.target_symbol_id AS self_edge,
         r.target_symbol_id IS NOT NULL AS bound,
         json_extract(r.metadata, '$.bindingPolicy') AS policy
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE sf.language = 'python' AND r.relationship_type = 'overrides'
`).all() as Array<{ id: string; self_edge: number; bound: number; policy: string | null }>

if (rows.length === 0) { console.error("FAIL: no python overrides rows found"); process.exit(1) }

const bad: string[] = []
let refused = 0
let kept = 0
for (const r of rows) {
  if (r.self_edge === 1 && r.bound === 1) bad.push(`bound self-edge ${r.id}`)
  if (r.self_edge === 1 && r.policy !== "refused-override-self-edge") bad.push(`self-edge without refusal marker ${r.id}`)
  if (r.self_edge === 0 && r.bound === 1) kept++
  if (r.policy === "refused-override-self-edge") refused++
}
if (bad.length > 0) {
  console.error(`FAIL: ${bad.length} impossible python override self-edge row(s): ${bad.slice(0, 5).join("; ")}`)
  process.exit(1)
}
console.log(`PASS: python overrides ${rows.length} rows — ${refused} refused self-edge, ${kept} genuine cross-symbol override(s) kept, 0 bound self-edges`)
