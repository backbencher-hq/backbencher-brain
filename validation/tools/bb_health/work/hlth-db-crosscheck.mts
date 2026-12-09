// EVERY COUNT AGAINST A DIRECT sqlite3 CENSUS.
//
// A disagreement here is critical: the report is what an agent trusts, and an
// aggregate that disagrees with the census is a wrong answer wearing a
// measurement's clothes. Run against a real 1,988-file Go corpus (bettercap).
import { Database } from "bun:sqlite"
import { writeFileSync } from "node:fs"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../src/intelligence/health/health-provider"
import { BrainDatabase } from "../../../../src/brain/database"

const root = "<corpus-root>/bettercap"
const pid = getProjectId(root)
const dbPath = BrainDatabase.getDbPath(pid as any)
const db = new Database(dbPath, { readonly: true })
const one = (q: string) => (db.query(q).get(pid) as any).n

const report: any = await getUnifiedHealth(pid, root, { freshness: "complete", integrity: true } as any)
const c = report.counts

const dbCounts = {
  files: one("SELECT COUNT(*) n FROM brain_file WHERE project_id=?"),
  symbols: one("SELECT COUNT(*) n FROM brain_symbol WHERE project_id=?"),
  relationships: one("SELECT COUNT(*) n FROM brain_relationship WHERE project_id=?"),
  imports: one("SELECT COUNT(*) n FROM brain_import WHERE project_id=?"),
  syntaxErrors: one("SELECT COUNT(*) n FROM brain_file WHERE project_id=? AND COALESCE(has_syntax_errors,0)=1"),
  recordedParseFailures: one("SELECT COUNT(*) n FROM brain_file WHERE project_id=? AND error_report IS NOT NULL"),
  embeddingRows: one("SELECT COUNT(*) n FROM brain_semantic_embedding WHERE project_id=?"),
}
const statusRow = db.query("SELECT total_files, indexed_files, status FROM brain_index_status WHERE project_id=?").get(pid) as any

const checks = [
  ["counts.files", c.files, dbCounts.files],
  ["counts.symbols", c.symbols, dbCounts.symbols],
  ["counts.relationships", c.relationships, dbCounts.relationships],
  ["counts.imports", c.imports, dbCounts.imports],
  ["counts.syntaxErrors", c.syntaxErrors, dbCounts.syntaxErrors],
  ["counts.recordedParseFailures", c.recordedParseFailures, dbCounts.recordedParseFailures],
  ["embeddings.total", report.embeddings.total, dbCounts.embeddingRows],
  ["freshness.checked", report.freshness.checked, dbCounts.files],
  ["indexStatus.indexedFiles", report.indexStatus.indexedFiles, statusRow?.indexed_files],
  ["indexStatus.totalFilesDiscovered", report.indexStatus.totalFilesDiscovered, statusRow?.total_files],
  ["counts.syntaxErrorFiles.length", c.syntaxErrorFiles.length, dbCounts.syntaxErrors],
  ["counts identity (syntax+declared+unexplained=recorded)", c.syntaxErrors + c.declaredDialectParseWarnings + c.unexplainedParseFailures, c.recordedParseFailures],
].map(([label, rep, dbs]) => ({ label, report: rep, db: dbs, agree: rep === dbs }))

const out = {
  corpus: { root, dbPath: path.relative(process.cwd(), dbPath) },
  healthStatus: report.healthStatus,
  disparities: checks.filter((x) => !x.agree),
  allAgree: checks.every((x) => x.agree),
  checks,
  renderedHead: formatUnifiedHealth(report).split("\n").slice(0, 8),
}
console.log(JSON.stringify(out, null, 1))
writeFileSync(path.resolve("validation/tools/bb_health/evidence/hlth-db-crosscheck.json"), JSON.stringify(out, null, 1))
process.exit(0)
