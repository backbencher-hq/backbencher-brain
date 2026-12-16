// THE SOLC-FREE ORACLE (criterion 4 for solidity).
//
// `solc` is not installed on this machine (`which solc` returns nothing), so the plan's toolchain oracle
// cannot run. But solidity is DECIDABLE FROM SOURCE: `contract C is B`, `interface I`, `library L`,
// `import "./X.sol"`, `import {A} from "@pkg/X.sol"` are all resolved at compile time by a deterministic
// path/name rule, not by anything semantic. A reader that shares none of the analyzer's code can therefore
// adjudicate whether each published edge named the right thing. That is what this is.
//
// IT IS NOT the analyzer. It walks lines with a hand-written scanner that understands exactly the constructs
// this corpus uses, plus the corpus's OWN `remappings.txt`, and answers three questions:
//
//   ARM 1  plant-target : for every `import "SPEC"` whose SPEC resolves (relative or via remappings) to a
//                         file that IS in the corpus, the analyzer's row must bind to THAT FILE's module
//                         symbol. A miss is a wrong DECISION; a bind to a DIFFERENT file is worse.
//   ARM 2  plant-plant  : for every `contract/interface X is B` where B is declared UNIQUELY in the corpus
//                         (and not in the row's own file), the analyzer must publish an `extends` edge whose
//                         target is that declaration. A miss is a wrong OMISSION.
//   ARM 3  control-open : (a) an import whose SPEC names a file the corpus LACKS — and no remapping reaches
//                         — must NOT be bound to a project symbol; (b) an inheritance base that no corpus
//                         file declares must NOT be bound either. A bind is a WRONG BINDING, the error class
//                         a coverage metric cannot see.
//
// The wrong-rate is over DECIDED rows only: rows the oracle can adjudicate with certainty. Undecidable
// cases are counted and EXCLUDED, never folded in as a pass or a fail (R2: UNKNOWN is not 0).
//
//   npx tsx validation/second-lanes/solidity/oracle-solidity.ts <brain.db> <corpus root> [--show N] [--verdicts <out.json>]
//
// --verdicts writes ONE verdict per DECIDED row ({rowId: "ok"|"wrong"|"unverifiable"}) and does not
// change the printed aggregates, the arm counters or the exit code. The falsifier
// (falsify-solidity-oracle.ts) reads it.
//
// VERDICT MODE ALSO VERIFIES IDENTITY AND THE CITED LINE. A row reads `ok` only when:
//   EVIDENCE  the row's cited source line (corpus file + line_number) names the target evidence — the
//             import specifier for an import row, the base name for an inheritance row. A missing or
//             blank cited line is UNVERIFIABLE, never OK. (A multi-line `import { ... } from "spec"`
//             is joined to its statement terminator — 3 of 1,419 rows — and the specifier must appear
//             in that statement; the cited line itself is still what must be non-blank.)
//   IDENTITY  a BOUND row's target symbol must be the declaration the corpus names: the target file's
//             module symbol for imports, the uniquely-declaring file's declaration for inheritance.
// That is what makes a repointed target (plant-target) or a blanked line (plant-text) observable; a
// `target_symbol_id IS NOT NULL` check alone is blind to both. The baseline aggregates are unchanged
// (1419 decided / 0 wrong / 0.000%, ARM 1 871, ARM 2 450, ARM 3 98).
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const argv = process.argv.slice(2)
const showIdx = argv.indexOf("--show")
const SHOW = showIdx >= 0 ? Number(argv[showIdx + 1] ?? 25) : 25
const verdictIdx = argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? argv[verdictIdx + 1] : undefined
const positional = argv.filter(
  (a, i) =>
    !a.startsWith("--") &&
    (showIdx < 0 || i !== showIdx + 1) &&
    (verdictIdx < 0 || i !== verdictIdx + 1),
)
const dbPath = positional[0]!
const corpus = positional[1] ?? "<corpus-root>/bb_tests/repositories/solidity"
const db = new Database(dbPath, { readonly: true })

const norm = (p: string) => path.posix.normalize(p)

// ── corpus scan: what does the CORPUS say, independently of the store? ─────────────────────────────
type Decl = { file: string; kind: string; name: string; bases: string[] }

const solFiles: string[] = []
function walk(d: string) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === ".git") continue
      walk(p)
    } else if (e.name.endsWith(".sol")) solFiles.push(p)
  }
}
walk(corpus)

