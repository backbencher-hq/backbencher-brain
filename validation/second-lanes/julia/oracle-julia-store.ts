// THE STORE-BINDING JULIA ORACLE (criterion 4 for julia, the measurement the store-free one could not make).
//
// WHY THIS FILE EXISTS. `validation/second-lanes/julia/oracle-julia.ts` scores 12,913 decided rows / 86
// wrong / 0.666% — but it reads a JSON emissions dump produced by `dump-emissions.ts`, NOT a store. Its
// header says so: julia had no `brain.db`, so the oracle adjudicated the analyzer's EMISSIONS. Emitting a
// row and BINDING it are different passes (LEDGER §1.65). Criterion 4 as written asks for the
// store-binding wrong-rate. The moment a julia store exists this file measures the right pass.
//
// WHAT THIS COMPARES. The same corpus, the SAME SOURCE SCANNER as oracle-julia.ts (its fourteen
// corrections are reused verbatim — this campaign's record is that every oracle was wrong several times
// and every time it was the INSTRUMENT, so the source reading is copied, not re-invented). For each row
// the source scanner decides, this asks what the STORE holds:
//
//   ARM 1 plant-target : `include("z.jl")` naming a corpus file -> the store must hold a `part_of` row for
//                        the source file that names THAT part (`metadata.partPath`, corroborated by the
//                        leaf in `target_external`). A miss is a wrong OMISSION.
//   ARM 2 plant-plant  : a `function f` / `struct S` / `abstract type T` declared in a file must exist as
//                        a `brain_symbol` OF THAT FILE (per-file, never by bare name across the corpus).
//                        A miss is a wrong OMISSION.
//   ARM 3 control-open : `using LinearAlgebra` — a module the corpus does NOT declare — must NOT have its
//                        import row BOUND to a project symbol (`target_symbol_id IS NULL`). A non-null
//                        target is a wrong BINDING.
//
// THE THREE MEASURED TRAPS, all of which have already cost real numbers in this campaign:
//
//   TRAP 1 — AN INNER JOIN ON source_symbol_id DROPS FILE-LEVEL ROWS. Rows are attributed either to a
//   symbol or to a whole FILE, and the file-level form carries a NULL `source_symbol_id`. The two id
//   shapes are
//     (a) `<proj>:rel:<proj>:<relativePath>:<symbolName>:<lineStart>:<target>:<kind>:<line>`  (symbol-level)
//     (b) `<proj>:rel:file:<relativePath>:<target>:<kind>:<line>`                              (FILE-level)
//   An INNER JOIN deletes every (b) row — and every deleted row is one an arm then scores as "no row at
//   all", so the trap does not merely lose rows, it MANUFACTURES wrongness. Both prefixes are stripped
//   here and the path is matched as a longest prefix against the store's own `brain_file.relative_path`;
//   the symbol join is only a fallback for an id that matches no stored path.
//
//   TRAP 2 — A ROW THAT IS BOUND *AND* STAMPED `isExternalTarget` IS A SELF-CONTRADICTION. It cannot be
//   scored as bound (the store also claims nothing bears it) and it cannot be scored as external (the
//   store also names a target symbol). It is ARM 4, counted and reported separately, never folded into
//   DECIDED or WRONG — folding it in either direction is how a contradiction becomes a green number.
//
//   TRAP 3 — `refused-r1-bare-leaf-unscoped` MEANS BOUND THEN WITHDRAWN, NOT NEVER BOUND. The r1 pass
//   matched a bare leaf against the project-wide table and the policy then WITHDREW it; the row survives
//   with a NULL target and a reasonCode. Scoring these as "never bound" charges the store with a defect it
//   does not have. They are a WITHDRAWN bucket, excluded from numerator AND denominator, and printed.
//
// ARM 1 IS PROBED BEFORE IT IS SCORED. `part_of` targets a PART PATH, and a path is not a symbol name:
// if this store holds ZERO bound `part_of` rows store-wide, then binding an include is a channel that does
// not exist, and a 0/N arm would read as a catastrophic defect rather than an absent channel (the
// p1-absent-classes precedent). The probe decides which it is and says so in the report.
//
// UNDECIDABLE, COUNTED SEPARATELY, never folded in (R2: UNKNOWN is not 0): `module` declarations (the
// module-kind contract is not established), `macro` declarations (kind vocabulary not shared), qualified
// declarations (a method extension owned by ANOTHER module's file), a file that declares its own `include`
// (shadowed builtin), and includes that do not resolve to a corpus file. All inherited unchanged from the
// source oracle, because these are properties of the SOURCE, not of the store.
//
// USAGE
//   npx tsx validation/second-lanes/julia/oracle-julia-store.ts [brain.db] [corpus root] [--verdicts <out.json>]
//
// --verdicts writes ONE per-decision verdict (D12 falsification mode): a JSON object keyed by arm+site
// (`arm1:`, `arm2:`, `arm3:` + a JSON tuple) with value "ok" | "wrong" | "unverifiable". It touches NO
// scoring counter, aggregate, printed line or exit code; the falsifier (falsify-julia-oracle.ts) reads
// it. An `ok` verdict requires the scoring arm's identity AND the cited source-line evidence:
//   ARM 1: a part_of row naming the include (partPath or target leaf) AND the include line is non-blank
//          and quotes the spec — a row whose part path/leaf is altered becomes WRONG.
//   ARM 2: the symbol of that name exists in that file AND the cited declaration line is non-blank and
//          names the declaration — renaming the store symbols (or blanking the line) is observable.
//   ARM 3: the control import row is UNBOUND AND its cited import statement is non-blank and names the
//          control root (a multi-line `using` continuation is joined, bounded) — binding the row becomes
//          WRONG, blanking its cited line becomes UNVERIFIABLE.
// A missing/blank cited line reads unverifiable, never ok. Note ARM 1 and ARM 2 are SITE populations
// (the oracle scans the corpus), so their plantable objects are the part_of row and the file's symbol
// inventory, not a row's target_symbol_id.
//
// MEASURED on the live store/corpus: 17,648 verdicts = 17,541 ok · 105 wrong · 2 unverifiable. The 2
// unverifiable are ARM 2 sites whose cited clean-line index lands on a blank raw line
// (`julia/base/loading.jl` 1922 CacheFlags / 2029 ImageTarget: the clean and raw line indices diverge
// after a stripped backslash-newline). 103 of the 105 wrong verdicts are the scored wrong rows; the
// other 2 are ARM 2 sites whose cited raw line does not name the declaration (loading.jl 2888
// PkgOrigin / 3913 CacheHeaderIncludes, the same clean-raw shift). The falsifier plants exactly these
// 17,541 ok verdicts and discloses the rest: falsify-julia-oracle.ts, FALSIFICATION.json.
//
// EXIT CODES   0 = scored · 2 = the store or the corpus is absent/not a bb store (NAMED reason, and no
//              number is printed — an unmeasurable population must not read as a perfect score).
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as path from "node:path"

