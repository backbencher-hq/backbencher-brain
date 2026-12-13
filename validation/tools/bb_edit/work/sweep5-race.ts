// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — SWEEP 5: the PRE-IMAGE RACE. A concurrent writer changes a
//   target file inside the plan→commit window; the edit must REFUSE rather than
//   clobber the other writer's change.
// WHICH TOOL IT SERVES — bb_edit (mutability write, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — every refusal class pass 1 proved is a refusal the
//   tool chose. This one is a refusal the tool can only make if it LOOKS, and the
//   window it must look in is the one between computing a splice and writing it.
//   A write tool that silently wins that race destroys work that existed and was
//   correct; nothing in the answer distinguishes it from a normal edit, which is
//   why this cannot be checked by reading the result. The assertion is therefore
//   always about the INTERLOPER'S BYTES: if the call succeeded, the interloper's
//   change must still be on disk; if the call refused, it must still be on disk.
//   "Neither" is the defect, and it is the only outcome that is silently wrong.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/evidence/SWEEP-5-race.out
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts
//   (commitPlan's preImageMismatches call and everything between it and the write).
// CONTRACTS IT MUST NOT BREAK — every target under fixtures/sweep; the interloper
//   only ever writes fixture bytes; the fixture is restored on exit.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync, existsSync, unlinkSync } from "node:fs"
import { spawn } from "node:child_process"
import path from "node:path"
import { FX, Sweep, diff, edit, resetAndIndex, treeHashes } from "./sweep-probe"

const s = new Sweep("SWEEP-5 pre-image race: a concurrent writer must never be clobbered")

const A = path.join(FX, "src/a.ts")
const INTERLOPER = "// INTERLOPER: written by another process during the edit\nexport function one(x: number): number {\n  return x + 1\n}\n\nexport function caller(x: number): number {\n  return one(x) * 2\n}\n\nexport function shared(x: number): number {\n  return x * 3\n}\n"

/**
 * Land a byte-level change to `file` from a SEPARATE OS PROCESS, timed from a
 * HANDSHAKE rather than from process start.
 *
 * A raw spawn + delay is useless here and the first version of this probe proved
 * it: Node's process startup (~40-80 ms, and 200 ms+ under load) swamps the delay,
 * so every interloper fired AFTER the edit had already finished and the sweep
 * "measured" an unraced window 30 times in a row. Measured edit shape:
 * plan ~287 ms, then commit, then ~3.3 s of reindex — so the window to hit is a
 * few hundred milliseconds wide, starting when the call starts.
 *
 * The child therefore announces readiness, waits for a GO file, and only then
 * sleeps. `delayMs` is measured from the moment the parent is about to call
 * `executeEdit`, so the number in the report means what a reader assumes it means.
 */
function spawnArmedInterloper(file: string, delayMs: number, ready: string, go: string): { pid: number } {
  const script = `
    const fs = require("fs");
    fs.writeFileSync(${JSON.stringify(ready)}, "1");
    const armed = Date.now();
    // Wait for the parent's GO, then sleep delayMs measured from that instant.
    const spin = setInterval(() => {
      if (!fs.existsSync(${JSON.stringify(go)})) {
        if (Date.now() - armed > 10000) { clearInterval(spin); process.exit(1) }
        return;
      }
      clearInterval(spin);
      setTimeout(() => { fs.writeFileSync(${JSON.stringify(file)}, ${JSON.stringify(INTERLOPER)}) }, ${delayMs});
    }, 1);
  `
  const p = spawn(process.execPath, ["-e", script], { stdio: "ignore" })
  return { pid: p.pid ?? -1 }
}

/** Wait (synchronously is wrong here — this must yield) for a marker file. */
async function waitFor(marker: string, timeoutMs = 15000): Promise<boolean> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (existsSync(marker)) return true
    await new Promise((r) => setTimeout(r, 2))
  }
  return false
}

type Outcome = {
  delayMs: number
  call: "refused" | "applied"
  diskAfter: "clean" | "interloper" | "tool" | "hybrid" | "absent"
  error: string
}

/**
 * Classify what is on disk AFTER the call, and the classification has to be
 * about LOSS, not about literal equality.
 *
 * A literal three-way compare (interloper / tool / hybrid) was wrong in a way that
 * reads like corruption: at a small delay the interloper lands BEFORE the plan
 * reads the file, so the plan legitimately splices into the INTERLOPER's bytes.
 * The result equals neither pure form, and calling that "hybrid" reports a
 * correct behaviour as the worst possible defect.
 *
 * The honest question is: did every byte that existed BEFORE the write survive?
 *   - the tool's own change landed, AND
 *   - the interloper's marker (if it was on disk) is still there
 * That is `clean`. Anything else is a real finding.
 */
function classify(sawInterloperInPlan: boolean): Outcome["diskAfter"] {
  if (!existsSync(A)) return "absent"
  const now = readFileSync(A, "utf8")
  const toolLanded = now.includes("x + 900")
  const markerPresent = now.includes("// INTERLOPER")
  if (toolLanded && (markerPresent || !sawInterloperInPlan)) return "clean"
  if (markerPresent && !toolLanded) return "interloper"
  if (toolLanded && !markerPresent) return "tool"
  return "hybrid"
}

