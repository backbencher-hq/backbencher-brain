// HLTH-003: does isIncomplete contradict derivedStatus on a fully-explained skip?
// Fixture: a real index, then brain_index_status rewritten to the shape a run
// records when it SKIPPED a file by rule (skippedFiles explains the whole gap).
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../src/intelligence/health/health-provider"

const root = mkdtempSync(path.join(tmpdir(), "bb-hlth003-"))
mkdirSync(path.join(root, "src"), { recursive: true })
for (let i = 0; i < 10; i++) {
  writeFileSync(path.join(root, "src", `f${i}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
}
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})
const raw = await BrainDatabase.getRawInstance(pid as any)

const text = `the last index run found 10 files and wrote 9: 1 file(s) were deliberately SKIPPED`

const scenarios = [
  { name: "deliberate-skip (fully explained)", total: 10, indexed: 9, skipped: 1, unchanged: 0, status: "complete" },
  { name: "write-failure (unexplained)",        total: 10, indexed: 9, skipped: 0, unchanged: 0, status: "complete" },
  { name: "mixed",                              total: 10, indexed: 7, skipped: 1, unchanged: 0, status: "complete" },
  { name: "unchanged files (also explained)",   total: 10, indexed: 9, skipped: 0, unchanged: 1, status: "complete" },
]
for (const s of scenarios) {
  raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=?, performance_stats=? WHERE project_id=?")
    .run(s.total, s.indexed, s.status, JSON.stringify({ runs: [{ counts: { skippedFiles: s.skipped, unchangedFiles: s.unchanged, errorFiles: 0 } }] }), pid)
  const r: any = await getUnifiedHealth(pid, root, {})
  const line = formatUnifiedHealth(r).split("\n").find((l: string) => l.startsWith("index:")) ?? ""
  console.log(JSON.stringify({
    scenario: s.name,
    derivedStatus: r.indexStatus.derivedStatus,
    isIncomplete: r.indexStatus.isIncomplete,
    shortfallCause: r.indexStatus.shortfallCause,
    indexShortfall: r.indexStatus.indexShortfall,
    unexplainedShortfall: r.indexStatus.unexplainedShortfall,
    WARNINGS: r.warnings.map((w: any) => `${w.severity}:${w.code}`),
    printsINCOMPLETE: /INCOMPLETE/.test(line),
    indexLine: line.slice(0, 240),
    CONTRADICTION: r.indexStatus.isIncomplete && r.indexStatus.derivedStatus === "complete",
  }))
}
rmSync(path.dirname(BrainDatabase.getDbPath(pid as any)), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