const argv = process.argv.slice(2)
const verdictIdx = argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? argv[verdictIdx + 1] : undefined
if (verdictIdx >= 0 && (!verdictsPath || verdictsPath.startsWith("--"))) {
  throw new Error("--verdicts requires an output path")
}
const positional = argv.filter(
  (a, i) => !a.startsWith("--") && (verdictIdx < 0 || i !== verdictIdx + 1),
)
const dbPath = positional[0] ?? ".tmp-julia/store/projects/089ae900aafda34503425827b708d01ca8cd0120/brain.db"
const corpus = positional[1] ?? ".tmp-julia/corpus"

// ── EXIT 2, NAMED, BEFORE ANY WORK ─────────────────────────────────────────────────────────────────
// A missing store is not a wrong-rate of 0%. Every check below is a reason the caller can act on.
function refuse(reason: string): never {
  console.error(`REFUSED (exit 2): ${reason}`)
  console.error(`  store  : ${dbPath}`)
  console.error(`  corpus : ${corpus}`)
  console.error(`  build it with: see validation/second-lanes/julia/STORE-RUNBOOK.md §2`)
  process.exit(2)
}
if (!fs.existsSync(dbPath)) refuse(`store absent — ${dbPath} does not exist`)
if (!fs.existsSync(corpus)) refuse(`corpus absent — ${corpus} does not exist`)
if (!fs.statSync(corpus).isDirectory()) refuse(`corpus is not a directory — ${corpus}`)

const db = new Database(dbPath, { readonly: true, fileMustExist: true })
try {
  db.prepare("select 1 from sqlite_master where type='table' and name='brain_relationship'").get()
} catch (e: any) {
  refuse(`${dbPath} is not a readable bb store (${String(e?.message ?? e).slice(0, 160)})`)
}

