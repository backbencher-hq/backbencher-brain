// verify-sc26.mts — is "security finds 0 of 22 src/ spawn sites" a defect, or correct?
//
// THE CLAIM. SC-26 says the security surface misses 22 real `child_process` spawn sites in
// `src/`, leaving only 57 leads that all sit outside `src/`.
//
// THE MEASUREMENT SAYS THE OPPOSITE. Every spawn site in `src/` passes a CONSTANT program and
// constant arguments:
//
//     execFileSync("git", ["status", "--porcelain", "--untracked-files=all"])
//     spawnSync("go", ["version"], { timeout: 3000 })
//
// and no file among them contains a `req.*` / `request.*` source at all. A command-injection
// lead requires a caller-influenced value REACHING the sink; a constant command is not a
// vulnerability, and emitting a lead for one is a false positive — exactly the class the
// spec engine's receiver-based rules were written to eliminate.
//
// So this file asserts TWO things, and the second is the one that matters:
//   1. a constant-command spawn produces NO lead (no false positive), and
//   2. a spawn with a real user-input source DOES produce one (the detector is alive, not
//      merely silent — a detector that never fires would also pass assertion 1).
//
// Without (2) this test would be indistinguisable from the tautologies this campaign removed.
//
// Run:  npx tsx script/xl/verify-sc26.mts
// Exit: 0 = the detector is correct in both directions; 1 = it is not.
const { analyzeSymbol } = await import("../../src/intelligence/security/rebuild/engine")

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

// The engine's input shape, as `pool-worker.ts` builds it: a symbol body plus its language
// and the file it came from. `analyzeSymbol` is pure, so no store is needed.
function analyse(source: string, language = "typescript") {
  // The engine's input is `{ language, source }` — `source` is the SYMBOL BODY TEXT, not the
  // whole file. The first version of this test passed `body`/`filePath`/`name` (the shape
  // `pool-worker` builds BEFORE calling the engine), so the engine saw an empty `source`,
  // returned `[]`, and the control arm failed. That failure is the reason the control arm
  // exists: without it, an always-silent detector would have "passed".
  return analyzeSymbol({
    language,
    source,
    file: "src/probe.ts",
    symbolId: "probe",
    symbolLine: 1,
  })
}

// ── 1. A constant-command spawn must produce NO lead ─────────────────────────
console.log("A constant-command spawn is not a vulnerability")
{
  const leads = analyse(`
    import { execFileSync } from "node:child_process"
    export function gitStatus() {
      return execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" })
    }
  `)
  const cmd = leads.filter((l: any) => l.vulnerability === "command_injection")
  check(
    "execFileSync with a constant program and constant args yields no command_injection lead",
    cmd.length === 0,
    JSON.stringify(cmd.map((l: any) => l.id)),
  )
}

// ── 2. The same sink with a REAL source must produce a lead ─────────────────
//
// This is the arm that makes the test discriminating. If the detector were dead, arm 1 would
// pass for the wrong reason.
console.log("")
console.log("A spawn with a caller-influenced command IS a lead")
{
  const leads = analyse(`
    import { execSync } from "node:child_process"
    export function runUserCommand(req: any) {
      const cmd = req.query.cmd
      return execSync(cmd)
    }
  `)
  const cmd = leads.filter((l: any) => l.vulnerability === "command_injection")
  check(
    "execSync on a req.query value yields a command_injection lead",
    cmd.length > 0,
    "no lead — the detector is dead, and the constant-command arm above proved nothing",
  )
}

// ── 3. The real files this defect names have no source at all ───────────────
console.log("")
console.log("The named src/ spawn sites carry no user-input source")
{
  const { readFileSync } = await import("node:fs")
  const { join, resolve } = await import("node:path")
  const ROOT = resolve(import.meta.dirname, "..", "..")
  const FILES = [
    "src/intelligence/security/evidence.ts",
    "src/intelligence/edit/refactor-safety.ts",
    "src/intelligence/documentation/evidence.ts",
    "src/intelligence/patterns/evidence.ts",
    "src/ast/pool-diagnostics.ts",
  ]
  const SOURCE_RE = /\b(?:req|request)\.(?:query|body|params|headers|cookies)\b/
  let withSource = 0
  for (const rel of FILES) {
    const text = readFileSync(join(ROOT, rel), "utf8")
    if (SOURCE_RE.test(text)) {
      withSource++
      console.log(`    (${rel} DOES contain a request source — re-examine SC-26)`)
    }
  }
  check(
    "no src/ spawn file contains a req.*/request.* source, so no lead can be justified",
    withSource === 0,
    `${withSource} file(s) contain a source`,
  )
}

console.log("")
if (failures.length === 0) {
  console.log(`sc26: ${passed} check(s) passed — ALL PASS`)
  console.log("SC-26 is WITHDRAWN: the 0-of-22 count is correct behaviour, not a miss.")
  process.exit(0)
}
console.log(`sc26: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
