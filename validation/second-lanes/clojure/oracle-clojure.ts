// THE CLOJURE SOURCE ORACLE (criterion 4 for clojure).
//
// Clojure's toolchain resolver is not available here, so binding is decided from the SOURCE by a reader
// that shares NONE of the analyzer's code. This reader scans `.clj`/`.cljc`/`.cljs` for `(ns ...)`
// namespaces, `(:require ...)` clauses and `defn`/`def`/`defrecord` declarations, and adjudicates three
// independent questions against the store.
//
// THREE ARMS (same shape as protobuf/oracle-protoc-free.ts and lua/oracle-lua.ts):
//   ARM 1 plant-target : an `imports` row naming a namespace the corpus declares UNIQUELY must bind to
//                        that namespace's module symbol IN THE DECLARING FILE. Miss = wrong DECISION.
//   ARM 2 plant-plant  : a qualified var reference `ns/var`, where the source file's own `(:require ...)`
//                        does require `ns` and `var` is declared exactly once there, must bind.
//                        Miss = wrong OMISSION.
//   ARM 3 control-open : an `imports` row naming a namespace the corpus declares NOWHERE must NOT bind
//                        to a project symbol. A bind is a WRONG BINDING — the class a coverage metric
//                        cannot see.
//
// ── LEDGER 1.53 IS LOAD-BEARING AND IT REMOVES AN ARM MOST PEOPLE WOULD BUILD ──────────────────────
//
// `uses` is clojure's INTEROP/member channel: 2,466 of 2,702 rows are field/static/dot forms whose
// receiver type is written NOWHERE in the file, so "0 resolved" is the CORRECT answer. NO arm here
// adjudicates `uses`; those rows are counted as undecidable-by-design and excluded. Scoring unresolved
// `uses` as a defect would re-report a non-defect as a wrong binding.
//
// ── THE CORPUS ROOT IN THE BRIEF IS THE WRONG CHECKOUT (measured, not assumed) ─────────────────────
//
// The store's 299 clojure files resolve 299/299 against
// <corpus-root>/mcp/backbencher-brain/.corpus3/clojure-clojurescript (all 382 store files match that
// tree exactly). The brief's <corpus-root>/bb_tests/repositories/clojure shares **5 of 382** file
// names — it is a different checkout, and every "absent" verdict measured against it is an artifact of
// the wrong root (LEDGER 1.51 #1, the `src/`-prefixed path that produced a false 88.889%). The oracle
// therefore REFUSES TO RUN when the corpus does not resolve the store's own files.
//
//   npx tsx validation/second-lanes/clojure/oracle-clojure.ts <brain.db> <corpus root> [--verdicts <out.json>]
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const dbPath = process.argv[2]!
const corpus = process.argv[3] ?? "<corpus-root>/mcp/backbencher-brain/.corpus3/clojure-clojurescript"
const verdictIdx = process.argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? process.argv[verdictIdx + 1] : undefined
const db = new Database(dbPath, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

/** The JS/cljs HOST surface. A require of `js`/`goog`/`react` is a host module, not a project namespace. */
const HOST_SURFACE = new Set(["js", "goog", "react", "react-dom"])

// ── corpus scan ────────────────────────────────────────────────────────────────────────────────────
const cljFiles: string[] = []
function walk(d: string) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) { if (e.name === ".git" || e.name === "node_modules") continue; walk(p) }
    else if (/\.clj[cs]?$/.test(e.name)) cljFiles.push(p)
  }
}
walk(corpus)

/** Replace `;` comments and `"..."` string bodies with spaces, PRESERVING newlines. A `(ns ...)` inside
 *  a docstring or a comment is not a declaration. */
function stripComments(text: string): string {
  let out = ""
  let i = 0
  const n = text.length
  while (i < n) {
    const ch = text[i]!
    if (ch === ";") { while (i < n && text[i] !== "\n") i++; continue }
    if (ch === "\\") { out += " "; i += 2; continue }
    if (ch === '"') {
      i++
      while (i < n) {
        if (text[i] === "\\") { out += "  "; i += 2; continue }
        if (text[i] === '"') { i++; break }
        out += text[i] === "\n" ? "\n" : " "
        i++
      }
      continue
    }
    out += ch
    i++
  }
  return out
}

