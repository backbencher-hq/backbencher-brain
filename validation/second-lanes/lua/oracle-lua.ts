// THE LUA SOURCE ORACLE (criterion 4 for lua).
//
// `luac` is not installed (S2-25), so the plan's toolchain oracle cannot run. But lua module binding is
// DECIDABLE FROM SOURCE by a reader that shares none of the analyzer's code:
//     function M.f()/function M:f()   local function f()   local f = function()   M.f = function()
//     local M = {}   require("plenary.x")
// This is that reader. It is NOT the analyzer: it strips comments/strings, scans line by line, and never
// imports anything from `src/`.
//
// THREE ARMS (same shape as the protobuf + graphql oracles):
//   ARM 1 plant-target : every `require("X")` where X names a file IN the corpus must bind to that module
//                        (the store's require lane is `imports`, whose metadata records `importProjectFile`).
//   ARM 2 plant-plant  : every `Recv.field = function` / `function Recv.field` declaration must exist as a
//                        symbol, AND a BARE call `f(...)` whose name the corpus declares UNIQUELY must bind.
//   ARM 3 control-open : a call on a table the corpus never declares must NOT be bound to a project symbol.
//
// Undecidable rows are counted and EXCLUDED, never folded in as pass or fail (R2: UNKNOWN is not 0).
//
// ── THE SEVEN WAYS THE PREDECESSORS WERE WRONG (LEDGER 1.52) AND WHERE THIS FILE GUARDS EACH ──────
//   1 child keyed on a null column        → every key here is built from a non-null column (see ARM 2)
//   2 unscoped population (markdown rows) → every arm requires the ROW'S SOURCE FILE to be `.lua`
//   3 other-language rows scored          → same guard; the store holds py/yaml/md files, all excluded
//   4 builtin names scored as plants      → LUA_STDLIB/LUA_HOST receivers are undecidable, not misses
//   5 "fixture dir" used as a proxy       → no directory is treated as invalid; only DECLARATION decides
//   6 name-keyed arms under duplicate names → ARM 2 only adjudicates UNIQUELY-declared names
//   7 argument tokens read as fields      → declarations are matched at LINE START with an explicit
//                                            `function`/`= function` anchor; arguments never reach it
//
//   npx tsx validation/second-lanes/lua/oracle-lua.ts <brain.db> <corpus root> [--verdicts <out.json>]
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const dbPath = process.argv[2]!
const corpus = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/plenary.nvim"
const verdictIdx = process.argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? process.argv[verdictIdx + 1] : undefined
const db = new Database(dbPath, { readonly: true })

/** The lua STANDARD LIBRARY and the neovim/luajit HOST surface. A call on one of these names is not a
 *  statement about the corpus (ledger 1.52 #4: `String`/`Int` were scored as graphql misses). Undecidable. */
const LUA_STDLIB = new Set([
  "string", "table", "math", "io", "os", "coroutine", "debug", "package", "utf8", "_G", "bit", "bit32",
])
const LUA_HOST = new Set(["vim", "uv", "jit", "ffi", "plenary.busted", "luassert", "busted", "describe", "it"])
const isBuiltinReceiver = (r: string): boolean => LUA_STDLIB.has(r) || LUA_HOST.has(r) || r.startsWith("vim.")

/** lua STRING/TABLE library method names. `str:sub(...)`, `insert(...)`: a stdlib method, never a
 *  project declaration — the ledger 1.52 #4 class (`String`/`Int` scored as graphql misses). */
const LUA_STR_METHODS = new Set([
  "sub", "gsub", "find", "match", "gmatch", "format", "len", "rep", "reverse", "upper", "lower",
  "byte", "char", "insert", "remove", "concat", "sort", "unpack", "pack", "getn", "tostring",
])

/** ── THE LUA BASIC LIBRARY'S OWN GLOBALS (Lua 5.4 §6.1) ────────────────────────────────────────
 *
 * A BARE `print(...)` IS A CALL TO THE STANDARD LIBRARY, NOT TO A PROJECT DECLARATION — and this
 * arm was scoring it as a miss.
 *
 * MEASURED, and it was 11 of the last 16 misses on the plenary corpus: `print` appears as a bare
 * call in `scandir.lua:164`, `path.lua:758`, `benchmark/init.lua:120`, `memory_profiler.lua:883`,
 * `compatibility.lua:6`, `test_harness.lua:182/228`, `large_job_spec.lua:38`, `path_spec.lua:361`,
 * `popup_spec.lua:157` and `update_filetypes_from_github.lua:56`.
 *
 * WHY THE ORACLE HAD NOT CAUGHT IT. Its guard #4 above excludes a call whose NAME is in
 * `LUA_STDLIB`/`LUA_HOST`, and `uniqueLeaf(name)` decides whether a bare call is decidable at all.
 * `print` is declared exactly once in this corpus — `lua/plenary/busted.lua:35` SHADOWS it, on
 * purpose, so the test harness can print reliably — so `uniqueLeaf("print")` was non-empty and all
 * 11 sites became "declared once, unbound". But a global SHADOWED IN ONE FILE is still the builtin
 * in every OTHER file; the shadow is file-scoped and does not reach `scandir.lua`. None of the 11
 * calling files declares `print` itself (checked: `^print *=` matches 0 of them).
 *
 * This is the same class as #4 (`String`/`Int` scored as graphql misses) with one extra turn: the
 * name IS declared in the corpus, so the exclusion has to be about WHAT THE NAME MEANS, not about
 * whether it is declared anywhere.
 *
 * These are excluded as UNDECIDABLE, never folded in as pass — a bare `print` says nothing about
 * the project either way. */
const LUA_BASIC_GLOBALS = new Set([
  "print", "error", "assert", "pcall", "xpcall", "type", "tostring", "tonumber", "ipairs", "pairs",
  "next", "select", "setmetatable", "getmetatable", "rawget", "rawset", "rawequal", "rawlen",
  "collectgarbage", "dofile", "load", "loadfile", "unpack", "_G", "_VERSION",
])

/** The STRIPPED text of one line of one corpus file, or undefined.
 *
 *  STRIPPED, not raw: a call inside a comment or a string is not a call, and the declaration scan
 *  above already reads its lines through `stripComments` for exactly that reason. A second reader
 *  that used the raw bytes would be measuring a different file than the one the declarations came
 *  from. */
function lineTextAt(file: string, line: number): string | undefined {
  const raw = sourceByFile.get(file)
  if (raw === undefined) return undefined
  if (!Number.isFinite(line) || line < 1) return undefined
  const cached = strippedLines.get(file) ?? stripComments(raw)
  strippedLines.set(file, cached)
  return cached[line - 1]
}
const strippedLines = new Map<string, string[]>()

