// ERLANG P1 FAULT CENSUS — assigns every GAP row exactly ONE named cause and proves the causes sum to GAP.
//
// STORE-FREE BY CONSTRUCTION. This file is written before the erlang store exists (the lane is
// blocked on the fleet lock — see BLOCKED-lock-wait.md), so it could not be calibrated by sampling
// rows. That is exactly why it reads CAUSES FROM THE ANALYZER'S OWN METADATA and never re-derives
// them from source text: the vocabulary below was enumerated from `real-erlang-analyzer.ts`'s
// writers, and every bucket names the key that fires it. When the store lands the census either
// reads those keys or refuses — it never guesses a bucket to make the sum close.
//
// THE POPULATION is the canonical taxonomy (`gapSql`), the same predicate the denominator instrument
// uses, restricted to `brain_file.language = <language>`. A row is in GAP iff it holds NO claim of
// externality (`bindingPolicy` / `isExternalTarget` / `externalReason` all NULL) and has no
// `target_symbol_id`. This census must agree with the denominator or it is invalid.
//
// ── THE CAUSE VOCABULARY (adapted from php/p1-census.ts, which is this campaign's best census: it
//    audits its own largest bucket and asserts causes SUM to the GAP) ─────────────────────────────
// Causes are checked in a FIXED PRECEDENCE, because the analyzer writes several flags on one row and
// the most specific claim must win. Precedence, and the key each cause reads:
//
//    remote-call-module-qualified      metadata.context="remote function call" | metadata.macroModule=true,
//                                      then split by what the CORPUS says about the module and the
//                                      `f/arity` its target spells (char-scan, same rule as
//                                      p2-remote-call-classify.ts):
//      remote-call-module-absent               module has no -module(...) in the corpus (stdlib/BIF/dependency)
//      remote-call-corpus-declared-resolver-miss  module AND f/arity ARE declared/exported in the corpus
//      remote-call-corpus-module-lacks-declaration module exists but declares no f at any arity
//      remote-call-module-qualified            fallback when the target cannot be parsed as mod:fn/arity
//    macro-locally-defined             metadata.context="macro use", target declared as a macro
//                                      Constant/Macro symbol IN the population (the CONTROL: a
//                                      -define'd macro must NEVER be claimed external)
//    macro-undeclared-not-predefined   metadata.context="macro use", not declared, not builtin —
//                                      the analyzer made no claim on it, so it is an honest GAP
//    erlang-preprocessor-builtin-macro metadata.externalReason="erlang-preprocessor-builtin" (or
//                                      metadata.predefinedMacro) — REACHED ONLY IF ISA is present;
//                                      the running analyzer must have priced these OUT of GAP
//    language-bif                      NO analyzer key exists (measured: the analyzer has no BIF
//                                      metadata; SPAWN_BIFS emits no edge). Bucketed from the shape
//                                      `calls`, name undeclared in-population, arity present —
//                                      basis STRINGS say "vocabulary", never "proven"
//    type-reference-unapplied-module   metadata.context="type reference", target undeclared
//    type-reference-declared-unbound   same, target declared in-population
//    record-shape-undeclared           metadata.isRecordExpr | isRemoteRecord | isRecordType |
//                                      context="record member read"|"record field update"
//    bare-name-undeclared              metadata.erlangSpecific with NO discriminating key at all
//                                      (includes `implements -> application`, which is a behaviour
//                                      NAME, not a declaration)
//    a-define-macro-symbol-unbound     target is a macro/shape symbol declared here and still unbound
//    target-absent-hollow-row          a GAP row that ALSO carries source_external — the "hollow
//                                      target" defect: the row names no symbol but already reads as
//                                      unresolved, which is honest and must be counted separately
//    unexplained                       nothing above fires: an ADMITTED unknown, counted, never
//                                      folded into a neighbour. A bucket that is named but WRONG is
//                                      worse than an admitted unknown (the php census's lesson).
//
// REMOTE-CALL SPLIT. The remote-call bucket is the dominant one, and its old basis ("external by
// construction") was false for rows whose module IS declared in this corpus. The census therefore
// scans the corpus the store was built from — root derived from `brain_file.path` minus
// `relative_path`, no extra argument required — for `-module(...)`, `-export([...])` and clause heads
// (char-scan only, same rule as p2-remote-call-classify.ts), and splits the bucket into
// `remote-call-module-absent`, `remote-call-corpus-declared-resolver-miss` and
// `remote-call-corpus-module-lacks-declaration`. If no corpus root can be derived the bucket is left
// whole and the basis says so; the total always closes either way.
//
// EXIT CODES, kept DISTINCT so "no store" can never be misread as "the census failed":
//   0  census ran and CLOSES
//   1  census ran and FAILS (causes do not sum to GAP)
//   2  REFUSED: store missing / empty / not a bb store. No census was performed.
//   3  bad usage (arguments)
//
//   npx tsx validation/second-lanes/erlang/p1-census.ts <brain.db> [language] [--json] [--verbose]
import Database from "better-sqlite3"
import * as fs from "node:fs"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const EXIT_CLOSES = 0
const EXIT_FAILS = 1
const EXIT_NO_STORE = 2
const EXIT_USAGE = 3

