// IDEM-2: a no-op reindex must not WRITE. Idempotence stated at its strongest form.
//
// IDEM-1 proves the CONTENT is identical after a no-op. That is necessary but not
// sufficient: a tool could reach the same content by rewriting every row. The
// property that actually matters to a live agent is that a no-op costs nothing and
// cannot interleave with a concurrent reader — so this probe hashes the database
// FILE (and its WAL) before and after, and requires byte-identity.
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import path from "node:path"
import { findDb, fingerprint } from "./state"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata"
const FIX = LANE + "/fixtures"

let checks = 0, failed = 0
const fails: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  console.log(`  ${ok ? "ok  " : "FAIL"}: ${label}${detail ? ` — ${detail}` : ""}`)
  if (!ok) { failed++; fails.push(`${label} — ${detail}`) }
}
function sha(p: string): string { return createHash("sha256").update(readFileSync(p)).digest("hex") }
function dbFiles(): string[] {
  const db = findDb(DATA)!
  const dir = path.dirname(db)
  return readdirSync(dir).filter((f) => f.startsWith("brain.db")).map((f) => path.join(dir, f)).sort()
}
function dbBytes(): { total: number; hashes: Record<string, string>; mtimes: Record<string, number> } {
  const files = dbFiles()
  let total = 0
  const hashes: Record<string, string> = {}
  const mtimes: Record<string, number> = {}
  for (const f of files) { total += statSync(f).size; hashes[path.basename(f)] = sha(f); mtimes[path.basename(f)] = statSync(f).mtimeMs }
  return { total, hashes, mtimes }
}
function call(args: any) {
  let out = "", code = 0
  try {
    out = execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: { ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" }, encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 })
  } catch (e: any) { out = String(e.stdout ?? "") + String(e.stderr ?? ""); code = e.status ?? -1 }
  let json: any = null
  const lines = out.split("\n")
  for (let i = 0; i < lines.length; i++) if (lines[i].trim() === "{") { try { json = JSON.parse(lines.slice(i).join("\n")); break } catch {} }
  return { json, code, raw: out }
}

console.log("\n=== a no-op must WRITE NOTHING (database file byte-identical) ===")
const before = dbBytes()
const st0 = fingerprint(findDb(DATA)!)
console.log(`  db files: ${Object.keys(before.hashes).join(", ")} (${before.total} bytes)`)

const A = call({ path: "src", mode: "dir" })
const afterDir = dbBytes()
check("dir no-op declares no-op", A.json?.outcome === "no-op", `outcome=${A.json?.outcome}`)
check("dir no-op wrote ZERO bytes to the DB file(s)", JSON.stringify(before.hashes) === JSON.stringify(afterDir.hashes), `changed=${Object.keys(afterDir.hashes).filter((f) => afterDir.hashes[f] !== before.hashes[f])}`)

const B = call({ path: "src/alpha.ts", mode: "file" })
const afterFile = dbBytes()
check("file no-op declares no-op", B.json?.outcome === "no-op", `outcome=${B.json?.outcome}`)
check("file no-op wrote ZERO bytes to the DB file(s)", JSON.stringify(afterDir.hashes) === JSON.stringify(afterFile.hashes), `changed=${Object.keys(afterFile.hashes).filter((f) => afterFile.hashes[f] !== afterDir.hashes[f])}`)

const st1 = fingerprint(findDb(DATA)!)
check("content state unchanged across both no-ops", st0.contentHash === st1.contentHash, `${st0.contentHash.slice(0, 12)} vs ${st1.contentHash.slice(0, 12)}`)

console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails)}`)
process.exitCode = failed === 0 ? 0 : 1