const one = (sql: string, ...a: unknown[]) => db.prepare(sql).get(...a) as any
const juliaFileCount = Number(one("select count(*) c from brain_file where language='julia'")?.c ?? 0)
if (juliaFileCount === 0) refuse(`store holds ZERO julia files — it was indexed for some other corpus`)

// ── the corpus, read by OUR OWN scanner (identical to oracle-julia.ts) ─────────────────────────────
function walk(d: string, out: string[]) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (e.name === ".git" || e.name === "node_modules") continue
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith(".jl")) out.push(p)
  }
}
const files: string[] = []
walk(corpus, files)
files.sort()
const rel = (f: string) => path.relative(corpus, f).split(path.sep).join("/")
const corpusFiles = files.map(rel)
const corpusFileSet = new Set(corpusFiles)

/** Length-preserving blanking of comments and strings. CORRECTIONS 1/2 of the source oracle, reused
 *  unchanged: a non-length-preserving strip made every byte offset disagree with `raw` and produced both
 *  of that oracle's first two error classes. Do not "improve" this. */
function stripJulia(src: string): string {
  const out: string[] = []
  let i = 0
  const n = src.length
  let inLineComment = false
  let blockDepth = 0
  while (i < n) {
    const c = src[i]!
    const nxt = i + 1 < n ? src[i + 1]! : ""
    if (inLineComment) {
      if (c === "\n") { inLineComment = false; out.push(c) } else out.push(" ")
      i++
      continue
    }
    if (blockDepth > 0) {
      if (c === "#" && nxt === "=") { blockDepth++; out.push("  "); i += 2; continue }
      if (c === "=" && nxt === "#") { blockDepth--; out.push("  "); i += 2; continue }
      out.push(c === "\n" ? "\n" : " ")
      i++
      continue
    }
    if (c === "#") {
      if (nxt === "=") { blockDepth = 1; out.push("  "); i += 2; continue }
      inLineComment = true; out.push(" "); i++; continue
    }
    if (c === '"' && src.startsWith('"""', i)) {
      out.push("   "); i += 3
      while (i < n) {
        if (src.startsWith('"""', i)) { out.push("   "); i += 3; break }
        out.push(src[i] === "\n" ? "\n" : " "); i++
      }
      continue
    }
    if (c === '"') {
      out.push(" "); i++
      while (i < n) {
        if (src[i] === "\\") { out.push("  "); i += 2; continue }
        if (src[i] === '"') { out.push(" "); i++; break }
        if (src[i] === "\n") break
        out.push(" "); i++
      }
      continue
    }
    if (c === "'") {
      const close = src.indexOf("'", i + 1)
      if (close !== -1 && close - i <= 3 && !src.slice(i + 1, close).includes("\n")) {
        out.push(" ".repeat(close - i + 1)); i = close + 1; continue
      }
      out.push(" "); i++; continue
    }
    out.push(c); i++
  }
  return out.join("")
}

type SrcDecl = { file: string; name: string; kind: string; line: number; qualified?: boolean }
const srcDecls: SrcDecl[] = []
const filesShadowingInclude = new Set<string>()
type IncSite = { file: string; spec: string; line: number; dir: string }
const includeSites: IncSite[] = []
const byLineOf = new Map<string, string[]>() // rel -> raw lines, reused for per-line reporting

