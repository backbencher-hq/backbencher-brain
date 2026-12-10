// The invariant must hold after EVERY path, not just a cold build: cold, incremental
// (touch), and mode:post. `is_cross_file` depends on endpoints, which do not change
// when a file is re-parsed, so all paths must agree with the row's own files.
import { readdirSync, utimesSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { checkInvariant, dbFileOf } from "./invariant"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/cross"
const DATA = LANE + "/bbdata-cross2"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
let checks = 0, failed = 0
const check = (l: string, ok: boolean, d = "") => { checks++; console.log(`  ${ok ? "ok  " : "FAIL"}: ${l}${d ? ` — ${d}` : ""}`); if (!ok) failed++ }
const tool = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
const full = () => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
const report = (label: string) => {
  const r = checkInvariant(dbFileOf(DATA)!)
  check(`${label}: invariant holds (wrong1=0 AND wrong0=0)`, r.wrong1.length === 0 && r.wrong0.length === 0, `wrong1=${r.wrong1.length} wrong0=${r.wrong0.length} of ${r.rows} rows`)
  for (const v of [...r.wrong1, ...r.wrong0].slice(0, 4)) console.log(`        ${v.relationship_type} ${v.source_file} -> ${v.target_file} stored=${v.stored} truth=${v.truth}`)
  return r
}
full()
report("A cold --force      ")
utimesSync(FIX + "/src/one.ts", new Date(Date.now() - 5000), new Date(Date.now() - 5000))
tool({ path: "src/one.ts", mode: "file" })
report("B touch+incremental ")
tool({ path: ".", mode: "post" })
report("C mode:post         ")
// an actual CONTENT edit, then revert — the strongest form
const { readFileSync, writeFileSync } = await import("node:fs")
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
writeFileSync(FIX + "/src/one.ts", ONE + "\nexport function added(): void {}\n")
tool({ path: "src/one.ts", mode: "file" })
report("D content edit      ")
writeFileSync(FIX + "/src/one.ts", ONE)
tool({ path: "src/one.ts", mode: "file" })
report("E reverted          ")
console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks}`)
process.exitCode = failed === 0 ? 0 : 1