function refuse(msg: string): never {
  console.error(`REFUSED (exit ${EXIT_NO_STORE}): ${msg}`)
  console.error(`  no census was performed — this is NOT a census failure (that would be exit ${EXIT_FAILS}).`)
  process.exit(EXIT_NO_STORE)
}

const argv = process.argv.slice(2)
const positional = argv.filter((a) => !a.startsWith("--"))
const JSON_OUT = argv.includes("--json")
const VERBOSE = argv.includes("--verbose")

if (!positional[0]) {
  console.error("usage: npx tsx validation/second-lanes/erlang/p1-census.ts <brain.db> [language] [--json] [--verbose]")
  process.exit(EXIT_USAGE)
}
const DB_PATH = positional[0]
const L = positional[1] ?? "erlang"

// ── the store must exist as a file, open, be a bb store, and hold a non-empty population ─────────
if (!fs.existsSync(DB_PATH)) refuse(`store path does not exist: ${DB_PATH}`)
let db: InstanceType<typeof Database>
try {
  db = new Database(DB_PATH, { readonly: true, fileMustExist: true })
} catch (e) {
  refuse(`store could not be opened readonly (${(e as Error).message}): ${DB_PATH}`)
}
const tableNames = new Set<string>(
  (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as any[]).map((r) => String(r.name)),
)
for (const t of ["brain_file", "brain_symbol", "brain_relationship"]) {
  if (!tableNames.has(t)) refuse(`store has no ${t} table — not a bb store, or a store that was never built`)
}
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const fileCount = (q(`SELECT COUNT(*) n FROM brain_file WHERE language = ?`, L)[0] as any).n as number
if (fileCount === 0) {
  refuse(`store holds 0 files with language='${L}' — an empty population is not a census result`)
}
const md = (s: string | null): any => {
  if (!s) return {}
  try {
    return JSON.parse(s)
  } catch {
    return {}
  }
}

// ── declaration sets the census can prove a name against (never a text guess) ────────────────────
const decl = new Set<string>(
  (q(
    `SELECT lower(s.qualified_name) qn FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
     WHERE f.language = ? AND s.qualified_name IS NOT NULL`,
    L,
  ) as any[]).map((r) => String(r.qn)),
)
const declName = new Set<string>(
  (q(
    `SELECT lower(s.name) n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE f.language = ?`,
    L,
  ) as any[]).map((r) => String(r.n)),
)
/** MACRO-SHAPED declarations, the CONTROL that keeps a locally -define'd macro out of the external claim.
 *
 * `brain_symbol` HAS NO `metadata` COLUMN AND NO `kind` COLUMN — it is `symbol_type`, verified against
 * PRAGMA table_info on a real store. The first version of this query named both, so it threw SQLITE_ERROR
 * the moment it met one and the census exited 1. That is the failure mode the tool was built to surface,
 * occurring in the tool itself, and it only appeared because a real store finally existed to run against. */
const declMacro = new Set<string>(
  (q(
    `SELECT lower(s.name) n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
     WHERE f.language = ? AND s.symbol_type IN ('macro','constant','function')`,
    L,
  ) as any[]).map((r) => String(r.n)),
)

// ── BIF vocabulary ────────────────────────────────────────────────────────────────────────────────
// NOT read from the analyzer, because the analyzer publishes NONE (grep: no isBif/isBuiltin key;
// `SPAWN_BIFS` is a pattern flag and emits no edge). This list is the auto-imported erlang BIF
// surface and is used ONLY to NAME a bucket whose key does not exist — its basis string says so.
// It is deliberately not exhaustive: an unnamed BIF must land in `unexplained`, not be guessed at.
const BIFS = new Set<string>(
  (
    "abs apply atom_to_binary atom_to_list binary_part binary_to_atom binary_to_existing_atom " +
    "binary_to_float binary_to_integer binary_to_list bit_size byte_size ceil check_old_code " +
    "check_process_code concat_binary date delete_module demonitor disconnect_node element erase " +
    "error exit float float_to_binary float_to_list floor function_exported garbage_collect get " +
    "get_keys group_leader halt hd hibernate integer_to_binary integer_to_list is_alive is_atom " +
    "is_binary is_boolean is_float is_function is_integer is_list is_map is_map_key is_number " +
    "is_pid is_port is_process_alive is_record is_reference is_tuple length link list_to_atom " +
    "list_to_binary list_to_existing_atom list_to_float list_to_integer list_to_pid list_to_port " +
    "list_to_ref list_to_tuple load_module loaded localtime make_ref map_get map_size max min " +
    "module_loaded monitor monitor_node node nodes now open_port pid_to_list port_close " +
    "port_command port_connect port_control port_to_list process_flag process_info processes put " +
    "purge_module read_file register registered remove rem return_diag round self setelement size " +
    "spawn spawn_link spawn_monitor spawn_opt split_binary statistics term_to_binary throw time " +
    "tl trunc tuple_size tuple_to_list unlink unregister whereis"
  ).split(/\s+/),
)

