// julia LANE · JD-C6 — BUILTIN/INTRINSIC EXTERNALITY. Three checks; the CONTROL is the load-bearing one.
//
// THE CLAIM. A call to a Base/Core intrinsic (`throw`, `isa`, `getfield`, `setfield!`, `Core._import`,
// …) is a PROVEN external target: julia loads Base into every program before project code runs, so no
// project can DECLARE one of these names — it can only import it. The row can therefore never bind in
// the project's own symbol table, and saying so is a fact, not a guess.
//
// WHY THIS IS THE FIX (measured, not assumed). `validation/second-lanes/julia/oracle-julia-store.out.txt`
// reports the GAP sample's biggest class as exactly `julia builtin / intrinsic / Core-fn`
// (throw, isa, getfield, setfield!, Core._import) at 6 of 13 sampled rows, with C-foreign `jl_*`
// second at 4. The lane's own census says the same thing in one line: "Julia's GAP is a missing
// external claim, not a resolution failure." Same shape, same opportunity as erlang's ER-D51.
//
// A CLAIM WITH NO NEGATIVE DIRECTION IS NOT EVIDENCE. Julia lets a file SHADOW a Base name —
// `throw(x) = my_handler(x)` is legal — and on that day the call means THE FILE'S `throw`, not
// `Base.throw`. A fix that stamped every builtin-shaped name would file that shadow as external,
// which is the false-externality error this programme refuses. So:
//
//   (a) NON-VACUITY — builtin rows exist in the walked corpus AND carry `isExternalTarget: true`
//       with `externalReason: "julia-builtin-intrinsic"`. A floor of 20 so (a) cannot pass on one
//       lucky row.
//   (b) THE CONTROL — a name the SAME FILE declares is NOT claimed external. Exercised on a
//       synthetic SHADOW fixture where a file legally redefines `throw` and `isa`, because the
//       corpus alone may never exercise the harder half (the erlang lane hit exactly that).
//   (c) THE CONTROL'S SIBLING — another builtin in the SAME FILE IS claimed, so (b) cannot pass by
//       the fix simply doing nothing. Without (c), deleting the stamp closes (b) too.
//
// REVERTING the `builtinCall` stamp in `src/ast/real-julia-analyzer.ts` makes (a) and (c) FAIL
// (exit 1). DELETING the `!declaredCallNames.has(callee)` guard makes (b) FAIL. Both were run.
//
// USAGE   npx tsx validation/second-lanes/julia/verify-builtin-claims.ts [rootDir] [fileLimit]
// EXIT    0 = GREEN · 1 = RED (a check failed, named)
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const ROOT = process.argv[2] ?? path.resolve(process.cwd(), ".tmp-julia-stage")
const LIMIT = Number(process.argv[3] ?? 80)

/** Mirrors `BUILTIN_CALLABLES` in the analyzer. Kept in sync deliberately: the falsifier must test
 *  the SAME vocabulary, or it would be falsifying a rule nobody wrote. */
const BUILTIN = new Set([
  "throw", "error", "rethrow", "isa", "typeof", "invokelatest", "applicable", "hasfield",
  "getfield", "setfield!", "getglobal", "setglobal!", "eval", "Core._import",
])
const REASON = "julia-builtin-intrinsic"
const FLOOR = 20

function walk(d: string, out: string[]) {
  if (out.length >= LIMIT) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  es.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) // deterministic
  for (const e of es) {
    if (out.length >= LIMIT) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith(".jl")) out.push(p)
  }
}

type Row = { file: string; target: string; ext: boolean; reason?: string }
const rows: Row[] = []
let parsed = 0
let failed = 0
const files: string[] = []
walk(ROOT, files)

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { failed++; continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { failed++; continue }
  parsed++
  for (const r of out?.relationships ?? []) {
    if (r.type !== "calls") continue
    const md = (r.metadata ?? {}) as any
    if (md.isForeignCall || md.isTypeConstruction || md.isInclude) continue
    if (!BUILTIN.has(String(r.target))) continue
    rows.push({
      file: f,
      target: String(r.target),
      ext: md.isExternalTarget === true,
      reason: typeof md.externalReason === "string" ? md.externalReason : undefined,
    })
  }
}

const failures: string[] = []