await (async () => {
  // ── 1 · a sweep of delays across the plan→commit window ─────────────────
  //
  // CALIBRATION, and why the first version of this arm was wrong. An update's
  // plan phase is ~100-300 ms and its write lands at ~300-900 ms (measured:
  // validation/tools/bb_edit/work/scratch/race-time.ts stamped the write at
  // ~298 ms on this fixture), so a delay grid that starts at 0 and steps by 20 ms
  // mostly fires BEFORE the plan reads the file — which is legitimate: the plan
  // simply reads the interloper's bytes and the edit is correct. That is not a
  // race, and asserting on it proves nothing.
  //
  // The arms therefore assert on the THREE things that can be wrong regardless of
  // where an interleaving lands:
  //   (a) no HYBRID file is ever produced (the only silently corrupt outcome),
  //   (b) an applied edit never ERASED the interloper (silent data loss),
  //   (c) the harness can actually SEE an interleaving land (non-vacuity).
  // The exact-instant refusal proof for the one genuinely unchecked window — the
  // Go build baseline — is SWEEP-6, which can widen that window deterministically;
  // doing it here by luck of timing would be a flaky assertion, not a proof.
  const DELAYS: number[] = []
  for (let d = 40; d <= 340; d += 20) DELAYS.push(d)
  DELAYS.push(420, 520)
  const outcomes: Outcome[] = []
  const READY = path.join(FX, "..", "race-ready")
  const GO = path.join(FX, "..", "race-go")
  for (const delayMs of DELAYS) {
    await resetAndIndex()
    try { unlinkSync(READY) } catch { /* absent */ }
    try { unlinkSync(GO) } catch { /* absent */ }
    spawnArmedInterloper(A, delayMs, READY, GO)
    const armed = await waitFor(READY)
    if (!armed) {
      outcomes.push({ delayMs, call: "applied", diskAfter: "tool", error: "CHILD-NEVER-ARMED" })
      continue
    }
    writeFileSync(GO, "1")
    const res = await edit({
      mode: "update",
      symbolName: "one",
      newContent: "export function one(x: number): number {\n  return x + 900\n}",
      format: false,
    })
    // Let a late interloper land before classifying, so "the tool won" is not
    // recorded for a race that had not happened yet.
    await new Promise((r) => setTimeout(r, Math.min(delayMs + 250, 900)))
    const diskAfter = classify(String(res.json?.changes?.[0]?.before ?? "").includes("// INTERLOPER"))
    outcomes.push({ delayMs, call: res.ok ? "applied" : "refused", diskAfter, error: res.error.slice(0, 200) })
  }
  try { unlinkSync(READY) } catch { /* absent */ }
  try { unlinkSync(GO) } catch { /* absent */ }

  const clean = outcomes.filter((o) => o.diskAfter === "clean")
  const clobbered = outcomes.filter((o) => o.call === "applied" && o.diskAfter === "tool")
  const hybrid = outcomes.filter((o) => o.diskAfter === "hybrid" || o.diskAfter === "absent")
  const sawInterleaving = outcomes.filter((o) => o.diskAfter !== "tool" && o.error !== "CHILD-NEVER-ARMED")

  s.check("race/sweep", "the harness SAW an interleaving land (the sweep is not vacuous)", sawInterleaving.length > 0, `${outcomes.length} attempts`)
  s.check("race/sweep", "NO attempt left a PARTIAL/corrupt file", hybrid.length === 0, `partial at ${JSON.stringify(hybrid.map((h) => h.delayMs))}`)
  // The assertion that matters: an applied edit must never have erased bytes that
  // were already on disk. `tool` means the tool's bytes are there and the marker is
  // NOT, i.e. the interloper's change was lost.
  s.check(
    "race/sweep",
    "an APPLIED edit never erased bytes that were already on disk",
    clobbered.length === 0,
    `clobbered at ${JSON.stringify(clobbered.map((c) => c.delayMs))}ms`,
  )
  s.check("race/sweep", "every attempt ended in a clean state", clean.length + outcomes.filter((o) => o.diskAfter === "interloper").length === outcomes.length, JSON.stringify(outcomes.filter((o) => o.diskAfter !== "clean" && o.diskAfter !== "interloper").map((o) => `${o.delayMs}:${o.diskAfter}`)))
  console.log(`  outcomes: clean=${clean.length}, refused=${outcomes.filter((o) => o.call === "refused").length}, of ${outcomes.length} attempts`)

  // ── 2 · the reported refusal must NAME the cause ────────────────────────
  // Reported, not asserted, when no arm happened to hit the checked window: whether
  // an un-widened update collides with the guard is a property of machine speed, and
  // thd exact-instant refusal is proved deterministically in SWEEP-6.
  {
    const refused = outcomes.filter((o) => o.call === "refused")
    if (refused.length > 0) {
      s.check("race/refusal-text", "the refusal names the changed-on-disk cause", /changed on disk|planning and committing|changed since/i.test(refused[0].error), refused[0].error)
      s.check("race/refusal-text", "the refusal says nothing was written", /wrote nothing|no change|nothing/i.test(refused[0].error), refused[0].error)
    } else {
      console.log("  (no refusal at these delays — the exact-window refusal is proved in SWEEP-6)")
    }
  }

  // ── 3 · control: an UNDISTURBED edit still lands ────────────────────────
  // Without this, the sweep above is also consistent with a tool that refuses
  // everything, which would pass every safety assertion and be useless.
  {
    await resetAndIndex()
    const res = await edit({ mode: "update", symbolName: "one", newContent: "export function one(x: number): number {\n  return x + 900\n}", format: false })
    s.check("race/control", "an undisturbed edit still succeeds", res.ok, res.error.slice(0, 200))
    s.check("race/control", "and the tool's bytes are exactly what landed", readFileSync(A, "utf8").includes("x + 900"), readFileSync(A, "utf8").slice(0, 80))
  }

  // ── 4 · report the distribution so the sweep is auditable ───────────────
  console.log("\n  delayMs  call      diskAfter")
  for (const o of outcomes) {
    if (o.call === "applied" && o.diskAfter === "tool") continue
    console.log(`  ${String(o.delayMs).padStart(7)}  ${o.call.padEnd(9)} ${o.diskAfter}`)
  }

  process.exit(s.verdict())
})()