for (const r of corpusFiles) {
  let raw: string
  try { raw = fs.readFileSync(path.join(corpus, r), "utf8") } catch { continue }
  const clean = stripJulia(raw)
  const lines = clean.split("\n")
  const rawLines = raw.split("\n")
  byLineOf.set(r, rawLines)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const rawLine = rawLines[i] ?? ""
    if (line.trim() === "" && rawLine.trim() === "") continue
    let m: RegExpExecArray | null
    // CORRECTION 13: the NAME is read from the RAW line (a `var"..."` name is a string to the stripper);
    // the stripped line only proves the `function` keyword is real code.
    // CORRECTION 14: the capture requires `(` right after the name — docstring prose has none.
    const rawDecl = /^\s*(?:@\w+\s+)*function\s+([^\s(]+)\s*\(/.exec(rawLine)
    const keywordIsCode = /^\s*(?:@\w+\s+)*function\b/.test(line)
    m = rawDecl && keywordIsCode ? rawDecl : null
    if (m) {
      const rawTok = m[1]!
      const vqRaw = /^var"(.*)"$/.exec(rawTok)
      let leaf: string
      if (vqRaw) leaf = vqRaw[1]!
      else {
        const vq = /^var"(.*)"$/.exec(rawTok.split(".").pop() ?? rawTok)
        leaf = rawTok.split(".").pop() ?? rawTok
        if (vq) leaf = vq[1]!
      }
      leaf = leaf.replace(/\{.*$/, "")
      if (leaf !== "" && !/^[A-Za-z_#][\w#]*!?$/.test(leaf)) leaf = ""
      if (leaf !== "") {
        srcDecls.push({ file: r, name: leaf, kind: "function", line: i + 1, qualified: rawTok.includes(".") })
        if (leaf === "include" && !rawTok.includes(".")) filesShadowingInclude.add(r)
      }
    }
    m = /^\s*(?:mutable\s+)?struct\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: r, name: m[1]!, kind: "struct", line: i + 1 })
    m = /^\s*abstract\s+type\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: r, name: m[1]!, kind: "abstract", line: i + 1 })
    m = /^\s*primitive\s+type\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: r, name: m[1]!, kind: "abstract", line: i + 1 })
    m = /^\s*macro\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: r, name: m[1]!, kind: "macro", line: i + 1 })
    m = /^\s*(?:bare)?module\s+([A-Za-z_][\w]*)/.exec(line)
    if (m) srcDecls.push({ file: r, name: m[1]!, kind: "module", line: i + 1 })
    // CORRECTIONS 10a-c: four forms shadow the builtin `include` for the file that writes them.
    if (/^\s*(?:global\s+)?function\s+include\b/.test(line)) filesShadowingInclude.add(r)
    if (/^\s*(?:@\w+\s+)*include\s*(\([^)]*\))\s*(?:::[^=]*)?=/.test(line)) filesShadowingInclude.add(r)
    if (/^\s*(?:@\w+\s+)*include\s*\([^)]*\)\s*=/.test(line)) filesShadowingInclude.add(r)
    // CORRECTION 9: the PATH is a string, and CORRECTION 1 blanked it — the scan therefore runs on the
    // RAW line, and stripping is used only to prove `include(` is code and not inside a docstring.
    const mi = /^\s*include\("([^"\\$]+)"\)\s*$/.exec(rawLine)
    if (mi) {
      if (/^\s*include\(/.test(line)) includeSites.push({ file: r, spec: mi[1]!, line: i + 1, dir: path.posix.dirname(r) })
    }
  }
}

// ── the corpus's own declarations: which modules does it actually declare? ─────────────────────────
// CORRECTION 4: stdlib membership is decided by DECLARATION in this corpus, never by a hand list.
const srcModuleFiles = new Map<string, string[]>()
for (const d of srcDecls) {
  if (d.kind !== "module") continue
  const a = srcModuleFiles.get(d.name) ?? []
  a.push(d.file)
  srcModuleFiles.set(d.name, a)
}
const BRIEF_STDLIB = ["Base", "Core", "LinearAlgebra", "Statistics", "Printf", "Dates", "Random", "Test", "SparseArrays"]
const stdlibDeclaredInCorpus = BRIEF_STDLIB.filter((m) => srcModuleFiles.has(m))
const controlNames = BRIEF_STDLIB.filter((m) => !srcModuleFiles.has(m))

// ── the STORE ──────────────────────────────────────────────────────────────────────────────────────
const PROJECT = String(one("select project_id p from brain_relationship limit 1")?.p ?? "")
const REL_PREFIX = `${PROJECT}:rel:${PROJECT}:`
const FILE_PREFIX = `${PROJECT}:rel:file:`

const storeFiles = db.prepare("select id, relative_path from brain_file").all() as { id: string; relative_path: string }[]
const fileById = new Map(storeFiles.map((f) => [f.id, f.relative_path]))
const storedPaths = storeFiles.map((f) => f.relative_path).sort((a, b) => b.length - a.length)

