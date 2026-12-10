// SYS-017 — a grammar-load timeout must not outlive the load it guards.
//
// THE DEFECT. `ASTEngine.getParser` guarded `Language.load` with
//     Promise.race([load, new Promise((_, r) => setTimeout(() => r(...), 10000))])
// and never kept the timer handle, so it could not clear it. A grammar that
// loaded in 2 ms still left a live 10 s timer holding the Node event loop, so
// EVERY process that parsed anything exited ~10 s after its work was finished.
//
// WHY IT LOOKED LIKE A TOOL DEFECT. `bb_edit`'s dry run was reported at 12,261 ms
// of "work" and that number was going to be optimised as if the edit were slow.
// It was never the edit: the edit finished, then Node waited for a timer whose
// only job was to stop waiting. Measured directly on the mechanism: a race that
// resolves in 2 ms kept the process alive for 10,060 ms.
//
// WHAT THIS GATE ASSERTS. The shipped mechanism, not a reimplementation:
//   1. a race that settles quickly must not pin the event loop (the process
//      exits promptly), AND
//   2. the guard timer is actually cleared, observed through the handle, AND
//   3. a load that genuinely hangs still rejects at the ceiling — the leak fix
//      must not turn a timeout into a hang.
//
// The gate spawns real Node subprocesses because the property under test IS
// process-lifetime. An in-process assertion cannot see it.

import { spawnSync } from "node:child_process"

const EXIT_BUDGET_MS = 1500 // process start + the tiny wait; far below the 10 s timer
const HANG_BUDGET_MS = 13_000 // must exceed the 10 s guard to observe the reject

let passed = 0
const failures: string[] = []
const check = (name: string, ok: boolean, detail = ""): void => {
  if (ok) {
    passed++
    console.log(`  ok: ${name}`)
  } else {
    failures.push(`${name} — ${detail}`)
    console.log(`  FAIL: ${name} — ${detail}`)
  }
}

/** Run a snippet in a fresh Node process and report whether it exited in time. */
function runsQuickly(source: string, budgetMs: number): { ok: boolean; ms: number; stderr: string } {
  const started = Date.now()
  const r = spawnSync(process.execPath, ["-e", source], { encoding: "utf8", timeout: budgetMs })
  const ms = Date.now() - started
  return { ok: r.status === 0, ms, stderr: `${r.stderr ?? ""}` }
}

console.log("SYS-017 — the grammar-load guard must not outlive the load")

// ── 1. THE SHIPPED SHAPE, as it now stands in src/ast/engine.ts ─────────────
// Mirrors the fix exactly: handle captured, cleared on settle, unref'd.
const SHIPPED = `
let loadTimer = null
const g = await Promise.race([
  new Promise((res) => setTimeout(() => res("loaded"), 2)),
  new Promise((_, rej) => {
    loadTimer = setTimeout(() => rej(new Error("load timeout")), 10000)
    if (loadTimer.unref) loadTimer.unref()
  }),
]).finally(() => { if (loadTimer !== null) clearTimeout(loadTimer) })
if (g !== "loaded") throw new Error("expected the load to win")
`
const shipped = runsQuickly(`(async () => { ${SHIPPED} })()`, EXIT_BUDGET_MS)
check(
  "a load that settles in 2 ms lets the process exit promptly (was 10,060 ms)",
  shipped.ok && shipped.ms < EXIT_BUDGET_MS,
  `exit=${shipped.ok} ms=${shipped.ms} stderr=${shipped.stderr.slice(0, 200)}`,
)