const corpusPaths = new Set<string>()
for (const f of solFiles) corpusPaths.add(path.relative(corpus, f).split(path.sep).join("/"))

// THE CORPUS'S OWN REMAPPINGS. Without them `@openzeppelin/contracts/token/ERC20/ERC20.sol` looks like a
// file the corpus does not hold, and ARM 3 would score ~90 correctly-bound rows as wrong bindings. This is
// the same class of error as the protobuf oracle's `src/` include-root mistake: the instrument, not the
// analyzer.
type Remap = { prefix: string; target: string }
const remappings: Remap[] = (() => {
  const out: Remap[] = []
  const file = path.join(corpus, "remappings.txt")
  if (!fs.existsSync(file)) return out
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const t = line.replace(/#.*$/, "").trim()
    const m = /^([^=]+)=(.*)$/.exec(t)
    if (!m) continue
    out.push({ prefix: m[1]!.trim(), target: norm(m[2]!.trim().replace(/\/$/, "")) })
  }
  // longest prefix first, so `@openzeppelin/contracts/` wins over a hypothetical `@openzeppelin/`
  return out.sort((a, b) => b.prefix.length - a.prefix.length)
})()

// A small scanner. Strip comments, then strings, so a `contract` inside a comment or a doc line is never a
// declaration. Import specifiers are captured BEFORE the strings are stripped (they are strings).
function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ")
}
function stripStrings(s: string): string {
  return s.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''")
}

const decls: Decl[] = []
const importsByFile = new Map<string, string[]>()
for (const f of solFiles) {
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { continue }
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  const nc = stripComments(text)
  const imps: string[] = []
  const re = /\bimport\s+(?:[^;]*?\bfrom\s*)?["']([^"']+)["']/g
  let m: RegExpExecArray | null
  while ((m = re.exec(nc))) imps.push(m[1]!)
  importsByFile.set(rel, imps)

  const ns = stripStrings(nc)
  const dre = /\b(?:abstract\s+)?(contract|interface|library)\s+([A-Za-z_][A-Za-z0-9_]*)/g
  while ((m = dre.exec(ns))) {
    const kind = m[1]!
    const name = m[2]!
    // the inheritance list, if any, runs from `is` to the opening brace
    const after = ns.slice(m.index + m[0].length)
    const bases: string[] = []
    const ism = /^\s*(?:\b\w+\s+)?\bis\b([^{;]*)/.exec(after)
    if (ism) {
      for (const raw of ism[1]!.split(",")) {
        const b = raw.trim().replace(/\([^)]*\)/g, "").trim() // drop constructor args
        if (!b) continue
        const leaf = b.split(".").pop()!.trim()
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(leaf)) bases.push(leaf)
      }
    }
    decls.push({ file: rel, kind, name, bases })
  }
}

// how many corpus declarations carry each name — a name declared in many files cannot key an arm
const declSites = new Map<string, Decl[]>()
for (const d of decls) {
  const a = declSites.get(d.name) ?? []
  a.push(d)
  declSites.set(d.name, a)
}
const corpusDeclNames = new Set(declSites.keys())

/** Resolve an import specifier to a corpus-relative path, or null when nothing in the corpus holds it. */
function resolveSpec(spec: string, fromFile: string): string | null {
  const cands: string[] = []
  if (spec.startsWith("./") || spec.startsWith("../")) cands.push(norm(path.posix.join(path.posix.dirname(fromFile), spec)))
  for (const r of remappings) {
    if (spec.startsWith(r.prefix)) cands.push(norm(r.target + "/" + spec.slice(r.prefix.length)))
  }
  cands.push(norm(spec))
  for (const c of cands) if (corpusPaths.has(c)) return c
  return null
}
/** The path a specifier WOULD name, for reporting (not necessarily present). */
function intendPath(spec: string, fromFile: string): string {
  if (spec.startsWith("./") || spec.startsWith("../")) return norm(path.posix.join(path.posix.dirname(fromFile), spec))
  for (const r of remappings) if (spec.startsWith(r.prefix)) return norm(r.target + "/" + spec.slice(r.prefix.length))
  return norm(spec)
}