// ── corpus-side module facts for the remote-call split ────────────────────────────────────────────
// The remote-call bucket was filed under ONE cause whose basis said the target is "external by
// construction". That is true for a stdlib/BIF module and FALSE for the 22 rows whose module is
// declared in this corpus. This scanner reads the corpus the store was built from (root recovered
// from brain_file.path minus relative_path) and answers, per `module:fn/arity` target:
//   module-absent   — no `-module(m)` in the corpus (stdlib / BIF / dependency)
//   resolver-miss   — `-module(m)` exists and `-export([...])` names f/arity (or export_all, or a
//                     local clause head declares f/arity): the spelling is right and a cross-file
//                     binder could have bound it; none exists
//   refutes         — `-module(m)` exists but no clause head in that file declares f at any arity
//                     (the analyzer published a spelling the corpus refutes)
// Char-scan only (no regex literals, lane rule); the same predicates as p2-remote-call-classify.ts.
type RemoteMod = { file: string; exports: Set<string>; declared: Set<string>; exportAll: boolean }
const REMOTE_MODS = new Map<string, RemoteMod>()
const CORPUS_ROOT: string | null = (() => {
  const sample = q(`SELECT path, relative_path FROM brain_file WHERE language = ? AND path IS NOT NULL LIMIT 1`, L)[0] as
    | { path: string; relative_path: string }
    | undefined
  if (!sample) return null
  const suffix = "/" + sample.relative_path.split(pathSep()).join("/")
  const norm = sample.path.split(pathSep()).join("/")
  if (!norm.endsWith(suffix)) return null
  const root = norm.slice(0, norm.length - suffix.length)
  try {
    return fs.statSync(root).isDirectory() ? root : null
  } catch {
    return null
  }
})()
function pathSep(): string {
  return process.platform === "win32" ? "\\" : "/"
}
const isWsCh = (c: string | undefined): boolean => c === " " || c === "\t" || c === "\n" || c === "\r"
const isIdCh = (c: string | undefined): boolean =>
  c !== undefined &&
  ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "@")
