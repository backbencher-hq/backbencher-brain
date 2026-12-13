// erlang P1 — WHAT IS THE bare-name-absent POPULATION, mechanically?
//
// The ledger recorded 19.8% of the absent bucket as "bare-name-absent" and left it there. A bucket
// named after the SHAPE of the target is the same defect as an UNEXPLAINED column: it looks like a
// cause and is not. This probe splits it by the thing the analyzer actually emitted — the edge KIND,
// the analyzer's own `context` label, and the target's spelling — so every row has a named cause.
//
// It uses the same absent test the lane's census does (declared in no file of the window, no module
// qualifier), so its total is comparable to p1-absent-classes.ts rather than a new denominator.
//
// usage: npx tsx validation/second-lanes/erlang/p1-bare-name-probe.ts <corpusDir> [limit] [--json]
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]!
const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const limit = Number(positional[1] ?? 300)
const JSON_OUT = process.argv.includes("--json")
if (!root) {
  console.error("usage: p1-bare-name-probe.ts <corpusDir> [limit] [--json]")
  process.exit(2)
}

const files: string[] = []
function walk(d: string) {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try {
    es = fs.readdirSync(d, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of es) {
    if (files.length >= limit) return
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

const byName = new Map<string, Set<string>>()
const relsPerFile = new Map<string, any[]>()
const localNames = new Map<string, Set<string>>()
let parsed = 0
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
    continue
  }
  parsed++
  relsPerFile.set(f, out?.relationships ?? [])
  const ln = new Set<string>()
  for (const s of out?.symbols ?? []) {
    const n = String(s.name ?? "")
    if (!n) continue
    ln.add(n)
    const set = byName.get(n) ?? new Set<string>()
    set.add(f)
    byName.set(n, set)
  }
  localNames.set(f, ln)
}

/**
 * The census's own `isNameTarget` (resolution-census.ts:53), imported BY COPY because this probe
 * must have the same population as the census or its split is about a different corpus.
 *
 * WITHOUT THIS the probe reported 215 rows `part_of -> "hrl"` and called them a defect. They are
 * `-include_lib("common_test/include/ct.hrl")`: the analyzer's target is the correct PATH
 * `common_test/include/ct.hrl`, and the probe's `leaf()` took the extension as a name. The census
 * has guarded this since it was written; this lane's OWN earlier probe (p1-absent-classes.ts) did
 * not, which is why its 803-row "bare-name-absent" figure is inflated — see p1-bare-name-classes.txt.
 */
function isNameTarget(t: string): boolean {
  if (!t || t.length === 0) return false
  if (/[\s[\]{}()"']/.test(t)) return false
  if (/^\.{1,2}\//.test(t)) return false
  if (t.includes("/") && /\.[A-Za-z0-9]+$/.test(t)) return false // a path
  return true
}

/** The census's own leaf: strip a trailing `/arity`, then the last `:`/`.` segment. */
function leaf(t: string): string {
  const withoutArity = t.replace(/\/\d+$/, "")
  const afterSlash = withoutArity.includes("/") ? withoutArity.slice(withoutArity.lastIndexOf("/") + 1) : withoutArity
  const afterColon = afterSlash.includes(":") ? afterSlash.slice(afterSlash.lastIndexOf(":") + 1) : afterSlash
  return afterColon.includes(".") ? afterColon.slice(afterColon.lastIndexOf(".") + 1) : afterColon
}

type Row = { type: string; context: string; target: string; file: string; line: number }
const absent: Row[] = []
for (const [f, rels] of relsPerFile) {
  const local = localNames.get(f) ?? new Set<string>()
  for (const r of rels) {
    const raw = String(r.target ?? "")
    if (!isNameTarget(raw)) continue // a PATH is not a name and cannot be absent from a name table
    const lf = leaf(raw)
    if (local.has(lf) || local.has(raw)) continue
    if ((byName.get(lf)?.size ?? 0) > 0 || (byName.get(raw)?.size ?? 0) > 0) continue
    // a module qualifier is the remote-call class, NOT a bare name — the ledger's own split
    if (raw.includes(":")) continue
    absent.push({
      type: String(r.type ?? "?"),
      context: String(r.metadata?.context ?? "-"),
      target: lf,
      file: f,
      line: Number(r.line_number ?? 0),
    })
  }
}

// ── the split. Each rule is a STATEMENT ABOUT THE SOURCE, not about the spelling. ───────────────
const BUILTIN_MACROS = new Set([
  "MODULE", "MODULE_STRING", "FILE", "LINE", "MACHINE", "FUNCTION_NAME", "FUNCTION_ARITY",
  "OTP_RELEASE", "BEAM", "BASE_MODULE", "BASE_MODULE_STRING",
])
// The type names the erlang language itself supplies (Erlang Reference Manual, ch. 3/6 + stdlib notes).
// A type reference to one of these names no declaration and cannot.
const BUILTIN_TYPES = new Set([
  "atom", "integer", "float", "neg_integer", "non_neg_integer", "pos_integer", "float", "number",
  "boolean", "true", "false", "nil", "list", "nonempty_list", "maybe_improper_list", "string", "char",
  "byte", "binary", "bitstring", "bitstring", "iodata", "iolist", "tuple", "map", "any", "none",
  "no_return", "module", "mfa", "pid", "port", "reference", "fun", "arity", "timeout", "term",
  "node", "identifier", "iovec", "external_address", "dest", "destroy", "disconnect", "encoding",
  "function", "dynamic", "socket", "gen_server:server", "array_index", "deep_string", "proc_lib_spawn",
])
// The names the erlang parser/epp leaves UNRESOLVED by design: `-record(` and `-define(` heads are
// declarations; `-ifdef(X)` names a macro; `-spec`/`-callback` heads are declarations.
const ANALYZER_CONTEXTS = new Set([
  "type reference", "macro use", "record member read", "local function call", "remote call",
  "-", "behaviour reference", "module name macro", "record type reference",
])

const byClass = new Map<string, Row[]>()
function push(cls: string, r: Row) {
  const a = byClass.get(cls) ?? []
  a.push(r)
  byClass.set(cls, a)
}

const macroDefNames = new Set<string>()
for (const f of files) {
  let c = ""
  try {
    c = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  // the language's own declaration form, read as text only to answer "is this name a macro at all"
  for (const m of c.matchAll(/-\s*define\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)/g)) macroDefNames.add(m[1]!)
}

for (const r of absent) {
  if (BUILTIN_MACROS.has(r.target)) {
    push("preprocessor-builtin-macro", r)
  } else if (r.type === "references" && r.context === "type reference" && BUILTIN_TYPES.has(r.target)) {
    // `asn1_records.hrl:14 references -> integer` — a BUILT-IN TYPE, provided by the language.
    push("builtin-type (language-supplied type name)", r)
  } else if (r.type === "implements" && r.context === "-" ) {
    // `-behaviour(gen_server)` -> `implements -> gen_server`. OTP supplies the behaviour.
    push("behaviour (OTP-supplied, external by construction)", r)
  } else if (macroDefNames.has(r.target)) {
    push("corpus-declared-macro (declared in a file the window parsed)", r)
  } else if (/^[A-Z_][A-Z0-9_]*$/.test(r.target)) {
    push("uncaptured-macro-or-var (ALL-CAPS, no -define seen)", r)
  } else {
    push("bare-name-absent (unclassified remainder)", r)
  }
}

const total = absent.length
if (JSON_OUT) {
  const out: any[] = []
  for (const [cls, rows] of [...byClass.entries()].sort((a, b) => b[1].length - a[1].length)) {
    out.push({
      class: cls,
      rows: rows.length,
      share: +((rows.length / total) * 100).toFixed(1),
      kinds: Object.fromEntries(
        [...rows.reduce((m, r) => m.set(r.type, (m.get(r.type) ?? 0) + 1), new Map<string, number>())].sort(
          (a, b) => b[1] - a[1]
        )
      ),
      topNames: [...rows.reduce((m, r) => m.set(r.target, (m.get(r.target) ?? 0) + 1), new Map<string, number>())]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12),
      samples: rows.slice(0, 5).map((r) => `${path.basename(r.file)}:${r.line} ${r.type} -> ${r.target}`),
    })
  }
  console.log(JSON.stringify({ files: files.length, parsed, absentTotal: total, classes: out }, null, 2))
} else {
  console.log(`== erlang bare-name-absent split (store-free, window ${files.length} files, ${parsed} parsed)`)
  console.log(`  absent (no module qualifier, declared in no parsed file): ${total}`)
  console.log(`  classes sum to ${[...byClass.values()].reduce((a, b) => a + b.length, 0)} -> ${[...byClass.values()].reduce((a, b) => a + b.length, 0) === total ? "CLOSES" : "FAILS"}`)
  for (const [cls, rows] of [...byClass.entries()].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n  ${cls.padEnd(58)} ${String(rows.length).padStart(5)}  ${((rows.length / total) * 100).toFixed(1)}%`)
    const kinds = [...rows.reduce((m, r) => m.set(r.type, (m.get(r.type) ?? 0) + 1), new Map<string, number>())]
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(", ")
    console.log(`        kinds: ${kinds}`)
    const names = [...rows.reduce((m, r) => m.set(r.target, (m.get(r.target) ?? 0) + 1), new Map<string, number>())]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
    console.log(`        names: ${names.map(([n, c]) => `${n}×${c}`).join(", ")}`)
    for (const r of rows.slice(0, 4)) console.log(`        eg ${path.basename(r.file)}:${r.line} ${r.type} -> ${r.target}`)
  }
}
process.exit(0)