// ── THE ns REGEX. THE FIRST VERSION WAS WRONG AND IT MANUFACTURED WRONG BINDINGS ──────────────────
//
// It allowed only MAP metadata — `(ns ^{:doc "..."} foo.bar)`. The corpus writes KEYWORD metadata —
// `(ns ^:skip-wiki cljs.vendor.clojure.tools.reader.impl.utils)` — which the regex did not match, so
// that namespace looked ABSENT from the corpus. Five `cljs.vendor...impl.utils` imports were then scored
// as ARM 3 WRONG BINDINGS when the store had bound them correctly to the file that declares them. The
// oracle was the defect, not the analyzer (LEDGER 1.52: six of seven corrections were the instrument).
// Any number of metadata forms is now allowed, of either spelling.
const NS_RE = /\(\s*ns\s+((?:\^\s*\{[^}]*\}\s*|\^\s*:[A-Za-z0-9:._\-]+\s*)+)?([A-Za-z][A-Za-z0-9._\-]*)/
const DEF_RE = /^\s*\((defn-|defn|def|defrecord|defmacro|defmulti|defprotocol|defonce|deftype|defmethod)\s+(?:\^\s*\{[^}]*\}\s*)*(?:\^\s*:[A-Za-z0-9:._\-]+\s*)*(?:\^[A-Za-z0-9:._\-]+\s+)*([A-Za-z][A-Za-z0-9_.\-?!*+<>=]*)/

const nsDecl = new Map<string, string[]>()   // ns -> declaring files
const nsVars = new Map<string, Set<string>>() // ns -> declared var names
const fileText = new Map<string, string>()
const extOf = (p: string): string => (p.match(/\.(clj[cs])$/) ?? ["", "?"])[1]!

for (const f of cljFiles) {
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  let raw: string
  try { raw = fs.readFileSync(f, "utf8") } catch { continue }
  const text = stripComments(raw)
  fileText.set(rel, text)
  const m = NS_RE.exec(text)
  if (!m) continue
  const ns = m[2]!
  const a = nsDecl.get(ns) ?? []
  a.push(rel)
  nsDecl.set(ns, a)
  const vars = nsVars.get(ns) ?? new Set<string>()
  for (const line of text.split("\n")) {
    const d = DEF_RE.exec(line)
    if (d) vars.add(d[2]!)
  }
  nsVars.set(ns, vars)
}

/** A require clause genuinely NAMES `ns`: it must appear as the head of a require vector, `[ns` or
 *  `(ns`, followed by a delimiter. This is the brief's ARM 2 condition ("referenced from a namespace
 *  that required it") and it is what separates a real cross-namespace reference from a bare name. */
const requireRe = (ns: string): RegExp => new RegExp(`[\\[(]\\s*${ns.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[\\s\\])])`)

/** PLATFORM COMPATIBILITY. clojure's same namespace name is a DIFFERENT artifact per platform: a `.clj`
 *  file's `clojure.string` is the JVM stdlib; the corpus only holds the `.cljs` implementation. Binding
 *  across that boundary is a judgement the oracle cannot make from source alone, so such a row is
 *  UNDECIDABLE (counted, excluded) rather than scored as a pass or a miss. `.cljc` is compiled for both
 *  platforms, so it is compatible with everything. */
const platformOk = (src: string, declFile: string): boolean => {
  const s = extOf(src)
  const d = extOf(declFile)
  if (s === "cljc" || d === "cljc") return true
  return s === d
}

// ── STORE-vs-CORPUS IDENTITY GATE ─────────────────────────────────────────────────────────────────
const storeFiles = q(`SELECT relative_path p FROM brain_file WHERE language='clojure'`).map((r: any) => String(r.p))
const resolved = storeFiles.filter((p: string) => fs.existsSync(path.join(corpus, p))).length
if (storeFiles.length > 0 && resolved / storeFiles.length < 0.95) {
  console.error(`REFUSING: corpus root does not resolve the store's files.`)
  console.error(`  store clojure files: ${storeFiles.length} · present under ${corpus}: ${resolved}`)
  console.error(`  A wrong root makes every "absent" verdict an artifact of the wrong root.`)
  db.close()
  process.exit(2)
}