/** TRAP 1. Recover the source file from the ROW ID, never from a join on source_symbol_id. Both id
 *  shapes are stripped and the path is matched as a longest prefix against the store's own brain_file
 *  paths — exact, and independent of whether the source symbol exists. */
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
  isExt: number
  partPath: string | null
  isJuliaInclude: number
  tFile: string | null
  tName: string | null
  tQual: string | null
}
const rows = db
  .prepare(
    `select r.id, r.relationship_type type, r.source_symbol_id src, r.target_symbol_id target,
            r.target_external targetExt, r.line_number line,
            json_extract(r.metadata,'$.bindingPolicy') policy,
            json_extract(r.metadata,'$.partPath') partPath,
            coalesce(json_extract(r.metadata,'$.isJuliaInclude'),0) isJuliaInclude,
            coalesce(json_extract(r.metadata,'$.isExternalTarget'),0) isExt,
            f.relative_path tFile, t.name tName, t.qualified_name tQual
       from brain_relationship r
       left join brain_symbol t on t.id = r.target_symbol_id
       left join brain_file f on f.id = t.file_id`,
  )
  .all() as Row[]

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

// ── symbol presence, PER FILE (ARM 2's only decidable claim) ────────────────────────────────────────
const symsByFile = new Map<string, Map<string, string>>() // rel -> name -> symbol_type
{
  const q = db
    .prepare(`select s.name n, s.symbol_type st, f.relative_path p from brain_symbol s join brain_file f on f.id = s.file_id`)
    .all() as { n: string; st: string; p: string }[]
  for (const r of q) {
    const m = symsByFile.get(r.p) ?? new Map<string, string>()
    m.set(r.n, r.st)
    symsByFile.set(r.p, m)
  }
}

// ── VERDICT MODE (D12 falsification): per-decision ok | wrong | unverifiable ─────────────────────
// The scoring counters are NOT touched here; this block only records a verdict keyed by arm + site
// (`arm1:`/`arm2:`/`arm3:` + a JSON object). `ok` requires the arm's identity AND the cited source
// line evidence, so a repointed target, a renamed symbol or a blanked line is observable. Keys are
// self-describing so the falsifier can plant exactly the object each verdict rests on:
//   arm1 {file, line, spec}         the include site; its plantable object is the part_of row(s) of
//                                   that file naming the spec (partPath / target leaf) — key is stable
//                                   across hit/miss so a planted miss is observable under the same key
//   arm2 {file, line, name}         the symbol inventory (file, name) the verdict rests on
//   arm3 {file, line, target, rowId} rowId = the import row the verdict rests on (stable bound/unbound)
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
const decide = (key: string, v: Verdict): void => { verdicts[key] = v }
const armKey = (arm: string, meta: Record<string, unknown>): string => arm + ":" + JSON.stringify(meta)
// Character-scan word match (no regex literal): `name` occurs in `line` bounded by non-identifier
// characters, so `C` does not match inside `Cat`. Same formula as the scala oracle.
const isIdentChar = (c: string | undefined): boolean =>
  c !== undefined &&
  ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "$")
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
/** Raw (unstripped) line of a corpus file, 1-based; null when the file/line is absent. */
function rawLineOf(file: string, lineNo: number | null | undefined): string | null {
  const ls = byLineOf.get(file)
  if (!ls) return null
  const n = Number(lineNo)
  if (!Number.isFinite(n) || n < 1 || n > ls.length) return null
  return ls[n - 1]!
}
const lineIsBlank = (line: string | null): boolean => line === null || line.trim() === ""
/** The import statement starting at a cited line, joining continuation lines while the current
 *  line ends with "," (bounded). The analyzer records a multi-line `using` at its first line, so
 *  the control name can sit on a continuation; joining is what makes the cited evidence check
 *  honest. A blank cited line yields an empty string (never ok). */
function stmtTextOf(file: string, lineNo: number | null | undefined): string | null {
  const ls = byLineOf.get(file)
  if (!ls) return null
  const n = Number(lineNo)
  if (!Number.isFinite(n) || n < 1 || n > ls.length) return null
  let i = n - 1
  let joined = ls[i]!
  let guard = 0
  while (guard++ < 60) {
    const t = ls[i]!.trimEnd()
    if (t.length === 0 || t[t.length - 1] !== ",") break
    if (i + 1 >= ls.length) break
    i++
    joined += "\n" + ls[i]!
  }
  return joined
}