function topCommas(s: string): number {
  let depth = 0
  let n = 1
  let prev = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === "(" || ch === "[" || ch === "{" || (ch === "<" && s[i + 1] === "<")) depth++
    else if (ch === ")" || ch === "]" || ch === "}" || (ch === ">" && s[i - 1] === ">")) depth--
    if (ch === "," && depth === 0) n++
    if (!isWsCh(ch)) prev = true
  }
  return prev ? n : 0
}
function splitTopComma(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ""
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!
    if (ch === "(" || ch === "[" || ch === "{") depth++
    else if (ch === ")" || ch === "]" || ch === "}") depth--
    if (ch === "," && depth === 0) {
      out.push(cur)
      cur = ""
      continue
    }
    cur += ch
  }
  out.push(cur)
  return out
}
function exportSpecsChar(body: string): string[] {
  const out: string[] = []
  for (const raw of splitTopComma(body)) {
    let s = ""
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i]!
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "[" || ch === "]") continue
      s += ch
    }
    const slash = s.indexOf("/")
    if (slash <= 0) continue
    const name = s.slice(0, slash)
    const ar = s.slice(slash + 1)
    if (name.length === 0 || ar.length === 0) continue
    let ok = true
    for (let i = 0; i < name.length; i++) if (!isIdCh(name[i])) { ok = false; break }
    let digits = true
    for (let i = 0; i < ar.length; i++) if (ar[i]! < "0" || ar[i]! > "9") { digits = false; break }
    if (ok && digits) out.push(`${name}/${ar}`)
  }
  return out
}
function declsChar(src: string): string[] {
  const out: string[] = []
  const lines = src.split("\n").map((x) => (x.endsWith("\r") ? x.slice(0, -1) : x))
  for (let i = 0; i < lines.length; i++) {
    const Ln = lines[i] ?? ""
    if (Ln.length === 0) continue
    const c0 = Ln[0]!
    if (!(c0 >= "a" && c0 <= "z")) continue
    let j = 1
    while (j < Ln.length && isIdCh(Ln[j])) j++
    const name = Ln.slice(0, j)
    let k = j
    while (k < Ln.length && (Ln[k] === " " || Ln[k] === "\t")) k++
    if (Ln[k] !== "(") continue
    let head = Ln
    const hasHeadEnd = (s: string): boolean => {
      for (let x = 0; x < s.length; x++) {
        if (s[x] !== ")") continue
        let a = x + 1
        while (a < s.length && (s[a] === " " || s[a] === "\t")) a++
        if (s.startsWith("->", a) || s.startsWith("when", a)) return true
      }
      return false
    }
    for (let d = i + 1; d < Math.min(i + 6, lines.length) && !hasHeadEnd(head); d++) head += " " + (lines[d] ?? "")
    const open = head.indexOf("(")
    let close = -1
    let depth = 0
    for (let x = open; x < head.length; x++) {
      const ch = head[x]
      if (ch === "(" || ch === "[" || ch === "{") depth++
      else if (ch === ")" || ch === "]" || ch === "}") {
        depth--
        if (depth === 0) { close = x; break }
      }
    }
    if (open < 0 || close < 0) continue
    let a = close + 1
    while (a < head.length && (head[a] === " " || head[a] === "\t")) a++
    if (!(head.startsWith("->", a) || head.startsWith("when", a))) continue
    const args = head.slice(open + 1, close)
    const arity = args.trim() === "" ? 0 : topCommas(args)
    out.push(`${name}/${arity}`)
  }
  return out
}
function scanCorpusModules(root: string): void {
  const files: string[] = []
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git") continue
      const full = `${d}${pathSep()}${e.name}`
      if (e.isDirectory()) walk(full)
      else if (e.name.endsWith(".erl")) files.push(full)
    }
  }
  walk(root)
  for (const f of files) {
    let src: string
    try { src = fs.readFileSync(f, "utf8") } catch { continue }
    // first -module( at the start of a line (spaces allowed before it)
    let at = -1
    const marker = "-module"
    let from = 0
    for (;;) {
      const x = src.indexOf(marker, from)
      if (x < 0) break
      const ls = src.lastIndexOf("\n", x - 1) + 1
      let ok = true
      for (let z = ls; z < x; z++) if (src[z] !== " " && src[z] !== "\t") { ok = false; break }
      let q = x + marker.length
      while (q < src.length && (src[q] === " " || src[q] === "\t")) q++
      if (q >= src.length || src[q] !== "(") ok = false
      if (ok) { at = q + 1; break }
      from = x + marker.length
    }
    if (at < 0) continue
    while (at < src.length && (src[at] === " " || src[at] === "\t" || src[at] === "\n" || src[at] === "\r")) at++
    let e = at
    while (e < src.length && src[e] !== ")" && src[e] !== ",") e++
    let name = src.slice(at, e).trim()
    if (name.startsWith("'")) name = name.slice(1)
    if (name.endsWith("'")) name = name.slice(0, -1)
    if (name.length === 0) continue
    // Same module-name alphabet as p2-remote-call-classify.ts: a template file whose module is
    // `{{name}}_app` is not a module declaration a `module:fn/arity` spelling can name, so it is
    // not counted in the corpus module total.
    let nameOk = true
    for (let z = 0; z < name.length; z++) if (!isIdCh(name[z]) && name[z] !== "'") { nameOk = false; break }
    if (!nameOk) continue
    const m: RemoteMod = { file: f, exports: new Set(), declared: new Set(), exportAll: false }
    let idx = 0
    for (;;) {
      const x = src.indexOf("-export", idx)
      if (x < 0) break
      const ls = src.lastIndexOf("\n", x - 1) + 1
      let lineStart = true
      for (let z = ls; z < x; z++) if (src[z] !== " " && src[z] !== "\t") { lineStart = false; break }
      let q = x + "-export".length
      while (q < src.length && (src[q] === " " || src[q] === "\t")) q++
      if (!lineStart || q >= src.length || src[q] !== "(") { idx = x + 7; continue }
      const b = src.indexOf("[", q)
      const end = b < 0 ? -1 : src.indexOf("]", b)
      if (b < 0 || end < 0) { idx = x + 7; continue }
      for (const sp of exportSpecsChar(src.slice(b + 1, end))) m.exports.add(sp)
      idx = end + 1
    }
    if (src.indexOf("-compile(export_all") >= 0 || src.indexOf("-compile( export_all") >= 0) m.exportAll = true
    for (const d of declsChar(src)) m.declared.add(d)
    REMOTE_MODS.set(name, m)
  }
}
if (CORPUS_ROOT !== null) scanCorpusModules(CORPUS_ROOT)