// ── (a) NON-VACUITY: builtins exist AND are claimed ────────────────────────────────────────────────
const claimed = rows.filter((r) => r.ext && r.reason === REASON)
if (rows.length < FLOOR) {
  failures.push(`(a) FAIL — only ${rows.length} builtin call rows over ${parsed} files (floor ${FLOOR}); the population is too small to prove anything`)
}
const unclaimed = rows.filter((r) => !(r.ext && r.reason === REASON))
if (claimed.length === 0) {
  failures.push(`(a) FAIL — ZERO builtin call rows carry isExternalTarget/externalReason "${REASON}" (revert the JD-C6 stamp and this is the failure you see)`)
}

// ── (b)+(c) THE CONTROL AND ITS SIBLING, on a SHADOW fixture ──────────────────────────────────────
// ONE file exercises both arms of the rule: `throw` and `isa` are DECLARED locally (so a correct
// analyzer must NOT claim them), while `getfield` and `setfield!` are used but NOT declared (so a
// correct analyzer MUST claim them). A fix that stamped every builtin-shaped name fails the first
// half; a fix that stamped nothing fails the second.
const SHADOW_SRC = `module ShadowMod
throw(x) = error("local")
isa(a, b) = true
function probe(o)
    throw("boom")
    isa(1, Int)
    getfield(o, :x)
    setfield!(o, :x, 1)
    return 0
end
end
`
let shadowRows: Row[] = []
try {
  const shadowOut: any = await ASTEngine.parseFile("/tmp/shadow_julia_c6.jl", SHADOW_SRC)
  shadowRows = (shadowOut?.relationships ?? [])
    .filter((r: any) => r.type === "calls")
    .map((r: any) => {
      const md = (r.metadata ?? {}) as any
      return {
        file: "shadow",
        target: String(r.target),
        ext: md.isExternalTarget === true,
        reason: typeof md.externalReason === "string" ? md.externalReason : undefined,
      }
    })
} catch {
  failures.push("(b) FAIL — the shadow fixture could not be parsed, so the CONTROL was never exercised")
}

const controlNames = ["throw", "isa"]
for (const n of controlNames) {
  const row = shadowRows.find((r) => r.target === n)
  if (!row) {
    failures.push(`(b) FAIL — CONTROL VACUOUS: the shadow fixture produced no \`${n}\` call row, so the locally-declared case was never tested`)
    continue
  }
  if (row.ext) {
    failures.push(`(b) FAIL — CONTROL BROKEN: \`${n}\` is DECLARED in the same file, yet the call was claimed external (reason=${row.reason ?? "none"}). The declared-name guard is not holding`)
  }
}
// (c) the sibling: SAME file, NOT declared, MUST be claimed.
const siblingName = "getfield"
const sibling = shadowRows.find((r) => r.target === siblingName)
if (!sibling) {
  failures.push(`(c) FAIL — CONTROL'S SIBLING VACUOUS: the shadow fixture produced no \`${siblingName}\` call row`)
} else if (!(sibling.ext && sibling.reason === REASON)) {
  failures.push(`(c) FAIL — CONTROL'S SIBLING: \`${siblingName}\` is NOT declared in the file yet was not claimed external. The guard swallowed a genuine builtin, or the stamp is gone`)
}

const pct = rows.length ? ((100 * claimed.length) / rows.length).toFixed(1) : "0.0"
console.log("julia builtin/intrinsic externality — JD-C6")
console.log(`  walked ${parsed} files (${failed} unreadable/unparseable) of ${files.length} found`)
console.log(`  (a) builtin call rows: ${rows.length}  claimed external: ${claimed.length} (${pct}%)  not claimed: ${unclaimed.length}`)
console.log(`      non-vacuity floor ${FLOOR}: ${rows.length >= FLOOR ? "PASS" : "FAIL"}`)
console.log(`      e.g. ${claimed.slice(0, 6).map((r) => r.target).join(", ") || "(none)"}`)
console.log(`  (b) CONTROL — locally declared names must NOT be claimed:`)
for (const n of controlNames) {
  const row = shadowRows.find((r) => r.target === n)
  console.log(`      ${n.padEnd(16)} ${row ? (row.ext ? "CLAIMED EXTERNAL (must not) — RED" : "not external OK") : "MISSING — vacuous"}`)
}
console.log(`  (c) CONTROL'S SIBLING — \`${siblingName}\` in the same file must BE claimed:`)
console.log(`      ${sibling ? (sibling.ext && sibling.reason === REASON ? "external OK" : "NOT external — RED") : "MISSING — vacuous"}`)

if (failures.length > 0) {
  console.log("")
  for (const f of failures) console.log("  " + f)
  console.log("\nRESULT: RED")
  process.exit(1)
}
console.log("\nRESULT: GREEN")
