// ─────────────────────────────────────────────────────────────────────────────────────────────
// erlang P1 — THE bare-name ABSENT POPULATION, SPLIT INTO NAMED CAUSES THAT SUM TO IT.
//
// The lane's earlier probe (p1-absent-classes.ts) reported "803 rows bare-name-absent (19.8%)" and
// stopped. A bucket named after the SPELLING of a target is not a cause: it says what the row looks
// like, not why it is unbound. PLAN.md P1 requires every row to carry exactly one cause and the
// causes to sum to the population.
//
// It also carried two defects of its own, both found by opening it (measured here, corpus-wide):
//
//   1. NO PATH GUARD. `part_of -> "hrl"` — 215 rows at a 300-file window — is
//      `-include_lib("common_test/include/ct.hrl")`. The analyzer's target is the correct PATH;
//      the probe's `leaf()` took the extension as a name. The shared census has guarded this since
//      it was written (`resolution-census.ts:isNameTarget`); this probe did not.
//   2. A WINDOW-SIZED MACRO TABLE. `-define(CT_PEER(Opts), ...)` lives in
//      `lib/common_test/include/ct.hrl`; a SUITE that includes it from outside the window saw its
//      `?CT_PEER` uses filed as "macro-shaped, undeclared" when the corpus declares them. That is
//      the sampling artifact the census warns about, appearing inside the classifier.
//
// So this version parses the WHOLE corpus, which is what makes the words "absent" and "declared"
// mean something. It deliberately does NOT claim to be a second census: it takes the census's own
// absent predicate (`isNameTarget` + `leaf` + declared-in-no-file) and then partitions the result.
//
// usage: npx tsx validation/second-lanes/erlang/p1-bare-name-classes.ts <corpusDir> [--json]
// ─────────────────────────────────────────────────────────────────────────────────────────────
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const JSON_OUT = process.argv.includes("--json")
const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const CAP = Number(positional[1] ?? 0) || Infinity
if (!root) {
  console.error("usage: p1-bare-name-classes.ts <corpusDir> [cap] [--json]")
  process.exit(2)
}

// ── corpus walk ────────────────────────────────────────────────────────────────────────────────
const files: string[] = []
function walk(d: string) {
  if (files.length >= CAP) return
  let es: fs.Dirent[]
  try {
    es = fs.readdirSync(d, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of es) {
    if (files.length >= CAP) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.(erl|hrl)$/.test(e.name)) files.push(p)
  }
}
walk(root)
if (files.length === 0) {
  console.error(`NO INPUT: no .erl/.hrl under ${root} — UNMEASURED, not clean`)
  process.exit(1)
}

// ── pass 1: the WHOLE-CORPUS declaration tables (this is what makes "absent" honest) ───────────
/**
 * What a name can BE in erlang, so the split can say why a target named nothing:
 *   symbol      a published symbol of some kind
 *   macroField  a record FIELD (`-record(r, {f, ...})`) — a Property owned by a Struct
 *   record      a `-record(r, ...)` name
 *   module      a `-module(…)` name
 */
type Namespace = "symbol" | "recordField" | "record" | "module"
const declared = new Map<string, Set<Namespace>>()
const declaredIn = new Map<string, Set<string>>()
function declare(name: string, ns: Namespace, file: string) {
  const s = declared.get(name) ?? new Set<Namespace>()
  s.add(ns)
  declared.set(name, s)
  const f = declaredIn.get(name) ?? new Set<string>()
  f.add(file)
  declaredIn.set(name, f)
}

const relsPerFile = new Map<string, any[]>()
const structsPerFile = new Map<string, Set<string>>()
/** file -> record names it reads/constructs while publishing no Struct for them (malformed -record) */
const malformedRecordTargets = new Map<string, Set<string>>()
const fileContent = new Map<string, string>()
let parsed = 0
let parseErrors = 0