// ── store side ─────────────────────────────────────────────────────────────────────────────────────
// The row's SOURCE FILE is joined, not filtered, so that (a) file-level rows (source_symbol_id IS NULL) and
// (b) rows whose source file is not solidity are COUNTED and excluded by name instead of vanishing into an
// INNER JOIN. An INNER JOIN here would silently drop the 1,286 file-level import rows.
const rows = db
  .prepare(
    `SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id tsid,
            r.line_number ln,
            json_extract(r.metadata,'$.bindingPolicy') bp,
            s.name sname, f.relative_path srcfile, f.language srclang,
            tf.relative_path tgtfile, ts.name tgtname, ts.symbol_type tgtsymtype
       FROM brain_relationship r
       LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
       LEFT JOIN brain_file f ON f.id = s.file_id
       LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       LEFT JOIN brain_file tf ON tf.id = ts.file_id
      WHERE r.relationship_type IN ('imports','extends')
        AND JSON_VALID(r.metadata)`,
  )
  .all() as any[]

// module symbol per CORPUS file. ARM 1's premise is that a file import binds to the file's module symbol, so
// a corpus file that publishes NO module symbol cannot be adjudicated — a store limitation, not an error.
const moduleByFile = new Map<string, string>()
for (const s of db
  .prepare(
    `SELECT s.id, s.name, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.symbol_type = 'module' AND f.language = 'solidity'`,
  )
  .all() as any[]) {
  if (!moduleByFile.has(s.p)) moduleByFile.set(s.p, s.id)
}
const boundFileSet = new Set<string>(moduleByFile.keys())
// all solidity file paths the store knows, to tell "bound to the wrong corpus file" from "bound elsewhere"
const storeSolFiles = new Set<string>()
for (const f of db.prepare(`SELECT relative_path p FROM brain_file WHERE language='solidity'`).all() as any[]) {
  storeSolFiles.add(f.p)
}