// ── PER-ROW VERDICT MODE (`--verdicts <file.json>`) ───────────────────────────────────────────────
//
// The exported AGGREGATES are unchanged by this mode: the arm counters and their printed lines are
// exactly the ones the baseline prints. What this adds is one verdict per DECIDED row
// (`ok` | `wrong` | `unverifiable`), and for a DECIDED row to read `ok` in verdict mode the oracle
// also checks two things the baseline strata count does not read:
//   EVIDENCE  the row's cited source line (corpus file + line) names the thing the verdict reads
//             (the required module, the call's name, or the declared name). A missing or blank line
//             is UNVERIFIABLE, never OK.
//   IDENTITY  a BOUND row's target symbol must be the declaration the evidence names (module leaf /
//             call name / the local alias the line declares), not merely a symbol in a plausible file.
// This is what makes the D12 falsification triad observable: plant-target repoints a bound symbol and
// must be caught as WRONG/UNVERIFIABLE; plant-text blanks the cited line and must stop reading OK.
// Declaration-site rows (ARM 2(a)) are SOURCE declarations, not store rows, so their verdict key is
// the stable synthetic `decl:<file>:<line>:<qn>`; all other keys are store relationship ids.
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
const decide = (rid: string, v: Verdict): void => { verdicts[rid] = v }
const escapeRegExp = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const wordOccurs = (line: string, name: string): boolean =>
  name.length > 0 && new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`).test(line)
const rawLinesByFile = new Map<string, string[] | null>()
/** The RAW text of one line of one corpus file (comments/strings intact), or null when unreadable.
 *  Verdict-mode evidence reads THIS line; the falsifier's plant-text blanks it in a corpus copy. */
function rawLineAt(file: string, line: number): string | null {
  if (!Number.isFinite(line) || line < 1) return null
  if (!rawLinesByFile.has(file)) {
    try { rawLinesByFile.set(file, fs.readFileSync(path.join(corpus, file), "utf8").split("\n")) }
    catch { rawLinesByFile.set(file, null) }
  }
  const ls = rawLinesByFile.get(file)
  if (!ls || line > ls.length) return null
  return ls[line - 1]!
}
const linePresent = (file: string, line: number): boolean => {
  const raw = rawLineAt(file, line)
  return raw !== null && raw.trim() !== ""
}

/** A bare call whose name is a basic global is undecidable UNLESS the calling file itself shadows
 *  it — inside `lua/plenary/busted.lua` `print` really is the project's own function, and scoring
 *  it there would be correct. Per-file, so the exclusion cannot hide a real miss. */
const shadowsName = (file: string, name: string): boolean => {
  const text = sourceByFile.get(file)
  if (text === undefined) return false
  return new RegExp(`(?:^|[^\\w.])${name.replace(/[$]/g, "\\$")}[ \\t]*=[ \\t]*function`, "m").test(text) ||
    new RegExp(`^[ \\t]*(?:local[ \\t]+)?function[ \\t]+${name.replace(/[$]/g, "\\$")}[ \\t]*\\(`, "m").test(text)
}

// ── corpus scan: what the SOURCE says, independently of the store ──────────────────────────────────
type Decl = { file: string; line: number; qn: string; leaf: string; kind: "function" | "method" | "table"; form: "function-keyword" | "assignment" }
const decls: Decl[] = []
const tables = new Map<string, Set<string>>() // file -> table names declared in it
const requiresByFile = new Map<string, Array<{ line: number; mod: string }>>()
/** source-side call sites with a RECEIVER — ARM 3's independent denominator. */
const callsByFile = new Map<string, Array<{ line: number; recv: string; name: string }>>()
const luaFiles: string[] = []
/** Every file's RAW TEXT, keyed by corpus-relative path. Filled by the corpus scan below so a
 *  later question about a file's own declarations does not re-read the disk, and so the reader
 *  answers from the SAME bytes the declarations were taken from. */
const sourceByFile = new Map<string, string>()
function walk(d: string) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".lua")) luaFiles.push(p)
  }
}
walk(corpus)

/** Replace every comment and string body with spaces, PRESERVING newlines so line numbers stay exact.
 *  A declaration inside a comment or a string is not a declaration (and `--[[ ... ]]` spans lines). */
function stripComments(text: string): string[] {
  const out: string[] = []
  let i = 0
  let blockEnd = ""
  const n = text.length
  while (i < n) {
    if (blockEnd !== "") {
      if (text.startsWith(blockEnd, i)) { i += blockEnd.length; blockEnd = ""; continue }
      out.push(text[i] === "\n" ? "\n" : " ")
      i++
      continue
    }
    if (text.startsWith("--[[", i)) { blockEnd = "]]"; i += 4; continue }
    if (text.startsWith("--[==[", i)) { blockEnd: string = "]==]"; i += 5; continue }
    if (text.startsWith("--", i)) { while (i < n && text[i] !== "\n") i++; continue }
    const ch = text[i]!
    if (ch === '"' || ch === "'") {
      const q = ch
      out.push(" ")
      i++
      while (i < n && text[i] !== q && text[i] !== "\n") { out.push(" "); i++ }
      if (i < n && text[i] === q) { out.push(" "); i++ }
      continue
    }
    if (ch === "[[" || /^\[=+\[/.test(text.slice(i, i + 8))) {
      const open = /^(\[=*\[)/.exec(text.slice(i, i + 12))
      if (open) { blockEnd = open[1]!.replace("[", "]"); i += open[1]!.length; continue }
    }
    out.push(ch)
    i++
  }
  return out.join("").split("\n")
}

/** FILE -> MODULE NAME. lua's `require("plenary.path")` resolves against `lua/` on `package.path`, so a
 *  file `lua/plenary/path.lua` is module `plenary.path` (and `lua/x/init.lua` is module `x`).
 *  THE INCLUDE ROOT IS NOT THE CORPUS ROOT — ledger 1.52's #1 error was exactly this (0 of 90 imports
 *  matched and a false 88.889% was reported). Every root spelling is indexed here. */
const moduleToFile = new Map<string, string[]>()
for (const f of luaFiles) {
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  const segs = rel.split("/")
  const roots: string[] = []
  // every path suffix that starts at a `lua/` segment, plus the bare path
  for (let i = 0; i < segs.length; i++) roots.push(segs.slice(i).join("/"))
  roots.push(rel)
  for (const r of roots) {
    if (!r.endsWith(".lua")) continue
    let m = r.slice(0, -4)
    if (m.startsWith("lua/")) m = m.slice(4)
    // --- A MODULE NAME IS DOTTED, A PATH IS SLASHED --------------------------------------------
    //
    // Run 1 indexed `luassert/spy` while every `require` and every store row spells `luassert.spy`,
    // so **0 of 9** require rows matched and ARM 1 decided nothing. Same instrument error as protobuf's
    // include-root bug (ledger 1.52 #1): the file's spelling is not the import's spelling.
    //
    // The `/init` test must run on the SLASHED form: `m.endsWith("/init")` after dottifying can never
    // match, which is why `lua/plenary/vararg/init.lua` was first reported as "plenary.vararg not in
    // the corpus" while the file sits on disk.
    const forms: string[] = []
    const dotted = m.replace(/\//g, ".")
    forms.push(dotted)
    if (m.endsWith("/init")) forms.push(dotted.slice(0, -5))   // x/init -> x
    for (const form of forms) {
      const a = moduleToFile.get(form) ?? []
      if (!a.includes(rel)) a.push(rel)
      moduleToFile.set(form, a)
    }
  }
}

for (const f of luaFiles) {
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { continue }
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  sourceByFile.set(rel, text)
  const lines = stripComments(text)
  const tset = new Set<string>()
  tables.set(rel, tset)
  const reqs: Array<{ line: number; mod: string }> = []
  const calls: Array<{ line: number; recv: string | null; name: string }> = []
  let braceDepth = 0
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln]!
    const startDepth = braceDepth
    for (const ch of line) { if (ch === "{") braceDepth++; else if (ch === "}") braceDepth-- }
    if (line.trim() === "") continue
    // ── TABLE-CONSTRUCTOR FIELDS ARE NOT DECLARATIONS ---------------------------------------
    //
    // Run 1 reported **240 phantom misses**, every one of them this shape:
    //     obj = {                                  -- a module-level table
    //       register = function(self, nspace, ...) -- a FIELD of that table
    // and the reader recorded `register` as a declaration at column-at-line-start. The analyzer was
    // RIGHT not to publish a `global.register` symbol for it, and the oracle was inventing one.
    // This is ledger 1.52 #7 (graphql read ARGUMENTS as fields) in a new costume: a token that LOOKS
    // like a declaration because of where the regex allowed it to start. Inside a `{ ... }` table
    // constructor a `name = ...` is a field of an anonymous table — the analyzer publishes the table,
    // not each field (see the 361-row control in ledger 1.52) — so the reader now requires BRACE
    // DEPTH 0 for a declaration, exactly as graphql requires paren depth 0 for a field.
    let m: RegExpExecArray | null
    // `function f(...)` / `function Recv.field(...)` / `function Recv:field(...)`
    if (startDepth === 0 && (m = /^[ \t]*(?:local[ \t]+)?function[ \t]+([A-Za-z_][\w.]*(?:[:.][A-Za-z_]\w*)*)[ \t]*\(/.exec(line))) {
      const full = m[1]!.replace(/:/g, ".")
      decls.push({ file: rel, line: ln + 1, qn: full, leaf: full.slice(full.lastIndexOf(".") + 1), kind: full.includes(".") ? "method" : "function", form: "function-keyword" })
      if (full.includes(".")) tset.add(full.slice(0, full.lastIndexOf(".")))
      continue
    }
    // `local f = function(...)` / `Recv.field = function(...)` — at brace depth 0 only.
    if (startDepth === 0 && (m = /^[ \t]*(local[ \t]+)?([A-Za-z_][\w.]*(?:[:.][A-Za-z_]\w*)*)[ \t]*=[ \t]*function[ \t]*\(/.exec(line))) {
      const full = m[2]!.replace(/:/g, ".")
      // the store spells a module-LOCAL function `global.f` (verified: `local isEscaped = function` ->
      // `global.isEscaped`) and a table's field `Recv.field`.
      const qn = full.includes(".") ? full : `global.${full}`
      decls.push({ file: rel, line: ln + 1, qn, leaf: full.slice(full.lastIndexOf(".") + 1), kind: full.includes(".") ? "method" : "function", form: "assignment" })
      if (full.includes(".")) tset.add(full.slice(0, full.lastIndexOf(".")))
      continue
    }
    // table declarations: `local M = {}` / `M = {` — a NAME the corpus declares.
    if ((m = /^[ \t]*(?:local[ \t]+)?([A-Za-z_]\w*)[ \t]*=[ \t]*\{/.exec(line))) tset.add(m[1]!)
    // NOTE: `M.x = require("y")` etc. are VALUE assignments, not declarations — deliberately ignored, so
    // this reader never manufactures a method the analyzer was right not to publish (ledger 1.52's 361-row
    // control: value assignments publish nothing).
    if ((m = /require[ \t]*\(?[ \t]*["']([^"'\n]+)["']/.exec(line))) reqs.push({ line: ln + 1, mod: m[1]! })
    // ── CALL SITES, READ FROM THE SOURCE (ARM 3's denominator) ---------------------------------
    //
    // ARM 3 needs a call whose RECEIVER the corpus never declares. The store only records the receiver
    // on the rows IT decided were external, which would make the control population the analyzer's own
    // claim (522 rows, 0 usable). So the receiver is read here, from the text: `Recv.field(` and
    // `Recv:method(`. A bare `f(` has no receiver and is ARM 2's business.
    for (const cm of line.matchAll(/(?:^|[^\w.:])([A-Za-z_]\w*)[.:]([A-Za-z_]\w*)[ \t]*\(/g)) {
      calls.push({ line: ln + 1, recv: cm[1]!, name: cm[2]! })
    }
  }
  requiresByFile.set(rel, reqs)
  callsByFile.set(rel, calls)
}

// uniqueness index — ledger 1.52 #6: a NAME-KEYED ARM CANNOT ADJUDICATE A DUPLICATED NAME.
const declByLeaf = new Map<string, Decl[]>()
const declByQn = new Map<string, Decl[]>()
for (const d of decls) {
  for (const [map, k] of [[declByLeaf, d.leaf], [declByQn, d.qn]] as const) {
    const a = map.get(k) ?? []
    a.push(d)
    map.set(k, a)
  }
}
const uniqueLeaf = (name: string): Decl | undefined => {
  const a = declByLeaf.get(name)
  return a && a.length === 1 ? a[0] : undefined
}
const declaredTables = new Set<string>()
for (const [, ts] of tables) for (const t of ts) declaredTables.add(t)

// ── store side ─────────────────────────────────────────────────────────────────────────────────────
//
// --- A JOIN ON `source_symbol_id` SILENTLY DELETED HALF THE STORE --------------------------------
//
// Run 1 joined `brain_relationship r JOIN brain_symbol s ON s.id = r.source_symbol_id`. **4,072 of the
// store's 8,462 relationships carry a NULL `source_symbol_id`** — they are FILE-SCOPE rows — so the join
// dropped them without a word. The damage was invisible in the arm counts and enormous in the population:
// `imports` looked like 9 rows when the store holds **159**. This is ledger 1.52's "#3 scored the wrong
// population" in its most dangerous form: not a wrong filter, a filter that reports nothing about what
// it removed.
//
// A file-scope row names its file in the RELATIONSHIP ID:
//     <project>:rel:file:<relative path>:<name>:<type>:<line>
// so the source file is recovered from the id when the column is null. Rows whose file cannot be
// recovered are COUNTED, not dropped.
type AnyRow = Record<string, any>
const FILE_IN_ID = /:rel:file:([^:]+(?::[^:]+)*?):([^:]+):(\w+):(\d+)$/
function sourceFileOf(r: AnyRow): { file: string | null; how: "symbol" | "id" | "none" } {
  if (typeof r.srcfile === "string" && r.srcfile !== "") return { file: r.srcfile, how: "symbol" }
  const m = /^[^:]+:rel:(?:file:)?(.*):[^:]*:[^:]*:\d+$/.exec(String(r.id))
  if (m && typeof m[1] === "string" && m[1] !== "") return { file: m[1], how: "id" }
  return { file: null, how: "none" }
}
const rawRels = db
  .prepare(
    `SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id tsid, r.line_number ln,
            json_extract(r.metadata,'$.bindingPolicy') bp,
            json_extract(r.metadata,'$.bindingBasis') basis,
            json_extract(r.metadata,'$.importProjectFile') ipf,
            json_extract(r.metadata,'$.isExternalTarget') ext,
            json_extract(r.metadata,'$.externalReceiver') recv,
            r.source_symbol_id srcid,
            (SELECT f.relative_path FROM brain_symbol ss JOIN brain_file f ON f.id = ss.file_id
              WHERE ss.id = r.source_symbol_id) AS srcfile
       FROM brain_relationship r
      WHERE r.relationship_type IN ('calls','imports','references','uses','exports','contains')`,
  )
  .all() as AnyRow[]

let rowsNoFile = 0
const luaFileSet = new Set(luaFiles.map((f) => path.relative(corpus, f).split(path.sep).join("/")))
/** Rows whose source file is a `.lua` file OF THIS CORPUS. Everything else is another lane's row. */
const rels: AnyRow[] = []
const excludedByLanguage = new Map<string, number>()
for (const r of rawRels) {
  const { file, how } = sourceFileOf(r)
  if (file === null) { rowsNoFile++; continue }
  if (!luaFileSet.has(file)) {
    // ledger 1.52 #3: a row from a non-lua source is NOT this lane's edge. Excluded and counted.
    const ext = file.includes(".") ? file.slice(file.lastIndexOf(".")) : "<none>"
    excludedByLanguage.set(ext, (excludedByLanguage.get(ext) ?? 0) + 1)
    continue
  }
  r.srcfile = file
  r.srcHow = how
  rels.push(r)
}

/** symbols by (file, name) and by (file, qualified name) — non-null columns only (ledger 1.52 #1). */
const symByName = new Map<string, AnyRow[]>()
const symByQn = new Map<string, AnyRow[]>()
for (const s of db
  .prepare(`SELECT s.id, s.name, s.qualified_name qn, s.line_start ln, s.symbol_type k, f.relative_path p
              FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE f.language='lua'`)
  .all() as AnyRow[]) {
  if (typeof s.name === "string" && s.name !== "") {
    const a = symByName.get(s.name) ?? []
    a.push(s)
    symByName.set(s.name, a)
  }
  if (typeof s.qn === "string" && s.qn !== "") {
    const a = symByQn.get(s.qn) ?? []
    a.push(s)
    symByQn.set(s.qn, a)
  }
}
const symById = new Map<string, AnyRow>()
// --- `p` WAS NOT SELECTED, SO EVERY CROSS-FILE CHECK SILENTLY SAW `undefined` ------------------
// This map was built with `SELECT id, name`, and both ARM 1 and ARM 3 test `symById.get(tsid)?.p`.
// That field did not exist, so `boundFile` was always undefined: ARM 1 scored on `importProjectFile`
// alone and ARM 3(b) could never observe a cross-file binding. The arm counts looked plausible and
// two of them were reading a column the query never returned — ledger 1.52 #1 exactly ("keyed a
// resolved child by a column that is null on a resolved row"). Fixed by selecting the path.
for (const s of db
  .prepare(`SELECT s.id, s.name, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id`)
  .all() as AnyRow[]) symById.set(s.id, s)

let arm1 = 0, arm1Miss = 0, arm1Un = 0, arm1Refused = 0
let arm3ControlSites = 0
let arm2 = 0, arm2Miss = 0, arm2Un = 0
let arm3 = 0, arm3Wrong = 0, arm3Un = 0
const arm1MissRows: string[] = []
const arm1RefusedRows: string[] = []
const arm2MissRows: string[] = []
const arm3WrongRows: string[] = []
/** require sites in SOURCE with no store row at all — printed, never silently dropped. */
const arm1NoRow: string[] = []
const undecidableReasons = new Map<string, number>()
const why = (k: string, n = 1) => undecidableReasons.set(k, (undecidableReasons.get(k) ?? 0) + n)

// ── PARAMETER / LOOP-VARIABLE NAMES PER FILE, FOR ARM 2 ─────────────────────────────────────────
//
// ARM 3 already asks "is this receiver a parameter or local in scope of its file?" and ARM 2 has no
// such question, which is the same arm-shape asymmetry ledger 1.52 records elsewhere. This map is the
// narrow half of `inScopeByFile` (parameters, `for` variables, implicit `self`) — NOT every `local`,
// because a `local x = require("plenary.x")` alias IS a defensible project binding and including it
// would withdraw 124 correctly-bound rows.
//
// Hoisted above ARM 1 because ARM 2 runs before `inScopeByFile` is built.
const paramByFile = new Map<string, Set<string>>()
for (const f of luaFiles) {
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { continue }
  const params = new Set<string>()
  for (const line of stripComments(text)) {
    const t = line.trim()
    if (t === "") continue
    const fn = /function\s*[\w.:\s]*\(([^)]*)\)/.exec(t)
    if (fn) for (const p of fn[1]!.split(",")) { const nm = p.trim().replace(/^\.\.\./, ""); if (/^[A-Za-z_]\w*$/.test(nm)) params.add(nm) }
    const fr = /^for\s+([A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?:=|in\b)/.exec(t)
    if (fr) for (const p of fr[1]!.split(",")) params.add(p.trim())
  }
  paramByFile.set(rel, params)
}

// ── ARM 1 — plant-target: `require("plenary.x")` must bind to the corpus file that IS `plenary.x` ────
//
// The store's require lane is `imports`. The row names the module in `target_external` and, when it
// resolved, records `importProjectFile`. A row whose module the corpus CONTAINS must bind to THAT file.
const requireRows = rels.filter((r) => r.t === "imports")
for (const r of requireRows) {
  const mod = String(r.te ?? "")
  const hit = moduleToFile.get(mod)
  if (!hit || hit.length === 0) {
    // NOT IN THE CORPUS (`ffi`, `jit.profile`, `lyaml`) — that is ARM 3's question, not ARM 1's.
    arm1Un++
    why("arm1: module not in corpus")
    continue
  }
  if (hit.length > 1) { arm1Un++; why("arm1: module name resolves to several corpus files"); continue }
  const want = hit[0]!
  const ipf = typeof r.ipf === "string" ? r.ipf : undefined
  const bySymbol = typeof r.tsid === "string" && symById.has(r.tsid) ? symById.get(r.tsid)! : undefined
  const boundFile = bySymbol?.p as string | undefined
  // --- A POLICY WITHDRAWAL IS A DECISION THE STORE ALREADY MADE, NOT A SILENT FAILURE -----------
  //
  // 33 in-corpus require rows carry `bindingPolicy: refused-non-code-target-language` and 2 carry
  // `refused-production-to-test-declaration`. Ledger 1.52 #4 (protobuf) is explicit: a row the store
  // has already adjudicated by policy is not a miss, it is a refusal, and folding it in blames the
  // analyzer for its own declared behaviour. They are counted, PRINTED and excluded — not dropped.
  if (typeof r.bp === "string" && r.bp.startsWith("refused-")) {
    arm1Refused++
    why(`arm1: policy refusal (${r.bp})`)
    arm1RefusedRows.push(`imports:${mod} src=${r.srcfile}:${r.ln} ${r.bp} importProjectFile=${r.ipf ?? "-"}`)
    continue
  }
  arm1++
  // --- THE ROW MUST BIND TO THE MODULE, NOT TO A SYMBOL THAT MERELY SHARES ITS LEAF -----------
  //
  // `require("luassert.assert")` from `lua/luassert/spy.lua` must reach `lua/luassert/assert.lua`.
  // The store publishes `importProjectFile = lua/luassert/assert.lua` on that row — CORRECT — and
  // simultaneously binds `target_symbol_id` to a symbol in **`lua/luassert/array.lua`**, whose only
  // relation to the module is that it also has a member called `assert`. Scoring only the column the
  // analyzer would like to be judged on would hide this, so the row is scored on the BINDING.
  // --- THREE OUTCOMES, NOT TWO ---------------------------------------------------------------
  //
  //  PASS  : the row records the right module (`importProjectFile === want`) and does not also point
  //          at some third file.
  //  LOCAL : the row binds to a symbol in the REQUIRING file at the require's own line. That is the
  //          alias the `local x = require(...)` itself declares (`local log = require("plenary.log")`
  //          -> `log` in this file) and it is a defensible binding, not a miss. Same rule ARM 3(b) uses.
  //  WRONG : the row binds ACROSS FILES to a file that is not the module — `require("plenary.log")` in
  //          `lua/plenary/test_harness.lua` bound to `log` in `scripts/update_filetypes_from_github.lua`.
  //          That row records `importProjectFile = lua/plenary/log.lua` and contradicts it in the same
  //          breath; it is the exact "correct evidence, wrong key" defect the ledger warns about.
  const localAlias = boundFile === r.srcfile
  // Verdict mode (see the helper block at the top): the baseline branch decides OK vs WRONG and the
  // counters below are untouched; the verdict additionally requires the cited line to name the
  // require evidence and a bound target to be the module's own leaf in the module's (or aliasing) file.
  const arm1Verdict = (baselineOk: boolean): Verdict => {
    const raw = rawLineAt(r.srcfile, Number(r.ln))
    if (raw === null || raw.trim() === "") return "unverifiable"
    if (!baselineOk) return "wrong"
    if (!wordOccurs(raw, mod) || !wordOccurs(raw, "require")) return "wrong"
    if (typeof r.tsid === "string" && r.tsid.length > 0) {
      const sym = symById.get(r.tsid)
      if (!sym) return "unverifiable"
      const leaf = mod.split(".").pop() ?? ""
      if (sym.name !== leaf || !(sym.p === want || sym.p === r.srcfile)) return "wrong"
    }
    return "ok"
  }
  if (ipf === want && (!boundFile || boundFile === want || localAlias)) { decide(r.id, arm1Verdict(true)); continue }
  if (ipf === undefined && boundFile === want) { decide(r.id, arm1Verdict(true)); continue }
  if (ipf === undefined && localAlias) { decide(r.id, arm1Verdict(true)); continue }
  arm1Miss++
  decide(r.id, arm1Verdict(false))
  arm1MissRows.push(
    `imports:${mod} src=${r.srcfile}:${r.ln} want=${want} ` +
      `importProjectFile=${ipf ?? "-"} bound->${boundFile ?? "-"}${boundFile && boundFile !== want && !localAlias ? "  [CROSS-FILE MIS-BIND]" : ""}`,
  )
}
// require SITES the store emitted no row for at all — reported as a declared omission population.
for (const [f, reqs] of requiresByFile) {
  const storeLines = new Set(requireRows.filter((r) => r.srcfile === f).map((r) => r.ln))
  for (const q of reqs) {
    if (moduleToFile.get(q.mod)?.length === 1 && !storeLines.has(q.line)) arm1NoRow.push(`${f}:${q.line} require("${q.mod}")`)
  }
}

// ── ARM 2 — plant-plant: a declaration must exist as a symbol, and a bare call must bind ────────────
//
// (a) DECLARATION SITES.
//
// --- THE ASSIGNMENT FORM CANNOT BE SCORED AGAINST THIS STORE, AND SCORING IT WAS THE ORACLE'S BUG ---
//
// The two forms behave completely differently here, and only one of them is decidable:
//     `function Recv.field(...)`   -> 246 sites, 29 files publish method symbols, `path.lua` 35/35
//     `Recv.field = function(...)` -> **109 sites, 0 symbols in this store**
//
// A BLIND MATRIX confirms the assignment form is a STORE-PREDATES-THE-FIX artifact, not a decision this
// analyzer can be blamed for: ledger 1.52 records the fix at `src/ast/real-lua-analyzer.ts:1148`
// (`extractFieldFunctionDeclaration`, commit 96750211e, "lua resolved 109 declarations"), i.e. the
// store under `.tmp-s2-lua` was built BEFORE it. Scoring those 109 as misses would have reported the
// very defect that was already fixed — ledger 1.52's lesson that an oracle which does not know what it
// is measuring invents defects. They are counted as undecidable-by-provenance and NOT scored.
const STORE_HAS_ASSIGNMENT_FORM = (symByQn.has("state.revert") || symByQn.has("curl.get")) && decls.some((d) => d.form === "assignment" && symByQn.has(d.qn))
for (const d of decls) {
  if (d.form === "assignment" && !STORE_HAS_ASSIGNMENT_FORM) { arm2Un++; why("arm2: assignment-form decl, store predates the assignment-form fix"); continue }
  const same = declByQn.get(d.qn) ?? []
  if (same.length > 1) { arm2Un++; why("arm2: qualified name declared more than once"); continue }
  const cands = symByQn.get(d.qn) ?? []
  // A method's published qualified name is `Recv.field` in the store (verified: `function tbl.pack` ->
  // `tbl.pack`; `local isEscaped = function` -> `global.isEscaped`).
  const inFile = cands.filter((c) => c.p === d.file)
  arm2++
  const declKey = `decl:${d.file}:${d.line}:${d.qn}`
  const declVerdict = (matched: AnyRow[]): Verdict => {
    const raw = rawLineAt(d.file, d.line)
    if (raw === null || raw.trim() === "") return "unverifiable"
    if (!wordOccurs(raw, d.leaf)) return "wrong"
    return matched.some((c) => c.name === d.leaf && c.p === d.file) ? "ok" : "wrong"
  }
  if (inFile.length > 0) { decide(declKey, declVerdict(inFile)); continue }
  // --- THE SYMBOL MAY SIT ONE LINE OFF, AND THE LEAF MUST MATCH ITS OWN NAME -----------------
  const byLine = (symByName.get(d.leaf) ?? []).filter((c) => c.p === d.file && Math.abs(Number(c.ln) - d.line) <= 2)
  if (byLine.length > 0) { decide(declKey, declVerdict(byLine)); continue }
  arm2Miss++
  decide(declKey, linePresent(d.file, d.line) ? "wrong" : "unverifiable")
  arm2MissRows.push(`${d.kind} ${d.qn} at ${d.file}:${d.line} — no symbol`)
}
// (b) BARE CALLS. A call with no receiver (`f(...)`) whose name the corpus declares UNIQUELY must bind.
for (const r of rels) {
  if (r.t !== "calls") continue
  const name = String(r.te ?? "")
  if (name === "") { arm2Un++; why("arm2: call row with no target name"); continue }
  if (isBuiltinReceiver(name) || LUA_STDLIB.has(name)) { arm2Un++; why("arm2: lua builtin/global name"); continue }
  // --- A STDLIB METHOD NAME IS NOT A PROJECT FUNCTION ------------------------------------------
  // `insert(...)` / `remove(...)` are `table.insert`/`table.remove` called through a local alias. Scoring
  // them against a project declaration found by NAME (py_list's `insert`) invented 30+ phantom misses.
  if (LUA_STR_METHODS.has(name)) { arm2Un++; why("arm2: lua stdlib method name"); continue }
  const u = uniqueLeaf(name)
  if (!u) { arm2Un++; why("arm2: name not uniquely declared (or not declared at all)"); continue }
  // its ONLY declaration is in the form this store cannot publish -> the call's binding is decided by
  // the same provenance gap, not by the analyzer's decision on this row.
  if (u.form === "assignment" && !STORE_HAS_ASSIGNMENT_FORM) { arm2Un++; why("arm2: unique decl is assignment-form, store predates the fix"); continue }
  // a call whose row records a RECEIVER (`vim.`/`M.`/`obj.`) is not a bare call — the store's
  // `target_external` is the LEAF, so `vim.deepcopy(` arrives as `deepcopy`. Ledger 1.52 #7 again:
  // the leaf is not the name. Undecidable for a name-keyed arm.
  if (typeof r.recv === "string" && r.recv !== "") { arm2Un++; why("arm2: call has a receiver, not a bare call"); continue }
  // ── THE RECEIVER MUST BE READ FROM THE SOURCE, NOT FROM THE ROW ────────────────────────────
  //
  // The guard above reads `metadata.externalReceiver`, and an UNBOUND row carries no such key — so
  // on exactly the population this arm SCORES, the guard is always false and cannot fire. That is
  // ledger 1.52 #1 in the arm that is supposed to guard it: a resolved-only field read as if it
  // were universal.
  //
  // MEASURED, and it was 5 of the last 16 misses on the plenary corpus — every one a RECEIVER
  // call the store's `target_external` reduced to its leaf:
  //     `append(parse.auth(opts.auth))`        -> calls:auth      (receiver `parse`)
  //     `table.insert(result, parse.url(...))`  -> calls:url       (receiver `parse`)
  //     `parse.response(j:result(), ...)`       -> calls:response  (receiver `parse`)
  //     `l:push(4)`                             -> calls:push      (receiver `l`)
  //     `await(M.sleep(ms))`                    -> calls:sleep     (receiver `M`)
  // A receiver call cannot be adjudicated by a NAME-keyed arm: `parse.auth` and a bare `auth` are
  // different questions, and the row only records the leaf. The source is asked instead, exactly
  // as ARM 3's denominator already does.
  const callLine = lineTextAt(r.srcfile, Number(r.ln))
  if (callLine !== undefined && new RegExp(`(?:^|[^\\w.:])[A-Za-z_]\\w*[.:]${name.replace(/[$]/g, "\\$")}\\s*\\(`).test(callLine)) {
    arm2Un++
    why("arm2: call has a receiver in the SOURCE, not a bare call")
    continue
  }
  // ── A LUA BASIC-LIBRARY GLOBAL IS NOT A PROJECT FUNCTION ────────────────────────────────────
  //
  // `print(...)` is Lua 5.4 §6.1's own global. This corpus SHADOWS it in one file
  // (`lua/plenary/busted.lua:35`) so the test harness can print reliably — which is why
  // `uniqueLeaf("print")` was non-empty and every bare `print` became "declared once, unbound"
  // (11 of the final 16). A shadow is FILE-SCOPED: inside `scandir.lua` that name is still the
  // builtin, and none of the calling files declares it. Scored per file, so the exclusion cannot
  // hide a genuine miss inside `busted.lua` itself.
  if (LUA_BASIC_GLOBALS.has(name) && !shadowsName(r.srcfile, name)) {
    arm2Un++
    why("arm2: lua basic-library global (shadowed only in the file that declares it)")
    continue
  }
  // ── A BARE CALL ON A PARAMETER IS NOT A CALL TO A PROJECT FUNCTION ──────────────────────────
  //
  // `fn(...)` inside `function M.arify(fn, argc)` is a call of the CALLER-SUPPLIED function, not of
  // any declaration in the corpus. `uniqueLeaf("fn")` is non-empty only because ONE file happens to
  // declare `local fn = function()` (`tests/plenary/async/util_spec.lua:9`), which has nothing to do
  // with `fun.lua:11`; the same shape produced the 4 unbound ARM 2 misses on this corpus.
  //
  // ARM 3 HAS THIS GUARD (`arm3: receiver is a parameter/local in scope of its file`) AND ARM 2 DID
  // NOT — the same name-keyed mistake, caught in one arm and not the other. `self` is included
  // because it is the implicit parameter of every `function M:f()` (see inScopeByFile).
  //
  // THE TWO OUTCOMES ARE NOT THE SAME, so they are not folded together:
  //   UNBOUND  -> the store was right and the oracle was wrong to score it; UNDECIDABLE, excluded.
  //   BOUND ACROSS FILES -> the store bound a parameter NAME to a foreign symbol by leaf collision.
  //               That is a REAL mis-bind the arm was scoring as a PASS (`fun.lua:18` `map` ->
  //               `lua/plenary/iterators.lua`, `job.lua:333` `cb` -> `lua/plenary/async/util.lua`),
  //               so it is scored WRONG rather than excluded — an exclusion here would hide it.
  const paramScope = paramByFile.get(r.srcfile)
  if (paramScope !== undefined && paramScope.has(name) && !shadowsName(r.srcfile, name)) {
    const paramTarget = typeof r.tsid === "string" ? symById.get(r.tsid)?.p : undefined
    if (paramTarget === undefined || paramTarget === r.srcfile) {
      arm2Un++
      why("arm2: bare call on a parameter/local of the calling file (unbound)")
      continue
    }
    arm2++
    arm2Miss++
    decide(r.id, linePresent(r.srcfile, Number(r.ln)) ? "wrong" : "unverifiable")
    arm2MissRows.push(
      `calls:${name} src=${r.srcfile}:${r.ln} binds a PARAMETER name to ${paramTarget} — cross-file leaf collision`,
    )
    continue
  }
  const bound = typeof r.tsid === "string" && r.tsid.length > 0
  arm2++
  if (bound) {
    // Verdict mode: the cited line must name the call, and the target symbol must carry that name.
    const raw = rawLineAt(r.srcfile, Number(r.ln))
    if (raw === null || raw.trim() === "") decide(r.id, "unverifiable")
    else if (!wordOccurs(raw, name)) decide(r.id, "wrong")
    else {
      const sym = typeof r.tsid === "string" ? symById.get(r.tsid) : undefined
      if (!sym) decide(r.id, "unverifiable")
      else decide(r.id, sym.name === name ? "ok" : "wrong")
    }
    continue
  }
  arm2Miss++
  decide(r.id, linePresent(r.srcfile, Number(r.ln)) ? "wrong" : "unverifiable")
  arm2MissRows.push(`calls:${name} src=${r.srcfile}:${r.ln} declared once at ${u.file}:${u.line} — unbound`)
}

// ── ARM 3 — control-open: a call on a receiver declared NOWHERE must not bind ──────────────────────
//
// --- RUN 2's CONTROL WAS AIMED AT THE WRONG RECEIVERS --------------------------------------------
//
// Run 2 read `Recv.field(` from the source and treated any receiver the corpus did not declare as a
// TABLE as foreign. That mis-read three ordinary lua constructs as absences and produced 165 phantom
// wrong bindings:
//     `actual:find(...)`   <- `actual` is a FUNCTION PARAMETER of the enclosing function
//     `str:sub(...)`       <- `str` is a parameter, and `:find/:sub/:match` are STRING LIBRARY methods
//     `term.isatty(...)`   <- `term` is bound by `local ok, term = pcall(require, 'term')`
// A parameter is a declaration in scope; so is a `for` loop variable and a `local` bound from a
// multi-value assignment. This is ledger 1.52 #4 (`String`/`Int` scored as graphql misses) and #7
// (tokens read where no declaration can be) at once. The receiver set is now built from the SOURCE:
// parameters, `for` locals, every `local` name, and every table, per file.
//
// And a colon call whose METHOD NAME is a lua string/table method is the string library by definition
// (`str:sub`), so it is undecidable here regardless of the receiver's spelling.
/** names that exist in scope of a file (a receiver that is one of these is NOT an absence). */
const inScopeByFile = new Map<string, Set<string>>()
for (const f of luaFiles) {
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { continue }
  // `self` IS AN IMPLICIT PARAMETER of every `function M:f()` — it never appears in the parameter list,
  // so a scope built only from written parameters mis-read `self.field` as a foreign receiver. Four
  // phantom wrong bindings in run 3 came from exactly this.
  const scope = new Set<string>(["self"])
  for (const line of stripComments(text)) {
    const t = line.trim()
    if (t === "") continue
    // parameters: the LAST parenthesised list on a `function`/`= function` line
    const fn = /function\s*[\w.:\s]*\(([^)]*)\)/.exec(t)
    if (fn) for (const p of fn[1]!.split(",")) { const nm = p.trim().replace(/^\.\.\./, ""); if (/^[A-Za-z_]\w*$/.test(nm)) scope.add(nm) }
    // `for a, b in ...` / `for i = 1, n`
    const fr = /^for\s+([A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?:=|in\b)/.exec(t)
    if (fr) for (const p of fr[1]!.split(",")) scope.add(p.trim())
    // every `local` name, including multi-value LHS (`local ok, term = pcall(...)`)
    const lc = /(?:^|[^\w.])local\s+([A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_]\w*)*)/.exec(t)
    if (lc) for (const p of lc[1]!.split(",")) scope.add(p.trim())
  }
  inScopeByFile.set(rel, scope)
}
// --- ARM 3(b): AN EXTERNAL `require` BOUND INTO ANOTHER FILE IS A WRONG BINDING ---------------------
//
// `require("jit.profile")` names a LuaJIT builtin. `jit` and `jit.zone` are bound to symbols in the
// requiring file (defensible: `local jit = require("jit")` declares that name at that site), but
// `jit.profile` is bound to `global.profile` declared in **`lua/plenary/profile.lua`** — a different
// file that merely shares the leaf `profile`. That is the control arm's target: a name the corpus does
// NOT declare as a module, bound across files by leaf collision, which is exactly the error class the
// coverage metric cannot see.
const controlRows: string[] = []
for (const r of rels) {
  if (r.t !== "imports") continue
  const mod = String(r.te ?? "")
  if (mod === "") continue
  if (moduleToFile.has(mod)) continue                     // in corpus -> ARM 1's question
  const bp = typeof r.bp === "string" ? r.bp : ""
  if (bp.startsWith("refused-")) continue
  // a module the corpus does not contain: any binding must stay in the requiring file (the local
  // declared by the require itself) or not exist at all.
  arm3++
  arm3ControlSites++
  const bySymbol = typeof r.tsid === "string" && symById.has(r.tsid) ? symById.get(r.tsid)! : undefined
  const boundFile = bySymbol?.p as string | undefined
  const arm3Raw = rawLineAt(r.srcfile, Number(r.ln))
  const arm3Blank = arm3Raw === null || arm3Raw.trim() === ""
  if (boundFile !== undefined && boundFile !== r.srcfile) {
    arm3Wrong++
    controlRows.push(`imports:${mod} src=${r.srcfile}:${r.ln} bound->${bySymbol?.name} in ${boundFile} (module not in corpus; cross-file leaf collision)`)
    arm3WrongRows.push(controlRows[controlRows.length - 1]!)
    decide(r.id, arm3Blank ? "unverifiable" : "wrong")
  } else {
    // Baseline OK. Verdict mode: the cited line must name the require evidence, and a BOUND local
    // alias must be a name that line itself declares.
    if (arm3Blank) decide(r.id, "unverifiable")
    else if (!(wordOccurs(arm3Raw!, mod) && wordOccurs(arm3Raw!, "require"))) decide(r.id, "wrong")
    else if (typeof r.tsid === "string" && r.tsid.length > 0) {
      if (!bySymbol) decide(r.id, "unverifiable")
      else if (!wordOccurs(arm3Raw!, bySymbol.name)) decide(r.id, "wrong")
      else decide(r.id, "ok")
    } else decide(r.id, "ok")
  }
}
if (controlRows.length) {
  console.log(`  [arm3-control] ${controlRows.length} external module bound ACROSS files:`)
  for (const c of controlRows.slice(0, 8)) console.log(`      ${c}`)
}

const foreignCallRows: string[] = []
for (const [file, calls] of callsByFile) {
  const scope = inScopeByFile.get(file) ?? new Set<string>()
  for (const c of calls) {
    if (isBuiltinReceiver(c.recv) || LUA_STDLIB.has(c.recv)) { arm3Un++; why("arm3: stdlib/host receiver"); continue }
    if (LUA_STR_METHODS.has(c.name) || LUA_STDLIB.has(c.name)) { arm3Un++; why("arm3: stdlib method name on a colon call"); continue }
    if (declaredTables.has(c.recv)) { arm3Un++; why("arm3: receiver IS a table declared in the corpus"); continue }
    if (scope.has(c.recv)) { arm3Un++; why("arm3: receiver is a parameter/local in scope of its file"); continue }
    if (moduleToFile.has(c.recv)) { arm3Un++; why("arm3: receiver is a corpus module name"); continue }
    if (c.recv.length === 1) { arm3Un++; why("arm3: single-letter receiver"); continue }
    // the receiver is declared NOWHERE the corpus shows -> a binding to a project symbol is WRONG
    const row = rels.find((r) => r.t === "calls" && r.srcfile === file && r.ln === c.line && String(r.te ?? "") === c.name)
    if (!row) { arm3Un++; why("arm3: no store row at that call site (not this arm's question)"); continue }
    arm3++
    const rawCallLine = rawLineAt(file, c.line)
    if (typeof row.tsid === "string" && row.tsid.length > 0) {
      arm3Wrong++
      arm3WrongRows.push(`calls:${c.recv}.${c.name} src=${file}:${c.line} bound->${symById.get(row.tsid)?.name ?? row.tsid}`)
      decide(row.id, rawCallLine === null || rawCallLine.trim() === "" ? "unverifiable" : "wrong")
    } else {
      if (rawCallLine === null || rawCallLine.trim() === "") decide(row.id, "unverifiable")
      else if (!wordOccurs(rawCallLine, c.name)) decide(row.id, "wrong")
      else decide(row.id, "ok")
    }
    foreignCallRows.push(`${file}:${c.line} ${c.recv}.${c.name}`)
  }
}
if (foreignCallRows.length) {
  console.log(`  [arm3] ${foreignCallRows.length} call site(s) on a receiver the corpus never declares:`)
  for (const r of foreignCallRows.slice(0, 6)) console.log(`      ${r}`)
}

const decided = arm1 + arm2 + arm3
const wrong = arm1Miss + arm2Miss + arm3Wrong
const rate = decided === 0 ? NaN : (wrong / decided) * 100
// --- EVERY OFFENDING ROW IS PRINTED, not a sample ---------------------------------------------
// A truncated list makes a count unfalsifiable: the reader cannot tell whether the 52 rows are 52
// distinct defects or one shape repeated. The cap here is a guard against a pathological run, not a
// display convenience — and when it bites, it SAYS so.
const ROW_PRINT_CAP = 400
const show = (label: string, rows: string[]) => {
  if (rows.length === 0) return
  const n = Math.min(ROW_PRINT_CAP, rows.length)
  console.log(`  [${label}] ${rows.length} offending row(s)${rows.length > n ? ` (printing first ${n})` : ":"}`)
  for (const r of rows.slice(0, n)) console.log(`      ${r}`)
}
// ARM 1's misses split into two very different defects; reported separately so neither hides.
const arm1CrossFile = arm1MissRows.filter((r) => r.includes("CROSS-FILE MIS-BIND"))
const arm1Unbound = arm1MissRows.filter((r) => !r.includes("CROSS-FILE MIS-BIND"))
console.log(`  [arm1-breakdown] ${arm1CrossFile.length} cross-file mis-bind · ${arm1Unbound.length} unbound/contradictory`)
console.log(`  [arm1-refused] ${arm1Refused} row(s) withdrawn by a store policy (excluded, not scored):`)
for (const r of arm1RefusedRows.slice(0, 40)) console.log(`      ${r}`)

console.log(`lua source oracle over ${corpus}`)
console.log(`  corpus: ${luaFiles.length} .lua files · ${decls.length} declarations · ${moduleToFile.size} module names`)
console.log(`  ARM 1 plant-target : ${arm1} decided · ${arm1Miss} require(s) NOT bound to their corpus module`)
console.log(`  ARM 2 plant-plant  : ${arm2} decided · ${arm2Miss} declaration(s) missing a symbol / bare call unbound`)
console.log(`  ARM 3 control-open : ${arm3} decided · ${arm3Wrong} WRONGLY bound to a project symbol`)
console.log(`  undecidable (excluded, not folded in): ${arm1Un + arm2Un + arm3Un}`)
for (const [k, n] of [...undecidableReasons].sort((a, b) => b[1] - a[1])) console.log(`      ${n.toString().padStart(6)}  ${k}`)
show("arm1", arm1MissRows)
show("arm2", arm2MissRows)
show("arm3", arm3WrongRows)
if (arm1NoRow.length) {
  console.log(`  [arm1-no-row] ${arm1NoRow.length} in-corpus require site(s) have NO store row (not scored):`)
  for (const r of arm1NoRow.slice(0, 5)) console.log(`      ${r}`)
}
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"}`)
console.log(
  decided >= 500
    ? `  VERDICT: quotable — ${decided} decided rows meets the >=500 floor`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the plan requires >=500`,
)
if (verdictsPath) {
  fs.writeFileSync(verdictsPath, JSON.stringify(verdicts), "utf8")
}
db.close()
process.exit(0)