// ── store side ────────────────────────────────────────────────────────────────────────────────────
// LEFT JOIN is deliberate: an INNER JOIN silently DROPS every file-level row (20 `imports` rows have a
// NULL source_symbol_id). A dropped row is not an adjudicated row, and it hides exactly the population a
// "file name a namespace it does not resolve" question is about.
const rows = q(
  `SELECT r.id rid, r.relationship_type t, r.target_external te, r.target_symbol_id tsid,
          json_extract(r.metadata,'$.externalReason') er,
          json_extract(r.metadata,'$.bindingPolicy') bp,
          f.relative_path src
     FROM brain_relationship r
     LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
     LEFT JOIN brain_file f  ON f.id = s.file_id
    WHERE r.relationship_type IN ('imports','calls','references','uses')
      AND JSON_VALID(r.metadata)`,
) as any[]
/** Cited source line per row id, read separately so the baseline SELECT and its row order are
 *  byte-identical to the pre-verdict oracle. */
const rowLine = new Map<string, number | null>()
for (const l of q(`SELECT r.id rid, r.line_number ln FROM brain_relationship r
                    WHERE r.relationship_type IN ('imports','calls','references','uses')`)) {
  rowLine.set(String(l.rid), l.ln === null || l.ln === undefined ? null : Number(l.ln))
}
const citedLineOf = (r: any): string | null => citedLine(String(r.src ?? ""), rowLine.get(String(r.rid)) ?? 0)

// ── PER-ROW VERDICT MODE (`--verdicts <file.json>`) ───────────────────────────────────────────────
//
// The printed aggregates and their arm counts are UNCHANGED by this mode. What it adds is one verdict
// per DECIDED store row (`ok` | `wrong` | `unverifiable`) in {rowId: verdict} form. For a DECIDED row
// to read `ok` in verdict mode the oracle also checks two things the baseline strata count does not:
//   EVIDENCE  the row's cited source line (corpus file + brain_relationship.line_number) names the
//             target evidence — the required namespace, the qualified var `ns/var`, the require alias
//             `alias/var` declared for that ns, a `:refer`red var, or the ns name for a control row.
//             A missing or blank line is UNVERIFIABLE, never OK.
//   IDENTITY  a BOUND row's target symbol must be the declaration the evidence names: the module
//             symbol's qualified_name and file for an import, the qualified var `ns/var` for a
//             qualified call. Repointing the bound symbol at a differently-named declaration must
//             therefore be observable as WRONG.
// This is what makes the D12 falsification triad observable: plant-target repoints a bound symbol and
// must be caught as WRONG/UNVERIFIABLE; plant-text blanks the cited line and must stop reading OK.
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
const decide = (rid: string, v: Verdict): void => { verdicts[rid] = v }
const escapeRegExp = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const cljTokenOccurs = (line: string, name: string): boolean =>
  name.length > 0 && new RegExp(`(?<![A-Za-z0-9_.?!*+<>=/\\-])${escapeRegExp(name)}(?![A-Za-z0-9_.?!*+<>=/\\-])`).test(line)
const rawLinesByFile = new Map<string, string[] | null>()
/** The RAW text of one line of one corpus file (comments/strings intact), or null when unreadable. */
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
/** The cited line when it is present and non-blank, else null (missing/blank -> UNVERIFIABLE). */
const citedLine = (src: string, line: number): string | null => {
  const raw = rawLineAt(src, line)
  return raw === null || raw.trim() === "" ? null : raw
}
type SymInfo = { name: string; qn: string; file: string; type: string }
const symCache = new Map<string, SymInfo | null>()
function symInfo(id: string): SymInfo | null {
  if (symCache.has(id)) return symCache.get(id)!
  const r = q(`SELECT s.name n, s.qualified_name qn, s.symbol_type st, f.relative_path p
                 FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.id=?`, id)[0]
  const info = r ? { name: String(r.n), qn: String(r.qn), file: String(r.p), type: String(r.st) } : null
  symCache.set(id, info)
  return info
}
/** Does the cited line name a qualified reference `ns/var` in a form the checker can see: the full
 *  `ns/var`, a `:as` alias `alias/var` declared in the file's require clause for `ns`, or a bare `var`
 *  when the require clause `:refer`s it? Strings/comments are stripped from the clause scan only. */
