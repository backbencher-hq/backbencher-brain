// IDEM-1: the decisive idempotence probe.
//
// Claim under test: indexing the same unchanged tree twice produces byte-identical
// index CONTENT and the second run DECLARES "nothing changed". Measured four ways:
//   A. unchanged dir  -> no-op AND contentHash identical
//   B. unchanged file -> no-op AND contentHash identical
//   C. edit          -> content must move (a tool that cannot see a change is broken)
//   D. REVERT the edit -> content must converge back to the pre-edit contentHash
//      (D is the property nothing else tests: an incremental reindex that leaves
//       residue behind means every later answer is founded on a hybrid index)
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync, copyFileSync, readdirSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import path from "node:path"
import { findDb, fingerprint, contentDiff } from "./state"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata"
const FIX = LANE + "/fixtures"
const ALPHA = FIX + "/src/alpha.ts"

let checks = 0, failed = 0
const fails: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  console.log(`  ${ok ? "ok  " : "FAIL"}: ${label}${detail ? ` — ${detail}` : ""}`)
  if (!ok) { failed++; fails.push(`${label} — ${detail}`) }
}
function env() { return { ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" } }
/**
 * A descriptor/parse failure in a file OUTSIDE this lane is another agent writing in
 * the shared checkout at that moment, not a result about bb_index. Measured live
 * 2026-12-09: a concurrent lane's `bb_analyze` descriptor was mid-edit and the CLI
 * refused to boot. Retrying is correct; a crash inside this lane is never retried.
 */
function isForeignCrash(s: string): boolean {
  if (!/bb_analyze descriptor|TransformError|SyntaxError|ERR_MODULE_NOT_FOUND/.test(s)) return false
  return !/validation\/tools\/bb_index|src\/mcp\/tools\/bb_index/.test(s)
}
function callOnce(args: any): { json: any; code: number; raw: string } {
  let out = "", code = 0
  try {
    out = execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 })
  } catch (e: any) { out = String(e.stdout ?? "") + String(e.stderr ?? ""); code = e.status ?? -1 }
  let json: any = null
  const lines = out.split("\n")
  for (let i = 0; i < lines.length; i++) if (lines[i].trim() === "{") { try { json = JSON.parse(lines.slice(i).join("\n")); break } catch {} }
  return { json, code, raw: out }
}
function call(args: any): { json: any; code: number; raw: string } {
  let last = callOnce(args)
  for (let i = 2; i <= 4; i++) {
    if (last.json !== null) break
    if (!isForeignCrash(last.raw)) break
    execFileSync("sleep", ["10"])
    last = callOnce(args)
  }
  return last
}
function snap(tag: string) { const db = findDb(DATA)!; copyFileSync(db, `${LANE}/results/state-${tag}.db`); return fingerprint(db) }

const ORIG = readFileSync(ALPHA, "utf8")
const EDITED = ORIG.replace("export function beta", "export function delta(x: number): number {\n  return x - 1\n}\n\nexport function beta")

console.log("\n=== A/B: IDEMPOTENCE on an unchanged tree ===")
// SETTLE FIRST. A probe that measures "the second run" without establishing that the
// first one finished reads its own predecessor's residue as a tool defect — measured
// 2026-12-09, this probe failed its own A arm for exactly that reason.
call({ path: "src", mode: "dir" })
call({ path: "src/alpha.ts", mode: "file" })
const a0 = snap("A0")
const A = call({ path: "src", mode: "dir" })
const a1 = snap("A1")
const B = call({ path: "src/alpha.ts", mode: "file" })
const a2 = snap("B1")
check("A: dir reindex of unchanged tree is a declared no-op", A.json?.outcome === "no-op", `outcome=${A.json?.outcome}`)
check("A: no-op reason says nothing changed", /no change detected/.test(String(A.json?.reason)), String(A.json?.reason).slice(0, 90))
check("A: CONTENT is byte-identical after the no-op", a0.contentHash === a1.contentHash, `diff=${JSON.stringify(contentDiff(a0, a1))}`)
check("B: file reindex of unchanged file is a declared no-op", B.json?.outcome === "no-op", `outcome=${B.json?.outcome}`)
check("B: file no-op counts it UNCHANGED (not skipped/declined)", B.json?.unchanged === 1, `unchanged=${B.json?.unchanged} skipped=${B.json?.skipped} declined=${B.json?.declined}`)
check("B: CONTENT is byte-identical after the file no-op", a1.contentHash === a2.contentHash, `diff=${JSON.stringify(contentDiff(a1, a2))}`)

