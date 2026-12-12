// validation/tools/_sys/verify-sys015-full-regen-guard.ts — SYS-015
//
// WHAT THIS PROVES. A lane that regenerates the tool docs to refresh its OWN page
// must not be able to destroy another lane's page. That is SYS-015, and it was
// reproduced live twice (2026-12-09 by viz1, 2026-12-11 by the Lead): a bare
// `npx tsx script/verify-tool-docs.ts --write` rewrote EVERY page from the tree as
// it stood, rolling `docs/tools/bb_health.md` back from the three-state
// `healthStatus` contract to the older `healthy` boolean paragraph.
//
// THE CHECK THAT COULD HAVE FAILED, and did: it PLANTS another lane's uncommitted
// page edit, runs the FULL generator exactly as the documented command does, and
// requires the edit to SURVIVE — or the run to REFUSE and name the file. Against a
// generator without the guard the planted edit is destroyed and this exits 1.
//
// Run:
//   npx tsx validation/tools/_sys/verify-sys015-full-regen-guard.ts
// Against a PRE-FIX generator (the red proof — this is the same check, unchanged):
//   BB_SYS015_GENERATOR=validation/tools/_sys/work/prefix-generator.ts \
//     npx tsx validation/tools/_sys/verify-sys015-full-regen-guard.ts
//
// The victim is deliberately NOT bb_health. The point of the row is that the harm
// is indifferent to which tool you are working on, so the proof must too.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

const ROOT = resolve(import.meta.dirname ?? ".", "../../..")
const GENERATOR = resolve(ROOT, process.env.BB_SYS015_GENERATOR ?? "script/verify-tool-docs.ts")
const TOOLS_DIR = resolve(ROOT, "docs/tools")
const AGGREGATE = resolve(ROOT, "docs/data/public-tools.json")
const ARTIFACT = resolve(TOOLS_DIR, "bb_graph.md")
const MARKER = "<!-- SYS-015 PLANT: another lane's uncommitted page edit -->"

let checks = 0
let failed = 0
function check(label: string, ok: boolean, detail = "") {
  checks++
  if (!ok) failed++
  console.log(`${ok ? "ok  " : "FAIL"}: ${label}${detail ? ` — ${detail}` : ""}`)
}

interface Snapshot { path: string; bytes: string }
function snapshot(): Snapshot[] {
  const files = readdirSync(TOOLS_DIR).filter((name) => name.endsWith(".md")).sort()
  const shots: Snapshot[] = files.map((name) => {
    const p = resolve(TOOLS_DIR, name)
    return { path: p, bytes: readFileSync(p, "utf8") }
  })
  shots.push({ path: AGGREGATE, bytes: readFileSync(AGGREGATE, "utf8") })
  return shots
}
function restore(shots: Snapshot[]) {
  for (const shot of shots) writeFileSync(shot.path, shot.bytes)
}
function runGenerator(args: string[]): { code: number; out: string; err: string } {
  try {
    const out = execFileSync(process.execPath, ["--import", "tsx", GENERATOR, ...args], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: "pipe",
      timeout: 300_000,
      env: { ...process.env },
    })
    return { code: 0, out, err: "" }
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string }
    return { code: err.status ?? -1, out: err.stdout ?? "", err: err.stderr ?? "" }
  }
}

function main() {
  console.log(`generator: ${GENERATOR.slice(ROOT.length + 1)}`)

  // ── 1. A CLEAN tree must not fail the build. ────────────────────────────────
  // The guard has to be a safe default, not a wall: `npm run docs:generate` is the
  // habit, and a bare `--write` on a tree where nothing drifted must stay exit 0.
  const clean = runGenerator(["--write"])
  check("bare --write on a CLEAN tree exits 0 (the guard is not a wall)", clean.code === 0, `exit ${clean.code} ${clean.err.slice(0, 200)}`)

  const before = snapshot()
  const victimBefore = readFileSync(ARTIFACT, "utf8")

  try {
    // ── 2. PLANT another lane's uncommitted page edit. ───────────────────────
    writeFileSync(ARTIFACT, `${victimBefore}${MARKER}\n`)
    check("plant: victim page now carries the uncommitted edit", readFileSync(ARTIFACT, "utf8").includes(MARKER))

    // ── 3. Run the FULL generator, exactly as the documented command does. ───
    const full = runGenerator(["--write"])
    const after = readFileSync(ARTIFACT, "utf8")
    const survived = after.includes(MARKER)

    // THE ASSERTION THE ROW EXISTS FOR. Either the run refused, or it wrote and
    // the other lane's edit is still there. What must never happen is a silent
    // exit 0 that destroyed the page — that is the defect.
    check("SYS-015: another lane's uncommitted page edit SURVIVES the full run, or the run REFUSES", survived, survived ? "" : `the full --write destroyed ${ARTIFACT.slice(ROOT.length + 1)} (exit ${full.code})`)
    check("SYS-015: the full run did not report success while destroying the page", survived || full.code !== 0, `exit ${full.code}`)

    if (full.code !== 0) {
      // REFUSED path: the refusal must be actionable, and must name the blast radius.
      const text = `${full.out}\n${full.err}`
      check("refusal names SYS-015", text.includes("SYS-015"))
      check("refusal says the run is refusing a full --write", text.includes("REFUSING a full --write"))
      check("refusal names a page it would rewrite", text.includes("docs/tools/bb_graph.md"), text.slice(0, 300))
      check("refusal points at the safe single-tool form (--only)", text.includes("--only"))
      check("refusal points at the deliberate whole-tree form (--all)", text.includes("--all"))
    } else {
      check("if the full run exited 0, it must have written nothing destructive", survived)
    }

    // ── 4. NOTHING ELSE moved. A refusal must be a refusal, not a partial write. ──
    const untouched = before.filter((shot) => shot.path !== ARTIFACT)
    const moved = untouched.filter((shot) => readFileSync(shot.path, "utf8") !== shot.bytes)
    check("no other artifact was touched by the refused run", moved.length === 0, moved.map((m) => m.path.slice(ROOT.length + 1)).join(","))
  } finally {
    // Always put the tree back, even on failure: a gate that leaves the working
    // tree dirty has damaged the thing it was testing.
    restore(before)
  }

  const restored = before.every((shot) => readFileSync(shot.path, "utf8") === shot.bytes)
  check("the gate restored every artifact it touched", restored)

  // ── 5. The two forms that MUST keep working. ─────────────────────────────────
  const onlyRun = runGenerator(["--only", "bb_graph", "--write"])
  check("--only bb_graph --write still works (a lane refreshing its own page)", onlyRun.code === 0, `exit ${onlyRun.code} ${onlyRun.err.slice(0, 160)}`)

  const allRun = runGenerator(["--write", "--all"])
  check("--write --all still works (a deliberate whole-tree regeneration)", allRun.code === 0, `exit ${allRun.code} ${allRun.err.slice(0, 160)}`)
  check("--write --all names what it rewrote, so the blast radius is visible", allRun.out.includes("whole-tree regeneration requested"))

  const finalShots = before
  restore(finalShots)
  check("tree restored after the deliberate regeneration", finalShots.every((shot) => readFileSync(shot.path, "utf8") === shot.bytes))

  console.log(failed === 0 ? `SYS-015: GREEN (${checks} checks)` : `SYS-015: RED (${failed} of ${checks} checks failed)`)
  process.exit(failed === 0 ? 0 : 1)
}

main()
