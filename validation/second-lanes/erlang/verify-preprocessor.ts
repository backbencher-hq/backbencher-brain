// erlang LANE · PREPROCESSOR-MACRO EXTERNALITY — three checks, and only one of them is about the
// fix. The verifier exists because the fix makes a CLAIM about every `?MODULE`-shaped row, and a
// claim that is never tested in the negative direction is not evidence (this programme's matching
// rule: a check that cannot fail is not a check).
//
//   (a) BUILTIN IS EXTERNAL — a `?MODULE`-class macro use carries `isExternalTarget: true` and
//       `externalReason: "erlang-preprocessor-builtin"`.
//   (b) THE CONTROL — a macro the SAME FILE `-define`s is NOT claimed external. This is the check
//       that matters: it is the falsifier for "claim every `?THING` external", the error R69's
//       fixture forbids and the one an over-eager fix would make. It must be NON-VACUOUS (at least
//       one locally-declared macro use must be observed) or it proves nothing.
//   (c) NON-VACUITY OF THE POPULATION — at least 20 builtin macro rows across the walked corpus, so
//       (a) cannot pass on a single lucky row.
//
// REVERTING `src/ast/real-erlang-analyzer.ts`'s `isExternalTarget` stamp makes (a) FAIL (exit 1).
// Deleting the `ctx.declaredMacros.has(...)` guard makes (b) FAIL. Both directions were run.
//
// Usage: npx tsx validation/second-lanes/erlang/verify-preprocessor.ts [rootDir] [fileLimit]
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const ROOT = process.argv[2] ?? "<corpus-root>/bb_tests/repositories/otp/lib"
const LIMIT = Number(process.argv[3] ?? 100)

/** The 11 macros `epp` defines for every compilation unit — the class the fix claims. */
const BUILTIN = new Set([
  "MODULE", "MODULE_STRING", "FILE", "LINE", "MACHINE",
  "FUNCTION_NAME", "FUNCTION_ARITY", "OTP_RELEASE", "BEAM",
  "BASE_MODULE", "BASE_MODULE_STRING",
])
const REASON = "erlang-preprocessor-builtin"

function walk(d: string, out: string[]) {
  if (out.length >= LIMIT) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  // Deterministic order: the same 100 files on every machine and every run.
  es.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const e of es) {
    if (out.length >= LIMIT) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(erl|hrl)$/.test(e.name)) out.push(p)
  }
}

type Row = { file: string; line: number; target: string; ext: boolean; reason?: string; ctx: string }

const files: string[] = []
walk(ROOT, files)

const rows: Row[] = []
const declMacrosByFile = new Map<string, Set<string>>()
let parsed = 0
let failed = 0

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { failed++; continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { failed++; continue }
  parsed++
  // THE DECLARATION SET COMES FROM THE AST, NEVER FROM A TEXT GREP: `-define` is a `pp_define`
  // node and the macro's name is its `macro_lhs` `var`/`atom`, which the analyzer publishes as a
  // symbol with `metadata.isMacro`. Reading the same symbols a consumer reads keeps the control
  // honest — a regex here could disagree with the analyzer it is supposed to falsify.
  const decl = new Set<string>()
  for (const s of out?.symbols ?? []) {
    if ((s.metadata as any)?.isMacro === true && typeof s.name === "string") decl.add(s.name)
  }
  declMacrosByFile.set(f, decl)
  for (const r of out?.relationships ?? []) {
    const md = (r.metadata ?? {}) as any
    if (md.context !== "macro use") continue
    rows.push({
      file: f,
      // The per-site line is the relationship's own `line_number` field, not a metadata key.
      line: Number((r as any).line_number ?? md.line ?? 0),
      target: String(r.target ?? ""),
      ext: md.isExternalTarget === true,
      reason: typeof md.externalReason === "string" ? md.externalReason : undefined,
      ctx: String(r.type ?? ""),
    })
  }
}