// ── bucket vocabulary ─────────────────────────────────────────────────────────────────────────────
const b = { BOUND: 0, WRONG: 0, WITHDRAWN: 0, NEVER_BOUND: 0, UNBOUND_ROW: 0 }
const bump = (k: keyof typeof b) => { b[k]++ }
const isWithdrawn = (r: Row) => r.policy === "refused-r1-bare-leaf-unscoped"
const isContradiction = (r: Row) => r.target !== null && r.isExt === 1

type Offense = { arm: number; file: string; line: number; shape: string; why: string }
const offenses: Offense[] = []

let a1 = 0, a1Miss = 0, a1With = 0, a1Un = 0
let a2 = 0, a2Miss = 0, a2With = 0, a2Un = 0
let a3 = 0, a3Wrong = 0, a3Un = 0, a3Discriminating = 0

// ── STRUCTURAL PROBE: can ARM 1's pass even be EXPRESSED in this store? ────────────────────────────
// A single 0/N arm is not a wrong-rate, it is an ABSENT CHANNEL. `part_of` targets a PART PATH, so it can
// only be bound when the store carries a symbol named after the part. Ask before scoring.
const probePartRows = Number(
  one("select count(*) c from brain_relationship where relationship_type='part_of'")?.c ?? 0,
)
const probePartBound = Number(
  one("select count(*) c from brain_relationship where relationship_type='part_of' and target_symbol_id is not null")?.c ?? 0,
)
const ARM1_UNBINDABLE = probePartRows > 0 && probePartBound === 0

// ══ ARM 1 — plant-target: include("z.jl") naming a corpus file must have a part_of row naming it ═══
for (const site of includeSites) {
  const want = path.posix.normalize(path.posix.join(site.dir === "." ? "" : site.dir, site.spec))
  if (want.startsWith("..") || !corpusFileSet.has(want)) {
    a1Un++
    continue // CORRECTION 5: the include root may differ from the file's directory — not decidable.
  }
  if (filesShadowingInclude.has(site.file)) {
    a1Un++
    continue // CORRECTION 2/10: the file declares its own `include`; the analyzer reclassifies correctly.
  }
  const fileRows = rowsByFile.get(site.file) ?? []
  const partRows = fileRows.filter((r) => r.type === "part_of" && r.isJuliaInclude === 1)
  const base = path.posix.basename(site.spec)
  a1++
  // AS-BOUND: a part_of row whose recorded part path IS the include target. `metadata.partPath` is the
  // path AS WRITTEN (the fact the analyzer publishes); `target_external` carries the leaf.
  const hit = partRows.find(
    (r) =>
      !isContradiction(r) &&
      !isWithdrawn(r) &&
      (r.partPath === site.spec || r.partPath === want || r.targetExt === base || r.targetExt === site.spec),
  )
  if (hit) {
    // Diagnostic only, never folded in: does the row's TARGET resolve to a project symbol?
    if (hit.target !== null) bump("BOUND")
    else bump("UNBOUND_ROW")
    // Verdict mode: identity = the part_of row names the include (hit predicate above); evidence =
    // the cited include line is non-blank and quotes the spec. A repointed/alterred part path lands
    // in the miss branch; a blanked line reads unverifiable.
    const rawInc = rawLineOf(site.file, site.line)
    const a1Key = armKey("arm1", { file: site.file, line: site.line, spec: site.spec })
    if (lineIsBlank(rawInc)) decide(a1Key, "unverifiable")
    else if (!wordOccurs(rawInc!, site.spec)) decide(a1Key, "wrong")
    else decide(a1Key, "ok")
    continue
  }
  if (partRows.some((r) => isWithdrawn(r))) { a1With++; bump("WITHDRAWN"); continue }
  a1Miss++
  bump(partRows.length === 0 ? "NEVER_BOUND" : "UNBOUND_ROW")
  decide(
    armKey("arm1", { file: site.file, line: site.line, spec: site.spec }),
    lineIsBlank(rawLineOf(site.file, site.line)) ? "unverifiable" : "wrong",
  )
  offenses.push({
    arm: 1,
    file: site.file,
    line: site.line,
    shape: `include("${site.spec}")`,
    why:
      partRows.length === 0
        ? "no part_of row at all for this file"
        : `part_of rows present but none names ${site.spec} (paths=${[...new Set(partRows.map((r) => String(r.partPath)))]
            .slice(0, 3)
            .join(",")})`,
  })
}

