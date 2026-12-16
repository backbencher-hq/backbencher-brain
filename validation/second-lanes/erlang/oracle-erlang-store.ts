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
// BASELINE (strict same-line mapping, 2026-12-15): DECIDED 8,716 · WRONG 73 · 0.838% · WITHDRAWN 5,456
// (ARM 1 0 ABSENT · ARM 2 1,132 decided: 15 same-line unbound rows + 58 sites with no same-line row
// for their signature = 73 misses, 0 wrong targets · ARM 3 7,584/0 · ARM 4 1). The 58 no-row sites
// are disclosed on the ARM 2 line (25 line-attribution gaps + 33 analyzer omissions) rather than
// silently scored as passes. The earlier file-wide-matching oracle printed 8,709 / 46 / 0.528%
// (ARM 2 1,110 decided: 45 misses + 1 wrong target). That baseline is superseded and disclosed in
// DONE-AUDIT: the file-wide fallback matched a row by NAME anywhere in a file, which manufactured 1
// FALSE WRONG (r3_hex_api.erl:103) and 5 FALSE OKS (rebar_test_utils.erl:247,249;
// binomial_heap.erl:51,53; providers.erl:237) and counted 22 WITHDRAWN sites on another line's row.
// The fix matches the row the store attributes to THIS line with THIS module+function; see scoreCall.
// --verdicts does not touch any scoring counter or formula; it only records one verdict per row.
//
// USAGE
//   npx tsx validation/second-lanes/erlang/oracle-erlang-store.ts [brain.db] [corpus root] [--verdicts <out.json>]
//
// --verdicts writes ONE per-row verdict per decided row ({rowId: "ok"|"wrong"|"unverifiable"}) and does
// NOT change the printed aggregates, arm counters, exit code or baseline numbers. The falsifier
// (falsify-erlang-oracle.ts) reads it. A row reads `ok` only when it is correct on the scoring arm AND:
//   IDENTITY  the bound symbol's name is the call's own function name (and it lives in the file the
//             call's module declares, for a remote call);
//   EVIDENCE  the row's cited source line (corpus file + line_number) is non-blank and names the call's
//             function leaf. A blanked/absent cited line reads UNVERIFIABLE, never OK.
// That makes a repointed target (plant-target) and a blanked cited line (plant-text) observable; a bare
// `target_symbol_id IS NOT NULL` check is blind to both.
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as path from "node:path"

const argv = process.argv.slice(2)
const verdictIdx = argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? argv[verdictIdx + 1] : undefined
if (verdictIdx >= 0 && !verdictsPath) throw new Error("--verdicts requires an output path")
const positional = argv.filter(
  (a, i) => !a.startsWith("--") && (verdictIdx < 0 || i !== verdictIdx + 1),
)
const dbPath =
  positional[0] ?? ".tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db"
const corpus = positional[1] ?? "<corpus-root>/bb_tests/repositories/rebar3"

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
// Sites where the STORE holds no call row at this line for this call's signature. ARM 2 scores them
// as misses (the store emitted no row for the call) and DISCLOSES how many are line-attribution gaps
// vs no row for the signature in the file at all. ARM 3 excludes them from the discriminating
// population (the control had no row that could have bound) and discloses how many have a
// same-signature row at another line.
let a2NoRow = 0, a2NoRowFile = 0, a3NoRow = 0, a2OffLine = 0, a3OffLine = 0

// ── VERDICT-MODE HELPERS (per-row ok | wrong | unverifiable) ──────────────────────────────────────
// The falsifier plants two things: a repointed target symbol (store copy) and a blanked cited source
// line (corpus copy). For either to be observable the verdict must read the corpus line and the bound
// symbol's identity, not merely `target_symbol_id IS NOT NULL`. The scoring counters above are NOT
// touched by this block; it only records a verdict per decided row.
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
/** One verdict per ROW. A row carries one (file, line) and one signature, so it can only be evidence
 *  for one site's NAME, but the store can hold several rows for the same occurrence (62 decided sites
 *  do: 4 ARM 2 sites whose duplicate row is the same row twice, and 58 ARM 3 sites that resolve to a
 *  second same-signature row). The 8,658 decided sites therefore emit 8,600 distinct row ids — 58
 *  site-emissions share a row id with another decided site (disclosed in the oracle's verdict line).
 *  A conflicting second decision would mean the same row was both OK and WRONG, which is a bug — thrown. */
