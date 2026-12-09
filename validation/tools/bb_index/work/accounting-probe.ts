// IDX-ACC: does the answer ACCOUNT FOR every file it named?
//
// A write tool's counts are its audit trail. In dir mode the answer names
// `candidates` (files the walk found changed) and then a set of per-file buckets
// (`processed`/`indexed`, `deleted`, `unchanged`, `declined`, `skipped`, `errors`).
// If those buckets can sum to LESS than the candidates, some file is neither stored
// nor named in any bucket — it simply vanished from the accounting while the answer
// still reads as a complete report. That is unfalsifiable from outside, so it is
// measured here across deliberately awkward fixtures.
//
// It also checks a REPORTING ASYMMETRY found by reading the two answer shapes: file
// mode publishes `derived` (the bounded post-pass outcome) and dir mode — which runs
// the SAME pass — does not.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, writeFileSync, readdirSync } from "node:fs"
import path from "node:path"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-acc"
const FIX = LANE + "/fixtures/acc"
let checks = 0, failed = 0
const fails: string[] = []
const check = (l: string, ok: boolean, d = "") => { checks++; console.log(`  ${ok ? "ok  " : "FAIL"}: ${l}${d ? ` — ${d}` : ""}`); if (!ok) { failed++; fails.push(`${l} — ${d}`) } }
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
function call(args: any) {
  let raw = ""
  try { raw = execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 }) }
  catch (e: any) { raw = String(e.stdout ?? "") + String(e.stderr ?? "") }
  let json: any = null
  const L = raw.split("\n"); for (let i = 0; i < L.length; i++) if (L[i].trim() === "{") { try { json = JSON.parse(L.slice(i).join("\n")); break } catch {} }
  return { json, raw }
}
const main = async () => {
  if (existsSync(FIX)) rmSync(FIX, { recursive: true })
  mkdirSync(path.join(FIX, "src"), { recursive: true })
  // A mix that exercises every bucket: real source, an unsupported type, a binary-ish
  // file, and a file whose extension IS accepted but whose content is empty.
  writeFileSync(path.join(FIX, "src/real.ts"), "export function r1(): number {\n  return 1\n}\n")
  writeFileSync(path.join(FIX, "src/second.ts"), "export function s1(): number {\n  return 2\n}\n")
  writeFileSync(path.join(FIX, "src/empty.ts"), "")
  writeFileSync(path.join(FIX, "src/notes.zzz"), "not code\n")
  writeFileSync(path.join(FIX, "src/data.json"), "{\"a\":1}\n")
  execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env(), encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 })
  console.log("fixture files:", readdirSync(path.join(FIX, "src")).join(", "))

  // Touch everything so dir mode has candidates, then ask.
  const { utimesSync } = await import("node:fs")
  for (const f of readdirSync(path.join(FIX, "src"))) {
    const p = path.join(FIX, "src", f); const t = new Date(Date.now() - 2000); utimesSync(p, t, t)
  }
  const a = call({ path: "src", mode: "dir" })
  console.log("\ndir answer:", JSON.stringify(a.json, null, 1))
  const j = a.json!
  const buckets = (j.processed ?? 0) + (j.deleted ?? 0) + (j.unchanged ?? 0) + (j.declined ?? 0) + (j.skipped ?? 0)
  check("dir answer names candidates", typeof j.candidates === "number" && j.candidates > 0, `candidates=${j.candidates}`)
  check("EVERY candidate lands in a named bucket (no silent disappearance)", buckets === j.candidates, `candidates=${j.candidates} but processed+deleted+unchanged+declined+skipped=${buckets} (processed=${j.processed} deleted=${j.deleted} unchanged=${j.unchanged} declined=${j.declined} skipped=${j.skipped})`)

  console.log("\n=== reporting symmetry: file mode publishes `derived`, dir mode does not ===")
  writeFileSync(path.join(FIX, "src/real.ts"), "export function r1(): number {\n  return 11\n}\n")
  for (const f of readdirSync(path.join(FIX, "src"))) {
    const p = path.join(FIX, "src", f); const t = new Date(Date.now() - 3000); utimesSync(p, t, t)
  }
  const f = call({ path: "src/real.ts", mode: "file" })
  for (const g of readdirSync(path.join(FIX, "src"))) {
    const p = path.join(FIX, "src", g); const t = new Date(Date.now() - 4000); utimesSync(p, t, t)
  }
  const dd = call({ path: "src", mode: "dir" })
  console.log(`  file-mode has derived: ${f.json?.derived !== undefined}  pass=${f.json?.derived?.pass}`)
  console.log(`  dir-mode  has derived: ${dd.json?.derived !== undefined}`)
  check("file mode reports the bounded derived-pass outcome", f.json?.derived !== undefined && f.json?.derived?.pass !== undefined, JSON.stringify(f.json?.derived?.pass))
  check("dir mode ALSO runs that pass, so it should report it too (asymmetry)", dd.json?.derived !== undefined, `dir-mode keys=${Object.keys(dd.json ?? {}).join(",")}`)

  console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails, null, 1)}`)
  process.exitCode = failed === 0 ? 0 : 1
}
main()