// ══ ARM 2 — plant-plant: a declaration must exist as a symbol OF THAT FILE ═════════════════════════
for (const d of srcDecls) {
  const syms = symsByFile.get(d.file)
  if (!syms) { a2Un++; continue }
  // CORRECTION 11: a qualified declaration extends a function owned by ANOTHER module's file. The
  // analyzer answers ownership its own way, so "does this file hold that name" is the wrong question.
  if (d.qualified) { a2Un++; continue }
  // CORRECTION 12: the module-kind contract is not established (baremodule, folded module bodies) — and
  // the macro kind vocabulary is not shared. COUNTED and DISCLOSED, never scored in either direction.
  if (d.kind === "module") { a2Un++; continue }
  if (d.kind === "macro") { a2Un++; continue }
  a2++
  if (!syms.has(d.name)) {
    a2Miss++
    decide(
      armKey("arm2", { file: d.file, line: d.line, name: d.name }),
      lineIsBlank(rawLineOf(d.file, d.line)) ? "unverifiable" : "wrong",
    )
    offenses.push({
      arm: 2,
      file: d.file,
      line: d.line,
      shape: `${d.kind} ${d.name}`,
      why: "no brain_symbol of that name in that file",
    })
    continue
  }
  // Verdict mode: identity = the file holds a brain_symbol of that name (syms.has above); evidence =
  // the cited declaration line is non-blank and names the declaration. Renaming the store symbols or
  // blanking the line makes the verdict observably non-ok.
  const rawDeclLine = rawLineOf(d.file, d.line)
  if (lineIsBlank(rawDeclLine)) decide(armKey("arm2", { file: d.file, line: d.line, name: d.name }), "unverifiable")
  else if (!wordOccurs(rawDeclLine!, d.name))
    decide(armKey("arm2", { file: d.file, line: d.line, name: d.name }), "wrong")
  else decide(armKey("arm2", { file: d.file, line: d.line, name: d.name }), "ok")
}

// ══ ARM 3 — control-open: an import of a module the corpus does NOT declare must NOT be bound ═══════
// CORRECTION 3, RE-APPLIED TO THE STORE. `isExternal`/`isExternalTarget` is set FALSE for every dotted
// target BY CONSTRUCTION (`dotted || declaredNames.has(root)`), so reading bound-ness off that column
// would report a binding the setup guarantees. The store question is independent and direct:
// did `target_symbol_id` get a non-null value?
for (const r of corpusFiles) {
  const fileRows = rowsByFile.get(r) ?? []
  const imports = fileRows.filter((x) => x.type === "imports")
  const seen = new Set<string>()
  for (const imp of imports) {
    const target = String(imp.targetExt ?? imp.tName ?? "")
    const root = target.split(".")[0]!
    if (!controlNames.includes(root)) continue
    if (seen.has(root)) continue
    seen.add(root)
    if (target.startsWith(".")) { a3Un++; continue } // a relative import is a project import, not a control
    a3++
    // The discriminating population: rows that EXISTED and could have bound. A control whose trigger
    // cannot fire is not a control (§1.73), so both numbers are printed.
    a3Discriminating++
    if (imp.target !== null && !isContradiction(imp)) {
      a3Wrong++
      bump("WRONG")
      decide(
        armKey("arm3", { file: r, line: imp.line ?? 0, target, rowId: imp.id }),
        lineIsBlank(rawLineOf(r, imp.line ?? 0)) ? "unverifiable" : "wrong",
      )
      offenses.push({
        arm: 3,
        file: r,
        line: imp.line ?? 0,
        shape: `import ${target}`,
        why: `control module ${root} BOUND to ${imp.tFile}:${imp.tName}`,
      })
    } else {
      bump("BOUND")
      // Verdict mode: identity = the control row is UNBOUND (or the contradiction case, which the
      // scoring arm does not count wrong — its identity is bound, so it reads wrong, never ok);
      // evidence = the cited import statement is non-blank and names the control root (joining a
      // multi-line `using` continuation). Binding the row becomes WRONG, blanking its cited line
      // becomes UNVERIFIABLE, a statement that does not name the control becomes WRONG.
      const a3Key = armKey("arm3", { file: r, line: imp.line ?? 0, target, rowId: imp.id })
      const rawImp = rawLineOf(r, imp.line ?? 0)
      if (lineIsBlank(rawImp)) decide(a3Key, "unverifiable")
      else if (imp.target !== null) decide(a3Key, "wrong")
      else if (!wordOccurs(stmtTextOf(r, imp.line ?? 0) ?? "", root)) decide(a3Key, "wrong")
      else decide(a3Key, "ok")
    }
  }
}