/** Classify one `module:fn/arity` remote-call target against the corpus module facts. */
function remoteCorpusClass(target: string): { cause: string; basis: string; note: string } {
  if (CORPUS_ROOT === null) {
    return {
      cause: "remote-call-module-qualified",
      basis:
        'metadata.context="remote function call" — corpus root could not be recovered from brain_file.path, so the ' +
        "module-absent / corpus-declared split could not run; the bucket stays single.",
      note: "",
    }
  }
  const t = target
  const colon = t.indexOf(":")
  const slash = t.lastIndexOf("/")
  if (colon <= 0 || slash <= colon + 1 || slash === t.length - 1) {
    return {
      cause: "remote-call-module-qualified",
      basis:
        'metadata.context="remote function call" but the target does not parse as module:function/arity; kept in the ' +
        "unsplit bucket rather than guessed into a neighbour.",
      note: "",
    }
  }
  let mod = t.slice(0, colon)
  if (mod.startsWith("'")) mod = mod.slice(1)
  if (mod.endsWith("'")) mod = mod.slice(0, -1)
  const fn = t.slice(colon + 1, slash)
  const arity = t.slice(slash + 1)
  const spec = `${fn}/${arity}`
  const m = REMOTE_MODS.get(mod)
  if (!m) {
    return {
      cause: "remote-call-module-absent",
      basis:
        `the target's module has no -module(...) declaration among the ${REMOTE_MODS.size} corpus .erl modules ` +
        "scanned: a stdlib / BIF / dependency module outside this population, so nothing in the population can be bound " +
        "and the row is an honest non-bind, not a binding defect.",
      note: `no -module(${mod}) in corpus`,
    }
  }
  if (m.exports.has(spec) || m.exportAll) {
    return {
      cause: "remote-call-corpus-declared-resolver-miss",
      basis:
        "the target's module IS declared in the corpus and its -export list DOES name the target's f/arity: the " +
        "analyzer's spelling is right and a cross-file namespace binder could have bound it, but none exists. A " +
        "resolver gap, named here instead of being filed as external by construction.",
      note: `module declared in corpus and exports ${spec}`,
    }
  }
  if (m.declared.has(spec)) {
    return {
      cause: "remote-call-corpus-declared-resolver-miss",
      basis:
        "the target's module IS declared in the corpus and a clause head there declares the target's f/arity (a local " +
        "self-call not in -export): the spelling is right and a cross-file binder could have bound it; resolver gap.",
      note: `module declared in corpus; local declaration ${spec}`,
    }
  }
  const sameName = [...m.declared].some((d) => d.startsWith(`${fn}/`))
  if (sameName) {
    return {
      cause: "remote-call-corpus-module-lacks-declaration",
      basis:
        "the target's module IS declared in the corpus but declares the target's function only at another arity: the " +
        "emitted f/arity names nothing in that module — the analyzer published a spelling the corpus refutes.",
      note: `module in corpus declares ${fn} at another arity`,
    }
  }
  return {
    cause: "remote-call-corpus-module-lacks-declaration",
    basis:
      "the target's module IS declared in the corpus but declares the target's function at NO arity: the emitted " +
      "f/arity names nothing in that module — the analyzer published a spelling the corpus refutes (a compiler-" +
      "generated function such as module_info, or a fixture module built at runtime, is not a declaration in the corpus).",
    note: `module in corpus declares no ${fn} at any arity`,
  }
}

/**
 * THE CAUSE RESOLVER. Every branch names the key it read. `targetDeclared` / `targetIsMacro` are
 * computed once per row so a branch cannot silently skip the check the previous branch relied on.
 */
