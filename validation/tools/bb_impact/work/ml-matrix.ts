// Multi-language proof: does bb_impact answer correctly in every language, and does a
// low call-resolution language UNDER-report without saying so?
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { bbProjectsDir } = await import(path.join(ROOT, "src/util/bb-data-dir.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const Database = (await import(path.join(ROOT, "node_modules/better-sqlite3/lib/index.js"))).default

const fx = path.join(ROOT, "validation/tools/bb_impact/work/fixtures/ml")
const pid = getProjectId(fx)
const db = new Database(path.join(bbProjectsDir(), pid, "brain.db"), { readonly: true, fileMustExist: true })
const h = (createToolHandlers() as any).bb_impact

const cases = [
  { sym: "compute_total", lang: "rust", expect: 3 },
  { sym: "calc_sum", lang: "ruby", expect: 2 },
  { sym: "calcSum", lang: "java", expect: 2 },
  { sym: "calc_sum", lang: "c", expect: 2 },
  { sym: "calcAdd", lang: "cpp", expect: 2 },
]
let fail = 0
for (const c of cases) {
  const r = await h({ symbol: c.sym }, { projectPath: fx, projectId: pid })
  if (r.isError) { console.log(`FAIL ${c.lang}:${c.sym} refused: ${r.content[0].text.slice(0, 80)}`); fail++; continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const deps = j.data.impact.filter((d: any) => d.depth === 0)
  const ok = deps.length === c.expect
  if (!ok) fail++
  console.log(`${ok ? "ok  " : "FAIL"} ${c.lang}:${c.sym} rootType=${j.data.root.symbolType} lang=${j.data.root.language} direct=${j.summary.directCount} (expected ${c.expect}) deps=[${deps.map((d: any) => d.name + "@" + d.callSite?.line).join(", ")}]`)
}

// Resolution rates, measured from the STORE (not asserted): what share of stored
// call-ish edges in each language are BOUND to a symbol.
console.log("\n== call-resolution by language (from the store) ==")
const rows = db.prepare(`
  SELECT f.language AS lang,
         COUNT(*) AS total,
         SUM(CASE WHEN r.target_symbol_id IS NULL THEN 1 ELSE 0 END) AS unresolved
    FROM brain_relationship r
    JOIN brain_file f ON f.id = (SELECT file_id FROM brain_symbol WHERE id = r.source_symbol_id)
   WHERE r.relationship_type IN ('calls','instantiates','extends','implements')
   GROUP BY f.language ORDER BY total DESC`).all() as any[]
for (const r of rows) {
  const rate = r.total > 0 ? (100 * (r.total - r.unresolved) / r.total).toFixed(1) : "n/a"
  console.log(`  ${String(r.lang).padEnd(12)} edges=${String(r.total).padStart(5)} unresolved=${String(r.unresolved).padStart(4)} resolution=${rate}%`)
}
db.close()
console.log(fail === 0 ? "\nML MATRIX: ALL PASS" : `\nML MATRIX: ${fail} FAILURES`)
process.exitCode = fail === 0 ? 0 : 1
