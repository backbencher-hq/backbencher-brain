// erlang LANE · ER-D51 — BUILTIN TYPE EXTERNALITY. Three checks, and the one that matters is the
// CONTROL.
//
// The fix claims that a reference to a PREDEFINED Erlang type (`integer()`, `atom()`, `term()`,
// `list()`, …) is a PROVEN external target: no `-type`/`-opaque`/`-nominal` for such a name can
// exist in any project, so the edge can never bind and saying so is a fact, not a guess.
//
// A claim with no negative direction is not evidence (this programme's rule: a check that cannot
// fail is not a check), so the control is the load-bearing check here. Erlang lets a module SHADOW
// a predefined type — `-type string() :: …` is legal — and an over-eager fix that stamped every
// builtin-shaped name external would file that shadow as external, which is the false-externality
// error this programme refuses. The control must be NON-VACUOUS: at least one row must actually
// exercise a builtin-shaped name the SAME FILE declares.
//
//   (a) BUILTIN IS EXTERNAL — a `type reference` row to a predefined type carries
//       `isExternalTarget: true` and `externalReason: "erlang-builtin-type"`.
//   (b) THE CONTROL — a type reference to a name THIS FILE declares is NOT claimed external.
//       Non-vacuous, or it proves nothing. Exercised TWO ways, because the corpus alone proved
//       vacuous on the harder half: (b1) across the walked corpus, and (b2) on a synthetic
//       SHADOW fixture where a module legally redefines a predefined name
//       (`-type string() :: binary().`). Without (b2) the "predefined names can never be declared"
//       claim is never tested in the one case where Erlang says it CAN be.
//   (c) NON-VACUITY OF THE POPULATION — at least 20 builtin-type rows across the walked corpus, so
//       (a) cannot pass on a single lucky row.
//
// REVERTING the `builtinType` stamp in `src/ast/real-erlang-analyzer.ts` makes (a) FAIL (exit 1).
// Deleting the `!ctx.declaredTypes.has(name)` guard makes (b) FAIL. Both directions were run.
//
// Usage: npx tsx validation/second-lanes/erlang/verify-builtin-types.ts [rootDir] [fileLimit]
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const ROOT = process.argv[2] ?? "<corpus-root>/bb_tests/repositories/rebar3"
const LIMIT = Number(process.argv[3] ?? 120)

/** The predefined type vocabulary the fix claims — mirrors `BUILTIN_TYPES` in the analyzer. */
const BUILTIN = new Set([
  "any", "arity", "atom", "binary", "bitstring", "boolean", "byte", "char",
  "cons", "float", "function", "identifier", "integer", "iodata", "iolist",
  "list", "map", "maybe_improper_list", "mfa", "module", "neg_integer",
  "nil", "no_return", "node", "none", "non_neg_integer", "nonempty_list",
  "nonempty_maybe_improper_list", "nonempty_string", "number", "pid", "port",
  "pos_integer", "reference", "string", "term", "timeout", "tuple",
])
const REASON = "erlang-builtin-type"

function walk(d: string, out: string[]) {
  if (out.length >= LIMIT) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  // Deterministic order: the same files on every machine and every run.
  es.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const e of es) {
    if (out.length >= LIMIT) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(erl|hrl)$/.test(e.name)) out.push(p)
  }
}

type Row = { file: string; line: number; target: string; ext: boolean; reason?: string }

const files: string[] = []
walk(ROOT, files)

const rows: Row[] = []
const declTypesByFile = new Map<string, Set<string>>()
let parsed = 0
let failed = 0

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { failed++; continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { failed++; continue }
  parsed++
  // THE DECLARATION SET COMES FROM THE AST, NEVER FROM A TEXT GREP: a `-type`/`-opaque`/
  // `-nominal` publishes a symbol of kind Type, and that is the same set a consumer reads. A regex
  // here could disagree with the analyzer it is supposed to falsify.
  const decl = new Set<string>()
  for (const s of out?.symbols ?? []) {
    const k = String(s.kind ?? "")
    if ((k === "type" || k === "Type") && typeof s.name === "string") decl.add(s.name)
  }
  declTypesByFile.set(f, decl)
  for (const r of out?.relationships ?? []) {
    const md = (r.metadata ?? {}) as any
    if (md.context !== "type reference") continue
    rows.push({
      file: f,
      // The per-site line is the relationship's own `line_number` field, not a metadata key.
      line: Number((r as any).line_number ?? md.line ?? 0),
      // A qualified spelling (`maps:t/0`) is NOT a bare builtin name; take the leaf only when the
      // row is unqualified, so the classification matches what the analyzer actually stamps.
      target: String(r.target ?? ""),
      ext: md.isExternalTarget === true,
      reason: typeof md.externalReason === "string" ? md.externalReason : undefined,
    })
  }
}

const bare = (t: string) => (t.includes("/") ? t.slice(0, t.indexOf("/")) : t)
const isBuiltinShaped = (t: string) => !t.includes(":") && BUILTIN.has(bare(t.slice(t.lastIndexOf(":") + 1)))