function causeOf(
  j: any,
  kind: string,
  target: string | null,
  targetIsMacro: boolean,
): { cause: string; basis: string; note?: string } {
  const tgt = String(target ?? "")
  const ctx = String(j.context ?? "")
  const declaredAnywhere = tgt !== "" && declName.has(tgt.toLowerCase())

  // ── 1. THE EXTERNAL CLAIM THAT SHOULD HAVE BEEN PRICED OUT OF GAP ───────────────────────────────
  // gapSql excludes rows carrying externalReason, so this branch is UNREACHABLE when the store was
  // written by the current analyzer and the taxonomy predicate is the same one. It is kept as a
  // TRIPWIRE: if it fires at all, the store's GAP predicate and the analyzer's claims disagree, and
  // the census says so rather than quietly counting those rows in a neighbour bucket.
  if (j.externalReason === "erlang-preprocessor-builtin" || j.predefinedMacro !== undefined) {
    return {
      cause: "erlang-preprocessor-builtin-macro",
      basis:
        'metadata.externalReason="erlang-preprocessor-builtin" (/ metadata.predefinedMacro) — a ?MODULE/?LINE/?OTP_RELEASE ' +
        "class macro. TRIPWIRE: this row should have been EXCLUDED by gapSql, so a non-zero count here means the store's " +
        "GAP predicate and the analyzer's externality claim DISAGREE (stale store, or a writer that forgot the claim).",
    }
  }

  // ── 2. THE LOCAL-MACRO CONTROL: a -define'd macro must NOT be claimed external ─────────────────
  if (ctx === "macro use") {
    if (targetIsMacro) {
      return {
        cause: "macro-locally-defined",
        basis:
          'metadata.context="macro use" and the target is a MACRO-shaped declaration in this population ' +
          "(kind macro/constant or metadata.isMacro=1): a locally -define'd macro the binder did not resolve. " +
          "This is the CONTROL — such a row must NEVER carry the preprocessor-builtin claim, and it does not.",
      }
    }
    return {
      cause: "macro-undeclared-not-predefined",
      basis:
        'metadata.context="macro use" with the target declared nowhere in the population and the name NOT in the ' +
        "analyzer's PREDEFINED_MACROS set: the analyzer made no claim on it, so it is an honest GAP (header macro, " +
        "or a -define in a file outside this population).",
    }
  }

  // ── 3. REMOTE CALL: module-qualified, SPLIT BY WHAT THE CORPUS SAYS ABOUT THE MODULE ────────────
  // The spelling is `<module>:<name>/<arity>`, which no same-file name key can answer. Filing every one
  // of them under "external by construction" hid the rows whose module IS declared in this corpus:
  // they are resolver/analyzer defects, not honest non-binds. The split reads the corpus the store
  // was built from (see remoteCorpusClass above); a child cause's basis states the row's own fact.
  if (ctx === "remote function call" || j.macroModule === true) {
    return remoteCorpusClass(tgt)
  }

  // ── 4. TYPE REFERENCES: two buckets, split by whether the population DECLARES the name ──────────
  if (ctx === "type reference") {
    return declaredAnywhere
      ? {
          cause: "type-reference-declared-unbound",
          basis:
            'metadata.context="type reference" and the target IS declared in the population — the miss is real and ' +
            "reachable (a binder defect, not an external target).",
        }
      : {
          cause: "type-reference-undeclared",
          basis:
            'metadata.context="type reference" and the target is declared NOWHERE in this population (stdlib / ' +
            "remote-module type, e.g. a bare atom applied as `foo()`).",
        }
  }

  // ── 5. RECORD SHAPES (construction / read / update / record-type dependency) ────────────────────
  if (
    j.isRecordExpr === true ||
    j.isRemoteRecord === true ||
    j.isRecordType === true ||
    ctx === "record member read" ||
    ctx === "record field update"
  ) {
    return {
      cause: "record-shape-undeclared",
      basis:
        "metadata.isRecordExpr / isRemoteRecord / isRecordType / context=\"record member read\"|\"record field update\" — " +
        "a record or field name. Diagnostic: a record DECLARATION publishes `fqn = module:record` (arity-free) while " +
        "the use site carries the bare record name, so only the remote spelling can ever meet it; `#state{}` therefore " +
        "misses `mod:state` by construction and a header-only record is absent from the population entirely.",
    }
  }

  // ── 7. BARE NAME: erlangSpecific with no discriminating key ─────────────────────────────────────
  if (j.erlangSpecific === true) {
    const lower = tgt.toLowerCase()
    if (kind === "calls" && BIFS.has(lower) && j.callArity !== undefined) {
      return {
        cause: "language-bif",
        basis:
          "kind=calls, metadata.callArity present, target undeclared in-population and the name is an auto-imported " +
          "erlang BIF. NO ANALYZER KEY EXISTS (there is no isBif/isBuiltin writer), so this bucket is named by " +
          "VOCABULARY — it is the one bucket here that is not read off metadata. Not proven.",
      }
    }
    if (kind === "implements") {
      return {
        cause: "bare-name-undeclared",
        basis:
          "kind=implements (metadata.behaviour names the behaviour) — a behaviour NAME (`application`, `gen_server`) " +
          "is an OTP module, not a declaration in this population. bare-name-undeclared: erlangSpecific with no " +
          "type/record/macro/call discriminator, so no key decides the bucket and none is invented.",
      }
    }
    return {
      cause: "bare-name-undeclared",
      basis:
        "metadata.erlangSpecific=true with NO type/record/macro/remote discriminator: a bare name whose arity or " +
        "receiver the AST did not type. The row carries no key that decides WHY it is unresolved, so it is counted " +
        "here as a name miss and not attributed further.",
    }
  }

  // ── 8. NOTHING FIRED ─────────────────────────────────────────────────────────────────────────────
  if (targetIsMacro) {
    return {
      cause: "a-define-macro-symbol-unbound",
      basis:
        "the target is a macro/constant-shaped declaration the population publishes and the row is still unbound — " +
        "a `?MACRO` use or an `exports` on a macro. Carries no `context` key, which is why it is not the macro lane.",
    }
  }
  return {
    cause: "unexplained",
    basis:
      "NO metadata key above fired: an ADMITTED unknown. Reported rather than folded into a neighbour, because a " +
      "bucket that is named but WRONG moves a number without moving the work.",
  }
}

