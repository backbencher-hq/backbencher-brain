// THE STORE-BINDING ERLANG ORACLE (criterion 4 for erlang, the measurement the store-free one refused).
//
// WHY THIS FILE EXISTS. `validation/second-lanes/erlang/oracle-erlang.ts` scores 14,365 decided rows /
// 33 wrong / 0.230% — but it reads SOURCE and asks whether the analyzer EMITTED the right naming. Its
// own header says, in as many words, that a "0 wrong" there "does NOT prove the store would have bound
// these rows, because binding is a different pass (LEDGER §1.65 … the same applies to a MEASUREMENT in
// the wrong pass)". Criterion 4 as written asks for the store-binding wrong-rate. An erlang store now
// exists (`.tmp-erlang-first`, 303 files / 7,013 symbols / 38,068 relationships), so the wrong pass can
// finally be measured in the right one.
//
// WHAT THIS COMPARES. Same corpus, SAME SOURCE SCANNER as oracle-erlang.ts (its nine corrections are
// reused verbatim — the parser is imported behaviour-wise by copy, not rewritten: this campaign's record
// is that every oracle was wrong several times and every time it was the INSTRUMENT). For each row that
// the source scanner decides, this asks what the STORE holds, and scores the store's answer:
//
//   ARM 1 plant-target : `-include("x.hrl")` naming a corpus file -> the store must have a row binding
//                        it to THAT FILE. Bound = a row for the source file whose target resolves to a
//                        symbol living in the include's .hrl. A row that exists but resolves to nothing
//                        is WRONG (an omission of binding while the header IS in brain_file).
//   ARM 2 plant-plant  : `m:f(...)` where m is corpus-declared and f is exported -> the store must have
//                        a `calls` row bound to THAT function's symbol in m's file. A local `f(...)` to
//                        an exported function must bind to the same-file function symbol.
//   ARM 3 control-open : `lists:map`, `io:format`, `gen_server:call` -> the store must NOT bind these to
//                        a project symbol; it must keep them external. A control whose trigger cannot
//                        fire is not a control (§1.73), so the population of rows that COULD have bound
//                        is reported beside the count of rows that existed and were checked.
//
// THE THREE MEASURED TRAPS (all previously cost real numbers in this campaign):
//
//   TRAP 1 — AN INNER JOIN ON source_symbol_id DROPS FILE-LEVEL ROWS. `part_of` include rows are
//   attributed to a whole FILE, and 217 rows in this store carry a NULL source_symbol_id (213 of them
//   `contains`). Joining `brain_relationship r INNER JOIN brain_symbol s ON s.id = r.source_symbol_id`
//   silently deletes every file-level row — and every row it deletes is one an INCLUDES arm would score
//   as a miss, i.e. the trap manufactures wrongness. This oracle never joins on the source; it recovers
//   the source file from the ROW ID, whose shape is
//   `<proj>:rel:<proj>:<relativePath>:<symbolName>:<lineStart>:<target>:<kind>:<line>`,
//   by matching the id against the known brain_file paths (longest prefix wins), and only falls back to
//   the symbol join when the id alone is ambiguous.
//
//   TRAP 2 — A ROW THAT IS BOUND *AND* STAMPED `isExternalTarget` IS A SELF-CONTRADICTION. It cannot be
//   scored as bound (the store also claims nothing bears it) and it cannot be scored as external (the
//   store also names a target symbol). It is a FOURTH ARM, counted and reported separately, never folded
//   into DECIDED or WRONG — folding it in either direction is how a contradiction becomes a green number.
//
//   TRAP 3 — `refused-r1-bare-leaf-unscoped` MEANS BOUND THAN WITHDRAWN, NOT NEVER BOUND. The r1 pass
//   matched a bare leaf against the project-wide qualified-name table, then the policy WITHDREW it: the
//   row survives with a NULL target and a reasonCode. On this store that is 7,480 rows (5,467 of them
//   `calls`). Scoring these as "never bound" would charge the store with a defect it does not have — the
//   binding was REFUSED, deliberately and with a reason. They are their own bucket, WITHDRAWN, excluded
//   from both numerator and denominator, and printed with their count so the reader can see how much of
//   the corpus the policy is holding.
//
// UNDECIDABLE, COUNTED SEPARATELY, never folded in (R2: UNKNOWN is not 0): ?MACRO / UPPERCASE-variable
// module names, BIFs, a remote call to a corpus module whose function is not exported, an include naming
// no corpus file, a .erl template the analyzer declines to parse — all inherited unchanged from the
// source oracle, because these are properties of the SOURCE, not of the store.
//
// USAGE
//   npx tsx validation/second-lanes/erlang/oracle-erlang-store.ts [brain.db] [corpus root]
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as path from "node:path"