const decide = (rid: string, v: Verdict): void => {
  const prev = verdicts[rid]
  if (prev !== undefined && prev !== v) {
    throw new Error(`conflicting verdicts for row ${rid}: ${prev} then ${v}`)
  }
  verdicts[rid] = v
}
/** Which row ids each decided SITE emitted a verdict for, so the report can state exactly why the
 *  verdict map (one entry per row) has fewer keys than the decided sites (the store holds several
 *  rows for some single call occurrences, and one call text can occur twice on a line). */
const siteRows = new Map<string, { arm: string; rids: string[] }>()
const noteSite = (key: string, rid: string, arm: string): void => {
  const slot = siteRows.get(key) ?? { arm, rids: [] }
  slot.rids.push(rid)
  siteRows.set(key, slot)
}
const isIdentChar = (c: string | undefined): boolean =>
  c !== undefined &&
  ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "@")
/** Character-scan word match (no regex literal, lane rule): `name` occurs in `line` bounded by
 *  non-identifier characters, so `map` does not match inside `maps` or `remap`. */
function wordOccurs(line: string, name: string): boolean {
  if (name.length === 0 || line.length < name.length) return false
  let from = 0
  for (;;) {
    const at = line.indexOf(name, from)
    if (at < 0) return false
    const before = at > 0 ? line[at - 1] : undefined
    const after = at + name.length < line.length ? line[at + name.length] : undefined
    if (!isIdentChar(before) && !isIdentChar(after)) return true
    from = at + 1
  }
}
const linesByFile = new Map<string, string[] | null>()
function sourceLines(rel: string): string[] | null {
  if (!linesByFile.has(rel)) {
    try { linesByFile.set(rel, fs.readFileSync(path.join(corpus, rel), "utf8").split("\n")) }
    catch { linesByFile.set(rel, null) }
  }
  return linesByFile.get(rel)!
}
/** The cited source line, or null when the file/line cannot be read. */
function citedLine(rel: string, ln: number | null): string | null {
  const n = Number(ln)
  if (!rel || !Number.isFinite(n) || n < 1) return null
  const ls = sourceLines(rel)
  if (!ls || n > ls.length) return null
  return ls[n - 1]!
}
/** Evidence: the cited line is non-blank and names the call's function leaf. A blanked or missing
 *  cited line is UNVERIFIABLE, never OK. */
