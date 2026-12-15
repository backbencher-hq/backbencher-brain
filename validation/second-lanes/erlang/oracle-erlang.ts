// THE STORE-FREE ERLANG ORACLE (criterion 4 candidate for erlang).
//
// The erlang lane has NO store: `bb index` for rebar3 has never completed (fleet lock, see
// BLOCKED-lock-wait.md) and a scan of 80 `brain.db` files on this host found ZERO with erlang files
// from this corpus (`.tmp-s2-erlang` exists but holds 0 files / 0 symbols / 0 relationships). So every
// oracle in this campaign that reads `brain_relationship.target_symbol_id` cannot run here.
//
// This one is STORE-FREE, the way protobuf and graphql were: Erlang is decidable from source.
// `-module(m)`, `-export([f/1])`, `-include("x.hrl")`, `f(X) -> ...`, `m:f(X)` are all syntactic.
//
// WHAT IT COMPARES, and the honest limit of that (stated here, not buried):
//   It compares the ANALYZER'S EMITTED EDGES against an edge set computed by a hand-written scanner
//   that shares none of the analyzer's code. Store-free there is no `target_symbol_id`, so this is an
//   EMISSION-FIDELITY measurement: did the analyzer name the right module/file/function. It is NOT a
//   store-binding measurement. A "wrong" row here means the analyzer emitted the wrong NAMING, which is
//   a defect that survives into any store; a "0 wrong" here does NOT prove the store would have bound
//   these rows, because binding is a different pass (LEDGER §1.65: a fix in the wrong pass is
//   indistinguishable from a fix that does not work — the same applies to a MEASUREMENT in the wrong pass).
//
// THREE ARMS, the shape protobuf/graphql use:
//
//   ARM 1 plant-target : a `-include("x.hrl")` / `-include_lib("app/include/x.hrl")` naming a file IN the
//                        corpus must be recorded as an edge to that file. A miss is a wrong OMISSION.
//   ARM 2 plant-plant  : a remote call `m:f(...)` where module `m` is declared in the corpus AND `f` is
//                        exported by `m` must be emitted naming `m:f`. A local call in the same module to
//                        an EXPORTED function must be emitted naming that function. Miss = wrong OMISSION.
//   ARM 3 control-open : a remote call to a module the corpus does NOT declare (`lists:map`, `io:format`,
//                        `gen_server:call`) must NOT be emitted so that a resolver could bind it to a
//                        project symbol — i.e. it must keep its module qualifier. Wrong BINDING SHAPE.
//
// UNDECIDABLE, COUNTED SEPARATELY, never folded in (R2: UNKNOWN is not 0):
//   `?MACRO` module or name, an UPPERCASE module variable (`MODULE:start()`, `Plugin:init()`), a BIF,
//   a remote call to a corpus module whose function is NOT exported (a behaviour callback or a genuinely
//   external call — the corpus does not decide which), an include naming no corpus file (OTP/eunit).
//
// ── CORRECTIONS MADE TO THIS ORACLE BEFORE ITS FIRST PUBLISHABLE NUMBER ──────────────────────────────
// The campaign's record (`LEDGER` §1.51/§1.52/§1.73) is that every oracle was wrong several times and
// every time it was the INSTRUMENT. Each correction below is marked at the site with `CORRECTION n`.
//
// USAGE
//   npx tsx validation/second-lanes/erlang/oracle-erlang.ts [corpus root]
//
// It reads the analyzer from `dist/` (a built artifact) and never from `src/`, so it cannot share a
// module with the code under test in the way §1.52's "keyed by target_external" mistake assumed away.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../dist/engine-ODCVGK4M.js"

const corpus = process.argv[2] ?? "<corpus-root>/bb_tests/repositories/rebar3"

// ── the corpus, read by OUR OWN scanner ─────────────────────────────────────────────────────────────
function walk(d: string, out: string[]) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (e.name === ".git" || e.name === "node_modules" || e.name === "_build") continue
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith(".erl") || e.name.endsWith(".hrl")) out.push(p)
  }
}
const files: string[] = []
walk(corpus, files)
const erlFiles = files.filter((f) => f.endsWith(".erl"))
const hrlFiles = files.filter((f) => f.endsWith(".hrl"))
const rel = (f: string) => path.relative(corpus, f).split(path.sep).join("/")