function qualifiedLineNames(line: string, src: string, target: string): boolean {
  const slash = target.indexOf("/")
  if (slash < 0) return false
  const ns = target.slice(0, slash)
  const v = target.slice(slash + 1)
  if (cljTokenOccurs(line, target)) return true
  const text = fileText.get(src) ?? ""
  const nsEsc = escapeRegExp(ns)
  for (const m of text.matchAll(new RegExp(`\\[\\s*${nsEsc}\\s+:as\\s+([A-Za-z][A-Za-z0-9_.\\-?!*+<>=]*)`, "g"))) {
    if (cljTokenOccurs(line, `${m[1]}/${v}`)) return true
  }
  for (const m of text.matchAll(new RegExp(`\\[\\s*${nsEsc}\\s+:refer(?:-macros)?\\s+\\[([^\\]]*)\\]`, "g"))) {
    if (m[1]!.split(/\s+/).includes(v) && cljTokenOccurs(line, v)) return true
  }
  return false
}

/** Module symbols by qualified_name -> declaring file paths. */
const modSym = new Map<string, string[]>()
for (const m of q(`SELECT s.qualified_name qn, f.relative_path p FROM brain_symbol s
                     JOIN brain_file f ON f.id=s.file_id
                    WHERE s.symbol_type='module' AND f.language='clojure'`)) {
  const a = modSym.get(m.qn) ?? []
  a.push(String(m.p))
  modSym.set(String(m.qn), a)
}
/** Declared var names -> the file paths that declare them (for ARM 2's existence check). */
const varDecl = new Map<string, string[]>()
for (const v of q(`SELECT s.name n, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
                    WHERE f.language='clojure' AND s.symbol_type IN ('function','variable','property')`)) {
  const a = varDecl.get(String(v.n)) ?? []
  a.push(String(v.p))
  varDecl.set(String(v.n), a)
}

type Bad = { arm: string; detail: string }
const bad: Bad[] = []
const un = new Map<string, number>()
const bump = (k: string, n = 1) => un.set(k, (un.get(k) ?? 0) + n)

let arm1 = 0, arm1Miss = 0
let arm2 = 0, arm2Miss = 0
let arm3 = 0, arm3Wrong = 0
let usesUn = 0, noSourceUn = 0, foreignLangUn = 0

const targetNs = (t: string): string => { const i = t.indexOf("/"); return i === -1 ? t : t.slice(0, i) }

