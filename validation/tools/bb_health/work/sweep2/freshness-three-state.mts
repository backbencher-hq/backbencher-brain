// ITEM 2 of the gate-5 sweep — FRESHNESS: does bb_health distinguish the three
// causes, or collapse them into one sentence? (the SYS-024 shape)
//
// Three populations that a reader will conflate if the tool lets them:
//
//   STALE       indexed AND on disk, bytes changed since indexing  -> reindex it
//   MISSING     indexed, gone from disk                            -> prune it
//   UNINDEXED   on disk, the indexer would index it, never indexed -> index it
//
// A tool that answers "3 problems" sends the operator to one remedy for three
// different faults. This probe builds each state on a real fixture and records
// exactly what bb_health says about it, in both the sampled and complete modes.
import { mkdtempSync, mkdirSync, writeFileSync, unlinkSync, rmSync, utimesSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

// SYS-018: HOME is READ-ONLY here, so the default ~/.bb cannot be opened. This
// must be set BEFORE any src/ module is imported, because the data-dir is
// resolved at module load — a late assignment silently uses ~/.bb and dies with
// ENOENT on mkdir, which reads exactly like an indexer defect.
const DATA = path.join(process.cwd(), "validation/tools/bb_health/work/sweep2/bbdata-fresh")
process.env.BB_DATA_DIR = DATA
process.env.BB_NO_AUTO_REFRESH = "1"
mkdirSync(DATA, { recursive: true })
import { getProjectId } from "../../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../../src/ast/parallel-indexer"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../../../src/intelligence/health/health-provider"
import { BrainDatabase } from "../../../../../src/brain/database"

const root = mkdtempSync(path.join(tmpdir(), "bb-sweep2-fresh-"))
mkdirSync(path.join(root, "src"), { recursive: true })

// 12 files: 4 stay fresh, 4 get edited (stale), 4 get deleted (missing),
// and 3 NEW ones are created that were never indexed (unindexed).
for (let i = 0; i < 12; i++) {
  writeFileSync(path.join(root, "src", `f${String(i).padStart(2, "0")}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)
}
const pid = getProjectId(root) as any
await indexProjectParallel(pid, root, {})

// ── create the three states ────────────────────────────────────────────────
// STALE: change the bytes AND push the mtime forward, because freshness uses an
// mtime+size fast path — an edit that preserves both reads fresh by design
// (documented trade-off). To test the STALE verdict we must exceed that fast path.
for (let i = 0; i < 4; i++) {
  const p = path.join(root, "src", `f${String(i).padStart(2, "0")}.ts`)
  writeFileSync(p, `export function fn${i}(x: number): number {\n  return x + ${i}\n}\n// edited out of band\n`)
  const t = new Date(Date.now() + 5000)
  utimesSync(p, t, t)
}
// MISSING: delete the indexed file from disk.
for (let i = 4; i < 8; i++) unlinkSync(path.join(root, "src", `f${String(i).padStart(2, "0")}.ts`))
// UNINDEXED: brand-new files that exist on disk and were never indexed.
for (let i = 0; i < 3; i++) writeFileSync(path.join(root, "src", `new${i}.ts`), `export function nw${i}(): number {\n  return ${i}\n}\n`)

const complete = await getUnifiedHealth(pid, root, { freshness: "complete" })
const text = formatUnifiedHealth(complete)
const line = (p: string) => text.split("\n").find((l) => l.startsWith(p)) ?? "(absent)"

console.log("=== A. the freshness line (complete census) ===")
console.log(line("freshness:"))
console.log(line("freshness why:"))
console.log("\n=== B. the structured per-file facts ===")
const f: any = complete.freshness
console.log(JSON.stringify({
  mode: f.mode, checked: f.checked, total: f.total,
  fresh: f.fresh, stale: f.stale, missing: f.missing, unresolved: f.unresolved,
  reasonCounts: f.reasonCounts ?? null,
  staleFiles: f.staleFiles, missingFiles: f.missingFiles,
}, null, 1))

console.log("\n=== C. warning codes (does each cause get its own finding?) ===")
console.log(JSON.stringify(complete.warnings.map((w: any) => ({ code: w.code, sev: w.severity }))))
for (const w of complete.warnings) {
  if (/STALE|UNINDEXED|MISSING/.test(w.code)) console.log(`  ${w.code}: ${w.message.slice(0, 300)}`)
}

// ── D. THE THREE-STATE QUESTION, asked directly ────────────────────────────
// Is a file that is ON DISK but NEVER INDEXED reported anywhere as its own fact?
console.log("\n=== D. the UNINDEXED population (on disk, never indexed) ===")
console.log("  default report mentions 'unindexed':", /unindexed/i.test(text))
console.log("  checkUnindexed line:", line("unindexed:"))
const withScan = await getUnifiedHealth(pid, root, { checkUnindexed: true })
const scanText = formatUnifiedHealth(withScan)
console.log("  WITH checkUnindexed -> line:", scanText.split("\n").find((l) => l.startsWith("unindexed:")) ?? "(absent)")
console.log("  unindexed struct:", JSON.stringify((withScan as any).unindexed))

// ── E. `paths` five-state on the same three populations ────────────────────
console.log("\n=== E. `paths` five-state answer ===")
const named = await getUnifiedHealth(pid, root, {
  paths: [
    "src/f08.ts",   // untouched -> fresh
    "src/f00.ts",   // edited    -> stale
    "src/f04.ts",   // deleted   -> gone
    "src/new0.ts",  // on disk, never indexed -> not-indexed
    "src/nope.ts",  // not on disk, never indexed -> absent
  ],
})
for (const r of (named as any).pathChecks ?? []) {
  console.log(`  ${String(r.path).padEnd(14)} ${String(r.status).padEnd(12)} reason=${r.reason}`)
}

rmSync(path.dirname(BrainDatabase.getDbPath(pid)), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)
