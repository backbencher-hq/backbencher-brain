// THE healthy FIXTURE MATRIX.
//
// `bb_health` is what an agent calls to decide whether it can trust the index at
// all. That makes the `healthy`/`healthStatus` pair the single most load-bearing
// output in the tool — so it is exercised across the states a real store reaches,
// and for each state the matrix records what the answer WAS and whether the
// documented rule JUSTIFIES it. Any disagreement between the boolean, the prose
// and the documented rule is a defect, not a nuance.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../src/intelligence/health/health-provider"

const rows: any[] = []
const record = (state: string, report: any, opts: any, justified: string, agrees: boolean) => {
  rows.push({
    state,
    options: opts,
    healthStatus: report.healthStatus,
    healthy: report.healthStatus === "undetermined" ? null : report.healthStatus === "healthy",
    verdict: report.integrity?.verdict ?? null,
    errorSeverityWarnings: report.warnings.filter((w: any) => w.severity === "error").map((w: any) => w.code),
    cliWouldExit1: report.healthStatus === "unhealthy",
    documentedRuleJustifies: justified,
    agrees,
    files: report.counts.files,
    warnings: report.warnings.map((w: any) => w.code),
  })
}

async function makeFixture(n: number, opts: { dirs?: string[] } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "bb-fx-"))
  const dirs = opts.dirs ?? ["src"]
  for (const d of dirs) mkdirSync(path.join(root, d), { recursive: true })
  for (let i = 0; i < n; i++) {
    writeFileSync(path.join(root, dirs[i % dirs.length], `f${String(i).padStart(3, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
  }
  const pid = getProjectId(root)
  await indexProjectParallel(pid as any, root, {})
  return { root, pid }
}
const drop = (root: string, pid: string) => {
  try { rmSync(path.dirname(BrainDatabase.getDbPath(pid as any)), { recursive: true, force: true }) } catch {}
  rmSync(root, { recursive: true, force: true })
}

// ── 1. EMPTY / UNINDEXED index ────────────────────────────────────────────
{
  const root = mkdtempSync(path.join(tmpdir(), "bb-fx-empty-"))
  mkdirSync(path.join(root, "src"), { recursive: true })
  writeFileSync(path.join(root, "src", "a.ts"), "export const a = 1\n")
  const pid = getProjectId(root)
  const r: any = await getUnifiedHealth(pid, root, {})
  record("empty / unindexed", r, {}, "EMPTY_INDEX is an error-severity finding, so the documented rule makes it unhealthy — reading 'no data' as 'no problems' is the defect class this lane closes", r.healthStatus === "unhealthy" && r.warnings.some((w: any) => w.code === "EMPTY_INDEX"))
  drop(root, pid)
}

// ── 2. COMPLETE, clean index ──────────────────────────────────────────────
{
  const { root, pid } = await makeFixture(12)
  const def: any = await getUnifiedHealth(pid, root, {})
  record("complete, default call (no battery)", def, {}, "no battery ran, so no verdict exists: the documented rule makes this UNDETERMINED, never a pass", def.healthStatus === "undetermined")
  const withIntegrity: any = await getUnifiedHealth(pid, root, { integrity: true })
  record("complete, integrity:true", withIntegrity, { integrity: true }, "the battery ran and a verdict exists; healthy is reachable only here", withIntegrity.healthStatus !== "undetermined")
  drop(root, pid)
}

// ── 3. DELIBERATE SKIP (fully explained shortfall) ────────────────────────
{
  const { root, pid } = await makeFixture(10)
  const raw = await BrainDatabase.getRawInstance(pid as any)
  raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=?, performance_stats=? WHERE project_id=?").run(
    10, 9, "complete", JSON.stringify({ runs: [{ counts: { skippedFiles: 1, unchangedFiles: 0, errorFiles: 0 } }] }), pid)
  const r: any = await getUnifiedHealth(pid, root, {})
  record("deliberate skip (explained)", r, {}, "an explained skip is NOT a lost write: derivedStatus complete, SKIPPED_FILES is a warning, so it must not flip health", r.healthStatus === "undetermined" && !r.warnings.some((w: any) => w.severity === "error"))
  drop(root, pid)
}

// ── 4. UNEXPLAINED SHORTFALL ──────────────────────────────────────────────
{
  const { root, pid } = await makeFixture(10)
  const raw = await BrainDatabase.getRawInstance(pid as any)
  raw.prepare("UPDATE brain_index_status SET total_files=?, indexed_files=?, status=?, performance_stats=? WHERE project_id=?").run(
    10, 7, "complete", JSON.stringify({ runs: [{ counts: { skippedFiles: 0, unchangedFiles: 0, errorFiles: 0 } }] }), pid)
  const r: any = await getUnifiedHealth(pid, root, {})
  record("unexplained shortfall", r, {}, "INCOMPLETE_INDEX is error-severity, so the documented rule makes it unhealthy even on the cheap path", r.healthStatus === "unhealthy" && r.warnings.some((w: any) => w.code === "INCOMPLETE_INDEX"))
  drop(root, pid)
}

// ── 5. FILES DELETED FROM DISK (majority) ─────────────────────────────────
{
  const { root, pid } = await makeFixture(20)
  for (let i = 0; i < 15; i++) rmSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), { force: true })
  const r: any = await getUnifiedHealth(pid, root, { freshness: "complete" })
  record("75% of files deleted from disk", r, { freshness: "complete" }, "HLTH-002: a majority-gone corpus is an ERROR-severity finding, so it must read unhealthy", r.healthStatus === "unhealthy" && r.warnings.some((w: any) => w.code === "STALE_FILES" && w.severity === "error"))
  drop(root, pid)
}

// ── 6. EMPTY FTS TABLE (a proven structural void) ─────────────────────────
{
  const { root, pid } = await makeFixture(10)
  const raw = await BrainDatabase.getRawInstance(pid as any)
  try { raw.exec("DELETE FROM brain_symbol_fts") } catch {}
  let r: any
  try { r = await getUnifiedHealth(pid, root, { integrity: true }) } catch (e: any) { r = null }
  if (r) record("empty FTS index, integrity:true", r, { integrity: true }, "an empty FTS table on a populated store is a structural void — the documented rule says a PROVEN void is unhealthy even with no error-severity warning", r.healthStatus === "unhealthy")
  else record("empty FTS index, integrity:true", { healthStatus: "(threw)", warnings: [], counts: {}, integrity: null }, { integrity: true }, "call threw", false)
  drop(root, pid)
}

// ── 7. STALE TAINT TABLE ──────────────────────────────────────────────────
{
  const { root, pid } = await makeFixture(10)
  const raw = await BrainDatabase.getRawInstance(pid as any)
  try { raw.exec("DELETE FROM brain_security_flow") } catch {}
  let r: any
  try { r = await getUnifiedHealth(pid, root, { integrity: true }) } catch (e: any) { r = null }
  if (r) record("empty taint table, integrity:true", r, { integrity: true }, "whether an empty taint table is a void depends on whether the producer RAN; the rule is that a proven void is unhealthy and an unbuilt surface stays a warning", r.healthStatus === "unhealthy" || r.warnings.some((w: any) => /TAINT/i.test(w.code)))
  else record("empty taint table, integrity:true", { healthStatus: "(threw)", warnings: [], counts: {}, integrity: null }, { integrity: true }, "call threw", false)
  drop(root, pid)
}

console.log(JSON.stringify(rows, null, 1))
writeFileSync(path.resolve("validation/tools/bb_health/evidence/hlth-fixture-matrix.json"), JSON.stringify(rows, null, 1))
process.exit(0)