// ── VERDICT-MODE HELPERS (per-row ok | wrong | unverifiable) ────────────────────────────────────────
// The falsifier plants two things: a repointed target symbol (store copy) and a blanked cited source
// line (corpus copy). For either to be observable the verdict must read the corpus line and the bound
// symbol's identity, not merely `target_symbol_id IS NOT NULL`. The counters below are NOT touched.
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
const decide = (rid: string, v: Verdict): void => { verdicts[rid] = v }
const escapeRegExp = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const wordOccurs = (line: string, name: string): boolean =>
  name.length > 0 && new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`).test(line)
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
  if (!rel || ln === null || ln === undefined || !Number.isFinite(Number(ln))) return null
  const ls = sourceLines(rel)
  if (!ls || Number(ln) < 1 || Number(ln) > ls.length) return null
  return ls[Number(ln) - 1]!
}
/** The import STATEMENT starting at the cited line: for the 3 multi-line `import { ... } from "x"`
 *  rows the specifier sits on a later line of the statement, so join to the `;`. Returns null when
 *  the cited line is missing/blank. */
function importStatement(rel: string, ln: number | null): string | null {
  const ls = sourceLines(rel)
  const first = citedLine(rel, ln)
  if (!ls || first === null || first.trim() === "") return null
  let st = first
  let k = Number(ln) - 1
  if (!/;\s*(\/\/.*)?$/.test(first)) {
    while (k + 1 < ls.length && k - (Number(ln) - 1) < 40) {
      k++
      st += "\n" + ls[k]
      if (/;/.test(ls[k])) break
    }
  }
  return st
}
const lineBlank = (rel: string, ln: number | null): boolean => {
  const raw = citedLine(rel, ln)
  return raw === null || raw.trim() === ""
}

let arm1 = 0, arm1Miss = 0, arm1WrongFile = 0, arm1Un = 0
let arm1Rel = 0, arm1Remap = 0, arm1RemapMiss = 0, arm1RelMiss = 0
let arm2 = 0, arm2Miss = 0, arm2WrongTgt = 0, arm2Un = 0
let arm3 = 0, arm3Wrong = 0, arm3Un = 0
let arm3Import = 0, arm3Extends = 0
const bad: string[] = []
const push = (s: string) => { if (bad.length < SHOW) bad.push(s) }
const why = new Map<string, number>()
const count = (k: string) => why.set(k, (why.get(k) ?? 0) + 1)

for (const r of rows) {
  const src = typeof r.srcfile === "string" ? r.srcfile : ""
  const spec = String(r.te ?? "")
  const bound = typeof r.tsid === "string" && r.tsid.length > 0

  // --- THE ROW MUST BELONG TO THE SOLIDITY LANE ------------------------------------------------
  // The store also carries JS/yaml/markdown rows (`imports -> path`, `imports -> actions/checkout@v7`),
  // 1,286 of them file-level. They are not this lane's edges and the solidity analyzer never emitted them;
  // scoring them would drown the arm in other lanes' imports. Counted, never folded in.
  if (src === "") { count(r.t === "imports" ? "import:no-source-file" : "extends:no-source-file"); arm1Un++; continue }
  if (r.srclang !== "solidity") { count(`${r.t}:non-solidity-source (${r.srclang})`); if (r.t === "imports") arm1Un++; else arm2Un++; continue }

  if (r.t === "imports") {
    const looksLikeFile = spec.includes("/") || /\.sol$/i.test(spec)
    if (!looksLikeFile) { count(`import:spec-not-a-file (${spec})`); arm1Un++; continue }
    const target = resolveSpec(spec, src)
    if (target) {
      // ARM 1 — the corpus HAS this file; the row must bind to THAT file's module symbol.
      if (!moduleByFile.has(target)) { count(`import:corpus-file-has-no-module-symbol (${target})`); arm1Un++; continue }
      const withdrawn = typeof r.bp === "string" && r.bp.startsWith("refused-")
      if (withdrawn) { count(`import:withdrawn-claim (${spec})`); arm1Un++; continue }
      const viaRemap = remappings.some((rm) => spec.startsWith(rm.prefix))
      arm1++
      if (viaRemap) arm1Remap++; else arm1Rel++
      if (!bound) {
        arm1Miss++
        if (viaRemap) arm1RemapMiss++; else arm1RelMiss++
        const ext = r.bp === "declared-external" ? " [analyzer stamped declared-external: solidity-import-path-outside-corpus — but the corpus HAS this file]" : ""
        push(`[ARM1 miss] ${src} imports "${spec}"${viaRemap ? " (via remappings.txt)" : ""} -> ${target} · row UNBOUND${ext}`)
        decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
      }
      else if (r.tgtfile !== target) {
        arm1WrongFile++
        push(`[ARM1 wrong-target] ${src} imports "${spec}" -> expected ${target} · bound to ${r.tgtfile} (${r.tgtname})`)
        decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
      }
      else {
        // Verdict mode: the cited statement must name the specifier, and the bound symbol must BE the
        // target file's module declaration (id/file/name).
        const st = importStatement(src, r.ln)
        if (st === null) decide(r.id, "unverifiable")
        else {
          const m = /\bimport\s+(?:[^;]*?\bfrom\s*)?["']([^"']+)["']/.exec(st)
          const modId = moduleByFile.get(target)!
          const modName = path.posix.basename(target)
          if (!m || m[1] !== spec) decide(r.id, "wrong")
          else if (r.tsid !== modId || r.tgtfile !== target || r.tgtname !== modName) decide(r.id, "wrong")
          else decide(r.id, "ok")
        }
      }
      continue
    }
    // ARM 3(a) — the corpus does NOT hold this file (no remapping reaches it, e.g. `forge-std/Test.sol`
    // where `lib/` is an empty submodule). Binding it to a project symbol is a wrong binding.
    arm3++
    arm3Import++
    if (bound) {
      arm3Wrong++
      push(`[ARM3 wrong-binding] ${src} imports "${spec}" -> intended ${intendPath(spec, src)} · WRONGLY bound to ${r.tgtfile} (${r.tgtname})`)
      decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
    } else {
      // Verdict mode: an unbound control row is OK only when the cited import statement actually
      // names this external specifier.
      const st = importStatement(src, r.ln)
      if (st === null) decide(r.id, "unverifiable")
      else {
        const m = /\bimport\s+(?:[^;]*?\bfrom\s*)?["']([^"']+)["']/.exec(st)
        decide(r.id, m && m[1] === spec ? "ok" : "wrong")
      }
    }
    continue
  }

  // ARM 2 / ARM 3(b) — an inheritance edge.
  const base = spec.includes(".") ? spec.slice(spec.lastIndexOf(".") + 1) : spec
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(base)) { count(`extends:not-a-name (${spec})`); arm2Un++; continue }
  const sites = declSites.get(base) ?? []
  // A base declared in MANY corpus files cannot key a name-based arm: the analyzer's choice of one of them is
  // not decidable by a name-only reader. Counted and excluded — the graphql oracle's correction #6.
  if (sites.length > 1) { count(`extends:base-declared-in-${sites.length}-files (${base})`); arm2Un++; continue }
  if (sites.length === 0) {
    // ARM 3(b) — no corpus file declares it (a `forge-std` base, an ethers.js name). A bind is a wrong one.
    // A BUILTIN/base that is neither a corpus declaration nor a plausible project name is not this oracle's
    // to judge, but "not declared anywhere in the corpus" is exactly the control-open condition. Any
    // non-empty binding is the error class ARM 3 exists to find.
    arm3++
    arm3Extends++
    if (bound) {
      arm3Wrong++
      push(`[ARM3 wrong-binding] ${src}:${r.sname ?? "?"} is ${spec} — declared in NO corpus file · WRONGLY bound to ${r.tgtfile} (${r.tgtname})`)
      decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
    } else {
      // Verdict mode: the cited declaration line must name the base.
      decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : wordOccurs(citedLine(src, r.ln)!, base) ? "ok" : "wrong")
    }
    continue
  }
  const only = sites[0]!
  // the base is declared in the row's OWN file -> an in-file parent; still decidable, and it must bind there
  arm2++
  if (!bound) {
    arm2Miss++
    push(`[ARM2 miss] ${src}:${r.sname ?? "?"} is ${spec} — uniquely ${only.file} · row ${r.id} UNBOUND`)
    decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
  }
  else if (r.tgtfile !== only.file || r.tgtname !== only.name) {
    arm2WrongTgt++
    push(`[ARM2 wrong-target] ${src}:${r.sname ?? "?"} is ${spec} — expected ${only.file}:${only.name} · bound to ${r.tgtfile}:${r.tgtname}`)
    decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
  }
  else {
    // Verdict mode: cited line names the base AND the bound symbol is that unique declaration.
    const raw = citedLine(src, r.ln)
    if (raw === null || raw.trim() === "") decide(r.id, "unverifiable")
    else if (!wordOccurs(raw, base)) decide(r.id, "wrong")
    else if (r.tgtfile !== only.file || r.tgtname !== only.name) decide(r.id, "wrong")
    else decide(r.id, "ok")
  }
}

const decided = arm1 + arm2 + arm3
const wrong = arm1Miss + arm1WrongFile + arm2Miss + arm2WrongTgt + arm3Wrong
const rate = decided === 0 ? NaN : (wrong / decided) * 100

console.log(`solidity solc-free oracle over ${corpus}`)
console.log(`  corpus: ${solFiles.length} .sol files · ${decls.length} contract/interface/library declarations`)
console.log(`  remappings honoured: ${remappings.length === 0 ? "(none found)" : remappings.map((r) => `${r.prefix}=${r.target}`).join(" · ")}`)
console.log(`  store rows considered: ${rows.length} (imports+extends), of which solidity-sourced ${rows.filter((r) => r.srclang === "solidity").length}`)
console.log(`  ARM 1 plant-target : ${arm1} decided · ${arm1Miss} NOT bound + ${arm1WrongFile} bound to the WRONG file`)
console.log(`  ARM 2 plant-plant  : ${arm2} decided · ${arm2Miss} declared-but-unbound + ${arm2WrongTgt} bound to the WRONG declaration`)
console.log(`  ARM 1 decomposition : ${arm1Rel} relative-spec (./ ../) · ${arm1Remap} remapped-spec (via remappings.txt)`)
console.log(`      relative-spec misses ${arm1RelMiss} · remapped-spec misses ${arm1RemapMiss}`)
console.log(`  ARM 3 control-open : ${arm3} decided (${arm3Import} import + ${arm3Extends} inheritance base) · ${arm3Wrong} WRONGLY bound to a project symbol`)
console.log(`  undecidable (excluded, not folded in): ${arm1Un + arm2Un + arm3Un}`)
for (const [k, v] of [...why.entries()].sort((a, b) => b[1] - a[1])) console.log(`      ${k}: ${v}`)
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"}`)
if (bad.length) {
  console.log(`  offending rows (first ${bad.length}):`)
  for (const b of bad) console.log(`    ${b}`)
}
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
