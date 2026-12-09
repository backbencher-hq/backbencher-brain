// THE SCALE CROSS-CHECK: the Lead's question.
//
// A 1,988-file Go corpus proves the arithmetic; a 262,907-symbol corpus with 251
// unparseable files proves it AT SCALE, and the unparseable files are exactly
// where a count can drift - the three parse-failure populations (hard syntax
// errors, declared-dialect warnings, unexplained) are derived from two different
// columns and must still sum to the recorded total.
import { Database } from "bun:sqlite"
import { writeFileSync } from "node:fs"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../src/intelligence/health/health-provider"
import { BrainDatabase } from "../../../../src/brain/database"

const root = "<corpus-root>/SampleApp"
const pid = getProjectId(root)
const dbPath = BrainDatabase.getDbPath(pid as any)
const db = new Database(dbPath, { readonly: true })
const one = (q: string) => (db.query(q).get(pid) as any).n

const t0 = Date.now()
const report: any = await getUnifiedHealth(pid, root, { freshness: "complete" } as any)
const elapsed = Date.now() - t0
const c = report.counts

const dbCounts = {
  files: one("SELECT COUNT(*) n FROM brain_file WHERE project_id=?"),
  symbols: one("SELECT COUNT(*) n FROM brain_symbol WHERE project_id=?"),
  relationships: one("SELECT COUNT(*) n FROM brain_relationship WHERE project_id=?"),
  imports: one("SELECT COUNT(*) n FROM brain_import WHERE project_id=?"),
  syntaxErrors: one("SELECT COUNT(*) n FROM brain_file WHERE project_id=? AND COALESCE(has_syntax_errors,0)=1"),
  recorded: one("SELECT COUNT(*) n FROM brain_file WHERE project_id=? AND error_report IS NOT NULL"),
  embeddings: one("SELECT COUNT(*) n FROM brain_semantic_embedding WHERE project_id=?"),
}
const statusRow = db.query("SELECT total_files, indexed_files FROM brain_index_status WHERE project_id=?").get(pid) as any
// the per-language census of the FLAGGED population, for attribution at scale
const dbByLang = db.query("SELECT language, COUNT(*) n FROM brain_file WHERE project_id=? AND COALESCE(has_syntax_errors,0)=1 GROUP BY language ORDER BY n DESC").all(pid) as any[]

const checks = [
  ["counts.files", c.files, dbCounts.files],
  ["counts.symbols", c.symbols, dbCounts.symbols],
  ["counts.relationships", c.relationships, dbCounts.relationships],
  ["counts.imports", c.imports, dbCounts.imports],
  ["counts.syntaxErrors", c.syntaxErrors, dbCounts.syntaxErrors],
  ["counts.recordedParseFailures", c.recordedParseFailures, dbCounts.recorded],
  ["embeddings.total", report.embeddings.total, dbCounts.embeddings],
  ["freshness.checked", report.freshness.checked, dbCounts.files],
  ["indexStatus.indexedFiles", report.indexStatus.indexedFiles, statusRow?.indexed_files],
  ["indexStatus.totalFilesDiscovered", report.indexStatus.totalFilesDiscovered, statusRow?.total_files],
  ["counts.syntaxErrorFiles.length", c.syntaxErrorFiles.length, dbCounts.syntaxErrors],
  ["pop identity (syntax+declared+unexplained=recorded)", c.syntaxErrors + c.declaredDialectParseWarnings + c.unexplainedParseFailures, c.recordedParseFailures],
].map(([label, rep, dbs]) => ({ label, report: rep, db: dbs, agree: rep === dbs }))

// attribution at scale: the warning's own per-language map vs the DB census
const warn = report.warnings.find((w: any) => w.code === "SYNTAX_ERRORS")
const attrPart = ((warn?.message ?? "").match(/\(([^)]*)\)/) ?? [])[1] ?? ""
const reportByLang: Record<string, number> = {}
for (const part of attrPart.split(",").map((s) => s.trim()).filter(Boolean)) {
  const m = part.match(/^(.+?):\s*(\d+)$/)
  if (m) reportByLang[m[1].trim()] = Number(m[2])
}
const dbLangMap: Record<string, number> = Object.fromEntries(dbByLang.map((x: any) => [x.language, x.n]))
const attrAgrees = (() => {
  const keys = new Set([...Object.keys(reportByLang), ...Object.keys(dbLangMap)])
  for (const k of keys) if ((reportByLang[k] ?? 0) !== (dbLangMap[k] ?? 0)) return false
  return true
})()

const out = {
  corpus: { root, files: dbCounts.files, symbols: dbCounts.symbols, reportMs: elapsed },
  healthStatus: report.healthStatus,
  allCountsAgree: checks.every((x) => x.agree),
  disparities: checks.filter((x) => !x.agree),
  checks,
  attributionAtScale: { reportByLang, dbByLang: dbLangMap, agrees: attrAgrees },
  renderedHead: formatUnifiedHealth(report).split("\n").slice(0, 10),
}
writeFileSync(path.resolve("validation/tools/bb_health/evidence/hlth-crosscheck-sampleapp.json"), JSON.stringify(out, null, 1))
process.exit(0)