const evidenceOk = (rel: string, ln: number | null, fn: string): boolean => {
  const l = citedLine(rel, ln)
  return l !== null && l.trim().length > 0 && wordOccurs(l, fn)
}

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
    const incBase = spec.slice(spec.lastIndexOf("/") + 1)
    // AS-BOUND: a row whose target_symbol_id points at a symbol living in the include's .hrl.
    const boundRow = incRows.find((x) => {
      if (x.target === null || isContradiction(x)) return false
      if (isWithdrawn(x)) return false
      const tf = x.tFile ?? ""
      return tf === spec || tf.endsWith("/" + spec) || spec.endsWith("/" + tf)
    })
    if (boundRow) {
      bump("BOUND")
      decide(boundRow.id, evidenceOk(r, boundRow.line, incBase) ? "ok" : "unverifiable")
      continue
    }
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

  /** Arity of the call whose `(` is at `openIdx`: comma count at depth 1, 0 for a genuinely empty arg
   *  list. Used ONLY to break a tie when two same-line rows carry the same module and function at
   *  different arities (5 such lines measured: filename:join/2+/1, maps:get/3+/2,
   *  rebar_app_info:app_details/1+/2, string:trim/3+/1, lists:reverse/1+/2). It never excludes a row
   *  that is the only same-signature row on the line, because the scanner's arity count and the store's
   *  differ on 124 sites (list/fun/bitstring argument scanning). */
  const arityAt = (txt: string, openIdx: number): number => {
    let depth = 0
    let commas = 0
    let any = false
    for (let k = openIdx; k < txt.length; k++) {
      const c = txt[k]
      if (c === "(" || c === "[" || c === "{") depth++
      else if (c === ")" || c === "]" || c === "}") {
        depth--
        if (depth === 0) break
      } else if (c === "," && depth === 1) commas++
      if (c !== "(" && c !== " " && c !== "\t" && c !== "\n" && c !== "\r") any = true
    }
    return any ? commas + 1 : 0
  }
  /** Tie-break a non-empty candidate list: rows whose target_external is this call's rich spelling.
   *  If exactly one candidate matches the computed arity, use it; otherwise keep the list (the row(s)
   *  the store attributes to this line+signature are the evidence either way). */
  const tieBreak = (list: Row[], spell: string, arity: number): Row[] => {
    if (list.length <= 1) return list
    const exact = list.filter((x) => (x.targetExt ?? "") === `${spell}/${arity}`)
    return exact.length === 1 ? exact : list
  }

  /** Score one decided call site against the store. `wantFile` is the file the target symbol must live
   *  in; a call row whose target lives anywhere else is a WRONG binding, not a pass. */
  const scoreCall = (
    fn: string,
    wantFile: string,
    shape: string,
    line: number,
    mod: string | null,
    arity: number,
  ) => {
    const callRows = fileRows.filter((x) => x.type === "calls")
    const siteKey = `${r}|${line}|${shape}`
    const emit = (rid: string, v: Verdict): void => { noteSite(siteKey, rid, "arm2"); decide(rid, v) }
    // THE ROW FOR THIS CALL SITE — SAME LINE AND SAME SIGNATURE. The first draft matched a row by line
    // OR by name anywhere in the file ("the source oracle's CORRECTION 6 ... file-wide is the correct
    // granularity for a file-scoped question"). That reasoning belongs to an EMISSION-FIDELITY oracle
    // that asks whether an edge with this spelling exists in the file; it is WRONG for a store-binding
    // oracle that asks what THIS call bound to. Measured on this store (site-keyed before/after
    // crosswalk, 2026-12-15), the file-wide fallback manufactured:
    //   * 1 FALSE WRONG — r3_hex_api.erl:103 calls r3_hex_http:request/5 (store row unbound at 103);
    //     the fallback matched the LOCAL `request` row at line 26 bound to line 95 and called it a wrong
    //     target. No row at the site says the store bound it; the site is a MISS, not a mis-binding.
    //   * 5 FALSE OKS — rebar_test_utils.erl:247,249 (top_level_deps rows at 222/228/234),
    //     binomial_heap.erl:51,53 (merge rows at 55/62), providers.erl:237 (get_providers_by_namespace
    //     row at 239): the site line has no row, the fallback bound it to a same-name row elsewhere.
    // A store-binding question is answered by the row the store attributes to THAT line. If the store
    // made no row for this call at this line (no row at this line with this signature), the call went
    // unbound by this oracle's standard and is scored a MISS; whether the row exists at another line or
    // not at all is disclosed separately, so a line-attribution gap is never hidden inside a total.
    //   remote `mod:fn`: same-line row whose `target_external` is `mod:fn/<arity>` or `mod:fn`
    //   local  `fn`    : same-line row whose `target_external` is `fn/<arity>` or `fn` (no colon)
    // The shape is kept for the offense line; module is null for a local call.
    const sameLine = callRows.filter((x) => x.line === line)
    // Match MODULE + FUNCTION (a same-line row whose spelling names this call's module and function).
    // Arity is NOT required to match: the store's call rows are `mod:fn/<arity>`, and the scanner's
    // own arity count disagrees with the store's on 124 sites (list/fun/bitstring argument scanning),
    // so requiring arity would turn real same-line rows into false no-row exclusions. Where a line
    // holds two arities of one `mod:fn` (5 lines measured: filename:join/2+/1, maps:get/3+/2,
    // rebar_app_info:app_details/1+/2, string:trim/3+/1, lists:reverse/1+/2), tieBreak below narrows
    // to the row whose target_external equals `<shape>/<arity>`; store and scanner arity agree on
    // all 5, leaving 0 ambiguous candidates.
    const candidates = tieBreak(
      sameLine.filter((x) => {
        const te = x.targetExt ?? ""
        if (mod !== null) return te === shape || te.startsWith(shape + "/")
        return te === fn || te.startsWith(fn + "/")
      }),
      mod !== null ? shape : fn,
      arity,
    )
    if (candidates.length === 0) {
      // NO SAME-LINE ROW FOR THIS CALL SIGNATURE. The store made no claim at this line: either it
      // attributed the call to ANOTHER line of this file (line-attribution gap) or it emitted no row
      // for this call at all (analyzer omission, e.g. a list-comprehension call site). Both are scored
      // as a MISS, exactly as the pre-strict oracle scored a site that had no row anywhere; the two
      // sub-buckets are COUNTED SEPARATELY below so the reader can see how much is line attribution.
      a2NoRow++
      const offLine = callRows.some((x) => {
        const te = x.targetExt ?? ""
        if (mod !== null) return te === shape || te.startsWith(shape + "/")
        return te === fn || te.startsWith(fn + "/")
      })
      if (offLine) a2OffLine++
      else a2NoRowFile++
      a2Miss++
      bump("NEVER_BOUND")
      offenses.push({
        arm: 2, file: r, line, shape,
        why: offLine
          ? "no call row for this signature at this line (a same-signature row exists at another line)"
          : "no call row for this signature in this file (analyzer emitted none)",
      })
      return
    }
    const live = candidates.filter((x) => !isWithdrawn(x) && !isContradiction(x))
    const ok = live.find(
      (x) => x.target !== null && x.tName === fn && (x.tFile === wantFile || (x.tFile ?? "").endsWith("/" + wantFile)),
    )
    if (ok) {
      bump("BOUND")
      // VERDICT: bound on the scoring arm; ok needs EVIDENCE (the cited line names the leaf) AND
      // IDENTITY (the bound symbol is the declared name in the module's file — the same conditions the
      // scoring arm just checked). A blank/repointed row is a contradiction, not ok.
      emit(ok.id, evidenceOk(r, line, fn) ? "ok" : "unverifiable")
      return
    }
    if (candidates.some((x) => isWithdrawn(x))) { a2With++; bump("WITHDRAWN"); return }
    // Any bound row for THIS line and THIS signature that is not the correct target is a WRONG binding:
    // either the right name in the wrong file, or `target_symbol_id` pointing at a declaration that is
    // not the called function at all (the repointed-target shape the plant-target arm creates).
    const wrong = live.find((x) => x.target !== null)
    if (wrong) {
      a2WrongTarget++
      bump("WRONG")
      offenses.push({ arm: 2, file: r, line, shape, why: `bound to ${wrong.tFile} (${wrong.tQual ?? wrong.tName}) — expected ${wantFile}:${fn}` })
      emit(wrong.id, evidenceOk(r, line, fn) ? "wrong" : "unverifiable")
      return
    }
    a2Miss++
    bump("NEVER_BOUND")
    offenses.push({
      arm: 2, file: r, line, shape,
      why: sameLine.length === 0 ? "no call row at this site or name" : "call row exists, no target_symbol_id bound",
    })
    // The unbound row(s) for this line+signature carry the verdict: a miss is WRONG.
    for (const x of candidates) emit(x.id, evidenceOk(r, line, fn) ? "wrong" : "unverifiable")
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
      // STRICT SAME-LINE SIGNATURE: the row for THIS external call is the same-line row whose
      // `target_external` is `mod:fn/<arity>` or `mod:fn` (same rule as ARM 2). `lists:map` is not
      // adjudicated by a same-line row for `lists:map` when that row belongs to a different function.
      const cands = tieBreak(
        sameLine.filter((x) => {
          const te = x.targetExt ?? ""
          return te === `${mod}:${fn}` || te.startsWith(`${mod}:${fn}/`)
        }),
        `${mod}:${fn}`,
        arityAt(text, at + mm[0]!.length - 1),
      )
      if (cands.length === 0) {
        a3--; a3Un++; a3NoRow++
        const fileHas = fileRows.some((x) => {
          if (x.type !== "calls") return false
          const te = x.targetExt ?? ""
          return te === `${mod}:${fn}` || te.startsWith(`${mod}:${fn}/`)
        })
        if (fileHas) a3OffLine++
        continue
      }
      a3Discriminating++
      const a3key = `${r}|${ln}|${mod}:${fn}`
      const emit3 = (rid: string, v: Verdict): void => { noteSite(a3key, rid, "arm3"); decide(rid, v) }
      // CORRECTION 3b, RE-APPLIED HERE. The first draft of THIS file asked whether ANY bound row sat on
      // the line — and that is precisely the mistake the source oracle's correction 3b already paid for:
      // `cth_retry.erl:152` is `... expand_groups(lists:reverse(Groups)) ...`, one line carrying a
      // CORRECT BOUND local call `expand_groups` and a CORRECT external `lists:reverse`. Scoring the line
      // instead of the FUNCTION condemned a correct binding 446 times. The question ARM 3 asks is
      // narrower: was THIS external function name bound to a project symbol? Only a bound row whose
      // target NAME is this `fn` — among the rows for THIS signature — is the bindable shape.
      // Every candidate row IS a same-line row for THIS external `mod:fn` signature, so any candidate
      // that carries a target_symbol_id (and is not a contradiction or withdrawn) is this external
      // call bound to a project symbol — regardless of the target's name (a bound candidate to a
      // DIFFERENT symbol is the repointed shape the plant-target arm creates).
      const bound = cands.find(
        (x) => x.target !== null && !isContradiction(x) && !isWithdrawn(x),
      )
      if (bound) {
        a3Wrong++
        bump("WRONG")
        offenses.push({ arm: 3, file: r, line: ln, shape: `${mod}:${fn}(`, why: `BOUND to ${bound.tFile}:${bound.tName} — an external call bound to a project symbol` })
        emit3(bound.id, evidenceOk(r, ln, fn) ? "wrong" : "unverifiable")
      } else {
        bump("BOUND")
        // The discriminating row (the unique same-line row for this signature) is the row that
        // carries the verdict: unbound to the project is the control-open PASS, provided its cited
        // line still names the leaf. A planted target on that row's target_symbol_id is a WRONG bind.
        for (const x of cands) {
          if (isContradiction(x)) { emit3(x.id, evidenceOk(r, ln, fn) ? "wrong" : "unverifiable"); continue }
          if (isWithdrawn(x)) continue // held out of DECIDED (not in the denominator)
          if (x.target !== null) { emit3(x.id, evidenceOk(r, ln, fn) ? "wrong" : "unverifiable"); continue }
          emit3(x.id, evidenceOk(r, ln, fn) ? "ok" : "unverifiable")
        }
      }
      continue
    }
    if (owners.length > 1) { a2Un++; continue }
    if (BIFS.has(mod)) { a2Un++; continue }
    if (!owners[0]!.exportsAny.has(fn)) { a2Un++; continue }
    const a2Line = lineOf(at)
    const a2LineText = raw.split("\n")[a2Line - 1] ?? ""
    if (inNonCall(a2Line) || /::|=>/.test(a2LineText)) { a2Un++; continue }
    a2++
    scoreCall(fn, owners[0]!.file, `${mod}:${fn}`, a2Line, mod, arityAt(text, at + mm[0]!.length - 1))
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
      let openLocal = at + fn.length
      while (openLocal < text.length && text[openLocal] !== "(") openLocal++
      scoreCall(fn, m.file, `${m.name}:${fn} (local)`, ln, null, arityAt(text, openLocal))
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
console.log(`      (of the ${a2Decided} decided sites, ${a2NoRow} have NO same-line row for their signature and are scored as misses: ${a2OffLine} have a same-signature row at ANOTHER line, ${a2NoRowFile} have no row for the signature in the file at all — analyzer omissions, counted, not hidden)`)
console.log(`  ARM 3 control-open : ${a3} decided · ${a3Wrong} external call bound to a project symbol`)
console.log(`      (ARM 3 discriminating population: ${a3Discriminating} rows where a call row existed at this line)`)
console.log(`      (ARM 3 excluded ${a3NoRow} other external sites that had NO same-line row for their signature: ${a3OffLine} have a same-signature row at ANOTHER line, ${a3NoRow - a3OffLine} have no row for the signature in the file — they cannot bind because no row existed to bind)`)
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
{
  const okV = Object.values(verdicts).filter((v) => v === "ok").length
  const wrongV = Object.values(verdicts).filter((v) => v === "wrong").length
  const unvV = Object.values(verdicts).filter((v) => v === "unverifiable").length
  const slots = [...siteRows.values()]
  const emissions = slots.reduce((a, s2) => a + s2.rids.length, 0)
  const dupPairs = slots.filter((s2) => new Set(s2.rids).size < s2.rids.length)
  const dupByArm = { arm2: 0, arm3: 0 }
  for (const s2 of dupPairs) dupByArm[s2.arm === "arm2" ? "arm2" : "arm3"]++
  const twoRowSlots = slots.filter((s2) => new Set(s2.rids).size > 1)
  console.log(
    `  VERDICTS emitted: ${Object.keys(verdicts).length} row verdicts (${okV} ok · ${wrongV} wrong${unvV > 0 ? ` · ${unvV} unverifiable` : ""}) for ${emissions} decided call occurrences ` +
    `(${decided - emissions} decided sites are ARM 2 no-row misses and emit none); ` +
    `${dupPairs.length} occurrences share a row with another occurrence (${dupByArm.arm3} ARM 3 + ${dupByArm.arm2} ARM 2 identical call texts on one line, one row), ` +
    `and ${twoRowSlots.length} lines carry two arity-distinct rows for two same-name calls (consume both rows).`,
  )
}
const quotable = decided >= 500
console.log(
  quotable
    ? `  VERDICT: ${decided} decided STORE-BOUND rows CLEARS the >=500 floor and this IS a store-binding wrong-rate — criterion 4 is QUOTABLE, with the withdrawn bucket (${withdrawn}) excluded and named.`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the floor is >=500.`,
)
if (verdictsPath) fs.writeFileSync(verdictsPath, JSON.stringify(verdicts), "utf8")
process.exit(0)