console.log("\n=== C/D: CHANGE DETECTED, then REVERT CONVERGES ===")
writeFileSync(ALPHA, EDITED)
const C = call({ path: "src/alpha.ts", mode: "file" })
const c1 = snap("C1")
check("C: the edit is DETECTED (not a no-op)", C.json?.outcome === "indexed", `outcome=${C.json?.outcome} indexed=${C.json?.indexed}`)
check("C: the edit MOVES content state", c1.contentHash !== a2.contentHash, "content hash unchanged after an edit")
const deltaRows = c1.tables["brain_symbol"]?.rows ?? 0
check("C: the new symbol is actually stored (9 -> 10)", deltaRows === 10, `brain_symbol rows=${deltaRows}`)

writeFileSync(ALPHA, ORIG)
const Dc = call({ path: "src/alpha.ts", mode: "file" })
const d1 = snap("D1")
check("D: the revert is DETECTED", Dc.json?.outcome === "indexed", `outcome=${Dc.json?.outcome} indexed=${Dc.json?.indexed}`)
check("D: content CONVERGES back to the pre-edit state", d1.contentHash === a2.contentHash, `diff=${JSON.stringify(contentDiff(a2, d1))}`)
if (d1.contentHash !== a2.contentHash) {
  for (const d of contentDiff(a2, d1)) console.log(`     residue: ${d.table} ${d.rowsA} -> ${d.rowsB}`)
}
const D2 = call({ path: "src/alpha.ts", mode: "file" })
const d2 = snap("D2")
check("D2: a THIRD call is a no-op again (state settled)", D2.json?.outcome === "no-op" && d2.contentHash === d1.contentHash, `outcome=${D2.json?.outcome}`)

console.log("\n=== E: a no-op must WRITE NOTHING (database file byte-identical) ===")
{
  const dir = path.dirname(findDb(DATA)!)
  const hashes = () => Object.fromEntries(readdirSync(dir).filter((f) => f.startsWith("brain.db")).sort().map((f) => [f, createHash("sha256").update(readFileSync(path.join(dir, f))).digest("hex")]))
  // settle again so we are measuring a true steady state
  call({ path: "src", mode: "dir" })
  const h0 = hashes()
  const E1 = call({ path: "src", mode: "dir" })
  const h1 = hashes()
  const E2 = call({ path: "src/alpha.ts", mode: "file" })
  const h2 = hashes()
  check("E: dir no-op is declared no-op at steady state", E1.json?.outcome === "no-op" && E1.json?.candidates === 0, `outcome=${E1.json?.outcome} candidates=${E1.json?.candidates}`)
  check("E: dir no-op wrote ZERO bytes to the database file(s)", JSON.stringify(h0) === JSON.stringify(h1), `changed=${Object.keys(h1).filter((f) => h1[f] !== h0[f])}`)
  check("E: file no-op is declared no-op at steady state", E2.json?.outcome === "no-op", `outcome=${E2.json?.outcome}`)
  check("E: file no-op wrote ZERO bytes to the database file(s)", JSON.stringify(h1) === JSON.stringify(h2), `changed=${Object.keys(h2).filter((f) => h2[f] !== h1[f])}`)
}

// leave the fixture in its original state
writeFileSync(ALPHA, ORIG)
console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails, null, 1)}`)
process.exitCode = failed === 0 ? 0 : 1