const builtinRows = rows.filter((r) => isBuiltinShaped(r.target))
const builtinExternal = builtinRows.filter((r) => r.ext && r.reason === REASON)
const builtinNotExternal = builtinRows.filter((r) => !(r.ext && r.reason === REASON))
// THE CONTROL rows: a type reference whose name THIS FILE declares. Must never be claimed external.
const controlRows = rows.filter((r) => {
  const t = r.target
  if (t.includes(":")) return false
  return (declTypesByFile.get(r.file) ?? new Set<string>()).has(bare(t))
})
const controlClaimedExternal = controlRows.filter((r) => r.ext || r.reason !== undefined)
// A builtin-SHAPED name declared locally is the one place both classes meet; assert it cannot exist.
const shadowedBuiltins = controlRows.filter((r) => isBuiltinShaped(r.target))

const failures: string[] = []

if (builtinExternal.length === 0) {
  failures.push(
    `(a) FAIL — no type-reference row to a predefined type carries isExternalTarget:true + ` +
      `externalReason:"${REASON}" (walked ${parsed} files; ${builtinRows.length} builtin-typed rows seen)`,
  )
}
if (controlRows.length === 0) {
  failures.push(
    `(b) FAIL — CONTROL IS VACUOUS: no type reference to a LOCALLY-declared type was found in the ` +
      `walk, so the "declared here is not external" rule was never exercised`,
  )
}
if (controlClaimedExternal.length > 0) {
  failures.push(
    `(b) FAIL — CONTROL BROKEN: ${controlClaimedExternal.length} type reference(s) to a type declared ` +
      `in the SAME FILE were claimed external, e.g. ` +
      controlClaimedExternal
        .slice(0, 3)
        .map((r) => `${path.basename(r.file)}:${r.line} ${r.target}`)
        .join(" · "),
  )
}
if (builtinRows.length < 20) {
  failures.push(
    `(c) FAIL — NON-VACUITY: only ${builtinRows.length} builtin-type rows seen across ${parsed} files ` +
      `(need >= 20)`,
  )
}

// (b2) THE SHADOW FIXTURE — the case the corpus cannot supply. A module may legally shadow a
// predefined type; when it does, the file's OWN declaration must win and the row must NOT be
// claimed external. `string/0` shadows, `binary/0` and `integer/0` do not, so ONE file exercises
// both arms of the rule and a fix that stamped any builtin-shaped name would fail here.
const SHADOW_SRC = `-module(shadow_mod).
-type string() :: binary().
-spec f(string()) -> integer().
f(X) -> byte_size(X).
`
const shadowOut: any = await ASTEngine.parseFile("/tmp/shadow_mod.erl", SHADOW_SRC)
const shadowRows = (shadowOut?.relationships ?? [])
  .filter((r: any) => (r.metadata ?? {}).context === "type reference")
  .map((r: any) => {
    const md = (r.metadata ?? {}) as any
    return {
      target: String(r.target ?? ""),
      ext: md.isExternalTarget === true,
      reason: typeof md.externalReason === "string" ? md.externalReason : undefined,
    }
  })
const shadowDeclRow = shadowRows.find((r: any) => r.target === "string")
const shadowBuiltinRow = shadowRows.find((r: any) => r.target === "integer")
const shadowFailures: string[] = []
if (!shadowDeclRow) shadowFailures.push("(b2) FAIL — the shadow fixture produced no `string` type reference")
else if (shadowDeclRow.ext || shadowDeclRow.reason !== undefined) {
  shadowFailures.push(
    `(b2) FAIL — CONTROL BROKEN: \`string()\` was declared in the same file as \`-type string()\`, ` +
      `yet the reference was claimed external (reason=${shadowDeclRow.reason ?? "none"})`,
  )
}
if (!shadowBuiltinRow) shadowFailures.push("(b2) FAIL — the shadow fixture produced no `integer` type reference")
else if (!(shadowBuiltinRow.ext && shadowBuiltinRow.reason === REASON)) {
  shadowFailures.push(
    `(b2) FAIL — the SIBLING builtin \`integer()\` in the same file was not claimed external, so the ` +
      `shadow guard swallowed a genuine builtin`,
  )
}
failures.push(...shadowFailures)

const pct = builtinRows.length ? ((100 * builtinExternal.length) / builtinRows.length).toFixed(1) : "0.0"
console.log(`erlang builtin-type externality — ER-D51`)
console.log(`  walked ${parsed} files (${failed} unreadable/unparseable)`)
console.log(`  (a) builtin-type rows: ${builtinRows.length}  claimed external: ${builtinExternal.length} (${pct}%)`)
console.log(`      NOT claimed external: ${builtinNotExternal.length}`)
console.log(`  (b) CONTROL rows (type declared in the same file): ${controlRows.length}`)
console.log(`      claimed external: ${controlClaimedExternal.length}  (must be 0)`)
console.log(`      builtin-shaped names declared locally: ${shadowedBuiltins.length}`)
console.log(`  (c) non-vacuity floor: 20 — ${builtinRows.length >= 20 ? "PASS" : "FAIL"}`)
console.log(`  (b2) shadow fixture — \`string()\` locally declared: ${shadowDeclRow ? (shadowDeclRow.ext ? "CLAIMED EXTERNAL (must not)" : "not external OK") : "MISSING"}`)
console.log(`       sibling \`integer()\` in the same file: ${shadowBuiltinRow ? (shadowBuiltinRow.ext && shadowBuiltinRow.reason === REASON ? "external OK" : "NOT external (must be)") : "MISSING"}`)

if (failures.length > 0) {
  console.log("")
  for (const f of failures) console.log("  " + f)
  console.log("\nRESULT: RED")
  process.exit(1)
}
console.log("\nRESULT: GREEN")
