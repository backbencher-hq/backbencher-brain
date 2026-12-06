// verify-sc25-phase.mts — a status that says "partial" must say WHICH part.
//
// SC-25 WAS MARKED FIXED AND REACHED TWO OF FOUR WRITERS, AND ZERO OF TWO READERS.
//
// The row's own claim: "a `partial` index said only 'partial' — not WHICH phase died."
// The first fix taught the post-processing failure branch to record `phase` in
// `indexing_errors`. It left alone:
//
//   writers  src/ast/parallel-indexer.ts:10216  the post-parse REPERSIST — decides "partial"
//            from `phases.postProcessingPhases`, then passes only `stats.structuredErrors`,
//            so a parse-clean run that died in post-processing records `partial` with an
//            EMPTY error list. Its own comment describes the overwrite it still performs.
//   writers  src/ast/parallel-indexer.ts:12181  the bounded arm — writes `{status:"partial"}`
//            with no reason at all.
//   readers  brain-index-health.ts   reported `parsed.length` only.
//   readers  health-provider.ts      reported `parsed.length` only.
//
// The live store showed the exact symptom: `status=partial, indexing_errors=[]`.
//
// THIS TEST ASSERTS THE WHOLE CHAIN, because a writer that records the phase and a reader
// that drops it is the same defect as neither doing it:
//   1. every writer that sets status "partial" also carries a phase-bearing errors argument;
//   2. the reader SURFACES a phase name when one is recorded (behavioural, on a seeded store).
//
// Run:  npx tsx script/xl/verify-sc25-phase.mts
// Exit: 0 = partial always names its part, from writer to user.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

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

// ── 1. Every "partial" writer must carry a phase ───────────────────────────
console.log("SC-25 — every writer of status 'partial' records WHICH phase failed")
{
  const src = readFileSync(join(ROOT, "src/ast/parallel-indexer.ts"), "utf8")
  const lines = src.split("\n")

  // Every site that sets the status to partial, however it is spelled.
  const sites: Array<{ line: number; context: string }> = []
  lines.forEach((l, i) => {
    if (/status:\s*"partial"/.test(l) || /status:\s*"partial"\s*\}\)/.test(l) || /\{\s*status:\s*"partial"\s*\}/.test(l)) {
      // The neighbourhood: a writer is judged by what it passes alongside the status.
      // Context must look BACKWARDS too: a writer declares which kind of partial it is in the
      // comment ABOVE it, and starting the window at the status line missed that.
      sites.push({
        line: i + 1,
        context: lines.slice(Math.max(0, i - 14), Math.min(lines.length, i + 26)).join("\n"),
      })
    }
  })

  check("there is at least one partial writer to judge", sites.length > 0, "found none — the arm would be vacuous")

  // TWO KINDS OF "partial", and only one of them can name a phase:
  //   · FAILED partial   — something ran and died. It must say WHAT.
  //   · NOT-YET partial  — the derived half has not run at all (the honest status a run
  //                        publishes between parse and post-processing). There is no failed
  //                        phase to name, and inventing one would be a fabrication.
  // A writer is judged by which kind it is, declared in its own comment. The first version of
  // this check required a phase from BOTH and flagged the honest one — the false positive that
  // teaches a reader to ignore a gate.
  const isNotYet = (ctx: string) => /has not\s+(?:yet\s+)?run|not run yet|derived half has not/i.test(ctx)
  const failedWriters = sites.filter((s) => !isNotYet(s.context))
  const offenders = failedWriters.filter((s) => !/phase/.test(s.context))
  check(
    "every FAILED partial names its phase",
    offenders.length === 0,
    offenders.length > 0
      ? `${offenders.length} of ${failedWriters.length} failed-partial writer(s) do not name a phase (lines ${offenders.map((o) => o.line).join(", ")})`
      : undefined,
  )
  check(
    "the not-yet-partial state is distinguishable from a failure",
    sites.length - failedWriters.length > 0,
    "no writer publishes the honest pre-phase status — a crash before the derived half would then look like a failure",
  )

  // The specific defect: a writer that decides "partial" FROM a failed phase but passes only
  // parse errors. This is the shape at :10216, and it is what made a phase failure arrive as
  // an empty error list.
  const decidesFromPhase = /postProcessingPhases\?\.some\(\(p\) => p\.outcome === "failed"\)/.test(src)
  check("the repersist still decides partial from the phase outcome", decidesFromPhase, "the decision was removed")

  // The bounded arm must not write a bare status.
  const bareWrites = [...src.matchAll(/updateIndexStatus\([^)]*\{\s*status:\s*"partial"\s*\}\)/g)]
  check(
    "no writer sets 'partial' with no reason at all",
    bareWrites.length === 0,
    `${bareWrites.length} bare write(s) — a status with no evidence cannot be acted on`,
  )
}