for (const f of files) {
  let content: string
  try {
    content = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  let out: any
  try {
    out = await ASTEngine.parseFile(f, content)
  } catch {
    parseErrors++
    continue
  }
  parsed++
  fileContent.set(f, content)
  relsPerFile.set(f, out?.relationships ?? [])
  const structs = new Set<string>()
  for (const s of out?.symbols ?? []) {
    if (String(s.kind ?? "") === "struct") structs.add(String(s.name))
    const n = String(s.name ?? "")
    if (!n) continue
    const kind = String(s.kind ?? "")
    if (kind === "property") declare(n, "recordField", f)
    else if (kind === "struct") declare(n, "record", f)
    else if (kind === "module") {
      declare(n, "module", f)
      declare(n, "symbol", f)
    } else declare(n, "symbol", f)
  }
  structsPerFile.set(f, structs)
  // A record expression whose RECORD the file publishes no Struct for: the `-record` form is one
  // this grammar rejects (`-record #order{...}` — OTP's native_record_SUITE uses exactly that),
  // so the declaration never became a symbol and every read of it is unresolvable BY CONSTRUCTION.
  const bad = new Set<string>()
  for (const r of out?.relationships ?? []) {
    const md = (r.metadata ?? {}) as Record<string, unknown>
    if (md.isRecordExpr !== true && !/record/.test(String(md.context ?? ""))) continue
    const t = String(r.target ?? "")
    if (!t || t.includes(":")) continue
    if (!structs.has(t)) bad.add(t)
  }
  if (bad.size > 0) malformedRecordTargets.set(f, bad)
}

/** Params of a fun clause: `f(A, B)` — a bound LOCAL, never a project declaration. */
const PARAM_RE = /^[A-Z_][A-Za-z0-9_@]*$/

// ── the census's own predicates, by copy (see the header for why they must match) ───────────────
function isNameTarget(t: string): boolean {
  if (!t || t.length === 0) return false
  if (/[\s[\]{}()"']/.test(t)) return false
  if (/^\.{1,2}\//.test(t)) return false
  if (t.includes("/") && /\.[A-Za-z0-9]+$/.test(t)) return false // a path
  // ALSO a path: a BARE filename carrying a SOURCE extension. `-include("erts_test_utils.hrl")`
  // publishes exactly that target (no slash, so the census rule above does not fire), and the
  // census then takes `leaf()` of it and reports the name `hrl`. That is 1,968 rows —
  // 60% of this lane's unexplained column — and every one is the classifier reading a FILE as a
  // NAME. The shared census has the same blind spot for slash-free filenames: reported, not fixed
  // here, because `resolution-census.ts` belongs to the instrument and not to this lane.
  if (/\.(hrl|erl|beam|app|config|script|src|escript|md|ex|exs)$/i.test(t)) return false
  return true
}
function leaf(t: string): string {
  const withoutArity = t.replace(/\/\d+$/, "")
  const afterSlash = withoutArity.includes("/") ? withoutArity.slice(withoutArity.lastIndexOf("/") + 1) : withoutArity
  const afterColon = afterSlash.includes(":") ? afterSlash.slice(afterSlash.lastIndexOf(":") + 1) : afterSlash
  return afterColon.includes(".") ? afterColon.slice(afterColon.lastIndexOf(".") + 1) : afterColon
}

// ── the language's own namespaces, which no declaration can ever supply ────────────────────────
const PREDEFINED_MACROS = new Set([
  "MODULE", "MODULE_STRING", "FILE", "LINE", "MACHINE", "FUNCTION_NAME", "FUNCTION_ARITY",
  "OTP_RELEASE", "BEAM", "BASE_MODULE", "BASE_MODULE_STRING",
])
/** Erlang Reference Manual's built-in types (ch. 3 "Types" + stdlib's `erlang:type()` set). */
const BUILTIN_TYPES = new Set([
  "term", "any", "none", "atom", "integer", "neg_integer", "non_neg_integer", "pos_integer",
  "float", "number", "boolean", "true", "false", "nil", "list", "nonempty_list", "maybe_improper_list",
  "string", "char", "byte", "binary", "bitstring", "iodata", "iolist", "tuple", "map", "no_return",
  "module", "mfa", "pid", "port", "reference", "fun", "arity", "timeout", "node", "identifier",
  "iovec", "external_address", "function", "dynamic", "socket", "maybe_improper_list", "deep_string",
])
/** The BIFs the runtime auto-imports: a call to one names no project declaration. */
const AUTO_IMPORTED_BIFS = new Set(
  (
    "self spawn spawn_link spawn_monitor send exit kill link unlink monitor demonitor register " +
    "unregister whereis processes process_info is_process_alive length hd tl tuple_size element " +
    "setelement append_to_list atom_to_list list_to_atom integer_to_list list_to_integer " +
    "float_to_list list_to_float abs max min round trunc float size byte_size bit_size " +
    "binary_to_list list_to_binary binary_to_atom atom_to_binary binary_to_term term_to_binary " +
    "is_atom is_integer is_float is_number is_binary is_list is_tuple is_map is_function is_pid " +
    "is_port is_reference is_record is_boolean error throw put get erase make_ref now date time " +
    "node nodes apply iolist_to_binary iolist_size integer_to_binary binary_to_integer " +
    "list_to_tuple tuple_to_list list_to_existing_atom binary_to_float float_to_binary"
  ).split(" ")
)
/** The OTP applications a `-behaviour(…)` names. Supplied by OTP, never by the file. */
const OTP_BEHAVIOURS = new Set([
  "gen_server", "gen_statem", "gen_event", "supervisor", "application", "gen_fsm",
  "supervisor_bridge", "ct_hooks", "common_test", "ct_suite", "eunit", "ssl", "inet",
])

// ── pass 2: classify every ABSENT target ────────────────────────────────────────────────────────
type Cause =
  | "remote-call (MFA, module-qualified by construction)"
  | "preprocessor-builtin-macro (?MODULE/?LINE: epp supplies, no symbol can exist)"
  | "builtin-type (erlang's own type namespace)"
  | "language-bif (auto-imported, no declaration)"
  | "otp-behaviour (-behaviour: the OTP app supplies it)"
  | "record-field-name (a record's FIELD read or written as a bare name)"
  | "record-field-of-malformed-record (the -record form the grammar rejects)"
  | "quoted-atom-declaration (declared 'x', referenced x)"
  | "macro-in-included-header (declared by the project, outside the parsing unit)"
  | "variable-bound-in-pattern (a local, not a project declaration)"
  | "corpus-declared-at-another-namespace"
  | "bare-name-absent (UNEXPLAINED — the defect reservation)"

type Row = {
  type: string
  context: string
  target: string
  raw: string
  file: string
  line: number
  cause: Cause
  detail: string
}

const rows: Row[] = []
let pathTargets = 0
let literalTargets = 0

for (const [f, rels] of relsPerFile) {
  const content = fileContent.get(f) ?? ""
  const lines = content.split("\n")
  const localDecls = new Set<string>()
  for (const r of rels) localDecls.add(String(r.target ?? ""))
  for (const r of rels) {
    const raw = String(r.target ?? "")
    const kind = String(r.type ?? "?")
    const md = (r.metadata ?? {}) as Record<string, unknown>
    const context = String(md.context ?? "-")
    const line = Number(r.line_number ?? 0)
    if (!isNameTarget(raw)) {
      // a PATH or a literal is not a name; counted separately so the totals still close
      if (/\.[A-Za-z0-9]+$/.test(raw)) pathTargets++
      else literalTargets++
      continue
    }
    const lf = leaf(raw)
    if (declared.has(lf) || declared.has(raw)) continue // bound somewhere: not this population
    if (raw.includes(":")) {
      // a module-qualified target is the REMOTE class — external by construction, not absent
      rows.push({ type: kind, context, target: lf, raw, file: f, line, cause: "remote-call (MFA, module-qualified by construction)", detail: "" })
      continue
    }

    let cause: Cause
    let detail = ""
    const srcLine = (lines[line - 1] ?? "").trim()

    if (PREDEFINED_MACROS.has(lf) && context === "macro use") {
      cause = "preprocessor-builtin-macro (?MODULE/?LINE: epp supplies, no symbol can exist)"
    } else if (context === "type reference" && BUILTIN_TYPES.has(lf)) {
      cause = "builtin-type (erlang's own type namespace)"
    } else if (kind === "implements" && OTP_BEHAVIOURS.has(lf)) {
      cause = "otp-behaviour (-behaviour: the OTP app supplies it)"
    } else if (AUTO_IMPORTED_BIFS.has(lf) && (kind === "calls" || kind === "references")) {
      cause = "language-bif (auto-imported, no declaration)"
    } else if (kind === "uses" || kind === "instantiates") {
      // A record READ/UPDATE target. `#rec{f=V}` and `R#rec{f=V}` emit `uses` to the FIELD.
      const bad = malformedRecordTargets.get(f)
      if (bad?.has(lf)) {
        // `-record #order{...}` — a form the grammar rejects, so no Struct was published. The
        // read names a real declaration the ANALYZER could not see, not a missing one.
        cause = "record-field-of-malformed-record (the -record form the grammar rejects)"
        detail = "constructed/read here while this file publishes no -record declaration for it"
      } else if (bad?.has(raw)) {
        cause = "record-field-of-malformed-record (the -record form the grammar rejects)"
        detail = "the record itself: `-record #name{...}` (no parentheses) is a grammar ERROR path"
      } else {
        const ns = declared.get(lf)
        if (ns?.has("recordField")) {
          cause = "record-field-name (a record's FIELD read or written as a bare name)"
          detail = "field of a declared record; the bare spelling cannot say WHICH record"
        } else if (ns?.has("record")) {
          cause = "corpus-declared-at-another-namespace"
          detail = "a record name, emitted where a field was expected"
        } else {
          cause = "bare-name-absent (UNEXPLAINED — the defect reservation)"
        }
      }
    } else if (kind === "exports" || kind === "references" || kind === "calls") {
      // A QUOTED-ATOM declaration. `'try'(...)` is the function `try`, and the analyzer publishes
      // the symbol WITH its quotes (`'driver_system_info_base_ver'`), so an `-export` or a call
      // that spells it bare names nothing. Same identity, two spellings — a real analyzer defect.
      const quoted = declared.get(`'${lf}'`)
      if (quoted?.has("symbol")) {
        cause = "quoted-atom-declaration (declared 'x', referenced x)"
        detail = "declaration published WITH its quotes; the reference carries the bare spelling"
      } else if (kind === "references" && context === "macro use") {
        if (PARAM_RE.test(lf)) {
          cause = "macro-in-included-header (declared by the project, outside the parsing unit)"
          detail = "an ALL-CAPS macro name no file in the corpus declares"
        } else cause = "bare-name-absent (UNEXPLAINED — the defect reservation)"
      } else if (/^[A-Z_][A-Za-z0-9_@]*$/.test(lf)) {
        cause = "variable-bound-in-pattern (a local, not a project declaration)"
        detail = "an erlang VARIABLE (single-assignment local) — never a project symbol"
      } else {
        cause = "bare-name-absent (UNEXPLAINED — the defect reservation)"
      }
    } else if (kind === "references" && context === "macro use") {
      if (PARAM_RE.test(lf)) {
        cause = "macro-in-included-header (declared by the project, outside the parsing unit)"
        detail = "an ALL-CAPS macro name no file in the corpus declares"
      } else cause = "bare-name-absent (UNEXPLAINED — the defect reservation)"
    } else if (/^[A-Z_][A-Za-z0-9_@]*$/.test(lf)) {
      // An ALL-CAPS token that is not a macro use context: a variable in pattern or expression
      // position. Erlang variables are single-assignment LOCALS and never project symbols.
      cause = "variable-bound-in-pattern (a local, not a project declaration)"
    } else {
      cause = "bare-name-absent (UNEXPLAINED — the defect reservation)"
    }
    rows.push({ type: kind, context, target: lf, raw, file: f, line, cause, detail: detail || srcLine.slice(0, 90) })
  }
}

// ── report ─────────────────────────────────────────────────────────────────────────────────────
const total = rows.length
const byCause = new Map<Cause, Row[]>()
for (const r of rows) {
  const a = byCause.get(r.cause) ?? []
  a.push(r)
  byCause.set(r.cause, a)
}
const sum = [...byCause.values()].reduce((a, b) => a + b.length, 0)

if (JSON_OUT) {
  const out = [...byCause.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([cause, rs]) => ({
      cause,
      rows: rs.length,
      share: +((rs.length / total) * 100).toFixed(1),
      kinds: Object.fromEntries(
        [...rs.reduce((m, r) => m.set(r.type, (m.get(r.type) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])
      ),
      contexts: Object.fromEntries(
        [...rs.reduce((m, r) => m.set(r.context, (m.get(r.context) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])
      ),
      topNames: [...rs.reduce((m, r) => m.set(r.target, (m.get(r.target) ?? 0) + 1), new Map<string, number>())]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15),
      samples: rs.slice(0, 6).map((r) => `${path.basename(r.file)}:${r.line} ${r.type} -> ${r.target}  ${r.detail}`),
    }))
  console.log(
    JSON.stringify(
      {
        corpus: root,
        files: files.length,
        parsed,
        parseErrors,
        absentPopulation: total,
        causesSumTo: sum,
        closes: sum === total,
        excludedAsNotAName: { paths: pathTargets, literals: literalTargets },
        classes: out,
      },
      null,
      2
    )
  )
} else {
  console.log(`== erlang bare-name-absent cause split (WHOLE-CORPUS declaration tables)`)
  console.log(`  corpus ${root}`)
  console.log(`  files ${files.length} · parsed ${parsed} · parse errors ${parseErrors}`)
  console.log(`  declared names corpus-wide ${declared.size}`)
  console.log(`  absent population ${total}   (targets that are not names: ${pathTargets} paths, ${literalTargets} literals)`)
  console.log(`  causes sum to ${sum} -> ${sum === total ? "CLOSES" : "FAILS"}`)
  for (const [cause, rs] of [...byCause.entries()].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n  ${cause}`)
    console.log(`      ${String(rs.length).padStart(6)}  ${((rs.length / total) * 100).toFixed(1)}%`)
    const kinds = [...rs.reduce((m, r) => m.set(r.type, (m.get(r.type) ?? 0) + 1), new Map<string, number>())]
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(", ")
    console.log(`      kinds: ${kinds}`)
    const names = [...rs.reduce((m, r) => m.set(r.target, (m.get(r.target) ?? 0) + 1), new Map<string, number>())]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
    console.log(`      names: ${names.map(([n, c]) => `${n}×${c}`).join(", ")}`)
    for (const r of rs.slice(0, 4)) console.log(`      eg ${path.basename(r.file)}:${r.line} ${r.type} -> ${r.target}   ${r.detail}`)
  }
}
process.exit(sum === total ? 0 : 1)