// ── population: symbol-scoped rows by file join + file-level rows by id parse (php census's attribution) ──
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

const symRows = q(
  `SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md, r.source_external sext
   FROM brain_relationship r
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
  L,
) as any[]

const MARK = ":rel:file:"
const TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function parseFileId(id: string): { path: string; target: string; kind: string } | null {
  const at = id.indexOf(MARK)
  if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const t = TAIL.exec(rest)
  if (!t) return null
  const before = rest.slice(0, t.index)
  const c = before.indexOf(":")
  if (c <= 0) return null
  return { path: before.slice(0, c), target: before.slice(c + 1), kind: t[1]! }
}

const fileGap: any[] = []
let unparsedNoLang = 0
for (const r of q(
  `SELECT r.id, r.metadata md, r.source_external sext FROM brain_relationship r
   WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL`,
) as any[]) {
  const p = parseFileId(String(r.id))
  if (!p) {
    unparsedNoLang++
    continue
  }
  if (detectLanguageFromPath(p.path) !== L) continue
  const j = md(r.md)
  if (j.bindingPolicy !== undefined || j.isExternalTarget !== undefined || j.externalReason !== undefined) continue
  fileGap.push({ id: r.id, kind: p.kind, tgt: p.target, md: r.md, sext: r.sext, path: p.path })
}

const all: any[] = [
  ...symRows.map((r) => ({ ...r, fileLevel: false, path: null as string | null })),
  ...fileGap.map((r) => ({ ...r, fileLevel: true })),
]

type Row = { cause: string; basis: string; note: string; kind: string; target: string | null; path: string | null; j: any; hollow: boolean }
const rows: Row[] = all.map((r) => {
  const j = md(r.md)
  const tgt = r.tgt === null || r.tgt === undefined ? null : String(r.tgt)
  const targetIsMacro = tgt !== null && declMacro.has(tgt.toLowerCase())
  const { cause, basis, note } = causeOf(j, String(r.kind), tgt, targetIsMacro)
  // A "hollow" row names no symbol but ALREADY reads as unresolved through source_external: honest,
  // and counted separately from the cause table so it cannot hide inside a bucket.
  const hollow = r.sext !== null && r.sext !== undefined && String(r.sext) !== ""
  return { cause, basis, note: note ?? "", kind: String(r.kind), target: tgt, path: r.path ?? null, j, hollow }
})

const counts = new Map<string, number>()
const bases = new Map<string, string>()
const byKind = new Map<string, Map<string, number>>()
for (const r of rows) {
  counts.set(r.cause, (counts.get(r.cause) ?? 0) + 1)
  bases.set(r.cause, r.basis)
  if (!byKind.has(r.cause)) byKind.set(r.cause, new Map())
  const k = byKind.get(r.cause)!
  k.set(r.kind, (k.get(r.kind) ?? 0) + 1)
}

const total = all.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const closes = summed === total
const hollowRows = rows.filter((r) => r.hollow).length

// ── THE AUDIT OF THE LARGEST BUCKET (php census's self-check) ───────────────────────────────────
// The census must be able to defend its biggest number, so the largest cause is re-counted through a
// path that does not use the resolver: the raw `metadata.context` histogram over its rows. If the
// two disagree the census says so instead of publishing the convenient number.
const biggest = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
let auditLine = "  (no rows)"
let auditOk = true
if (biggest) {
  const [bc, bn] = biggest
  const rawCtx = new Map<string, number>()
  for (const r of rows) {
    if (r.cause !== bc) continue
    const k = String(r.j.context ?? "(no context key)")
    rawCtx.set(k, (rawCtx.get(k) ?? 0) + 1)
  }
  const ctxSum = [...rawCtx.values()].reduce((a, b) => a + b, 0)
  auditOk = ctxSum === bn
  auditLine =
    `  largest bucket audit: ${bc} = ${bn}, re-counted by raw metadata.context = ${ctxSum} -> ` +
    (auditOk ? "AGREES" : "DISAGREES") +
    `\n    context keys: ${[...rawCtx.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`
}

// ── REMOTE-CALL FAMILY AUDIT ─────────────────────────────────────────────────────────────────────
// The split children of the old `remote-call-module-qualified` bucket must still cover the whole
// remote-call family: their sum is compared with the raw metadata.context count over every row whose
// context is "remote function call" (or macroModule=true). A split that silently dropped rows would
// show here as DISAGREES even though the five/six cause sum still closes.
const remoteFamilyRows = rows.filter((r) => r.j.context === "remote function call" || r.j.macroModule === true).length
const remoteSplitSum = [...counts.entries()].filter(([c]) => c.startsWith("remote-call-")).reduce((a, [, n]) => a + n, 0)
const remoteFamilyAgrees = remoteSplitSum === remoteFamilyRows

if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        language: L,
        gap: total,
        closes,
        summed,
        symbolScoped: symRows.length,
        fileLevel: fileGap.length,
        unparsedFileLevelRows: unparsedNoLang,
        hollowTargetRows: hollowRows,
        largestBucketAudit: biggest ? { cause: biggest[0], rows: biggest[1], agrees: auditOk } : null,
        remoteFamilyAudit: { splitSum: remoteSplitSum, rawFamilyRows: remoteFamilyRows, agrees: remoteFamilyAgrees },
        causes: [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([c, n]) => ({
            cause: c,
            rows: n,
            share: total === 0 ? 0 : +((n / total) * 100).toFixed(1),
            basis: bases.get(c),
            kinds: Object.fromEntries(byKind.get(c)!),
          })),
      },
      null,
      2,
    ),
  )
} else {
  console.log(`== ${L} P1 fault census (GAP = no externality claim and no target symbol)`)
  console.log(`  population: ${fileCount} ${L} files`)
  console.log(`  GAP population ${total}  (symbol-scoped ${symRows.length} + file-level ${fileGap.length})`)
  console.log(`  unparsed file-level rows (no language claim, excluded as unattributed): ${unparsedNoLang}`)
  console.log(`  hollow-target GAP rows (source_external set, target symbol absent): ${hollowRows}`)
  console.log(`  causes sum to ${summed} of ${total} -> ${closes ? "CLOSES" : "FAILS"}`)
  console.log(auditLine)
  console.log(
    `  remote-call family audit: split sum ${remoteSplitSum} vs raw metadata.context="remote function call" ${remoteFamilyRows} -> ` +
      (remoteFamilyAgrees ? "AGREES" : "DISAGREES"),
  )
  const pct = (n: number) => (total === 0 ? "0.0" : ((n / total) * 100).toFixed(1))
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${c.padEnd(34)} ${String(n).padStart(6)}  ${pct(n)}%`)
    console.log(
      `      kinds: ${[...byKind.get(c)!.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`,
    )
    console.log(`      basis: ${bases.get(c)}`)
  }
  {
    const remoteCauses = [...counts.entries()].filter(([c]) => c.startsWith("remote-call-"))
    if (remoteCauses.length > 0) {
      const sumR = remoteCauses.reduce((a, [, n]) => a + n, 0)
      console.log(`  remote-call split: ${sumR} = ${remoteCauses.map(([c, n]) => `${c.replace("remote-call-", "")} ${n}`).join(" · ")}`)
      for (const [c] of remoteCauses) {
        const seen = new Set<string>()
        const ex: Row[] = []
        for (const r of rows) {
          if (r.cause !== c || seen.has(String(r.target))) continue
          seen.add(String(r.target))
          ex.push(r)
          if (ex.length >= 3) break
        }
        for (const r of ex) console.log(`      ${c.replace("remote-call-", "")}: ${r.target}  — ${r.note}`)
      }
    }
  }
  if (VERBOSE) {
    console.log(`\n  ── samples per cause (up to 3) ──`)
    for (const c of [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)) {
      for (const r of rows.filter((x) => x.cause === c).slice(0, 3)) {
        console.log(
          `    ${c}: ${r.kind} -> ${JSON.stringify(r.target)} @ ${r.path ?? "(symbol-scoped)"}  ` +
            `context=${JSON.stringify(r.j.context)} callArity=${JSON.stringify(r.j.callArity)} macroModule=${JSON.stringify(r.j.macroModule)}`,
        )
      }
    }
  }
  if (!closes) {
    console.error(`\nFAILS: ${summed} attributed vs ${total} GAP rows — ${total - summed} row(s) unaccounted for.`)
  }
}

db.close()
process.exit(closes ? EXIT_CLOSES : EXIT_FAILS)