for (const r of rows) {
  const src = typeof r.src === "string" ? r.src : ""
  const target = String(r.te ?? "")

  // GUARD: the row must belong to the clojure lane. The store also holds yaml (`uses:` GitHub Actions)
  // and javascript rows whose names are not clojure namespaces (LEDGER 1.52 #3: 5,313 Go rows were
  // scored as graphql edges).
  if (!/\.clj[cs]?$/.test(src)) { if (r.t === "imports") foreignLangUn++; continue }
  if (target === "") { noSourceUn++; continue }

  // GUARD: `uses` is the INTEROP channel — never scored (LEDGER 1.53).
  if (r.t === "uses") { usesUn++; continue }

  const bound = typeof r.tsid === "string" && r.tsid.length > 0
  const ns = targetNs(target)

  if (r.t === "imports") {
    if (HOST_SURFACE.has(ns)) { bump("ARM3 host-surface require (js/goog/react) — not a project ns"); continue }

    if (nsDecl.has(ns)) {
      // ── ARM 1 ────────────────────────────────────────────────────────────────────────────────────
      const decls = nsDecl.get(ns)!
      if (decls.length > 1) { bump("ARM1 ns declared in >1 file — which module symbol should it bind to? (LEDGER 1.52 #6)"); continue }
      const declFile = decls[0]!
      const syms = modSym.get(ns) ?? []
      if (syms.length === 0) { bump("ARM1 no module symbol published for the ns — nothing to bind to"); continue }
      if (syms.length > 1) { bump("ARM1 >1 module symbol for the ns — ambiguous target"); continue }
      if (!platformOk(src, declFile)) { bump("ARM1 cross-platform require (JVM .clj -> .cljs impl of the same ns name)"); continue }
      arm1++
      // Verdict mode (helpers at the top): the baseline branch decides OK vs WRONG and the counters
      // are untouched; the verdict additionally requires the cited line to name the required
      // namespace and a bound target to be the module symbol of that namespace IN ITS DECLARING FILE.
      const arm1Ok = bound && syms[0] === declFile
      const arm1Raw = citedLineOf(r)
      if (arm1Raw === null) decide(String(r.rid), "unverifiable")
      else if (!arm1Ok) decide(String(r.rid), "wrong")
      else if (!cljTokenOccurs(arm1Raw, target)) decide(String(r.rid), "wrong")
      else {
        const tgt = symInfo(String(r.tsid))
        if (!tgt) decide(String(r.rid), "unverifiable")
        else if (tgt.qn !== target || tgt.file !== declFile) decide(String(r.rid), "wrong")
        else decide(String(r.rid), "ok")
      }
      if (!bound) { arm1Miss++; bad.push({ arm: "1 plant-target", detail: `${src} -> ${target}  ·  module symbol exists in ${declFile} but the row is UNBOUND` }); continue }
      if (syms[0] !== declFile) { arm1Miss++; bad.push({ arm: "1 plant-target", detail: `${src} -> ${target}  ·  bound to ${syms[0]}, corpus declares the ns in ${declFile}` }) }
      continue
    }

    // ── ARM 3 control-open ────────────────────────────────────────────────────────────────────────
    // The corpus declares this namespace NOWHERE. Binding it to a project symbol is a WRONG BINDING.
    // Presence is decided by the SCAN ALONE — never by the store's own `externalReason`/
    // `isExternalTarget`, which are the analyzer's claims and would make the oracle a mirror of the
    // thing it is testing (LEDGER 1.51 #4).
    if (ns.length <= 1) { bump("ARM3 single-character ns — not judgeable"); continue }
    arm3++
    // Verdict mode: a control row is OK only when its cited line names the required namespace and it
    // claimed no project symbol; a bound row is the WRONG BINDING this arm exists to catch.
    const arm3Raw = citedLineOf(r)
    if (arm3Raw === null) decide(String(r.rid), "unverifiable")
    else if (bound) decide(String(r.rid), "wrong")
    else if (!cljTokenOccurs(arm3Raw, target)) decide(String(r.rid), "wrong")
    else decide(String(r.rid), "ok")
    if (bound) {
      arm3Wrong++
      const tgt = q(`SELECT ts.qualified_name qn, tf.relative_path tf FROM brain_symbol ts
                       JOIN brain_file tf ON tf.id=ts.file_id WHERE ts.id=?`, r.tsid)[0]
      bad.push({ arm: "3 control-open", detail: `${src} -> ${target}  ·  corpus declares NO namespace ${ns}, yet BOUND to ${tgt?.qn ?? "?"} @ ${tgt?.tf ?? "?"}` })
    }
    continue
  }

  // ── ARM 2 plant-plant: a QUALIFIED var reference `ns/var` ──────────────────────────────────────────
  if (!target.includes("/")) { bump("ARM2 bare name — a lexical/local reference, no namespace to attribute"); continue }
  if (HOST_SURFACE.has(ns)) { bump("ARM2 host-surface ns"); continue }
  if (!nsDecl.has(ns)) { bump("ARM2 ns absent from corpus — ARM 3's question, not ARM 2's"); continue }
  const decls = nsDecl.get(ns)!
  if (decls.length > 1) { bump("ARM2 ns declared in >1 file — undecidable"); continue }
  const declFile = decls[0]!
  if (!platformOk(src, declFile)) { bump("ARM2 cross-platform reference"); continue }
  const v = target.slice(target.indexOf("/") + 1)
  if (!(nsVars.get(ns)?.has(v) ?? false)) { bump("ARM2 var not declared in that ns by the reader (macro/reader-conditional generated)"); continue }
  // THE BRIEF'S CONDITION: the reference must come from a namespace that ACTUALLY REQUIRED it. Without
  // this gate the arm scores every same-named var in the corpus as a miss.
  const srcText = fileText.get(src) ?? ""
  if (!requireRe(ns).test(srcText)) { bump("ARM2 source file does not :require that ns — reference is not a cross-ns binding"); continue }
  // The var must be a symbol the store publishes, or the row has no reachable target and a miss would
  // blame the analyzer for a symbol-extraction gap the oracle cannot see.
  const varFiles = varDecl.get(v) ?? []
  if (varFiles.length === 0) { bump("ARM2 var symbol absent from the store entirely — nothing to bind to"); continue }
  arm2++
  // Verdict mode: the cited line must name the qualified reference in a form the checker can see
  // (full `ns/var`, a `:as` alias `alias/var`, or a `:refer`red bare var), and a bound target must be
  // the var symbol the reference names (`ns/var`).
  const arm2Raw = citedLineOf(r)
  if (arm2Raw === null) decide(String(r.rid), "unverifiable")
  else if (!bound) decide(String(r.rid), "wrong")
  else if (!qualifiedLineNames(arm2Raw, src, target)) decide(String(r.rid), "wrong")
  else {
    const tgt = symInfo(String(r.tsid))
    if (!tgt) decide(String(r.rid), "unverifiable")
    else if (tgt.qn !== target || tgt.name !== v) decide(String(r.rid), "wrong")
    else decide(String(r.rid), "ok")
  }
  if (!bound) { arm2Miss++; bad.push({ arm: "2 plant-plant", detail: `${src} -> ${target}  ·  required by the file and declared once in ${declFile}, but UNBOUND` }) }
}

