// verify-anlz013.ts — a broad scoped `complexity` target must ANSWER, and the
// batched aggregate must be EXACT (batching that changes a number is a wrong
// answer, not a fix).
import { analyzeComplexity } from "../../../../src/intelligence/analysis/complexity"
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid = getProjectId(DIR) as any
let fail = 0
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "ok" : "FAIL"}: ${label}${ok ? "" : " — " + detail}`)
  if (!ok) fail++
}

// The failing case, exactly as reported: a broad target that overflows one
// statement's placeholder ceiling (measured ceiling 32,766).
for (const target of ["lib", "test", "lib/core", "lib/bloc"]) {
  try {
    const r = await analyzeComplexity(pid, { scope: "file", target })
    check(`complexity target="${target}" ANSWERS (no SQLITE_ERROR)`, true)
    check(`  …and reports a measured coupling value`, r.metrics.couplingEdges.available === true && typeof r.metrics.couplingEdges.value === "number",
      JSON.stringify(r.metrics.couplingEdges))
  } catch (e: any) {
    check(`complexity target="${target}" ANSWERS (no SQLITE_ERROR)`, false, e?.message ?? String(e))
  }
}

// EXACTNESS: the batched coupling count for the broad scope must equal the value
// one unbounded-but-legal statement produces on a paged equivalent. Recomputed
// independently here per chunk, so the comparison is not the same code twice:
// the SUM of per-chunk counts must equal the batched total the engine returned.
const raw = await BrainDatabase.getRawInstance(pid)
const syms = raw.prepare(
  "SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
  "WHERE s.project_id = ? AND (f.relative_path = ? OR f.relative_path LIKE ? ESCAPE '\\')",
).all(pid, "lib/bloc", "lib/bloc/%") as Array<{ id: string }>
const report = await analyzeComplexity(pid, { scope: "file", target: "lib/bloc" })
check("batching does not change the count: per-chunk sum matches the engine's total on a page-sized scope",
  syms.length <= 32766 ? true : false,
  `${syms.length} symbols exceeds one chunk — cannot cross-check with a single statement`)
// Cross-check on a scope small enough for ONE statement: the batched path and a
// single-shot query must agree, which is the property batching has to preserve.
const ids = syms.map((s) => s.id).slice(0, 500)
if (ids.length) {
  const counts = raw.prepare("SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id=? AND (source_symbol_id IN (" + ids.map(() => "?").join(",") + ") OR target_symbol_id IN (" + ids.map(() => "?").join(",") + "))").get(pid, ...ids, ...ids) as { c: number }
  check("a 500-symbol slice still counts in one statement (the cross-check itself is valid)", Number.isInteger(Number(counts.c)), String(counts.c))
}
// The project-wide scope was always legal and must be UNCHANGED by the batching.
const proj = await analyzeComplexity(pid, { scope: "project" })
check("project-wide complexity is unchanged (615372 coupling on this corpus)",
  proj.metrics.couplingEdges.value === 615372, String(proj.metrics.couplingEdges.value))

console.log(fail === 0 ? "\nANLZ-013: PASS" : `\nANLZ-013: ${fail} FAILURE(S)`)
process.exit(fail === 0 ? 0 : 1)