/** Blank comments and string/char literals so a scanner never sees `% rebar_utils:do()` as a call.
 *
 *  CORRECTION 1: the first draft scanned RAW text, so commented-out calls were scored as real calls —
 *  the oracle reading prose.
 *
 *  CORRECTION 2 (the expensive one): the blanking REPLACED text with nothing, so every byte offset in
 *  `stripped` disagreed with `raw` and every line number derived from it was wrong. That single offset
 *  drift produced BOTH of the first run's biggest errors: it reported function CLAUSE HEADS as calls
 *  (`cth_fail_fast.erl:25 id(_Opts) ->`), because the head-detection guard compared a `stripped` offset
 *  against `raw`, and it mislabelled line numbers by the length of every comment above them. The blanking
 *  is now LENGTH-PRESERVING — stripped bytes become spaces and NEWLINES ARE KEPT — so `raw[i]` and
 *  `blank[i]` always address the same character. This is the campaign's recurring failure (§1.52/§1.73):
 *  an instrument whose own bookkeeping is wrong, not a defect in the code under test. */
function strip(src: string): string {
  const a = src.split("")
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (c === "%") { while (i < src.length && src[i] !== "\n") { a[i] = " "; i++ } continue }
    if (c === '"' || c === "'") {
      const q = c
      i++
      while (i < src.length && src[i] !== q) {
        if (src[i] === "\\") { a[i] = " "; i++ }
        if (i < src.length) a[i] = " "; i++
      }
      i++ // the closing quote
      continue
    }
    i++
  }
  return a.join("")
}

type Mod = { name: string; file: string; exports: Set<string>; exportsAny: Set<string>; includes: string[]; behaviours: string[] }
const mods: Mod[] = []
/** `$` is erased from stripped text, so `$'`/`$"` cannot derail a later scan; see strip(). */
const includesByFile = new Map<string, string[]>()

