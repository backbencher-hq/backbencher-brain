// IDX-013 — the honesty finding, re-derived from scratch on a workspace fixture.
//
// THE DEFECT: an index the indexer itself calls `partial` (or one whose rows were
// removed behind the tool's back, with the stored status still "complete") still
// reads as a complete census in the count line. Measured shape from the row:
//
//   files=76 symbols=988 ... index: indexedFiles=120/120 status=complete
//
// The COUNT line is a census of 76 files. The STATUS line describes a record
// that says 120/120 COMPLETE. Neither line says they describe different stores,
// and the only qualifier in the report is on a line a reader is not told to
// connect to the counts.
//
// THIS PROBE REPRODUCES THE SHAPE DETERMINISTICALLY, without a kill:
//   1. build a real 120-file index (validation/tools/bb_index/fixtures/big)
//   2. delete half the file rows behind the tool's back (the shape IDX-005's
//      halfstate probe reaches by SIGKILL, made reproducible)
//   3. ask bb_health and read BOTH lines it prints
//   4. repeat with brain_index_status.status = "partial" (the shape the
//      indexer itself produces when a run is cut short)
//
// It asserts nothing yet; it MEASURES. The gate (script/m64) asserts.
import { mkdirSync, rmSync, existsSync, cpSync } from "node:fs"
import path from "node:path"
import Database from "better-sqlite3"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../src/intelligence/health/health-provider"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const SRC_FIX = path.join(REPO, "validation/tools/bb_index/fixtures/big")
// Workspace fixture, never /tmp (wiped between calls on this machine).
const WORK = path.join(REPO, "validation/tools/bb_health/work/idx013-fx")
const DATA = path.join(REPO, "validation/tools/bb_health/work/idx013-data")

const report = (r: any, label: string) => {
  const text = formatUnifiedHealth(r)
  const lines = text.split("\n")
  const countLine = lines.find((l: string) => l.startsWith("files=")) ?? "(no count line)"
  const indexLine = lines.find((l: string) => l.startsWith("index:")) ?? "(no index line)"
  console.log(`\n── ${label} ──`)
  console.log(`  COUNT : ${countLine}`)
  console.log(`  STATUS: ${indexLine.slice(0, 400)}`)
  console.log(`  healthStatus=${r.healthStatus} healthy=${JSON.stringify(r.healthy ?? null)}`)
  console.log(`  warning codes: ${JSON.stringify((r.warnings ?? []).map((w: any) => `${w.severity}:${w.code}`))}`)
  return { text, countLine, indexLine }
}

const main = async () => {
  if (!existsSync(SRC_FIX)) throw new Error(`fixture missing: ${SRC_FIX}`)
  rmSync(WORK, { recursive: true, force: true })
  rmSync(DATA, { recursive: true, force: true })
  mkdirSync(WORK, { recursive: true })
  mkdirSync(DATA, { recursive: true })
  cpSync(SRC_FIX, WORK, { recursive: true })
  process.env.BB_DATA_DIR = DATA
  process.env.BB_NO_AUTO_REFRESH = "1"

  const pid = getProjectId(WORK) as any
  console.log(`fixture=${WORK}\ndataDir=${DATA}\nprojectId=${pid}`)
  await indexProjectParallel(pid, WORK, {})
  const { BrainDatabase } = await import("../../../../src/brain/database")
  const raw: any = await BrainDatabase.getRawInstance(pid)

  const storeCount = () => {
    const n = (t: string) => Number((raw.prepare(`SELECT COUNT(*) c FROM ${t} WHERE project_id = ?`).get(pid) as any)?.c ?? 0)
    return { files: n("brain_file"), symbols: n("brain_symbol"), relationships: n("brain_relationship") }
  }
  const statusRow = () => raw.prepare("SELECT status,total_files,indexed_files FROM brain_index_status WHERE project_id = ?").get(pid) as any

  console.log(`\nCLEAN STORE: ${JSON.stringify(storeCount())}  statusRow=${JSON.stringify(statusRow())}`)
  report(await getUnifiedHealth(pid, WORK, {}), "A. clean index (control)")

  // ── B: rows removed behind the tool's back; brain_index_status untouched ──
  // This is the shape IDX-013 measured: the stored record still says the run
  // wrote every file it found, and the store holds half of them.
  const allFiles = raw.prepare("SELECT id, relative_path FROM brain_file WHERE project_id = ? ORDER BY relative_path").all(pid) as any[]
  const keep = Math.floor(allFiles.length * (76 / 120))
  const drop = allFiles.slice(keep).map((r: any) => r.id)
  const marks = drop.map(() => "?").join(",")
  raw.prepare(`DELETE FROM brain_symbol WHERE file_id IN (${marks})`).run(...drop)
  raw.prepare(`DELETE FROM brain_file WHERE id IN (${marks})`).run(...drop)
  console.log(`\nHALF STORE (deleted ${drop.length} of ${allFiles.length} file rows): ${JSON.stringify(storeCount())}  statusRow=${JSON.stringify(statusRow())}`)
  report(await getUnifiedHealth(pid, WORK, {}), "B. half store, stored status still complete")

  // ── C: the indexer's own "partial" status over the same half store ───────
  raw.prepare("UPDATE brain_index_status SET status = 'partial' WHERE project_id = ?").run(pid)
  console.log(`\nPARTIAL STORE (status='partial'): ${JSON.stringify(storeCount())}  statusRow=${JSON.stringify(statusRow())}`)
  report(await getUnifiedHealth(pid, WORK, {}), "C. half store, indexer recorded status=partial")

  // ── D: shortfall recorded, status complete (a run that wrote fewer) ──────
  raw.prepare("UPDATE brain_index_status SET status = 'complete', total_files = ?, indexed_files = ? WHERE project_id = ?").run(120, 76, pid)
  console.log(`\nSHORTFALL STORE (120 discovered / 76 written, status=complete): ${JSON.stringify(storeCount())}  statusRow=${JSON.stringify(statusRow())}`)
  report(await getUnifiedHealth(pid, WORK, {}), "D. recorded 120/76, status=complete")
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