// ── 2. The reader must SURFACE the phase ───────────────────────────────────
console.log("")
console.log("SC-25 — the reader names the phase instead of counting errors")
{
  const health = readFileSync(join(ROOT, "src/brain/brain-index-health.ts"), "utf8")
  check(
    "the health reader extracts `phase` from the recorded errors",
    /e\?\.phase|\.phase\b/.test(health) && /post-processing phase\(s\) failed/.test(health),
    "the reader still reports only a length — a named phase would be dropped on the way to the user",
  )
  check(
    "the reader does not reduce the errors to a bare count",
    !/return n \? ` — \$\{n\} file\(s\) errored during the run` : ""/.test(health),
    "the old length-only return is still present",
  )
}

// ── 3. Behavioural: a seeded partial store surfaces its phase ──────────────
console.log("")
console.log("SC-25 — a store recorded as partial NAMES the failed phase to the user")
{
  const dataDir = mkdtempSync(join(os.tmpdir(), "sc25-"))
  delete process.env.BB_EMBEDDING_API_KEY
  const work = join(ROOT, ".xf-sc25")
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  writeFileSync(join(work, "a.ts"), "export const a = 1\n")

  const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
  isolateDataDir("sc25")
  const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
  const projectId = await projectIdFor(work)
  await indexProjectParallel(projectId, work, {})
  const db = await rawDb(projectId)

  // Seed a partial status carrying a NAMED phase failure — the shape a real failed phase writes.
  // Update the EXISTING row rather than inserting: the schema has NOT NULL columns
  // (indexing_version among them) that the indexer fills, and a synthetic insert has to invent
  // them — inventing schema facts in a test is how a test becomes a fiction.
  db.prepare(
    `UPDATE brain_index_status SET status = 'partial', indexing_errors = ?, time_updated = ? WHERE project_id = ?`,
  ).run(
    JSON.stringify([
      { phase: "crossLanguage", message: "post-processing phase \"crossLanguage\" failed", timestamp: Date.now() },
    ]),
    Date.now(),
    projectId,
  )
  const seeded = db.prepare(`SELECT status FROM brain_index_status WHERE project_id = ?`).get(projectId) as any
  check("the store actually holds a partial status to report on", seeded?.status === "partial", `status=${seeded?.status}`)

  const { runIndexHealthCheck } = await import("../../src/brain/brain-index-health")
  const report: any = await runIndexHealthCheck(projectId).catch(() => null)
  const text = JSON.stringify(report ?? {})
  check(
    "the health report mentions the failing check at all",
    report !== null,
    "checkIndexHealth returned nothing",
  )
  check(
    "the report names the phase that failed, not just that something did",
    /crossLanguage/.test(text),
    "the phase name is absent from the report — the reader dropped it",
  )

  rmSync(work, { recursive: true, force: true })
  rmSync(dataDir, { recursive: true, force: true })
}

console.log("")
if (failures.length === 0) {
  console.log(`sc25-phase: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`sc25-phase: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