// ══ ARM 4 — bound AND declared external: a self-contradiction, reported never scored ═══════════════
const contradictions = rows.filter(isContradiction)
const contradictionCalls = contradictions.filter((r) => r.type === "calls")
let contradictionsInCorpus = 0
for (const c of contradictions) {
  const sf = sourceFileOfRow(c.id)
  if (sf && corpusFileSet.has(sf)) contradictionsInCorpus++
}

const decided = a1 + a2 + a3
// A row bound to the WRONG symbol is wrong in the strongest sense — worse than unbound, because a reader
// is handed a confident answer about the wrong target. It is in the numerator.
const wrong = a1Miss + a2Miss + a3Wrong
const withdrawn = a1With + a2With
const rate = decided === 0 ? NaN : (wrong / decided) * 100
const withdrawnRows = rows.filter(isWithdrawn).length
const shown = (n: number) => offenses.filter((o) => o.arm === n).slice(0, Number(process.env.ARM_SHOW ?? 10))

console.log(`julia STORE-BINDING oracle — criterion 4`)
console.log(`  store: ${dbPath}`)
console.log(`  corpus: ${corpus} (${corpusFiles.length} .jl on disk)`)
console.log(
  `  store window: ${storeFiles.length} brain_file (${juliaFileCount} julia) · ${rows.length} relationships read`,
)
console.log(
  `  source file recovered from ROW ID (trap 1, no INNER JOIN): ${srcRecoveredFromId} · via symbol join fallback: ${srcRecoveredFromJoin} · unrecoverable: ${srcUnrecoverable}`,
)
console.log(`  store paths present in BOTH corpus and brain_file: ${corpusFiles.filter((p) => symsByFile.has(p)).length}/${corpusFiles.length}`)
console.log("")
console.log(`  ARM 1 plant-target : ${a1} decided · ${a1Miss} corpus include with no part_of row naming it`)
console.log(
  ARM1_UNBINDABLE
    ? `      NOTE: ${probePartRows} part_of rows store-wide and ZERO bound — a PART PATH is not a symbol name, so the target column cannot represent this edge. ARM 1 therefore scores ROW PRESENCE (${b.BOUND + b.UNBOUND_ROW} found, ${b.UNBOUND_ROW} of them unbound), which is the fact the analyzer publishes; binding is reported, not required.`
    : `      (of those found, ${probePartBound} of ${probePartRows} part_of rows store-wide carry a target symbol)`,
)
console.log(`  ARM 2 plant-plant  : ${a2} decided · ${a2Miss} source declaration with no symbol in its own file`)
console.log(`  ARM 3 control-open : ${a3} decided · ${a3Wrong} control import BOUND to a project symbol`)
console.log(`      (ARM 3 discriminating population: ${a3Discriminating} import row(s) that existed and could have bound)`)
console.log(`  ARM 4 self-contradiction (BOUND and isExternalTarget): ${contradictions.length} store-wide, ${contradictionCalls.length} calls, ${contradictionsInCorpus} in corpus paths`)
console.log(`  undecidable (excluded, not folded in): ARM1 ${a1Un} · ARM2 ${a2Un} · ARM3 ${a3Un}`)
console.log("")
console.log(`  WITHDRAWN bucket (refused-r1-bare-leaf-unscoped — bound then WITHDRAWN):`)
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
console.log(`  stdlib names DECLARED BY THIS CORPUS (so NOT controls): ${stdlibDeclaredInCorpus.join(", ") || "(none)"}`)
console.log(`  stdlib names absent from this corpus (control arm):        ${controlNames.join(", ") || "(none)"}`)
console.log("")
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"} · WITHDRAWN ${withdrawn}`)
console.log(
  decided >= 500
    ? `  VERDICT: ${decided} decided STORE-BOUND rows CLEARS the >=500 floor and this IS a store-binding wrong-rate — criterion 4 is QUOTABLE, with the withdrawn bucket (${withdrawn}) excluded and named.`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the floor is >=500.`,
)
if (verdictsPath) fs.writeFileSync(verdictsPath, JSON.stringify(verdicts), "utf8")
process.exit(0)
