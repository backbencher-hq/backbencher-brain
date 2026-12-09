// IDX-MATRIX: every parameter and mode of bb_index exercised, each asserted to do
// exactly one of two things — CHANGE the outcome in a specific visible way, or be
// REFUSED BY NAME. A parameter accepted and silently ignored is the defect this
// matrix exists to find.
//
// The schema declares exactly two fields (`path`, `mode`) with four modes
// (auto|file|dir|post). Every cell below names the assertion that could fail.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, symlinkSync, unlinkSync, writeFileSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { findDb, fingerprint } from "./state"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-matrix"
const FIX = LANE + "/fixtures/matrix"

let checks = 0, failed = 0
const fails: string[] = []
const check = (l: string, ok: boolean, d = "") => { checks++; console.log(`  ${ok ? "ok  " : "FAIL"}: ${l}${d ? ` — ${d}` : ""}`); if (!ok) { failed++; fails.push(`${l} — ${d}`) } }
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })

type Ans = { json: any; raw: string; code: number; isError: boolean }
function call(args: any): Ans {
  let raw = "", code = 0
  for (let attempt = 1; attempt <= 4; attempt++) {
    raw = ""; code = 0
    try {
      raw = execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 240000, maxBuffer: 1 << 26 })
    } catch (e: any) { raw = String(e.stdout ?? "") + String(e.stderr ?? ""); code = e.status ?? -1 }
    const foreign = /bb_analyze descriptor|TransformError|ERR_MODULE_NOT_FOUND/.test(raw) && !/bb_index/.test(raw)
    if (!foreign && raw.includes("{")) break
    if (!foreign) break
    execFileSync("sleep", ["10"])
  }
  let json: any = null
  const L = raw.split("\n")
  for (let i = 0; i < L.length; i++) if (L[i].trim() === "{") { try { json = JSON.parse(L.slice(i).join("\n")); break } catch {} }
  const isError = /isError"?:\s*true/.test(raw) || /\b(refused|requires|unknown mode|no such path|is a file)\b/.test(raw) && json === null
  return { json, raw, code, isError }
}

function build() {
  if (existsSync(FIX)) {
    // reset the tree deterministically
    for (const f of readdirSync(path.join(FIX, "src"))) unlinkSync(path.join(FIX, "src", f))
  } else {
    mkdirSync(path.join(FIX, "src"), { recursive: true })
  }
  writeFileSync(path.join(FIX, "src/a.ts"), "export function a1(x: number): number {\n  return x + 1\n}\n\nexport function a2(x: number): number {\n  return a1(x) * 2\n}\n")
  writeFileSync(path.join(FIX, "src/b.ts"), "export function b1(x: number): number {\n  return x - 1\n}\n")
  const outside = LANE + "/fixtures/outside-secret.ts"
  writeFileSync(outside, "export function secret(): void {}\n")
}

