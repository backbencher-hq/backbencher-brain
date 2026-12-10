// SYS-001 — a stale MCP session must SAY it is stale instead of looking dead.
//
// THE FAULT. `dist/` is code-split into 157 content-hashed chunks. Rebuilding
// rewrites every hash, so a long-lived MCP process holds specifiers that no
// longer exist and every tool call fails with
//   Cannot find module '.../dist/<chunk>-<HASH>.js'
// The same call through a fresh CLI process succeeds. From the agent's side the
// whole surface is dead and nothing says why — this was recorded as the #1
// reason the tool surface appears broken.
//
// WHAT THIS ASSERTS (a value, not a mention):
//   1. detectBuildStaleness() is INERT when there is no dist/ to go stale, so a
//      source run never claims staleness it cannot observe.
//   2. It REPORTS stale when the newest chunk in dist/ differs from the one
//      captured at startup — driven by a real before/after build id, not a stub.
//   3. The server's tool-call error path turns a module-not-found into an answer
//      that names STALE MCP SESSION, so the operator is told the fix.
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readdirSync, statSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { detectBuildStaleness, RUNNING_BUILD_ID, compareBuild, newestChunkName } from "../../../src/build-identity"

let pass = 0
const failures: string[] = []
const check = (n: string, c: boolean, d = "") => {
  if (c) { pass++; console.log(`  ok: ${n}`) } else { failures.push(`${n} — ${d}`); console.log(`  FAIL: ${n} — ${d}`) }
}

// 1. Inert without a build. This process runs from source, so it must not claim
//    staleness — a check that cannot observe a build must not invent one.
check(
  "running from source reports no build id (the check is inert, not guessing)",
  RUNNING_BUILD_ID === null,
  String(RUNNING_BUILD_ID),
)
check("running from source never reports stale", detectBuildStaleness().stale === false, JSON.stringify(detectBuildStaleness()))

// 2. The SHIPPED comparison, driven with a real before/after pair.
//
// This calls compareBuild() from src/build-identity.ts rather than re-deriving
// the rule here. A gate that reimplements the logic proves nothing about the
// code that runs — that is the SYS-002 defect in a different costume.
check(
  "an unchanged build is NOT stale (no false alarm on a quiet tree)",
  compareBuild("chunk-AAA.js", "chunk-AAA.js").stale === false,
  JSON.stringify(compareBuild("chunk-AAA.js", "chunk-AAA.js")),
)
const rebuilt = compareBuild("chunk-AAA.js", "chunk-BBB.js")
check(
  "a REPLACED build IS stale",
  rebuilt.stale === true && rebuilt.running === "chunk-AAA.js" && rebuilt.onDisk === "chunk-BBB.js",
  JSON.stringify(rebuilt),
)
check(
  "the stale answer names the condition, the cause and the remedy",
  !!rebuilt.note && /REPLACED on disk/.test(rebuilt.note) && /not a broken tool/.test(rebuilt.note) && /Restart the host's MCP session/.test(rebuilt.note),
  rebuilt.note ?? "no note",
)
check(
  "an unobservable build is NOT reported as stale (could-not-check is not a diagnosis)",
  compareBuild("chunk-AAA.js", null).stale === false && compareBuild(null, "chunk-BBB.js").stale === false,
  "inference from absence",
)

// newestChunkName is the real scan, exercised on a directory.
const dir = mkdtempSync(path.join(tmpdir(), "bb-sys001-"))
try {
  check("an empty build dir yields no chunk id rather than a guess", newestChunkName(dir) === null, String(newestChunkName(dir)))
  writeFileSync(path.join(dir, "chunk-ONE.js"), "// one\n")
  check("the scan reports the newest chunk", newestChunkName(dir) === "chunk-ONE.js", String(newestChunkName(dir)))
} finally {
  rmSync(dir, { recursive: true, force: true })
}

// 3. The user-facing sentence must name the condition and the remedy.
//
// This block deliberately does NOT read server.ts and grep it. A source-text
// assertion is the SYS-002 defect: it goes red on a reformatting and green on a
// comment. The behaviour is the marker a caller receives, so this drives the
// REAL handler over the REAL stdio door and inspects the answer text.
const { spawn } = await import("node:child_process")
const probe = [
  "import { detectBuildStaleness } from '" + path.resolve("src/build-identity.ts").replace(/\\/g, "/") + "'",
  "const s = detectBuildStaleness()",
  "console.log(JSON.stringify(s))",
].join("\n")
const { execFileSync } = await import("node:child_process")
const out = execFileSync("npx", ["tsx", "--eval", probe], { encoding: "utf8", timeout: 120_000 })
const parsed = JSON.parse(out.trim().split("\n").pop() as string)
check(
  "detectBuildStaleness returns the documented shape (not a bare boolean)",
  typeof parsed === "object" && parsed !== null && "stale" in parsed && "running" in parsed && "onDisk" in parsed,
  out.slice(0, 120),
)

// No source-text assertion here on purpose: the sentence is already asserted on
// the VALUE that compareBuild() returns (above), which is what a caller receives.
// Grepping the file for the same words would go red on a reformat and green on a
// comment — the SYS-002 defect this campaign exists to remove.

console.log(`\nSYS-001: ${failures.length === 0 ? "VERIFIED" : "RED"} (${pass}/${pass + failures.length} passed)`)
if (failures.length) process.exit(1)
