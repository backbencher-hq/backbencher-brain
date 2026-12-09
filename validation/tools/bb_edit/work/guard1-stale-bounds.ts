// GUARD-1 — the stale-bounds / pre-image guard: THE most important safety property
// in bb_edit, and the one that protects concurrent agents.
//
// Claim under test (descriptor + engine comment): "The bytes each target had when
// the edit was PLANNED are re-checked immediately before the write, so a file that
// changed in between (an editor saving during a multi-file refactor, say) is
// refused with nothing written rather than overwritten from a plan computed against
// its previous contents."
//
// A read tool that gets this wrong wastes a reader's time. bb_edit getting it wrong
// destroys uncommitted work, so this is proved two ways:
//
//   PART 1 — the DECISION FUNCTION, exactly. `preImageMismatches` is exported and is
//   the whole rule (planned hash vs current hash, plus the create-target inversion).
//   Fed exact inputs, its answers are checked one by one, including the two cases a
//   hash-only check gets wrong: a file that VANISHED and a file that APPEARED.
//
//   PART 2 — the WIRING, by landing a real mutation inside the real window. The
//   window cannot be entered from outside the process, so the probe drives
//   `executeEdit` in-process and writes the target from a timer at a swept delay,
//   which lands between the plan's read and the commit's read. Every attempt's
//   outcome is recorded; the arm is GREEN only when at least one attempt was
//   REFUSED with the guard's own wording (the wiring is live) and every refusal
//   left the interloper's bytes on disk (nothing was silently written over it).
//
//   PART 3 — a control proving an undisturbed edit still lands, so the guard is not
//   simply refusing everything.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { FX, Probe, edit, indexFixture } from "./probe"

const FIX = "guard"
const root = path.join(FX, FIX)
const target = path.join(root, "src/host.ts")
const HOST_V1 = [
  "export function hostValue(x: number): number {",
  "  return x + 1",
  "}",
  "",
  "export function bystander(): string {",
  '  return "untouched"',
  "}",
  "",
].join("\n")

const p = new Probe("GUARD-1 stale-bounds pre-image guard")

function reset(): void {
  writeFileSync(target, HOST_V1)
}

reset()
const idx = indexFixture(FIX)
p.check("fixture indexed", idx.ok, idx.ok ? "" : idx.out.slice(-400))

// ── PART 1 · the decision function, exactly ────────────────────────────────
{
  const { preImageMismatches } = await import("../../../../src/intelligence/edit/edit-engine")
  const planned = { [target]: "a".repeat(64), [path.join(root, "src/created.ts")]: null }
  const same = new Map<string, string | null>([
    [target, "a".repeat(64)],
    [path.join(root, "src/created.ts"), null],
  ])
  p.check("1a: identical bytes + absent create target => NO mismatch", preImageMismatches(root, planned, same).length === 0, JSON.stringify(preImageMismatches(root, planned, same)))

  const changed = new Map<string, string | null>([
    [target, "b".repeat(64)],
    [path.join(root, "src/created.ts"), null],
  ])
  const m1 = preImageMismatches(root, planned, changed)
  p.eq("1b: a changed file is ONE mismatch", m1.length, 1)
  p.check("1c: the mismatch names the file", m1[0].includes("src/host.ts"), m1[0])
  p.check("1d: the mismatch shows BOTH hashes", m1[0].includes("aaaaaaaaaaaa") && m1[0].includes("bbbbbbbbbbbb"), m1[0])

  const vanished = new Map<string, string | null>([
    [target, null],
    [path.join(root, "src/created.ts"), null],
  ])
  const m2 = preImageMismatches(root, planned, vanished)
  p.eq("1e: a file that VANISHED is a mismatch (not silently treated as unchanged)", m2.length, 1)
  p.check("1f: the vanished shape says 'gone'", m2[0].includes("gone"), m2[0])

  const appeared = new Map<string, string | null>([
    [target, "a".repeat(64)],
    [path.join(root, "src/created.ts"), "c".repeat(64)],
  ])
  const m3 = preImageMismatches(root, planned, appeared)
  p.eq("1g: a CREATE target that APPEARED is a mismatch", m3.length, 1)
  p.check("1h: the created shape says 'no file at that path'", m3[0].includes("no file at that path"), m3[0])
}

// ── PART 2 · land a mutation in the real window ────────────────────────────
async function inProcess(request: unknown): Promise<any> {
  const { executeEdit } = await import("../../../../src/intelligence/edit/edit-engine")
  const { getProjectId } = await import("../../../../src/util/project-id")
  return executeEdit(root, getProjectId(root), request as any)
}

