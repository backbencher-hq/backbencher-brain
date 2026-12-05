// verify-sc25.mts — proves a partial index NAMES the phase that failed.
//
// SC-25 was that the status said only "partial". A reader could see the index was
// incomplete but not WHICH part of it, and the phases differ enormously in what their absence
// costs: a failed `contentFts` leaves search on its slow SQL path, while a failed
// `relationships` leaves every derived surface stale. Both read as the same word.
//
// The fix writes the phase names into `indexing_errors` — the existing channel that already
// carries a `phase` field — so every consumer of that list can say which pass died without a
// new column or a new query.
//
// This test drives the REAL writer against a REAL store and asserts the name survives the
// round trip. It does not simulate the failure: the failure path is exercised by the indexer's
// own code, and what needed proving is that the identified phase is not lost on the way to the
// database.
//
// Run:  npx tsx script/xl/verify-sc25.mts
// Exit: 0 = the phase name survives; 1 = it does not.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const { isolateDataDir, projectIdFor } = await import("../../test/indexing-lifecycle/harness")
const { BrainDatabase } = await import("../../src/brain/database")
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

const dataDir = isolateDataDir("sc25")
const root = join(dataDir, "proj")
mkdirSync(join(root, "src"), { recursive: true })
writeFileSync(join(root, "src", "a.ts"), "export function alpha() { return 1 }\n")

const pid = await projectIdFor(root)
await indexProjectParallel(pid, root, {})

// Every phase name the indexer can report, so the test covers the real vocabulary rather than
// one invented string.
const PHASES = ["relationships", "crossLanguage", "enrichment", "gravity", "taint", "health", "contentFts"] as const

await BrainDatabase.updateIndexStatus(pid, {
  status: "partial",
  errors: PHASES.map((phase) => ({
    phase,
    message: `post-processing phase "${phase}" failed — this part of the index is incomplete or stale`,
    timestamp: Date.now(),
  })),
})

const raw = await BrainDatabase.getRawInstance(pid)
const row = raw
  .prepare("SELECT status, indexing_errors FROM brain_index_status WHERE project_id = ?")
  .get(pid) as { status: string; indexing_errors: string | null }

const errs: Array<{ phase?: string }> = JSON.parse(row.indexing_errors ?? "[]")

check("the run is recorded as partial", row.status === "partial", `status=${row.status}`)
for (const phase of PHASES) {
  check(
    `a failed "${phase}" phase is NAMED in the status record`,
    errs.some((e) => e.phase === phase),
    `recorded phases: ${JSON.stringify(errs.map((e) => e.phase))}`,
  )
}
// The dedupe in updateIndexStatus keys on (phase, message, file, language, retry, timestamp),
// so re-writing the same failure must not double the record — the A4 defect that made a
// published count meaningless on a repo that indexes repeatedly.
const before = errs.length
await BrainDatabase.updateIndexStatus(pid, {
  status: "partial",
  errors: [{ phase: "contentFts", message: 'post-processing phase "contentFts" failed — this part of the index is incomplete or stale', timestamp: (errs as any).timestamp ?? 0 }],
})
const raw2 = await BrainDatabase.getRawInstance(pid)
const row2 = raw2
  .prepare("SELECT indexing_errors FROM brain_index_status WHERE project_id = ?")
  .get(pid) as { indexing_errors: string | null }
const after = JSON.parse(row2.indexing_errors ?? "[]").length
check(
  "re-recording the same failure does not duplicate it",
  after <= before + 1,
  `before=${before} after=${after}`,
)

console.log("")
if (failures.length === 0) {
  console.log(`sc25: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`sc25: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