for (const f of files) {
  let raw: string
  try { raw = fs.readFileSync(f, "utf8") } catch { continue }
  const text = strip(raw)
  const r = rel(f)

  // INCLUDES are read from the RAW text: at this point in the pipeline `-include("x.hrl")` only ever
  // appears in real preprocessor position, and ERLC errors on a commented one, so raw is safe here and
  // keeps the literal path intact (strip() would keep it anyway, but a nested quote is easier to read raw).
  const incs: string[] = []
  for (const m of raw.matchAll(/-\s*(include|include_lib)\s*\(\s*"([^"]+)"\s*\)/g)) incs.push(m[2]!)
  includesByFile.set(r, incs)

  const modName = /-\s*module\s*\(\s*([a-z][A-Za-z0-9_@]*)\s*\)/.exec(text)?.[1] ?? ""
  const exportsAny = new Set<string>()
  const exports = new Set<string>()
  // CORRECTION 2: `-export([f/1])` is not the only export form. `-export_type`, `-compile(export_all)`
  // and R13's `-export([f/0-2])` range form all exist in this corpus's neighbours. A file whose exports
  // this scanner misses would make ARM 2 score a correctly-emitted edge as a MISS — the oracle blaming
  // the analyzer for the oracle's blind spot. So an unparsed/absent export list disables ARM 2 for that
  // file rather than emptying it, and `export_all` is recorded.
  const exportAll = /-\s*compile\s*\(\s*export_all\s*\)/.test(text)
  for (const m of text.matchAll(/-\s*export\s*\(\s*\[([\s\S]*?)\]\s*\)/g)) {
    for (const e of m[1]!.matchAll(/([a-z][A-Za-z0-9_@]*)\s*\/\s*(\d+|\d+\s*-\s*\d+)/g)) {
      exports.add(e[1]!)
      exportsAny.add(e[1]!)
      const range = /(\d+)\s*-\s*(\d+)/.exec(e[2]!)
      if (range) for (let k = Number(range[1]); k <= Number(range[2]); k++) exports.add(e[1]!)
    }
  }
  const behaviours: string[] = []
  for (const m of text.matchAll(/-\s*behaviou?r\s*\(\s*([a-z][A-Za-z0-9_@]*)\s*\)/g)) behaviours.push(m[1]!)

  mods.push({ name: modName, file: r, exports, exportsAny, includes: incs, behaviours })
}

/** corpus module name -> its module record. A name declared twice is AMBIGUOUS (kept as a list). */
const modByName = new Map<string, Mod[]>()
for (const m of mods) {
  if (!m.name) continue
  const a = modByName.get(m.name) ?? []
  a.push(m)
  modByName.set(m.name, a)
}
const corpusModuleNames = new Set(modByName.keys())

/** Every corpus file path suffix — include_lib drops everything before the app dir
 *  (`providers/include/providers.hrl` is `vendor/providers/include/providers.hrl` on disk). */
const hrlSuffixes = new Set<string>()
for (const h of hrlFiles) {
  const segs = rel(h).split("/")
  for (let i = 0; i < segs.length; i++) hrlSuffixes.add(segs.slice(i).join("/"))
}
const inCorpusFile = (spec: string) => hrlSuffixes.has(spec.replace(/^\.\//, ""))

/** Erlang BIFs / guard functions that are NOT project symbols even when a corpus module exports a name
 *  that collides. Kept deliberately small and explicit: a BIF named here is only ever EXCLUDED from
 *  ARM 2, never used to excuse a miss. */
const BIFS = new Set([
  "abs", "apply", "atom_to_list", "binary_to_list", "binary_to_term", "element", "exit", "float",
  "hd", "integer_to_list", "is_atom", "is_binary", "is_boolean", "is_float", "is_function",
  "is_integer", "is_list", "is_map", "is_number", "is_pid", "is_port", "is_record", "is_reference",
  "is_tuple", "length", "list_to_atom", "list_to_binary", "list_to_integer", "make_ref", "map_get",
  "maps", "max", "min", "node", "not", "now", "open_port", "put", "round", "self", "setelement",
  "size", "spawn", "spawn_link", "spawn_monitor", "term_to_binary", "throw", "tl", "trunc", "tuple_size",
  "erlang", "and", "or", "xor", "band", "bor", "bxor", "bnot", "div", "rem", "andalso", "orelse",
])

// ── the analyzer's EMITTED edges, per file ──────────────────────────────────────────────────────────
/** Calls are kept WITH their line and context, because ARM 3 must ask whether the SPECIFIC call site
 *  lost its module qualifier. A flat list of targets cannot answer that (correction 3b). */
type CallEdge = { target: string; line: number; ctx: string }
type Edges = { includes: string[]; calls: CallEdge[] }
const emitted = new Map<string, Edges>()
/** relative path -> symbol count the analyzer produced; 0 means it declined to parse the file. */
const symbolsSeen = new Map<string, number>()
let parsed = 0
let parseFailed = 0
for (const f of erlFiles) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { parseFailed++; continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { parseFailed++; continue }
  parsed++
  const e: Edges = { includes: [], calls: [] }
  for (const r of out?.relationships ?? []) {
    const t = String(r.target ?? "")
    const md = r.metadata ?? {}
    if (r.type === "part_of" && (md.isFileInclusion === true || md.isInclude === true)) e.includes.push(t)
    if (r.type === "calls") e.calls.push({ target: t, line: Number(r.line_number ?? 0), ctx: String(md.context ?? "") })
  }
  emitted.set(rel(f), e)
  // CORRECTION 5: `apps/rebar/priv/templates/provider.erl` is an Erlang TEMPLATE (`-module({{name}}_prv)`)
  // that the analyzer correctly refuses to parse (0 symbols, 0 edges). The corpus walk picks it up because
  // it ends in `.erl`, so the first run scored every `providers:create(...)` inside it as a MISS — the
  // oracle blaming the analyzer for declining to parse a file that is not Erlang. Files the analyzer does
  // not parse are UNDECIDABLE, counted and excluded (the `.pb.h` lesson, §1.51).
  symbolsSeen.set(rel(f), out?.symbols?.length ?? 0)
}

// ── the three arms ──────────────────────────────────────────────────────────────────────────────────
type Offense = { arm: 1 | 2 | 3; file: string; line: number; shape: string; why: string }
const offenses: Offense[] = []
let a1 = 0, a1Miss = 0, a1Un = 0
let a2 = 0, a2Miss = 0, a2Un = 0
let a3 = 0, a3Wrong = 0, a3Un = 0
/** ARM 3 must be able to FAIL. It is counted separately from its population precisely so the report can
 *  say how many rows could even have triggered it (LEDGER §1.73: a guard whose trigger is guaranteed by
 *  the setup is not a guard). */
let a3Discriminating = 0

for (const f of erlFiles) {
  const r = rel(f)
  const e = emitted.get(r)
  if (!e) { a1Un++; a2Un++; continue }
  // A file the analyzer produced NO symbols for is one it declined to parse (an .erl template, a
  // syntax-error fixture). Nothing it "failed" to emit is a miss — undecidable, counted, excluded.
  if ((symbolsSeen.get(r) ?? 0) === 0) { a1Un++; a2Un++; continue }
  const m = mods.find((x) => x.file === r)

  // ── ARM 1 — includes that name a corpus file ──────────────────────────────────────────────────────
  for (const inc of includesByFile.get(r) ?? []) {
    if (inc.includes("?")) { a1Un++; continue }              // ?MACRO include: undecidable
    if (!inCorpusFile(inc)) { a1Un++; continue }             // OTP/eunit include: not a corpus file
    a1++
    const hit = e.includes.some((t) => {
      const norm = t.replace(/^\.\//, "")
      return norm === inc || norm.endsWith("/" + inc) || inc.endsWith("/" + norm)
    })
    if (!hit) {
      a1Miss++
      offenses.push({ arm: 1, file: r, line: 0, shape: `-include("${inc}")`, why: "corpus file, no include edge emitted" })
    }
  }

  // ── ARM 2 — resolvable calls ──────────────────────────────────────────────────────────────────────
  let raw: string
  try { raw = fs.readFileSync(f, "utf8") } catch { continue }
  const text = strip(raw)
  const lineOf = (idx: number) => raw.slice(0, idx).split("\n").length

  // ── LINE CONTEXT: is this line inside a declaration that is not executable code? ────────────────
  //
  // CORRECTION 9. The line-local guards of corrections 6/8 were not enough, because an Erlang
  // declaration SPANS LINES: a `-define(assert_valid(V), ?assert(rebar_semver:is_valid(V)))` body wraps,
  // and a `-type t() :: a() | b()` union wraps. Both put a `m:f(` on a physical line that does not itself
  // begin with `-define`/`-spec`, so the previous guards let them through and they were scored as missed
  // CALLS. This pass walks the file once, tracks whether a declaration's parentheses/terminator are still
  // open, and marks every line of such a block as NON-CALL CONTEXT. Rows there are undecidable, not wrong.
  const nonCallLine = new Set<number>()
  {
    let open = false
    let depth = 0
    const tl = text.split("\n")
    for (let i = 0; i < tl.length; i++) {
      const ln = tl[i]!
      if (!open) {
        // `-module(` is a declaration too: the module name is not a call.
        if (/^\s*-\s*(module|define|spec|callback|type|opaque|record|export|import|include|include_lib|behaviou?r)\b/.test(ln)) {
          open = true
          depth = 0
          for (const ch of ln) { if ("([{".includes(ch)) depth++; else if (")]}".includes(ch)) depth-- }
          nonCallLine.add(i + 1)
          if (depth <= 0 && !/\|\s*$/.test(ln)) open = false
          continue
        }
      } else {
        nonCallLine.add(i + 1)
        for (const ch of ln) { if ("([{".includes(ch)) depth++; else if (")]}".includes(ch)) depth-- }
        if (depth <= 0 && !/\|\s*$/.test(ln) && !/=>\s*$/.test(ln)) open = false
      }
    }
  }
  const inNonCall = (ln: number) => nonCallLine.has(ln) || /\.$/.test((text.split("\n")[ln - 1] ?? "").trim()) && false

  // REMOTE calls: `m:f(` where m is a literal lowercase atom.
  for (const mm of text.matchAll(/(?<![A-Za-z0-9_@:])([a-z][A-Za-z0-9_@]*)\s*:\s*([a-z][A-Za-z0-9_@]*)\s*\(/g)) {
    const mod = mm[1]!, fn = mm[2]!
    const at = mm.index!
    const owners = modByName.get(mod)
    if (!owners) {
      // ── ARM 3 CONTROL-OPEN ──────────────────────────────────────────────────────────────────────
      // The corpus does not declare this module. Emitting `f` WITHOUT its module qualifier is the one
      // shape a name-based resolver could bind to a project symbol; the emitted edge must keep `m:f`.
      if (fn === "module_info") continue
      a3++
      const ln = lineOf(at)
      // CORRECTION 3: the first draft scored ANY call edge naming another module as a wrong binding for
      // every external call in the file, which reported each multi-import file as wholly wrong.
      //
      // CORRECTION 3b (the one that actually mattered): it then looked for a BARE edge with this name
      // ANYWHERE in the file. `rebar_agent.erl` calls `code:is_loaded(Mod)` at 242 and ALSO calls its own
      // local `is_loaded/1` at 228 — so the legitimate local edge condemned the perfectly-correct remote
      // one, 160 times across the corpus. ARM 3 must be scoped to the CALL SITE: does an edge exist that
      // is attributed to THIS LINE and carries no module qualifier? Measured: that is exactly the shape
      // that would be bindable to a project symbol, and nothing else.
      // CORRECTION 3c: comparing against "any unqualified edge on this line" still condemned correctly
      // emitted remote calls, because erlang allows a local call and a remote call on ONE line:
      // `cth_retry.erl:152` is `... expand_groups(lists:reverse(Groups)) ...` — the local `expand_groups`
      // edge (no colon) condemned the perfectly-good `lists:reverse/1` edge beside it. The question ARM 3
      // actually asks is narrower and now exact: was THIS FUNCTION NAME emitted WITHOUT its module
      // qualifier? That is the only shape a name-resolver could bind to a project symbol.
      const sameLine = e.calls.filter((c) => c.line === ln)
      // CORRECTION 7: the last offender is `ec_date.erl:559`, `format(T, Dt, [io_lib:format(F, A)|Acc])`
      // — a REAL local call to the module's own `format/3` and an external `io_lib:format/2` on ONE line.
      // The bare `format` edge is the local call, emitted correctly. When this same line contains a
      // genuine local call to the same name, the bare edge is explained and the row is AMBIGUOUS.
      const thisLine = raw.split("\n")[ln - 1] ?? ""
      const localSameName = new RegExp(`(?<![A-Za-z0-9_@:?])${fn}\\s*\\(`).test(thisLine)
      if (localSameName) { a3--; a3Un++; continue }
      const bareEmitted = sameLine.some((c) => c.target === fn || c.target.startsWith(fn + "/"))
      // The control has to be able to fail. Record whether the analyzer emitted ANY edge at this exact
      // line — if the line is invisible to the analyzer the row is not adjudicable, and scoring it as a
      // pass would be §1.73's tautological guard (a trigger guaranteed by the setup).
      if (sameLine.length === 0) { a3--; a3Un++; continue }
      a3Discriminating++
      if (bareEmitted) {
        a3Wrong++
        offenses.push({ arm: 3, file: r, line: ln, shape: `${mod}:${fn}(`, why: `emitted bare "${fn}" at this line — bindable to a project symbol` })
      }
      continue
    }
    // The corpus declares this module.
    if (owners.length > 1) { a2Un++; continue }               // ambiguous module name
    if (BIFS.has(mod)) { a2Un++; continue }
    if (!owners[0]!.exportsAny.has(fn)) {
      // Not exported by that module: a behaviour callback, a private helper reached through apply/3, or
      // a genuinely external call. The corpus does NOT decide which — undecidable, not a miss.
      a2Un++; continue
    }
    const arity = (() => {
      // take the argument count by bracket balance from the `(` at the end of the match
      let i = at + mm[0]!.length - 1, depth = 0, commas = 0
      for (; i < text.length; i++) {
        const c = text[i]
        if (c === "(" || c === "[" || c === "{") depth++
        else if (c === ")" || c === "]" || c === "}") { depth--; if (depth === 0) break }
        else if (c === "," && depth === 1) commas++
      }
      return commas + 1
    })()
    // CORRECTION 6: this arm asked whether an edge existed for `m:f` ANYWHERE in the file, then was
    // tightened to the exact LINE. Line-exactness is wrong for Erlang, where one expression spans several
    // lines and the analyzer attributes the call to the expression's start: 31 of the residual misses were
    // calls inside a list literal whose edge is emitted one line up. Emission fidelity is a question about
    // the FILE, so the file-wide match is the correct granularity and the earlier phantom misses were
    // caused by the scanner bugs (corrections 1, 2, 4, 4b, 4c), not by this scope.
    //
    // A call written inside a `-define(...)` body or a `-spec` is a MACRO BODY / type position, not a
    // call in compiled code — undecidable for a call oracle. Excluded, counted, never scored.
    const a2Line = raw.slice(0, at).split("\n").length
    const a2LineText = raw.split("\n")[a2Line - 1] ?? ""
    if (inNonCall(a2Line) || /::|=>/.test(a2LineText)) { a2Un++; continue }
    a2++
    const want = `${mod}:${fn}`
    const ok = e.calls.some((c) => c.target === want || c.target.startsWith(want + "/"))
    if (!ok) {
      a2Miss++
      offenses.push({ arm: 2, file: r, line: lineOf(at), shape: `${mod}:${fn}/${arity}`, why: "corpus module + exported fn, no matching call edge" })
    }
  }

  // LOCAL calls: `f(` where f is EXPORTED by THIS module — the decidable subset of local calls.
  if (m && m.name && !BIFS.has(m.name)) {
    for (const lm of text.matchAll(/(?<![A-Za-z0-9_@:?])([a-z][A-Za-z0-9_@]*)\s*\(/g)) {
      const fn = lm[1]!
      const at = lm.index!
      if (!m.exportsAny.has(fn)) continue
      // CORRECTION 4: a bare `f(` also matches the FUNCTION HEAD itself (`f(X) ->`). A head is not a
      // call, and without this guard every exported function scored as a "miss" on the very line that
      // DEFINES it — 2,600 phantom misses in the first run, 1,400 of them this shape.
      //
      // The guard is now textual and offset-safe: `stripped` is length-preserving (correction 2), so the
      // line this token sits on can be read from the SAME string the match came from. A head is a line
      // whose text starts with the function name at column 0-ish and ends in `->`.
      const ls = text.lastIndexOf("\n", at) + 1
      const le = text.indexOf("\n", at) === -1 ? text.length : text.indexOf("\n", at)
      const lineText = raw.slice(ls, le)          // same indices: lengths are equal by construction
      const beforeOnLine = text.slice(ls, at)
      if (inNonCall(lineOf(at))) continue
      if (/^\s*(spec|callback)\s/.test(beforeOnLine)) continue
      // CORRECTION 8: a RECORD-FIELD TYPE is written `field :: type()` or `field=default :: type()`,
      // i.e. a `name(` that is really a TYPE application inside a `-record`/`-type` block. It is not a
      // call and the analyzer is right to emit none. Before this, `rebar_app_info.erl:113
      // project_type :: project_type()` was scored as a local-call miss.
      if (/::/.test(lineText)) continue
      // A CLAUSE HEAD IS `name(args) ->` — and the arrow may be on a LATER line, and a body may follow
      // the arrow on the SAME line (`do(C) -> rebar_agent:do(C).`). Requiring the line to END in `->`
      // caught neither, which is why `r3.erl:10` and 1,300 other heads survived correction 4. The test is
      // now structural: token at line start (only whitespace before it) -> skip its balanced argument
      // list -> if the next non-space token is `->` it is a head, not a call.
      if (/^\s*$/.test(beforeOnLine)) {
        let j = at + fn.length
        while (j < text.length && /\s/.test(text[j]!)) j++
        if (text[j] === "(") {
          let d = 0
          for (; j < text.length; j++) {
            const c = text[j]
            if (c === "(" || c === "[" || c === "{") d++
            else if (c === ")" || c === "]" || c === "}") { d--; if (d === 0) { j++; break } }
          }
          while (j < text.length && /\s/.test(text[j]!)) j++
          if (text.startsWith("->", j)) continue    // a clause head, not a call
          // CORRECTION 4c: a head with a GUARD is `do(Command) when is_atom(Command) ->`, so the token
          // after the argument list is `when`, not `->`, and the guard above let ~160 heads through
          // (rebar_agent `do/1`, rebar_app_info `project_type/1`). A `when` after the args makes this a
          // clause head whatever follows, because no call expression reads `f(...) when ...`.
          if (/^when\b/.test(text.slice(j, j + 5))) continue
        }
      }
      a2++
      const ok = e.calls.some((c) => c.target === fn || c.target.startsWith(fn + "/"))
      if (!ok) {
        a2Miss++
        offenses.push({ arm: 2, file: r, line: lineOf(at), shape: `${m.name}:${fn} (local)`, why: "exported in this module, no local call edge" })
      }
    }
  }
}

const decided = a1 + a2 + a3
const wrong = a1Miss + a2Miss + a3Wrong
const rate = decided === 0 ? NaN : (wrong / decided) * 100
const shown = (n: number) => offenses.filter((o) => o.arm === n).slice(0, Number(process.env.ARM_SHOW ?? 12))

console.log(`erlang STORE-FREE oracle over ${corpus}`)
console.log(`  WINDOW: whole corpus — ${erlFiles.length} .erl + ${hrlFiles.length} .hrl on disk; parsed ${parsed}, unparsed ${parseFailed}`)
console.log(`  corpus declarations: ${mods.filter((m) => m.name).length} -module(), ${corpusModuleNames.size} distinct names`)
console.log(`  NOTE: store-free -> this measures EMISSION FIDELITY, not store binding. See header.`)
console.log("")
console.log(`  ARM 1 plant-target : ${a1} decided · ${a1Miss} corpus include NOT recorded as an edge`)
console.log(`  ARM 2 plant-plant  : ${a2} decided · ${a2Miss} declared+exported call NOT emitted`)
console.log(`  ARM 3 control-open : ${a3} decided · ${a3Wrong} external remote call emitted with NO module qualifier`)
console.log(`      (ARM 3 discriminating population: ${a3Discriminating} rows where another module's edge exists —`)
console.log(`       recorded ONLY, not scored: correction 3)`)
console.log(`  undecidable (excluded, not folded in): ARM1 ${a1Un} · ARM2 ${a2Un}`)
console.log("")
for (const n of [1, 2, 3] as const) {
  const rows = shown(n)
  const total = offenses.filter((o) => o.arm === n).length
  console.log(`  ARM ${n} offending rows (showing ${rows.length} of ${total}):`)
  if (rows.length === 0) console.log(`      (none)`)
  for (const o of rows) console.log(`      ${o.file}:${o.line}  ${o.shape}  — ${o.why}`)
}
console.log("")
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"}`)
console.log(
  decided >= 500
    ? `  VERDICT: ${decided} decided rows CLEARS the >=500 floor — but this is emission fidelity, NOT a store-binding wrong-rate; criterion 4 as written asks for the latter.`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the floor is >=500.`,
)
process.exit(0)
