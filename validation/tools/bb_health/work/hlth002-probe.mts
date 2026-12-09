// HLTH-002: does a corpus with most of its files GONE FROM DISK still read healthy?
//
// The claim: 22,565 of 36,985 files deleted from disk still reads healthy:true and
// only warns. This builds the shape at small scale: index N files, delete a
// majority of them, then ask the two questions that decide whether the data can
// be trusted - `healthy`/`healthStatus` and the CLI exit code.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { getUnifiedHealth } from "../../../../src/intelligence/health/health-provider"

const root = mkdtempSync(path.join(tmpdir(), "bb-hlth002-"))
mkdirSync(path.join(root, "src"), { recursive: true })
const N = 40
for (let i = 0; i < N; i++) {
  writeFileSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
}
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})

const scenarios = [
  { label: "nothing deleted", deleteCount: 0 },
  { label: "3 of 40 deleted (7.5%)", deleteCount: 3 },
  { label: "25 of 40 deleted (62.5%)", deleteCount: 25 },
  { label: "39 of 40 deleted (97.5%)", deleteCount: 39 },
]
for (const s of scenarios) {
  // restore all, then delete this scenario's count
  for (let i = 0; i < N; i++) {
    const p = path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`)
    writeFileSync(p, `export function fn${i}(): number {\n  return ${i}\n}\n`)
  }
  for (let i = 0; i < s.deleteCount; i++) rmSync(path.join(root, "src", `f${String(i).padStart(3, "0")}.ts`), { force: true })

  for (const integrity of [false, true]) {
    const r: any = await getUnifiedHealth(pid, root, { integrity, freshness: "complete" } as any)
    const errW = r.warnings.filter((w: any) => w.severity === "error")
    const errC = (r.integrity?.checks ?? []).filter((c: any) => c.status === "error")
    const missingCheck = (r.integrity?.checks ?? []).find((c: any) => c.name === "Files Missing from Disk")
    console.log(JSON.stringify({
      scenario: s.label,
      integrity,
      files: r.counts.files,
      healthStatus: r.healthStatus,
      healthy: r.healthStatus === "undetermined" ? null : r.healthStatus === "healthy",
      cliWouldExit1: errW.length > 0,
      missingCheckStatus: missingCheck?.status ?? null,
      missingCheckValue: missingCheck?.value ?? null,
      missingCheckTotal: missingCheck?.total ?? null,
      errorWarnings: errW.map((w: any) => w.code),
      errorChecks: errC.map((c: any) => c.name),
      staleWarning: r.warnings.find((w: any) => w.code === "STALE_FILES")?.message?.slice(0, 130) ?? null,
    }))
  }
}
rmSync(path.dirname(BrainDatabase.getDbPath(pid as any)), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
