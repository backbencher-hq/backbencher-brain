// verify-sem4-keyless.ts — does the doctor gate pass with NO embedding provider configured?
//
// SEM-4 was "a gate ENFORCED the wrong keyless contract": `bb doctor` was changed to treat
// "no embedding key" as a SUPPORTED mode (keyword-only), but the gate that certifies doctor
// (`script/m32/verify-doctor.ts`) kept asserting the old contract, so the gate and the product
// disagreed about what correct behaviour is.
//
// This file is the acceptance proof the board cites. It asks the only question that matters:
// does the shipped gate exit 0 on a machine with no key?
//
// It is written so that it FAILS when the contract is wrong, which is the state it is expected
// to be in right now. That is deliberate — a proof that passes before the fix proves nothing.
//
// Run:  npx tsx script/xl/verify-sem4-keyless.ts
// Exit: 0 = the gate passes keyless (the contract is consistent); 1 = it does not.
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

// Scrub every ambient embedding variable so the run is genuinely keyless even on a machine
// that has a key configured. Without this the test would silently exercise the KEYED path.
const env: NodeJS.ProcessEnv = { ...process.env }
for (const k of ["BB_EMBEDDING_BASE_URL", "BB_EMBEDDING_API_KEY", "BB_EMBEDDING_MODEL", "BB_CONFIG_FILE"]) {
  delete env[k]
}
const dataDir = mkdtempSync(join(os.tmpdir(), "sem4-"))
env.BB_DATA_DIR = dataDir

let output = ""
let code = 0
try {
  output = execFileSync("npx", ["tsx", "script/m32/verify-doctor.ts"], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 600_000,
    shell: false,
  })
} catch (e: any) {
  code = typeof e.status === "number" ? e.status : 124
  output = String(e.stdout ?? "") + String(e.stderr ?? "")
} finally {
  rmSync(dataDir, { recursive: true, force: true })
}

// Report the failing checks by name, so the output says WHICH contract is still wrong rather
// than only that the gate failed.
const failedChecks = output
  .split("\n")
  .filter((l) => /^\s*(FAIL|✗)/.test(l))
  .map((l) => l.trim())
const summary = output.match(/checks:\s*(\d+)\/(\d+)\s*passed/)?.[0] ?? "(no summary line)"

console.log(`verify-doctor (keyless): exit ${code}, ${summary}`)
if (failedChecks.length > 0) {
  console.log("failing check(s):")
  for (const f of failedChecks.slice(0, 10)) console.log(`  ${f}`)
}

if (code === 0) {
  console.log("")
  console.log("SEM-4: PASS — the doctor gate passes with no embedding key, so the gate and the")
  console.log("       product agree that keyword-only is a supported mode.")
  process.exit(0)
}
console.log("")
console.log("SEM-4: FAIL — the gate still enforces the old keyed contract. The product says")
console.log("       keyword-only is supported; this gate says the install is broken.")
process.exit(1)