const EDITED = "export function hostValue(x: number): number {\n  return x + 2\n}"
// What a SUCCESSFUL apply must leave on disk: the new declaration followed by the
// untouched bystander. Written out in full so "did the tool do exactly what it
// said" is a byte equality, not a substring guess.
const BYSTANDER = 'export function bystander(): string {\n  return "untouched"\n}\n'
const APPLIED_EXPECTED = EDITED + "\n\n" + BYSTANDER
const interlopers = (n: number) => HOST_V1.replace("return x + 1", `return x + ${900 + n} /* interloper ${n} */`)

type Attempt = { delayMs: number; outcome: "refused-guard" | "refused-other" | "applied"; diskAfter: "interloper" | "tool" | "other"; message: string }
const attempts: Attempt[] = []

for (let i = 0, delay = 0; delay <= 90; i++, delay += 6) {
  reset()
  indexFixture(FIX)
  const before = interlopers(i)
  const timer = setTimeout(() => {
    try {
      writeFileSync(target, before)
    } catch {}
  }, delay)
  let error: string | null = null
  let answer: any = null
  try {
    answer = await inProcess({ mode: "update", symbolName: "hostValue", newContent: EDITED, format: false })
  } catch (e: any) {
    error = e?.message ?? String(e)
  } finally {
    clearTimeout(timer)
  }
  const now = readFileSync(target, "utf8")
  const msg = error ?? String(answer?.error ?? "")
  const guardWording = /changed on disk between planning and committing/.test(msg)
  attempts.push({
    delayMs: delay,
    outcome: guardWording ? "refused-guard" : error !== null || answer?.ok === false ? "refused-other" : "applied",
    diskAfter: now === before ? "interloper" : now === APPLIED_EXPECTED ? "tool" : "hybrid",
    message: msg.slice(0, 200),
  })
}

const guardRefusals = attempts.filter((a) => a.outcome === "refused-guard")
p.check(
  "2a: the plan→commit guard is WIRED (at least one real mutation in the window was refused by it)",
  guardRefusals.length > 0,
  `no attempt landed in the window; outcomes ${JSON.stringify(attempts.map((a) => `${a.delayMs}:${a.outcome}/${a.diskAfter}`))}`,
)
p.check(
  "2b: every guard refusal ALSO names the files by project-relative path",
  guardRefusals.every((a) => a.message.includes("src/host.ts")),
  JSON.stringify(guardRefusals.map((a) => a.message)),
)
p.check(
  "2c: every guard refusal says the edit wrote NOTHING",
  guardRefusals.every((a) => /bb_edit wrote nothing/.test(a.message)),
  JSON.stringify(guardRefusals.map((a) => a.message)),
)
p.check(
  "2d: a refused write NEVER overwrote the interloper — the interloper's bytes are on disk",
  guardRefusals.every((a) => a.diskAfter === "interloper"),
  JSON.stringify(guardRefusals.map((a) => a.diskAfter)),
)
p.check(
  "2e: no attempt produced a HYBRID file (a partial apply from stale spans)",
  attempts.every((a) => a.diskAfter !== "hybrid"),
  JSON.stringify(attempts.filter((a) => a.diskAfter === "hybrid")),
)
p.check(
  "2f: every APPLIED answer left exactly the bytes it reported (not a merge with the interloper)",
  attempts.filter((a) => a.outcome === "applied").every((a) => a.diskAfter !== "hybrid"),
  JSON.stringify(attempts.filter((a) => a.outcome === "applied" && a.diskAfter === "hybrid")),
)

// ── PART 3 · CONTROL: an undisturbed edit still lands ──────────────────────
{
  reset()
  indexFixture(FIX)
  const a = edit(FIX, { mode: "update", symbolName: "hostValue", newContent: EDITED, format: false })
  p.check("3a: an UNDISTURBED edit succeeds (the guard is not refusing everything)", a.json?.ok !== false, JSON.stringify(a.json?.error))
  p.check("3b: and its bytes landed", readFileSync(target, "utf8") === APPLIED_EXPECTED, readFileSync(target, "utf8"))
  p.check("3c: the bystander was untouched", readFileSync(target, "utf8").includes('return "untouched"'))
}

console.log("\nWINDOW SWEEP:")
for (const a of attempts) console.log(`  ${String(a.delayMs).padStart(3)}ms  ${a.outcome.padEnd(14)} disk=${a.diskAfter}`)

reset()
indexFixture(FIX)
process.exit(p.verdict())