const decided = arm1 + arm2 + arm3
const wrong = arm1Miss + arm2Miss + arm3Wrong
const rate = decided === 0 ? NaN : (wrong / decided) * 100
const fine = (v: number) => Number.isNaN(v) ? "n/a" : v.toFixed(3) + "%"

console.log(`clojure source oracle over ${corpus}`)
console.log(`  corpus  : ${cljFiles.length} clj/cljc/cljs files · ${nsDecl.size} namespaces · ${[...nsDecl.values()].filter((f) => f.length > 1).length} declared in >1 file`)
console.log(`  identity: ${resolved}/${storeFiles.length} of the store's clojure files resolve under this corpus root`)
console.log(`  rows    : ${rows.length} read (imports/calls/references/uses) · clojure-lane ${rows.length - foreignLangUn - noSourceUn}`)
console.log(``)
console.log(`  ARM 1 plant-target : ${arm1} decided · ${arm1Miss} NOT bound / bound to the wrong file   (${fine(arm1 ? (arm1Miss / arm1) * 100 : NaN)} wrong)`)
console.log(`  ARM 2 plant-plant  : ${arm2} decided · ${arm2Miss} required+declared var not bound        (${fine(arm2 ? (arm2Miss / arm2) * 100 : NaN)} wrong)`)
console.log(`  ARM 3 control-open : ${arm3} decided · ${arm3Wrong} WRONGLY bound to a project symbol   (${fine(arm3 ? (arm3Wrong / arm3) * 100 : NaN)} wrong)`)
console.log(``)
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${fine(rate)}`)
console.log(``)
console.log(`  ── undecidable (counted and EXCLUDED — R2: UNKNOWN is not 0) ──`)
console.log(`    \`uses\` interop rows — zero-resolved is CORRECT (LEDGER 1.53): ${usesUn}`)
console.log(`    file-level rows with no source symbol : ${noSourceUn} · non-clojure lanes: ${foreignLangUn}`)
for (const [k, v] of [...un.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${String(v).padStart(5)}  ${k}`)

if (bad.length > 0) {
  console.log(`\n  ── OFFENDING ROWS (${bad.length}) ──`)
  for (const arm of ["1 plant-target", "2 plant-plant", "3 control-open"]) {
    const rs = bad.filter((b) => b.arm === arm)
    if (rs.length === 0) continue
    console.log(`  [ARM ${arm}]`)
    const seen = new Map<string, number>()
    for (const b of rs) seen.set(b.detail, (seen.get(b.detail) ?? 0) + 1)
    for (const [k, c] of [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`    ${c > 1 ? `${c}x ` : ""}${k}`)
    if (seen.size > 40) console.log(`    … ${seen.size - 40} more distinct rows`)
  }
}

console.log(
  decided >= 500
    ? `\n  VERDICT: quotable — ${decided} decided rows meets the >=500 floor`
    : `\n  VERDICT: NOT quotable — only ${decided} decided rows, the plan requires >=500`,
)
if (verdictsPath) fs.writeFileSync(verdictsPath, JSON.stringify(verdicts), "utf8")
db.close()
process.exit(0)