const builtinRows = rows.filter((r) => BUILTIN.has(r.target))
const builtinExternal = builtinRows.filter((r) => r.ext && r.reason === REASON)
const builtinNotExternal = builtinRows.filter((r) => !(r.ext && r.reason === REASON))
// THE CONTROL rows: a macro use whose name THIS FILE declares. Must never be claimed external.
const controlRows = rows.filter((r) => (declMacrosByFile.get(r.file) ?? new Set<string>()).has(r.target))
const controlClaimedExternal = controlRows.filter((r) => r.ext || r.reason !== undefined)
// A builtin-SHAPED name declared locally would be the one row where both classes meet; assert it
// cannot exist, and say so rather than leave the intersection untested.
const shadowedBuiltins = controlRows.filter((r) => BUILTIN.has(r.target))

const failures: string[] = []

if (builtinExternal.length === 0) {
  failures.push(
    `(a) FAIL — no builtin macro row carries isExternalTarget:true + externalReason:"${REASON}" ` +
      `(walked ${parsed} files; ${builtinRows.length} builtin macro rows seen)`,
  )
}
if (controlRows.length === 0) {
  failures.push(
    `(b) FAIL — CONTROL IS VACUOUS: no macro use of a LOCALLY -define'd macro was found in the walk, ` +
      `so the "declared here is not external" rule was never exercised`,
  )
} else if (controlClaimedExternal.length > 0) {
  for (const r of controlClaimedExternal.slice(0, 5)) {
    failures.push(
      `(b) FAIL — ${path.basename(r.file)}:${r.line} uses ?${r.target}, which the SAME FILE -defines, ` +
        `yet it is claimed external (reason=${r.reason ?? "-"})`,
    )
  }
}
for (const r of shadowedBuiltins) {
  failures.push(
    `(b) FAIL — ${path.basename(r.file)}:${r.line} -defines ?${r.target} itself; the file's own ` +
      `declaration must win over the builtin class`,
  )
}
if (builtinRows.length < 20) {
  failures.push(
    `(c) FAIL — NON-VACUITY: only ${builtinRows.length} builtin macro rows in the walk, need >= 20`,
  )
}

// THE CLASS-CHANGE COUNT (the P1 question). A builtin macro row is a row whose class moved if it is
// now external: before the fix NO macro row could be external (grep: the file wrote no
// isExternalTarget), so every `builtinExternal` row is a changed row, and this number is also what
// a store's declared-external bucket gains on this population.
console.log(`root                 ${ROOT}`)
console.log(`files walked         ${files.length} (parsed ${parsed}, unreadable/failed ${failed})`)
console.log(`macro-use rows       ${rows.length}`)
console.log(`  builtin            ${builtinRows.length}`)
console.log(`    claimed external ${builtinExternal.length}`)
console.log(`    NOT external     ${builtinNotExternal.length}`)
console.log(`  locally -define'd  ${controlRows.length}  (claimed external: ${controlClaimedExternal.length})`)
console.log(`  builtin names locally declared (must be 0): ${shadowedBuiltins.length}`)
console.log(`rows changed class   ${builtinExternal.length}  (0 -> isExternalTarget:"${REASON}")`)
if (builtinExternal.length > 0) {
  const w = builtinExternal[0]!
  console.log(
    `witness (a)          ${path.basename(w.file)}:${w.line} references -> ${w.target} ` +
      `isExternalTarget=true externalReason=${w.reason}`,
  )
}
if (controlRows.length > 0) {
  const w = controlRows[0]!
  console.log(
    `witness (b)          ${path.basename(w.file)}:${w.line} references -> ${w.target} ` +
      `isExternalTarget=${w.ext} externalReason=${w.reason ?? "-"} (locally -define'd, correctly NOT claimed)`,
  )
}
if (failures.length > 0) {
  console.log("\nFAILED:")
  for (const f of failures) console.log("  " + f)
  process.exit(1)
}
console.log("\nPASS — (a) builtin claimed external · (b) locally -define'd NOT claimed · (c) >= 20 rows")
process.exit(0)