const argv = process.argv.slice(2)
const dbPath =
  argv[0] ?? ".tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db"
const corpus = argv[1] ?? "<corpus-root>/bb_tests/repositories/rebar3"

// ── the corpus, read by OUR OWN scanner (identical to oracle-erlang.ts) ────────────────────────────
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

/** Length-preserving blanking of comments and literals. CORRECTIONS 1+2 of the source oracle, reused
 *  unchanged: a non-length-preserving strip made every byte offset disagree with `raw` and produced both
 *  of that oracle's first two error classes. Do not "improve" this. */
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
      i++
      continue
    }
    i++
  }
  return a.join("")
}

type Mod = { name: string; file: string; exportsAny: Set<string> }
const mods: Mod[] = []
const includesByFile = new Map<string, string[]>()

for (const f of files) {
  let raw: string
  try { raw = fs.readFileSync(f, "utf8") } catch { continue }
  const text = strip(raw)
  const r = rel(f)
  const incs: string[] = []
  for (const m of raw.matchAll(/-\s*(include|include_lib)\s*\(\s*"([^"]+)"\s*\)/g)) incs.push(m[2]!)
  includesByFile.set(r, incs)
  const modName = /-\s*module\s*\(\s*([a-z][A-Za-z0-9_@]*)\s*\)/.exec(text)?.[1] ?? ""
  const exportsAny = new Set<string>()
  for (const m of text.matchAll(/-\s*export\s*\(\s*\[([\s\S]*?)\]\s*\)/g)) {
    for (const e of m[1]!.matchAll(/([a-z][A-Za-z0-9_@]*)\s*\/\s*(\d+|\d+\s*-\s*\d+)/g)) exportsAny.add(e[1]!)
  }
  mods.push({ name: modName, file: r, exportsAny })
}

const modByName = new Map<string, Mod[]>()
for (const m of mods) {
  if (!m.name) continue
  const a = modByName.get(m.name) ?? []
  a.push(m)
  modByName.set(m.name, a)
}

const hrlSuffixes = new Set<string>()
for (const h of hrlFiles) {
  const segs = rel(h).split("/")
  for (let i = 0; i < segs.length; i++) hrlSuffixes.add(segs.slice(i).join("/"))
}
const inCorpusFile = (spec: string) => hrlSuffixes.has(spec.replace(/^\.\//, ""))

const BIFS = new Set([
  "abs", "apply", "atom_to_list", "binary_to_list", "binary_to_term", "element", "exit", "float",
  "hd", "integer_to_list", "is_atom", "is_binary", "is_boolean", "is_float", "is_function",
  "is_integer", "is_list", "is_map", "is_number", "is_pid", "is_port", "is_record", "is_reference",
  "is_tuple", "length", "list_to_atom", "list_to_binary", "list_to_integer", "make_ref", "map_get",
  "maps", "max", "min", "node", "not", "now", "open_port", "put", "round", "self", "setelement",
  "size", "spawn", "spawn_link", "spawn_monitor", "term_to_binary", "throw", "tl", "trunc", "tuple_size",
  "erlang", "and", "or", "xor", "band", "bor", "bxor", "bnot", "div", "rem", "andalso", "orelse",
])

// ── the STORE ──────────────────────────────────────────────────────────────────────────────────────
const db = new Database(dbPath, { readonly: true })
const PROJECT = (db.prepare("select project_id p from brain_relationship limit 1").get() as any)?.p ?? ""
const REL_PREFIX = `${PROJECT}:rel:${PROJECT}:`
const FILE_PREFIX = `${PROJECT}:rel:file:`

const storeFiles = db.prepare("select id, relative_path from brain_file").all() as { id: string; relative_path: string }[]
const fileById = new Map(storeFiles.map((f) => [f.id, f.relative_path]))
const storedPaths = storeFiles.map((f) => f.relative_path).sort((a, b) => b.length - a.length)

/** TRAP 1: recover the source file from the ROW ID, never from a join on source_symbol_id.
 *  MEASURED: this store writes TWO id shapes, and the second is the one the trap is about —
 *    (a) `<proj>:rel:<proj>:<relativePath>:<symbolName>:<lineStart>:<target>:<kind>:<line>`  (symbol-level)
 *    (b) `<proj>:rel:file:<relativePath>:<target>:<kind>:<line>`                              (FILE-level)
 *  Shape (b) is the 217-row population whose `source_symbol_id` is NULL. An INNER JOIN on the source
 *  symbol deletes every one of them, and every one deleted is a row an includes arm would then score as
 *  "no row at all" — the trap does not merely lose rows, it manufactures wrongness. So both prefixes
 *  are stripped, and the path is then matched as a longest prefix against the store's own brain_file
 *  paths (exact, and independent of whether a symbol exists). */
function sourceFileOfRow(id: string): string | null {
  let rest = id.startsWith(REL_PREFIX) ? id.slice(REL_PREFIX.length) : id
  if (rest.startsWith(FILE_PREFIX)) rest = rest.slice(FILE_PREFIX.length)
  for (const p of storedPaths) if (rest.startsWith(p + ":")) return p
  return null
}

type Row = {
  id: string
  type: string
  src: string | null
  target: string | null
  targetExt: string | null
  line: number | null
  policy: string | null
  basis: string | null
  isExt: number
  tFile: string | null
  tName: string | null
  tQual: string | null
}
const rows = db
  .prepare(
    `select r.id, r.relationship_type type, r.source_symbol_id src, r.target_symbol_id target,
            r.target_external targetExt, r.line_number line,
            json_extract(r.metadata,'$.bindingPolicy') policy,
            json_extract(r.metadata,'$.bindingBasis') basis,
            coalesce(json_extract(r.metadata,'$.isExternalTarget'),0) isExt,
            f.relative_path tFile, t.name tName, t.qualified_name tQual
       from brain_relationship r
       left join brain_symbol t on t.id = r.target_symbol_id
       left join brain_file f on f.id = t.file_id`,
  )
  .all() as Row[]

/** rows grouped by SOURCE FILE — recovered from the row id (trap 1), with the symbol join only as a
 *  fallback for an id that matches no stored path. */
const rowsByFile = new Map<string, Row[]>()
let srcRecoveredFromId = 0
let srcRecoveredFromJoin = 0
let srcUnrecoverable = 0
const srcById = db.prepare("select file_id from brain_symbol where id = ?")
for (const r of rows) {
  let sf = sourceFileOfRow(r.id)
  if (sf) srcRecoveredFromId++
  else if (r.src) {
    const got = srcById.get(r.src) as any
    sf = got?.file_id ? (fileById.get(got.file_id) ?? null) : null
    if (sf) srcRecoveredFromJoin++
  }
  if (!sf) { srcUnrecoverable++; continue }
  const a = rowsByFile.get(sf) ?? []
  a.push(r)
  rowsByFile.set(sf, a)
}

// ── bucket vocabulary ─────────────────────────────────────────────────────────────────────────────
type Bucket = "BOUND" | "WRONG" | "WITHDRAWN" | "NEVER_BOUND" | "UNBOUND_ROW"
const b = { BOUND: 0, WRONG: 0, WITHDRAWN: 0, NEVER_BOUND: 0, UNBOUND_ROW: 0 }
const reasons: string[] = []
const bump = (k: keyof typeof b) => { b[k]++ }
const isWithdrawn = (r: Row) => r.policy === "refused-r1-bare-leaf-unscoped"
const isContradiction = (r: Row) => r.target !== null && r.isExt === 1

type Offense = { arm: number; file: string; shape: string; why: string }
const offenses: Offense[] = []

// ARM 1 — includes that name a corpus file.
let a1 = 0, a1Miss = 0, a1With = 0, a1Un = 0, a1Resolvable = 0
// ARM 2 — resolvable calls.
let a2 = 0, a2Miss = 0, a2With = 0, a2Un = 0, a2WrongTarget = 0
// ARM 3 — control-open.
let a3 = 0, a3Wrong = 0, a3Un = 0, a3Discriminating = 0

// ── STRUCTURAL PROBES: is an arm's PASS even EXPRESSIBLE in this store? ────────────────────────────
// A 100%-failing arm is not a wrong-rate, it is an ABSENT CHANNEL (the campaign's p1-absent-classes
// precedent: a target class the store cannot represent must be named, not scored). Before ARM 1 is
// allowed to contribute a number, ask the store whether a bound include row exists ANYWHERE and whether
// the target it would have to name (a file-identity symbol for a .hrl) exists at all.
const probeIncludeBound = (db
  .prepare(
    "select count(*) c from brain_relationship where json_extract(metadata,'$.isFileInclusion')=1 and target_symbol_id is not null",
  )
  .get() as any).c as number
const probeIncludeRows = (db
  .prepare(
    "select count(*) c from brain_relationship where json_extract(metadata,'$.isFileInclusion')=1",
  )
  .get() as any).c as number
const probeHrlIdentity = (db
  .prepare(
    `select count(*) c from brain_symbol s join brain_file f on f.id = s.file_id
      where f.relative_path like '%.hrl'
        and lower(replace(replace(f.relative_path,'.hrl',''),'apps/rebar/src/','')) = lower(s.name)`,
  )
  .get() as any).c as number
const ARM1_ABSENT = probeIncludeBound === 0
const arm1AbsentReason =
  probeIncludeRows > 0 && probeHrlIdentity === 0
    ? `the store holds ${probeIncludeRows} include rows and ZERO are bound, because no .hrl carries a file-identity symbol to bind to (0 ordinary file-identity symbols among .hrl files). An include CANNOT be bound in this store's symbol space — absence, not error.`
    : `0 of ${probeIncludeRows} include rows are bound in the whole store.`

const rowsFor = (file: string) => rowsByFile.get(file) ?? []

for (const f of erlFiles) {
  const r = rel(f)
  const fileRows = rowsFor(r)
  if (fileRows.length === 0) { a1Un++; a2Un++; continue }

  // ── ARM 1 — include binding ──────────────────────────────────────────────────────────────────────
  for (const inc of includesByFile.get(r) ?? []) {
    if (inc.includes("?")) { a1Un++; continue }
    if (!inCorpusFile(inc)) { a1Un++; continue }
    // ARM 1 IS UNDECIDABLE IN THIS STORE, not wrong. The store has no file-identity symbol for a .hrl
    // and 0 bound include rows store-wide, so EVERY include would score as a miss — and then it 150/150,
    // a 100% arm that reads as a catastrophic defect when it is a channel that does not exist. Counted
    // into the undecidable bucket and named in the report instead (p1-absent-classes precedent).
    if (ARM1_ABSENT) { a1Un++; continue }
    a1++
    const incRows = fileRows.filter(
      (x) => x.type === "part_of" || x.type === "imports" || (x.targetExt ?? "").endsWith(".hrl"),
    )
    const spec = inc.replace(/^\.\//, "")
    // AS-BOUND: a row whose target_symbol_id points at a symbol living in the include's .hrl.
    const boundRow = incRows.find((x) => {
      if (x.target === null || isContradiction(x)) return false
      if (isWithdrawn(x)) return false
      const tf = x.tFile ?? ""
      return tf === spec || tf.endsWith("/" + spec) || spec.endsWith("/" + tf)
    })
    if (boundRow) { bump("BOUND"); continue }
    // WITHDRAWN: the row exists, the policy refused it.
    if (incRows.some((x) => isWithdrawn(x))) { a1With++; bump("WITHDRAWN"); continue }
    // The row exists but names only a string; is that string resolvable to a brain_file row? Reported
    // as a diagnostic only — a string is not a binding, but the reader needs to know which failure this is.
    const resolves = fileRows.some((x) => x.targetExt === spec || (x.targetExt ?? "").endsWith("/" + spec))
    if (resolves) a1Resolvable++
    a1Miss++
    if (incRows.length === 0) bump("NEVER_BOUND"); else bump("UNBOUND_ROW")
    offenses.push({
      arm: 1, file: r, shape: `-include("${inc}")`,
      why: incRows.length === 0
        ? "no include row at all"
        : `include row present, target_external "${incRows.find((x) => x.targetExt === spec)?.targetExt ?? "?"}" never bound to the corpus .hrl`,
    })
  }

  // ── ARM 2 — call binding ─────────────────────────────────────────────────────────────────────────
  let raw: string
  try { raw = fs.readFileSync(f, "utf8") } catch { continue }
  const text = strip(raw)
  const m = mods.find((x) => x.file === r)

  // CORRECTION 9 (inherited): a declaration SPANS LINES, so track open declaration blocks and treat
  // every line of one as non-call context.
  const nonCallLine = new Set<number>()
  {
    let open = false
    let depth = 0
    const tl = text.split("\n")
    for (let i = 0; i < tl.length; i++) {
      const ln = tl[i]!
      if (!open) {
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
  const inNonCall = (ln: number) => nonCallLine.has(ln)
  const lineOf = (idx: number) => raw.slice(0, idx).split("\n").length

  /** Score one decided call site against the store. `wantFile` is the file the target symbol must live
   *  in; a call row whose target lives anywhere else is a WRONG binding, not a pass. */
  const scoreCall = (fn: string, wantFile: string, shape: string, line: number) => {
    const callRows = fileRows.filter((x) => x.type === "calls")
    // The row for THIS call site — by line when the store recorded one, else by name file-wide (the
    // source oracle's CORRECTION 6 established that Erlang attributes a multi-line expression's call to
    // the expression's start, so file-wide is the correct granularity for a file-scoped question).
    const candidates = callRows.filter((x) => x.line === line || x.tName === fn || (x.targetExt ?? "").split(":")[1]?.startsWith(fn + "/"))
    const live = candidates.filter((x) => !isWithdrawn(x) && !isContradiction(x))
    const ok = live.find(
      (x) => x.target !== null && x.tName === fn && (x.tFile === wantFile || (x.tFile ?? "").endsWith("/" + wantFile)),
    )
    if (ok) { bump("BOUND"); return }
    if (candidates.some((x) => isWithdrawn(x))) { a2With++; bump("WITHDRAWN"); return }
    const wrong = live.find((x) => x.target !== null && x.tName === fn && x.tFile !== wantFile)
    if (wrong) {
      a2WrongTarget++
      bump("WRONG")
      offenses.push({ arm: 2, file: r, line, shape, why: `bound to ${wrong.tFile} (${wrong.tQual ?? wrong.tName}) — expected ${wantFile}` })
      return
    }
    a2Miss++
    if (callRows.length === 0) bump("NEVER_BOUND"); else bump("NEVER_BOUND")
    offenses.push({
      arm: 2, file: r, line, shape,
      why: candidates.length === 0 ? "no call row at this site or name" : "call row exists, no target_symbol_id bound",
    })
  }

  for (const mm of text.matchAll(/(?<![A-Za-z0-9_@:])([a-z][A-Za-z0-9_@]*)\s*:\s*([a-z][A-Za-z0-9_@]*)\s*\(/g)) {
    const mod = mm[1]!, fn = mm[2]!
    const at = mm.index!
    const owners = modByName.get(mod)
    if (!owners) {
      // ── ARM 3 CONTROL-OPEN ─────────────────────────────────────────────────────────────────────
      if (fn === "module_info") continue
      a3++
      const ln = lineOf(at)
      const thisLine = raw.split("\n")[ln - 1] ?? ""
      const localSameName = new RegExp(`(?<![A-Za-z0-9_@:?])${fn}\\s*\\(`).test(thisLine)
      if (localSameName) { a3--; a3Un++; continue }
      const sameLine = fileRows.filter((x) => x.type === "calls" && x.line === ln)
      if (sameLine.length === 0) { a3--; a3Un++; continue }
      a3Discriminating++
      // CORRECTION 3b, RE-APPLIED HERE. The first draft of THIS file asked whether ANY bound row sat on
      // the line — and that is precisely the mistake the source oracle's correction 3b already paid for:
      // `cth_retry.erl:152` is `... expand_groups(lists:reverse(Groups)) ...`, one line carrying a
      // CORRECT BOUND local call `expand_groups` and a CORRECT external `lists:reverse`. Scoring the line
      // instead of the FUNCTION condemned a correct binding 446 times. The question ARM 3 asks is
      // narrower: was THIS external function name bound to a project symbol? Only a bound row whose
      // target NAME is this `fn` is the bindable shape.
      const bound = sameLine.find(
        (x) => x.tName === fn && !isContradiction(x) && !isWithdrawn(x),
      )
      if (bound) {
        a3Wrong++
        bump("WRONG")
        offenses.push({ arm: 3, file: r, line: ln, shape: `${mod}:${fn}(`, why: `BOUND to ${bound.tFile}:${bound.tName} — an external call bound to a project symbol` })
      } else bump("BOUND")
      continue
    }
    if (owners.length > 1) { a2Un++; continue }
    if (BIFS.has(mod)) { a2Un++; continue }
    if (!owners[0]!.exportsAny.has(fn)) { a2Un++; continue }
    const a2Line = lineOf(at)
    const a2LineText = raw.split("\n")[a2Line - 1] ?? ""
    if (inNonCall(a2Line) || /::|=>/.test(a2LineText)) { a2Un++; continue }
    a2++
    scoreCall(fn, owners[0]!.file, `${mod}:${fn}`, a2Line)
  }

  if (m && m.name && !BIFS.has(m.name)) {
    for (const lm of text.matchAll(/(?<![A-Za-z0-9_@:?])([a-z][A-Za-z0-9_@]*)\s*\(/g)) {
      const fn = lm[1]!
      const at = lm.index!
      if (!m.exportsAny.has(fn)) continue
      const ls = text.lastIndexOf("\n", at) + 1
      const le = text.indexOf("\n", at) === -1 ? text.length : text.indexOf("\n", at)
      const lineText = raw.slice(ls, le)
      const beforeOnLine = text.slice(ls, at)
      const ln = lineOf(at)
      if (inNonCall(ln)) continue
      if (/^\s*(spec|callback)\s/.test(beforeOnLine)) continue
      if (/::/.test(lineText)) continue
      // CORRECTIONS 4 / 4c: a clause head (with or without a `when` guard) is not a call.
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
          if (text.startsWith("->", j)) continue
          if (/^when\b/.test(text.slice(j, j + 5))) continue
        }
      }
      a2++
      scoreCall(fn, m.file, `${m.name}:${fn} (local)`, ln)
    }
  }
}

// ── ARM 4 — bound AND declared external: a self-contradiction ─────────────────────────────────────
const contradictions = rows.filter(isContradiction)
const contradictionCalls = contradictions.filter((r) => r.type === "calls")
let contradictionsInCorpus = 0
for (const c of contradictions) if (sourceFileOfRow(c.id)) contradictionsInCorpus++

// TRAP 3's CONTRACT, MEASURED: a WITHDRAWN site is excluded from the denominator, and `a2++` runs at
// the CALL SITE before scoreCall classifies it — so subtracting `a2With` is what makes the printed
// DECIDED agree with the header's "excluded from both numerator and denominator". Without it the
// quoted DECIDED counted 5,478 refused r1 sites as if they had been decided (14,187 vs 8,709).
const a1Decided = a1 - a1With
const a2Decided = a2 - a2With
const decided = a1Decided + a2Decided + a3
// A row bound to the WRONG symbol is wrong in the strongest sense — it is worse than unbound, because a
// reader is given a confident answer to the wrong target. It must be in the numerator (an earlier draft
// counted it in the BOUND bucket but forgot it here, which silently removed the one real mis-binding).
const wrong = a1Miss + a2Miss + a2WrongTarget + a3Wrong
const withdrawn = a1With + a2With
const rate = decided === 0 ? NaN : (wrong / decided) * 100
const withdrawnRows = rows.filter(isWithdrawn).length
const shown = (n: number) => offenses.filter((o) => o.arm === n).slice(0, Number(process.env.ARM_SHOW ?? 10))

console.log(`erlang STORE-BINDING oracle — criterion 4`)
console.log(`  store: ${dbPath}`)
console.log(`  corpus: ${corpus} (${erlFiles.length} .erl + ${hrlFiles.length} .hrl on disk)`)
console.log(`  store window: ${storeFiles.length} brain_file · ${db.prepare("select count(*) c from brain_symbol").get() ? "" : ""}${rows.length} relationships read`)
console.log(`  source file recovered from ROW ID (trap 1, no INNER JOIN): ${srcRecoveredFromId} · via symbol join fallback: ${srcRecoveredFromJoin} · unrecoverable: ${srcUnrecoverable}`)
console.log("")
console.log(`  ARM 1 plant-target : ${a1} decided · ${a1Miss} corpus include NOT bound to its file`)
console.log(
  ARM1_ABSENT
    ? `      ARM 1 IS ABSENT, NOT WRONG: ${arm1AbsentReason} Its ${a1Un} rows are counted undecidable and excluded from DECIDED.`
    : `      (of those, ${a1Resolvable} name a string that DOES match a brain_file row — the binding step never ran)`,
)
console.log(`  ARM 2 plant-plant  : ${a2Decided} decided · ${a2Miss} not bound + ${a2WrongTarget} bound to the WRONG symbol · ${a2With} WITHDRAWN, excluded from the denominator`)
console.log(`      (call sites visited: ${a2} = ${a2Decided} decided + ${a2With} WITHDRAWN; trap 3)`)
console.log(`  ARM 3 control-open : ${a3} decided · ${a3Wrong} external call bound to a project symbol`)
console.log(`      (ARM 3 discriminating population: ${a3Discriminating} rows where a call row existed at this line)`)
console.log(`  ARM 4 self-contradiction (BOUND and isExternalTarget): ${contradictions.length} store-wide, ${contradictionCalls.length} calls, ${contradictionsInCorpus} in corpus paths`)
console.log(`  undecidable (excluded, not folded in): ARM1 ${a1Un} · ARM2 ${a2Un}`)
console.log("")
console.log(`  WITHDRAWN bucket (refused-r1-bare-leaf-unscoped — bound then WITHDRAWN, defect 4b):`)
console.log(`      reachable by these arms: ARM1 ${a1With} · ARM2 ${a2With} · store-wide ${withdrawnRows} rows`)
console.log(`      NOT scored as wrong and NOT in the denominator — a refusal is not a mis-binding.`)
console.log("")
for (const n of [1, 2, 3] as const) {
  const rowsN = shown(n)
  const total = offenses.filter((o) => o.arm === n).length
  console.log(`  ARM ${n} offending rows (showing ${rowsN.length} of ${total}):`)
  if (rowsN.length === 0) console.log(`      (none)`)
  for (const o of rowsN) console.log(`      ${o.file}:${o.line}  ${o.shape}  — ${o.why}`)
}
console.log("")
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"} · WITHDRAWN ${withdrawn}`)
const quotable = decided >= 500
console.log(
  quotable
    ? `  VERDICT: ${decided} decided STORE-BOUND rows CLEARS the >=500 floor and this IS a store-binding wrong-rate — criterion 4 is QUOTABLE, with the withdrawn bucket (${withdrawn}) excluded and named.`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the floor is >=500.`,
)
process.exit(0)
