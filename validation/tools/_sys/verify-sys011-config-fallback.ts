// SYS-011 gate — a BB_DATA_DIR override must not hide the provider key in ~/.bb.
//
// The defect: `hasEmbeddingConfig()` and `Config.get()` read ONLY
// `<BB_DATA_DIR>/config.json`. Setting BB_DATA_DIR to a scratch directory (the
// documented use for sandboxes and extension hosts) therefore made the user's
// real ~/.bb provider key invisible, `configured` went false, and every semantic
// tool silently fell back to keyword search. That was the true cause of the
// 2.6% embedding-coverage baseline.
//
// This gate asserts the PROPERTY, not the implementation: with BB_DATA_DIR
// pointed at a directory holding no config.json, a user who has a valid
// ~/.bb/config.json must still be reported as configured. It SKIPS (and says so)
// when no home config exists, because then the condition under test cannot be
// created — a skip that reports itself is not a passing gate.
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { hasEmbeddingConfig } from "../../../src/setup/setup-wizard"
import { Config } from "../../../src/config/config"
import { homedir } from "node:os"

let pass = 0
const failures: string[] = []
const check = (name: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok: ${name}`) }
  else { failures.push(`${name} — ${detail}`); console.log(`  FAIL: ${name} — ${detail}`) }
}

const homeCfg = path.join(homedir(), ".bb", "config.json")
const hasHome = existsSync(homeCfg)
let homeHasKey = false
try {
  const j = JSON.parse(readFileSync(homeCfg, "utf8"))
  homeHasKey = !!(j.embedding_base_url && j.embedding_model)
} catch {}

if (!hasHome || !homeHasKey) {
  console.log("SYS-011: SKIPPED — no usable ~/.bb/config.json on this machine, so the")
  console.log("        condition under test (a BB_DATA_DIR override hiding a real home key)")
  console.log("        cannot be created here. This is a SKIP, not a pass.")
  process.exit(0)
}

const scratch = mkdtempSync(path.join(tmpdir(), "bb-sys011-"))
const prevDataDir = process.env.BB_DATA_DIR
const prevCwd = process.cwd()
try {
  process.env.BB_DATA_DIR = scratch
  Config.clearCache()

  check(
    "a BB_DATA_DIR override with no config.json does NOT hide the ~/.bb provider key",
    hasEmbeddingConfig(prevCwd).configured === true,
    JSON.stringify(hasEmbeddingConfig(prevCwd)),
  )

  // The override must remain authoritative when it DOES carry a config:
  // a sandbox that deliberately sets its own provider must not be overridden
  // back to the user's global one.
  writeFileSync(
    path.join(scratch, "config.json"),
    JSON.stringify({ embedding_base_url: "http://sandbox.invalid/v1", embedding_model: "sandbox-model", embedding_api_key: "k" }),
  )
  Config.clearCache()
  const withOverride = hasEmbeddingConfig(prevCwd)
  check("a BB_DATA_DIR that DOES carry a config is still reported configured", withOverride.configured === true, JSON.stringify(withOverride))

  const eff = await Config.get()
  check(
    "the data-dir config WINS over the home config when both exist",
    String((eff as any).embedding_base_url ?? "").includes("sandbox.invalid"),
    String((eff as any).embedding_base_url),
  )
} finally {
  if (prevDataDir === undefined) delete process.env.BB_DATA_DIR
  else process.env.BB_DATA_DIR = prevDataDir
  Config.clearCache()
  rmSync(scratch, { recursive: true, force: true })
}

console.log(`\nSYS-011: ${failures.length === 0 ? "VERIFIED" : "RED"} (${pass}/${pass + failures.length} passed)`)
if (failures.length) { for (const f of failures) console.log(`  - ${f}`); process.exit(1) }