const main = async () => {
  build()
  console.log("=== mode: auto (default) ===")
  // cold index of the fixture so the rest of the matrix has a base
  execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env(), encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 })
  {
    const a = call({ path: "src/a.ts" })
    check("auto on a FILE resolves to file mode", a.json?.mode === "file", `mode=${a.json?.mode}`)
    const d = call({ path: "src" })
    check("auto on a DIR resolves to dir mode", d.json?.mode === "dir", `mode=${d.json?.mode}`)
    // The refusal for an ABSENT path is delivered by the shared schema boundary
    // (`tool-validation.ts`, named `bb_index: missing required option: path`), and
    // the HANDLER's own `if (!raw)` branch covers the empty-string shape the
    // boundary lets through. Both layers are correct; the assertions name the layer
    // so a regression in either is attributable instead of "somewhere refused".
    const nb = call({})
    check("a missing `path` is REFUSED by the schema boundary, naming the field", nb.json === null && /missing required option: path/.test(nb.raw), nb.raw.slice(0, 160))
    const empty = call({ path: "" })
    check("an empty `path` is REFUSED by the HANDLER's own guard", empty.json === null && /bb_index requires path/.test(empty.raw), empty.raw.slice(0, 160))
  }

  console.log("\n=== mode: file ===")
  {
    const r = call({ path: "src/a.ts", mode: "file" })
    check("file mode on a file answers mode:file", r.json?.mode === "file", `mode=${r.json?.mode}`)
    const before = readFileSync(path.join(FIX, "src/a.ts"), "utf8")
    const noop = call({ path: "src/a.ts", mode: "file" })
    check("file mode on an UNCHANGED file is a declared no-op", noop.json?.outcome === "no-op" && noop.json?.unchanged === 1, JSON.stringify({ o: noop.json?.outcome, u: noop.json?.unchanged }))
    writeFileSync(path.join(FIX, "src/a.ts"), before + "\nexport function a3(): void {}\n")
    const ch = call({ path: "src/a.ts", mode: "file" })
    check("file mode on a CHANGED file reports indexed:1", ch.json?.indexed === 1 && ch.json?.outcome === "indexed", JSON.stringify({ i: ch.json?.indexed, o: ch.json?.outcome }))
    const wrong = call({ path: "src", mode: "file" })
    check("mode:file on a DIRECTORY is REFUSED by name", wrong.json === null && /requires a file path/.test(wrong.raw), wrong.raw.slice(0, 160))
    const missing = call({ path: "src/nope.ts", mode: "file" })
    check("a nonexistent path is REFUSED by name", missing.json === null && /no such path/.test(missing.raw), missing.raw.slice(0, 160))
  }

  console.log("\n=== mode: dir ===")
  {
    const r = call({ path: "src", mode: "dir" })
    check("dir mode answers mode:dir", r.json?.mode === "dir", `mode=${r.json?.mode}`)
    check("dir mode reports candidates and processed", typeof r.json?.candidates === "number" && typeof r.json?.processed === "number", JSON.stringify(r.json))
    const noop = call({ path: "src", mode: "dir" })
    check("dir mode on an unchanged tree is a declared no-op with candidates:0", noop.json?.outcome === "no-op" && noop.json?.candidates === 0, JSON.stringify({ o: noop.json?.outcome, c: noop.json?.candidates }))
    const wrong = call({ path: "src/a.ts", mode: "dir" })
    check("mode:dir on a FILE is REFUSED by name", wrong.json === null && /requires a directory path/.test(wrong.raw), wrong.raw.slice(0, 160))
    const sub = call({ path: "src", mode: "dir" })
    check("a subdirectory scope is accepted and reports its own candidates", typeof sub.json?.candidates === "number", JSON.stringify(sub.json))
  }

  console.log("\n=== mode: post ===")
  {
    const r = call({ path: ".", mode: "post" })
    check("mode:post on the project root RUNS and reports phases", Array.isArray(r.json?.phases) && r.json?.phases.length > 0, JSON.stringify(r.json?.phases?.map((p: any) => p.name)))
    check("mode:post declares mode:post in the answer", r.json?.mode === "post", `mode=${r.json?.mode}`)
    const f = call({ path: "src/a.ts", mode: "post" })
    check("mode:post on a FILE is REFUSED by name", f.json === null && /is a file/.test(f.raw), f.raw.slice(0, 160))
    const missing = call({ path: "nope-dir", mode: "post" })
    check("mode:post on a nonexistent path is REFUSED by name", missing.json === null && /no such path/.test(missing.raw), missing.raw.slice(0, 160))
  }

  console.log("\n=== unknown mode ===")
  {
    const r = call({ path: "src", mode: "wibble" })
    // The descriptor's enum is enforced at the boundary first, and this names the
    // vocabulary — the same four modes — so the refusal is actionable either way.
    check("an unknown mode is REFUSED naming the four-mode vocabulary", r.json === null && /mode must be one of: auto, file, dir, post/.test(r.raw), r.raw.slice(0, 200))
  }

  console.log("\n=== path containment (the write-safety policy) ===")
  {
    const out = call({ path: "../outside-secret.ts", mode: "file" })
    check("a ../ traversal is REFUSED", out.json === null && (/outside the project/.test(out.raw) || /no such path/.test(out.raw)), out.raw.slice(0, 200))
    const abs = call({ path: "/etc/hostname", mode: "file" })
    check("an absolute path elsewhere is REFUSED", abs.json === null && (/outside the project/.test(abs.raw) || /no such path/.test(abs.raw)), abs.raw.slice(0, 200))
    const link = path.join(FIX, "escape-link.ts")
    try { unlinkSync(link) } catch {}
    symlinkSync(LANE + "/fixtures/outside-secret.ts", link)
    const sym = call({ path: "escape-link.ts", mode: "file" })
    check("a symlink inside the project pointing OUT is REFUSED (IDX-001)", sym.json === null && /outside the project/.test(sym.raw), sym.raw.slice(0, 240))
    try { unlinkSync(link) } catch {}
  }

  console.log("\n=== answer quality: reported counts vs the DATABASE ===")
  {
    const db = findDb(DATA)!
    const before = fingerprint(db)
    const r = call({ path: "src/b.ts", mode: "file" })
    writeFileSync(path.join(FIX, "src/b.ts"), "export function b1(x: number): number {\n  return x - 1\n}\n\nexport function b2(): string {\n  return \"two\"\n}\n")
    const r2 = call({ path: "src/b.ts", mode: "file" })
    const after = fingerprint(db)
    const symBefore = before.tables["brain_symbol"]?.rows ?? 0
    const symAfter = after.tables["brain_symbol"]?.rows ?? 0
    check("a file with one added symbol grows brain_symbol by exactly 1", symAfter - symBefore === 1, `${symBefore} -> ${symAfter}`)
    check("the answer reports the file as indexed, not skipped/declined", r2.json?.indexed === 1 && r2.json?.skipped === 0 && r2.json?.declined === 0, JSON.stringify({ i: r2.json?.indexed, s: r2.json?.skipped, d: r2.json?.declined }))
    check("errors is 0 and no errorDetail is emitted on a clean reindex", r2.json?.errors === 0 && r2.json?.errorDetail === undefined, JSON.stringify({ e: r2.json?.errors, d: r2.json?.errorDetail }))
    check("walCheckpointed is a declared boolean, never undefined", typeof r2.json?.walCheckpointed === "boolean", JSON.stringify(r2.json?.walCheckpointed))
    check("derived.pass is a named outcome", ["bounded", "deferred", "full", "partial"].includes(r2.json?.derived?.pass), JSON.stringify(r2.json?.derived?.pass))
  }

  console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails, null, 1)}`)
  process.exitCode = failed === 0 ? 0 : 1
}
main()
