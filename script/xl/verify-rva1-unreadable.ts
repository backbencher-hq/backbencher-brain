// verify-rva1-unreadable.ts — an unreadable index must not be reported as an empty one.
//
// RV-A-1, found by the adversarial reviewer. `composeStatus()` caught every count failure
// and returned `{ files: 0, symbols: 0, relationships: 0 }`, so an index that EXISTS but
// cannot be opened was presented as a MEASURED empty index:
//
//   before:  bb stats  -> "no index for <path>. Run: bb index <path>"   exit 0
//   but:     bb projects -> "UNREADABLE (file is not a database) ...     exit 0
//                              their file/symbol counts are unknown, not zero"
//
// The product contradicted itself about one file, and the message it chose told the user to
// rebuild an index that was already there.
//
// This test corrupts ONLY the 16-byte SQLite header — the file keeps its size and its path —
// and then asserts the three things that must hold afterwards:
//   1. `bb stats` does NOT claim there is no index,
//   2. `bb stats` does NOT print measured zeros,
//   3. `bb stats` exits NON-ZERO, because "I could not answer" is not success.
//
// Run:  npx tsx script/xl/verify-rva1-unreadable.ts
// Exit: 0 = an unreadable store is reported as unreadable; 1 = it is still reported as empty/zero.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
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

const dataDir = mkdtempSync(join(os.tmpdir(), "rva1-"))
const projectDir = join(ROOT, ".xf-rva1")
rmSync(projectDir, { recursive: true, force: true })
mkdirSync(projectDir, { recursive: true })
writeFileSync(
  join(projectDir, "mod.ts"),
  "export const alpha = 1\nexport function beta() { return alpha }\nexport function gamma() { return beta() }\n",
)

const env = { ...process.env, BB_DATA_DIR: dataDir }
const bb = (args: string[]) => {
  try {
    const out = execFileSync(join(ROOT, "bin/bb"), args, {
      cwd: ROOT,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 300_000,
    })
    return { code: 0, out }
  } catch (e: any) {
    return { code: typeof e.status === "number" ? e.status : 124, out: String(e.stdout ?? "") + String(e.stderr ?? "") }
  }
}

// ── Build a real index ──────────────────────────────────────────────────────
bb(["index", projectDir])
const projectsRoot = join(dataDir, "projects")
const pid = readdirSync(projectsRoot)[0]
const dbPath = join(projectsRoot, pid, "brain.db")

const healthy = bb(["stats", projectDir])
console.log("RV-A-1 — a healthy index reports real counts")
{
  const files = healthy.out.match(/files (\d+) \| symbols (\d+)/)
  check("`bb stats` exits 0 on a readable index", healthy.code === 0, `exit ${healthy.code}`)
  check(
    "it reports a non-zero symbol count",
    files !== null && Number(files[2]) > 0,
    `files/symbols line: ${files?.[0] ?? "(absent)"}`,
  )
}

// ── Corrupt ONLY the 16-byte SQLite header ──────────────────────────────────
// The file keeps its size and its path, so "the index does not exist" is a false statement
// and "0 symbols" is a false measurement. Only readability changed.
writeFileSync(dbPath, Buffer.from("NOT-A-SQLITE-DB!"))
console.log("")
console.log("RV-A-1 — the SAME store with only its header corrupted")

const broken = bb(["stats", projectDir])
{
  check("`bb stats` exits NON-zero", broken.code !== 0, `exit ${broken.code} — reported success for a failure to answer`)
  check(
    "it does NOT claim there is no index (the file is right there)",
    !/no index for/i.test(broken.out),
    `output: ${broken.out.trim().slice(0, 160)}`,
  )
  check(
    "it does NOT print measured zeros",
    !/files 0 \| symbols 0/.test(broken.out),
    `output: ${broken.out.trim().slice(0, 160)}`,
  )
  check(
    "it states that the store is UNREADABLE",
    /UNREADABLE/i.test(broken.out),
    `output: ${broken.out.trim().slice(0, 160)}`,
  )
  check(
    "it says the counts are UNKNOWN rather than zero",
    /UNKNOWN, not zero/i.test(broken.out),
    `output: ${broken.out.trim().slice(0, 160)}`,
  )
}

// ── The JSON contract: null means unknown ───────────────────────────────────
console.log("")
console.log("RV-A-1 — the machine-readable form distinguishes unknown from zero")
const brokenJson = bb(["stats", "--json", projectDir])
{
  let parsed: any = null
  try {
    parsed = JSON.parse(brokenJson.out)
  } catch {
    /* asserted below */
  }
  check("`--json` emits parseable JSON for an unreadable store", parsed !== null, brokenJson.out.slice(0, 160))
  check(
    "files is null, not 0 (unknown is representable)",
    parsed?.files === null,
    `files = ${JSON.stringify(parsed?.files)}`,
  )
  check("symbols is null, not 0", parsed?.symbols === null, `symbols = ${JSON.stringify(parsed?.symbols)}`)
  check("the unreadable reason is carried", typeof parsed?.unreadable === "string" && parsed.unreadable.length > 0, `unreadable = ${JSON.stringify(parsed?.unreadable)}`)
}

rmSync(projectDir, { recursive: true, force: true })
rmSync(dataDir, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`rva1-unreadable: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`rva1-unreadable: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