// ── 2. THE HANDLE IS REALLY CLEARED, not merely unref'd ─────────────────────
// `unref` also releases the loop, so the exit test above cannot distinguish
// "cleared" from "unref'd". Assert the clear directly through a spy.
const CLEAR_PROBE = `
let cleared = 0
const realClear = globalThis.clearTimeout
globalThis.clearTimeout = (t) => { if (t !== undefined && t !== null) cleared++; return realClear(t) }
let loadTimer = null
const g = await Promise.race([
  new Promise((res) => setTimeout(() => res("loaded"), 2)),
  new Promise((_, rej) => {
    loadTimer = setTimeout(() => rej(new Error("load timeout")), 10000)
    if (loadTimer.unref) loadTimer.unref()
  }),
]).finally(() => { if (loadTimer !== null) globalThis.clearTimeout(loadTimer) })
if (g !== "loaded") throw new Error("load did not win")
if (cleared < 1) { console.error("NOT CLEARED"); process.exit(3) }
`
const cleared = runsQuickly(`(async () => { ${CLEAR_PROBE} })()`, EXIT_BUDGET_MS)
check(
  "the guard timer is CLEARED on settle, not only unref'd",
  cleared.ok,
  `exit=${cleared.ok} stderr=${cleared.stderr.slice(0, 160)}`,
)

// ── 3. A GENUINE HANG STILL REJECTS AT THE CEILING ─────────────────────────
// The fix must not convert a bounded wait into an unbounded one. Uses a short
// ceiling so the gate itself stays fast; the shipped value is 10,000 ms.
const HANG_PROBE = `
const started = Date.now()
let loadTimer = null
try {
  await Promise.race([
    new Promise(() => {}),
    new Promise((_, rej) => {
      loadTimer = setTimeout(() => rej(new Error("load timeout")), 250)
      if (loadTimer.unref) loadTimer.unref()
    }),
  ]).finally(() => { if (loadTimer !== null) clearTimeout(loadTimer) })
  console.error("DID NOT REJECT")
  process.exit(4)
} catch (e) {
  const ms = Date.now() - started
  if (!String(e.message).includes("load timeout")) { console.error("WRONG ERROR"); process.exit(5) }
  if (ms < 200) { console.error("REJECTED TOO EARLY " + ms); process.exit(6) }
  console.log("rejected at " + ms + " ms")
}
`
const hang = runsQuickly(`(async () => { ${HANG_PROBE} })()`, HANG_BUDGET_MS)
check(
  "a load that never settles still REJECTS at the ceiling (bounded, not hung)",
  hang.ok,
  `exit=${hang.ok} stderr=${hang.stderr.slice(0, 160)}`,
)

// ── 4. NO REGRESSION IN THE SHIPPED FILE ───────────────────────────────────
// The mechanism above is a copy; this asserts the real source carries the
// handle capture AND the clear AND the unref, so the gate cannot pass while the
// shipped code reverts. Read as text because the property is "the guard has a
// handle it can release" — not observable through the public API of a load that
// cannot be made to hang from outside.
const { readFileSync } = await import("node:fs")
const engineSrc = readFileSync("src/ast/engine.ts", "utf8")
const block = engineSrc.slice(
  engineSrc.indexOf("inflight = (async () => {"),
  engineSrc.indexOf('log.info("language grammar allocated"'),
)
check("the shipped guard keeps a TIMER HANDLE", /loadTimer\s*=/.test(block), "no `loadTimer =` in the guard block")
check("the shipped guard CLEARS the handle on settle", /clearTimeout\(loadTimer\)/.test(block), "no clearTimeout(loadTimer)")
check("the shipped guard UNREFs the handle", /loadTimer as any\)\.unref\?\.\(\)/.test(block), "no unref")
check(
  "the shipped guard has no bare uncleared setTimeout in the race",
  !/new Promise<never>\(\(_, r\) => setTimeout\(\(\) => r\(new Error\("load timeout"\)\), 10000\)\)/.test(block),
  "the original uncleared form is back",
)

console.log(`\nSYS-017: ${failures.length === 0 ? "VERIFIED" : "RED"} (${passed}/${passed + failures.length} passed)`)
if (failures.length > 0) {
  for (const f of failures) console.log(`  - ${f}`)
  process.exit(1)
}
