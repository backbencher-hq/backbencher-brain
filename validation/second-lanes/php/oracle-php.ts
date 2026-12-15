// THE PHP SOURCE ORACLE (criterion 4 for php).
//
// `php` is not installed (S2-25), so the plan's toolchain oracle cannot run. But php's class binding is
// DECIDABLE FROM SOURCE by a reader that shares none of the analyzer's code:
//     namespace X;            use A\B\C;            use A\B\C as D;
//     class C extends P implements I       interface/enum/trait C extends P
// This is that reader. It strips comments/strings/heredocs, tracks brace depth, and never imports anything
// from `src/`.
//
// THREE ARMS (same shape as the protobuf, graphql and lua oracles):
//   ARM 1 plant-target : every `use A\B\C;` whose FQN the corpus DOES declare must bind to that class.
//   ARM 2 plant-plant  : every `class C extends P` where P resolves to an in-corpus class must bind.
//   ARM 3 control-open : a `use` naming a class the corpus does NOT declare must NOT be bound to any
//                        project symbol.
//
// Undecidable rows are counted and EXCLUDED, never folded in as pass or fail (R2: UNKNOWN is not 0).
//
// ── THE FIFTEEN WAYS THE PREDECESSORS WERE WRONG (LEDGER 1.52 / 1.54) AND WHERE THIS FILE GUARDS EACH ──
//   1 child keyed on a null column            → ARM 3 uses `IS NULL` as the NEGATIVE test only; every key
//                                               is built from target_external / source_external, both non-null
//   2 unscoped population (markdown rows)     → every arm requires the row's SOURCE file to be `.php`
//   3 other-language rows scored              → same guard; this store holds html/xml/ts/python rows too
//   4 builtins/scalars scored as plants       → PHP BUILTIN_CLASSES (ArrayObject, Throwable, …) are
//                                               undecidable, never misses
//   5 "fixture dir" used as a proxy           → no directory is treated as invalid; only DECLARATION decides
//   6 name-keyed arms under duplicate names   → ARM 2 only adjudicates a name that resolves to ONE
//                                               declaration; ARM 1 falls back to undecidable, not wrong,
//                                               when only the LEAF is ambiguous (see `Export`)
//   7 argument tokens read as fields          → declarations anchor at LINE START (`^(final|abstract|…)`)
//   ── and the three this lane's brief names explicitly ──
//   8 INNER JOIN on source_symbol_id drops file-level rows → php imports are FILE-LEVEL (78 of 13,693 rows
//     carry a source symbol). Imports are keyed on `source_external`; extends (symbol-level) LEFT JOINs and
//     counts a row with no resolvable file as undecidable rather than losing it
//   9 builtins are not declarations           → BUILTIN_CLASSES + scalar/keyword guard
//  10 non-php row must be excluded            → `isPhpRow()` gate on BOTH arms
// Any claim of a wrong rate is worthless if the instrument is wrong, so every offending row is PRINTED.
//
//
// ── INSTRUMENT LOG (this lane, 2026-12-14) — every correction, in the order applied ────────────
//  I1 UNDECIDABLE BUCKET AUDITED, BY REASON. A bucket that is only large is unauditable; the 4,424
//     arm-1 exclusions were unexplained. They are now counted per reason
//     (use-function-or-const 3571 · builtin-class 397 · declared-interface-not-class 218 ·
//     declared-enum-not-class 205 · namespace-not-class 33) and the one reason that COULD hide a
//     miss — `no-row-emitted`, an in-corpus declared import the store emitted no row for — is
//     printed with examples. MEASURED: zero. No miss hides there.
//  I2 A `no-row-emitted` COUNTER WAS ADDED for ARM 1 and ARM 3 separately, because "the store said
//     nothing" and "the store said the wrong thing" are different verdicts.
//  I3 AMBIGUOUS-LEAF RULE WAS TRIED IN THE UNBOUND BRANCH AND REVERTED. The tempting claim — if the
//     leaf `Export` is declared in 4 files, an UNBOUND row is also undecidable — is FALSE. The
//     expected class of an unbound row is fixed by its FULL FQN, which `uniqueDecl` has already
//     proven unique; the 4 `Export` declarations carry 4 DIFFERENT FQNs. Applying it excluded 1,183
//     genuine misses and dropped the rate 77.021% → 73.632%: an "instrument fix" that manufactured a
//     cleaner number. Reverted, and the trap is documented at the site so it is not re-applied.
//  I4 WRONG ROWS PARTITIONED BY CLASS. `wrong` is now split into rows the analyzer WITHDREW
//     (policy refused-*) and rows it simply failed to bind. Summing them reported one number for two
//     different defects. MEASURED: 7,089 wrong = 7,089 withdrawn + 0 unbound. The entire wrong rate
//     is ONE mechanism, not a diffuse analyzer failure.
//  I5 VERIFIED, NOT ASSUMED, the brief's remaining three traps: `refused-external-claim` rows exist
//     (5, all `use Generator`, a builtin) and are already undecidable via BUILTIN_CLASSES, so none is
//     scored; non-php import rows (668 ts/js) are excluded by `isPhpRow`; `metadata.importProjectFile`
//     is present on NO imports/extends row in this store (80 rows, all `part_of`), so there is no
//     mismatched-binding class to score. Each was measured against the store, not assumed absent.
//  I6 POPULATION COVERAGE CHECKED: 0 of 1,232 corpus .php files with `use` clauses lack store import
//     rows, and the extends LEFT JOIN loses nothing (0 rows with a NULL source_symbol_id).
//  RED HERRINGS I DUMPED ON PURPOSE and did not "fix": the 78 symbol-level vs 13,615 file-level
//  import rows are already handled (source comes from `source_external` first), and no php row
//  carries a leading-backslash `extends` spelling, so the ARM 2 key needs no normalisation.
//   npx tsx validation/second-lanes/php/oracle-php.ts <brain.db> <corpus root> [--verdicts <out.json>]
//
// `--verdicts <out.json>` writes ONE verdict per DECIDED row ({rowId: "ok"|"wrong"|"unverifiable"}) and
// does NOT change the printed aggregates (9,204 / 7,089 / 77.021%). The falsifier (falsify-php-oracle.ts)
// re-runs this oracle on copies of the store and corpus with a planted target or a blanked source line.
// For either plant to be observable, verdict mode reads the row's OWN cited source line (corpus file +
// line_number) and, for a BOUND row, the bound symbol's identity:
//   EVIDENCE  the cited source line must name the target evidence (`use <FQN>` for ARM 1, `extends <written>`
//             for ARM 2, the absent FQN for ARM 3) — a blank/missing line is "unverifiable";
//   IDENTITY  a BOUND row reads "ok" only if the bound symbol is the expected declaration for ARM 1/2, or
//             for ARM 3 the bound symbol's own name occurs on the cited line.
// A withdrawn r1 refusal (row carries refused-*) is NOT ok: it was refused by the gate, so it stays
// "wrong" in verdict mode (it is a refusal, not a pass), and a planted/blanked row never reads ok.
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const dbPath = process.argv[2]!
const corpus = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/phpmyadmin"
const verdictIdx = process.argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? process.argv[verdictIdx + 1] : undefined
if (verdictIdx >= 0 && !verdictsPath) throw new Error("--verdicts requires an output path")
const db = new Database(dbPath, { readonly: true })

/** php INTERNAL classes. A `use`/`extends` naming one of these is not a statement about the corpus —
 *  it is the language's own surface (ledger 1.52 #4: graphql scored `String`/`Int` as misses). */
const BUILTIN_CLASSES = new Set(
  (
    "ArrayAccess ArrayIterator ArrayObject Closure Countable DateTime DateTimeImmutable DateTimeInterface " +
    "Exception Error ErrorException Generator Iterator IteratorAggregate JsonSerializable LogicException " +
    "RuntimeException InvalidArgumentException Throwable Traversable Serializable stdClass Stringable " +
    "SplObjectStorage SplStack SplQueue SplFixedArray ArrayIterator RecursiveArrayIterator " +
    "RecursiveIteratorIterator ReflectionClass ReflectionMethod ReflectionProperty ReflectionFunction " +
    "SimpleXMLElement DOMDocument DOMElement DOMNode DOMXPath PDO PDOStatement PDOException mysqli " +
    "SoapClient SoapFault ZipArchive Phar PharData WeakMap WeakReference Attribute UnitEnum BackedEnum " +
    "Stringable TypeError ValueError UnhandledMatchError ArgumentCountError ArithmeticError DivisionByZeroError " +
    "DomainException LengthException OutOfBoundsException OutOfRangeException OverflowException " +
    "RangeException UnderflowException UnexpectedValueException BadFunctionCallException BadMethodCallException " +
    "Callable DirectoryIterator FilesystemIterator GlobIterator LimitIterator InfiniteIterator " +
    "AppendIterator CachingIterator RegexIterator SplFileInfo SplFileObject SplTempFileObject SessionHandler " +
    "SessionHandlerInterface SplSubject SplObserver SplHeap SplMinHeap SplMaxHeap SplPriorityQueue " +
    "CurlHandle CurlMultiHandle GdImage XMLReader XMLWriter XSLTProcessor"
  )
    .split(/\s+/)
    .filter(Boolean),
)

// ── corpus scan: what does the SOURCE declare, independently of the store? ─────────────────────────
type Decl = { file: string; line: number; kind: string; ns: string; name: string; fqn: string }
const decls: Decl[] = []
type UseSite = { file: string; line: number; fqn: string; alias: string; isClassImport: boolean }
const useSites: UseSite[] = []
type ExtSite = { file: string; line: number; cls: string; written: string; ns: string }
const extSites: ExtSite[] = []
const phpFiles: string[] = []
function walk(d: string) {
  let es: fs.Dirent[]
  try {
    es = fs.readdirSync(d, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of es) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.toLowerCase().endsWith(".php")) phpFiles.push(p)
  }
}
walk(corpus)

/** Blank out comments, strings and heredocs, PRESERVING newlines so line numbers stay exact. A
 *  declaration inside a comment or a string is not a declaration. `#[…]` is an ATTRIBUTE, not a `#`
 *  comment (php 8), so it is passed through and only its string arguments are blanked. */
function stripPhp(text: string): string {
  const out: string[] = []
  const n = text.length
  let i = 0
  const push = (c: string) => out.push(c)
  const blank = (c: string) => push(c === "\n" ? "\n" : " ")
  while (i < n) {
    const c = text[i]!
    const c2 = text[i + 1]
    if (c === "/" && c2 === "/") {
      while (i < n && text[i] !== "\n") { blank(text[i]!); i++ }
      continue
    }
    if (c === "#" && c2 !== "[") {
      while (i < n && text[i] !== "\n") { blank(text[i]!); i++ }
      continue
    }
    if (c === "/" && c2 === "*") {
      blank(c); blank(c2!); i += 2
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) { blank(text[i]!); i++ }
      if (i < n) { blank("*"); blank("/"); i += 2 }
      continue
    }
    if (c === "<" && c2 === "<" && text[i + 2] === "<") {
      // heredoc / nowdoc: <<<LABEL or <<<"LABEL" … LABEL;
      const m = /^<<<[ \t]*(?:"([A-Za-z_][A-Za-z0-9_]*)"|'([A-Za-z_][A-Za-z0-9_]*)'|([A-Za-z_][A-Za-z0-9_]*))\r?\n/.exec(
        text.slice(i, i + 80),
      )
      if (m) {
        const label = (m[1] ?? m[2] ?? m[3])!
        for (let k = 0; k < m[0].length; k++) blank(text[i + k]!)
        i += m[0].length
        const endRe = new RegExp(`^[ \\t]*${label}\\b`, "m")
        const rest = text.slice(i)
        const em = endRe.exec(rest)
        const stop = em ? i + em.index + em[0].length : n
        while (i < stop) { blank(text[i]!); i++ }
        continue
      }
    }
    if (c === "'") {
      blank(c); i++
      while (i < n && text[i] !== "'") {
        if (text[i] === "\\" && i + 1 < n) { blank(text[i]!); i++ }
        blank(text[i]!); i++
      }
      if (i < n) { blank("'"); i++ }
      continue
    }
    if (c === '"') {
      blank(c); i++
      while (i < n && text[i] !== '"') {
        if (text[i] === "\\" && i + 1 < n) { blank(text[i]!); i++ }
        blank(text[i]!); i++
      }
      if (i < n) { blank('"'); i++ }
      continue
    }
    push(c)
    i++
  }
  return out.join("")
}

const RE_NS = /^namespace\s+([A-Za-z_\\][A-Za-z0-9_\\]*)\s*[;{]/
const RE_USE = /^use\s+([^;]+);/
const RE_DECL = /^(?:(?:final|abstract|readonly)\s+)*(class|interface|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)(.*)$/
const RE_EXTENDS = /\bextends\s+([A-Za-z_\\][A-Za-z0-9_\\]*)/

for (const f of phpFiles) {
  let text: string
  try {
    text = fs.readFileSync(f, "utf8")
  } catch {
    continue
  }
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  const stripped = stripPhp(text)
  let ns = ""
  let depth = 0
  let ln = 0
  for (const raw of stripped.split("\n")) {
    ln++
    const line = raw.trim()
    if (line === "") {
      // braces on a blank line cannot occur after stripping, but keep depth honest
      continue
    }
    if (depth === 0) {
      const m = RE_NS.exec(line)
      if (m) {
        ns = m[1]!
        continue
      }
      if (line.startsWith("use ")) {
        const u = RE_USE.exec(line)
        if (u) {
          const body = u[1]!.trim()
          // `use function X\y;` / `use const X\Y;` are a DIFFERENT construct — not a class import.
          const isClassImport = !/^(function|const)\s+/.test(body)
          let spec = body
          let alias = ""
          const asM = /\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/i.exec(spec)
          if (asM) {
            alias = asM[1]!
            spec = spec.slice(0, asM.index).trim()
          }
          // grouped `use A\B\{C, D};` — expand, so the leaf of each member is the real FQN.
          const grp = /^([A-Za-z_\\][A-Za-z0-9_\\]*)\\\{(.*)\}$/.exec(spec)
          const fqns = grp
            ? grp[2]!.split(",").map((s) => s.trim()).filter(Boolean).map((s) => `${grp[1]}\\${s}`)
            : [spec]
          for (const fqn of fqns) {
            const clean = fqn.replace(/^\\/, "")
            const leaf = clean.includes("\\") ? clean.slice(clean.lastIndexOf("\\") + 1) : clean
            useSites.push({ file: rel, line: ln, fqn: clean, alias: alias || leaf, isClassImport })
            if (isClassImport) decls.push({ file: rel, line: ln, kind: "use", ns, name: leaf, fqn: clean })
          }
          continue
        }
      }
      const d = RE_DECL.exec(line)
      if (d) {
        const name = d[2]!
        const fqn = ns ? `${ns}\\${name}` : name
        decls.push({ file: rel, line: ln, kind: d[1]!, ns, name, fqn })
        const ex = RE_EXTENDS.exec(d[3] ?? "")
        if (ex) extSites.push({ file: rel, line: ln, cls: name, written: ex[1]!, ns })
      }
    }
    for (const ch of line) {
      if (ch === "{") depth++
      else if (ch === "}") depth = Math.max(0, depth - 1)
    }
  }
}

// A `use` is NOT a declaration of that class — it only contributes the FQN to the class-declaration set when
// the class is declared here. Keep the two populations apart so ARM 1 asks the store about DECLARATIONS.
const classDecls = decls.filter((d) => d.kind !== "use")
const declByFqn = new Map<string, Decl[]>()
const declByLeaf = new Map<string, Decl[]>()
const nsFqns = new Set<string>()
for (const d of classDecls) {
  const a = declByFqn.get(d.fqn) ?? []
  a.push(d)
  declByFqn.set(d.fqn, a)
  const l = declByLeaf.get(d.name) ?? []
  l.push(d)
  declByLeaf.set(d.name, l)
  nsFqns.add(d.ns)
}
const useFqns = new Set(decls.filter((d) => d.kind === "use").map((d) => d.fqn))
/** imports of one file: leaf -> FQN, used to resolve a bare `extends P`. */
const importsByFile = new Map<string, Map<string, string>>()
for (const u of useSites) {
  if (!u.isClassImport) continue
  const m = importsByFile.get(u.file) ?? new Map<string, string>()
  if (!m.has(u.alias)) m.set(u.alias, u.fqn)
  importsByFile.set(u.file, m)
}

// ── store side ─────────────────────────────────────────────────────────────────────────────────────
// php imports are FILE-LEVEL: only 78 of 13,693 `imports` rows carry a source_symbol_id, so an INNER JOIN
// on it silently deletes 13,615 rows of exactly the population ARM 1/3 score. Keyed on source_external.
type ImpRow = { id: string; file: string; target: string; bound: boolean; tsid: string | null; policy: string | null }
const allPhpFiles = new Set(
  (
    db.prepare(`SELECT relative_path p FROM brain_file WHERE language='php'`).all() as Array<{ p: string }>
  ).map((r) => r.p),
)

const isPhpRow = (src: string | null): boolean =>
  typeof src === "string" && src.length > 0 && (src.toLowerCase().endsWith(".php") || allPhpFiles.has(src))

const impRows = db
  .prepare(
    `SELECT r.id id, r.target_symbol_id tsid, r.target_external te, r.source_external se,
            r.source_symbol_id ssid, r.metadata md
       FROM brain_relationship r
      WHERE r.relationship_type='imports'`,
  )
  .all() as any[]

const importsByFileStore = new Map<string, ImpRow[]>()
for (const r of impRows) {
  const src =
    typeof r.se === "string" && r.se.length > 0
      ? (r.se as string)
      : typeof r.ssid === "string" && r.ssid.length > 0
        ? ((db.prepare(`SELECT f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.id=?`).get(r.ssid) as any)?.p ?? "")
        : ""
  if (!isPhpRow(src)) continue
  const target = String(r.te ?? "")
  if (target === "") continue
  const arr = importsByFileStore.get(src) ?? []
  arr.push({
    id: r.id,
    file: src,
    target,
    bound: typeof r.tsid === "string" && r.tsid.length > 0,
    tsid: r.tsid ?? null,
    policy: (() => {
      try {
        const md = JSON.parse(r.md ?? "{}")
        return typeof md.bindingPolicy === "string" ? md.bindingPolicy : null
      } catch {
        return null
      }
    })(),
  })
  importsByFileStore.set(src, arr)
}

/** resolved symbol id -> its FQN, for binding CORRECTNESS (not just "is it bound"). */
const symInfo = new Map<string, { fqn: string; file: string; name: string }>()
for (const s of db
  .prepare(
    `SELECT s.id id, s.name name, COALESCE(s.qualified_name,'') qn, f.relative_path p
       FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE f.language='php'`,
  )
  .all() as any[]) {
  symInfo.set(s.id, { fqn: s.qn || s.name, file: s.p, name: s.name })
}

const extRows = db
  .prepare(
    `SELECT r.id id, r.target_symbol_id tsid, r.target_external te, r.source_symbol_id ssid,
            r.metadata md, sf.relative_path srcfile
       FROM brain_relationship r
       LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       LEFT JOIN brain_file   sf ON sf.id = ss.file_id
      WHERE r.relationship_type='extends'`,
  )
  .all() as any[]
const extByKey = new Map<string, any[]>()
for (const r of extRows) {
  if (!isPhpRow(r.srcfile)) continue
  const t = String(r.te ?? "")
  if (t === "") continue
  const k = `${r.srcfile}|${t.replace(/^\\/, "").toLowerCase()}`
  const a = extByKey.get(k) ?? []
  a.push(r)
  extByKey.set(k, a)
}
/** A row's bound-ness is `target_symbol_id IS NOT NULL` — it is NOT a column on `extends` rows, and
 *  reading it as one made ARM 2 report 603 of 603 unbound against a store that had 592 of them bound.
 *  This is the ledger-1.52 #1 class (a key read off a column that does not carry it), caught in-house. */
const isBound = (r: any): boolean => typeof r.tsid === "string" && r.tsid.length > 0

// ── per-row verdict mode (`--verdicts <file.json>`) ─────────────────────────────────────────────
// A DECIDED row reads `ok` only when its cited source line names the target evidence and, for a BOUND
// row, the bound symbol's identity matches. A blank or missing cited line reads `unverifiable`.
// A withdrawn r1 refusal (row carries refused-*) is NOT ok — it was refused by the gate — so a planted
// or blanked row can never read ok. The printed aggregates/counters are NOT touched by this block.
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
const decide = (rid: string, v: Verdict): void => { verdicts[rid] = v }
const escapeRegExp = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const wordOccurs = (line: string, name: string): boolean =>
  new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`).test(line)
const lineCache = new Map<string, string[] | null>()
function sourceLine(rel: string, ln: number | null): string | null {
  if (!rel || !ln) return null
  if (!lineCache.has(rel)) {
    try {
      lineCache.set(rel, fs.readFileSync(path.join(corpus, rel), "utf8").split("\n"))
    } catch {
      lineCache.set(rel, null)
    }
  }
  const ls = lineCache.get(rel)
  if (!ls || ln < 1 || ln > ls.length) return null
  return ls[ln - 1]!
}
/** the row's cited source line: source_external for file-level import rows, the row-id path, else the
 *  source symbol's file (extends rows are symbol-level). */
function rowLine(r: any, fallbackRel: string, fallbackLn: number | null): string | null {
  const rel =
    typeof r.se === "string" && r.se.length > 0
      ? r.se
      : typeof r.id === "string" && /:rel:file:([^:]+):/.test(r.id)
        ? /:rel:file:([^:]+):/.exec(r.id)![1]!
        : typeof r.srcfile === "string" && r.srcfile.length > 0
          ? r.srcfile
          : fallbackRel
  return sourceLine(rel || fallbackRel, fallbackLn)
}
const isWithdrawn = (policy: any): boolean => typeof policy === "string" && policy.startsWith("refused-")

// ── adjudication ───────────────────────────────────────────────────────────────────────────────────
const misses: string[] = []
const wrongBinds: string[] = []
const pushIfRoom = (arr: string[], s: string) => {
  if (arr.length < 60) arr.push(s)
}

let arm1 = 0, arm1Miss = 0, arm1Un = 0, arm1GateWithdrawn = 0
let arm2 = 0, arm2Miss = 0, arm2Un = 0
let arm3 = 0, arm3Wrong = 0
/** Every SCORED wrong row split by whether the analyzer WITHDREW it (policy refused-r1-*) or
 *  simply failed to bind it. Different code paths, different verdicts — never sum them silently. */
let wrongGateWithdrawn = 0
let wrongUnbound = 0
// WHY AN ARM 1 ROW WAS CALLED UNDECIDABLE. A bucket that is merely large is not audited; a bucket
// whose REASONS are listed can be checked. `noRow` in particular is the one that would be a MISS
// masquerading as undecidable: the corpus declares the class, the source imports it, and the store
// emitted no row for the site at all.
const arm1UnWhy: Record<string, number> = {}
const arm1UnNoRow: string[] = []
const un = (why: string) => { arm1Un++; arm1UnWhy[why] = (arm1UnWhy[why] ?? 0) + 1 }
const gateWithdrawnShown: string[] = []

const resolvedInCorpus = (fqn: string): Decl[] => declByFqn.get(fqn) ?? []
/** exactly one DISTINCT declaration file for this FQN → the store has one right answer. */
const uniqueDecl = (fqn: string): Decl | null => {
  const c = resolvedInCorpus(fqn)
  const files = new Set(c.map((d) => d.file))
  return c.length > 0 && files.size === 1 ? c[0]! : null
}

// ARM 1 + ARM 3 — the file's `use` clauses.
for (const [file, rows] of importsByFileStore) {
  const storeByTarget = new Map<string, ImpRow[]>()
  for (const r of rows) {
    const k = r.target.replace(/^\\/, "").toLowerCase()
    const a = storeByTarget.get(k) ?? []
    a.push(r)
    storeByTarget.set(k, a)
  }
  for (const u of useSites.filter((s) => s.file === file)) {
    if (!u.isClassImport) { un("use-function-or-const"); continue } // `use function`/`use const`: a different construct
    const leaf = u.fqn.includes("\\") ? u.fqn.slice(u.fqn.lastIndexOf("\\") + 1) : u.fqn
    if (BUILTIN_CLASSES.has(leaf) || BUILTIN_CLASSES.has(u.fqn)) { un("builtin-class"); continue }
    const decl = uniqueDecl(u.fqn)
    const storeRows = storeByTarget.get(u.fqn.toLowerCase()) ?? []
    if (decl) {
      // ARM 1 — the corpus DECLARES this FQN, so the row must bind to it.
      // --- AN INTERFACE/TRAIT/ENUM IS NOT A CLASS, AND THE ANALYZER SAYS SO ---------------------
      // `reconcilePhpTypeTargets` binds an import only when `candidate.kind === 'class'` (an explicit,
      // commented rule in that pass), so a `use` of an in-corpus INTERFACE (10 declared) or ENUM (24
      // declared) is refused BY DESIGN and would be a phantom miss here — the graphql #4/#5 class
      // (`String`/`Int` scored as misses). ARM 1's own definition is "whose declared CLASS exists", so
      // these are counted undecidable and shown, not scored.
      if (decl.kind !== "class") { un(`declared-${decl.kind}-not-class`); continue }
      if (storeRows.length === 0) { un("no-row-emitted"); if (arm1UnNoRow.length < 5) arm1UnNoRow.push(`${file}:${u.line} ${u.fqn}`); continue } // no row emitted at all; AUDITED below
      if (storeRows.length > 1) { un("duplicate-rows"); continue } // duplicate rows: which one is "the" bind?
      const r = storeRows[0]!
      // --- THE `refused-r1-bare-leaf-unscoped` CLASS (and why it is SCORED, unlike protobuf's) ------
      //
      // 7,656 php imports carry `bindingPolicy: refused-r1-bare-leaf-unscoped`. The r1 reachability
      // gate bound them (the resolver DID bind: a read-only replay of `reconcilePhpTypeTargets`' exact
      // identity table binds 7,173 of the 13,025), then UNDID the bind because in that gate's view "no
      // import of the source file reaches the target file".
      //
      // That premise is false for PHP, and measurably so: the gate builds `importsByFile` from
      // `brain_import WHERE is_external = 0`, and **all 13,030 php rows carry is_external = 1**
      // (`SELECT COUNT(*) FROM brain_import WHERE is_external=0` across EVERY language: 526). So the
      // gate sees an EMPTY import list for every php source file and refuses on no evidence. Same class
      // as kotlin §31 / the lua `require` reachability premise: a JS/Python import-reachability rule
      // applied to a language whose module semantics differ.
      //
      // Protobuf EXCLUDED its `refused-*` rows because there the gate had withdrawn them CORRECTLY.
      // Here the gate is the thing that is wrong, so the row is a wrong DECISION and is scored —
      // solidity's precedent (LEDGER 1.54), where the whole rate was one named class. It is counted in
      // `arm1GateWithdrawn` as well, so the class is visible rather than blended into a total.
      if (typeof r.policy === "string" && r.policy.startsWith("refused-")) {
        arm1GateWithdrawn++
        if (gateWithdrawnShown.length < 3) gateWithdrawnShown.push(`ARM1 ${file}:${u.line} use ${u.fqn} -> withdrawn by ${r.policy} (declared in ${decl.file})`)
      }
      // --- THE `Export` RULE DOES *NOT* APPLY TO AN UNBOUND ROW (and a first version wrongly
      //     applied it here — reverted, see INSTRUMENT LOG) -----------------------------------
      // It is tempting to say "if the leaf is declared in several files, an unbound row is not
      // decidable either". THAT IS FALSE FOR ARM 1, and testing it before believing it is the whole
      // point. An unbound row's expected target is fixed by the FULL FQN, which `uniqueDecl` above
      // has ALREADY proven resolves to exactly one declaration file. The 4 declarations named
      // `Export` carry four DIFFERENT FQNs (`PhpMyAdmin\Config\Export`,
      // `PhpMyAdmin\Config\Settings\Export`, `PhpMyAdmin\Export\Export`, …), so leaf ambiguity
      // says nothing about which class `use PhpMyAdmin\Config\Settings\Export;` means. Applying
      // the rule here would have excluded 1,183 genuine misses as undecidable and reported a rate
      // 3.4 points LOWER than the truth — an instrument "fix" that biases toward a clean result.
      // The rule below is correct only in the BOUND branch, where the question is "is the class the
      // store picked a defensible reading of THIS leaf", which is exactly what name-keying could
      // explain.
      if (!r.bound) {
        arm1++
        arm1Miss++
        if (typeof r.policy === "string" && r.policy.startsWith("refused-")) wrongGateWithdrawn++
        else wrongUnbound++
        pushIfRoom(misses, `ARM1 ${file}:${u.line} use ${u.fqn} -> NOT bound (declared in ${decl.file})`)
        // verdict: a WITHDRAWN refusal is NOT ok; a blanked/missing cited line is unverifiable.
        const raw = rowLine(r, file, u.line)
        decide(r.id, raw === null || raw.trim() === "" ? "unverifiable" : "wrong")
        continue
      }
      const leafCands = declByLeaf.get(leaf) ?? []
      const ambiguousLeaf = leafCands.length > 1
      const got = r.tsid ? symInfo.get(r.tsid) : undefined
      if (got && got.fqn === u.fqn) {
        arm1++
        const raw = rowLine(r, file, u.line)
        if (raw === null || raw.trim() === "") decide(r.id, "unverifiable")
        else if (isWithdrawn(r.policy)) decide(r.id, "wrong")
        else if (!wordOccurs(raw, leaf)) decide(r.id, "wrong")
        else decide(r.id, "ok")
        continue
      }
      // --- THE `Export` RULE (the brief's explicit warning) ---------------------------------
      // The corpus declares TWO classes named `Export`. If the store bound a DIFFERENT declaration that
      // still carries this leaf, the oracle cannot say the bind is wrong — the leaf is ambiguous and a
      // name-keyed analyzer had no other answer available. UNDECIDABLE, not wrong.
      if (ambiguousLeaf) { un("ambiguous-leaf"); continue }
      arm1++
      arm1Miss++
      if (typeof r.policy === "string" && r.policy.startsWith("refused-")) wrongGateWithdrawn++
      else wrongUnbound++
      pushIfRoom(
        misses,
        `ARM1 ${file}:${u.line} use ${u.fqn} -> bound to ${got ? got.fqn + " (" + got.file + ")" : r.tsid} (expected ${decl.file})`,
      )
      const rawMis = rowLine(r, file, u.line)
      decide(r.id, rawMis === null || rawMis.trim() === "" ? "unverifiable" : "wrong")
      continue
    }
    // ARM 3 — the corpus does NOT declare this FQN. Binding it to a project symbol is a WRONG BINDING.
    if (nsFqns.has(u.fqn)) { un("namespace-not-class"); continue } // a namespace import, not a class: different construct
    // --- THE DEAD CONTROL ARM ---------------------------------------------------------------
    // The first version excluded every FQN that appears in ANY `use` clause (`useFqns`). That guard is a
    // TAUTOLOGY: this loop iterates `use` clauses, so every FQN reaching it is in `useFqns` by
    // construction — ARM 3 decided **0 rows** and a control arm that decides nothing proves nothing
    // (the store's 2,203 unclassified php imports were never checked). Removed; the question ARM 3 asks
    // is "does the corpus DECLARE this", and `uniqueDecl` above already answered it.
    if (storeRows.length === 0) { un("arm3-no-row"); continue }
    for (const r of storeRows) {
      arm3++
      if (r.bound) {
        arm3Wrong++
        const got = r.tsid ? symInfo.get(r.tsid) : undefined
        pushIfRoom(wrongBinds, `ARM3 ${file}:${u.line} use ${u.fqn} (ABSENT from corpus) -> WRONGLY bound to ${got ? got.fqn + " (" + got.file + ")" : r.tsid}`)
        const raw3 = rowLine(r, file, u.line)
        decide(r.id, raw3 === null || raw3.trim() === "" ? "unverifiable" : "wrong")
      } else {
        // ARM 3 clean row: the cited line must name the absent FQN it is about.
        const raw3 = rowLine(r, file, u.line)
        if (raw3 === null || raw3.trim() === "") decide(r.id, "unverifiable")
        else if (!wordOccurs(raw3, leaf)) decide(r.id, "wrong")
        else decide(r.id, "ok")
      }
    }
  }
}

// ARM 2 — `class C extends P` where P resolves to an in-corpus class.
for (const site of extSites) {
  const written = site.written.replace(/^\\/, "")
  const leaf = written.includes("\\") ? written.slice(written.lastIndexOf("\\") + 1) : written
  if (BUILTIN_CLASSES.has(leaf)) { arm2Un++; continue }
  const cands: string[] = []
  if (site.written.startsWith("\\")) cands.push(written)
  else if (written.includes("\\")) {
    if (site.ns) cands.push(`${site.ns}\\${written}`)
    cands.push(written)
  } else {
    const imp = importsByFile.get(site.file)?.get(leaf)
    if (imp) cands.push(imp)
    else {
      if (site.ns) cands.push(`${site.ns}\\${leaf}`)
      cands.push(leaf)
    }
  }
  const inCorpusCands = cands.filter((c) => resolvedInCorpus(c).length > 0)
  let target: Decl | null = null
  if (inCorpusCands.length === 1) target = uniqueDecl(inCorpusCands[0]!)
  else if (inCorpusCands.length > 1) {
    // two candidate FQNs both declared (or one declared twice): the oracle cannot adjudicate
    arm2Un++
    continue
  }
  if (!target) { arm2Un++; continue }
  if (target.file === site.file) { arm2Un++; continue } // self-extension cannot occur in valid php
  const key = `${site.file}|${written.toLowerCase()}`
  const rows = extByKey.get(key) ?? []
  if (rows.length === 0) { arm2Un++; continue } // the store emitted no row for this site
  if (rows.length > 1) { arm2Un++; continue }
  const r = rows[0]!
  if (!isBound(r)) {
    arm2++
    arm2Miss++
    const pol2 = (() => { try { const m2 = JSON.parse(r.md ?? "{}"); return typeof m2.bindingPolicy === "string" ? m2.bindingPolicy : null } catch { return null } })()
    if (typeof pol2 === "string" && pol2.startsWith("refused-")) wrongGateWithdrawn++
    else wrongUnbound++
    pushIfRoom(misses, `ARM2 ${site.file}:${site.line} ${site.cls} extends ${site.written} -> NOT bound (declared ${target.fqn} in ${target.file})`)
    const raw2 = rowLine(r, site.file, site.line)
    decide(r.id, raw2 === null || raw2.trim() === "" ? "unverifiable" : "wrong")
    continue
  }
  const got = symInfo.get(r.tsid)
  if (got && got.fqn === target.fqn) {
    arm2++
    const raw2 = rowLine(r, site.file, site.line)
    if (raw2 === null || raw2.trim() === "") decide(r.id, "unverifiable")
    else if (isWithdrawn((() => { try { return JSON.parse(r.md ?? "{}").bindingPolicy } catch { return null } })())) decide(r.id, "wrong")
    else if (!wordOccurs(raw2, leaf)) decide(r.id, "wrong")
    else decide(r.id, "ok")
    continue
  }
  // the leaf is declared in more than one file -> name-keyed ambiguity is undecidable, not wrong
  if ((declByLeaf.get(leaf) ?? []).length > 1) { arm2Un++; continue }
  arm2++
  arm2Miss++
  pushIfRoom(misses, `ARM2 ${site.file}:${site.line} ${site.cls} extends ${site.written} -> bound to ${got ? got.fqn + " (" + got.file + ")" : r.tsid} (expected ${target.file})`)
  const raw2m = rowLine(r, site.file, site.line)
  decide(r.id, raw2m === null || raw2m.trim() === "" ? "unverifiable" : "wrong")
}

const decided = arm1 + arm2 + arm3
const wrong = arm1Miss + arm2Miss + arm3Wrong
const rate = decided === 0 ? NaN : (wrong / decided) * 100

console.log(`php source-verifying oracle over ${corpus}`)
console.log(`  corpus: ${phpFiles.length} .php files · ${classDecls.length} class-like declarations · ${useSites.length} use sites`)
console.log(`  store : ${allPhpFiles.size} php files · ${impRows.length} total imports rows · ${extRows.length} extends rows`)
console.log(`  ARM 1 plant-target : ${arm1} decided · ${arm1Miss} NOT bound to their declared class`)
console.log(`  ARM 2 plant-plant  : ${arm2} decided · ${arm2Miss} declared-but-unbound extends`)
console.log(`  ARM 3 control-open : ${arm3} decided · ${arm3Wrong} WRONGLY bound to a project symbol`)
console.log(`  undecidable (excluded, not folded in): ${arm1Un + arm2Un}  [arm1 ${arm1Un} · arm2 ${arm2Un}]`)
{
  const parts = Object.entries(arm1UnWhy).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v}`)
  console.log(`  arm1 undecidable, BY REASON: ${parts.join(" · ") || "(none)"}`)
  if (arm1UnNoRow.length) {
    console.log(`  ⚠ the NO-ROW class is an un-emitted row for a declared in-corpus import — sample:`)
    for (const m of arm1UnNoRow) console.log(`    ${m}`)
  }
}
console.log(`  of the ARM 1 misses above: ${arm1GateWithdrawn} were bound then WITHDRAWN by the r1 reachability gate`)
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"}`)
console.log(`  ── the ${wrong} wrong rows, BY CLASS (they are not the same verdict) ──`)
console.log(`     WITHDRAWN by the r1 gate (row carries refused-*): ${wrongGateWithdrawn}`)
console.log(`     genuinely UNBOUND / mis-bound, no refusal recorded : ${wrongUnbound}`)
if (gateWithdrawnShown.length) {
  console.log(`  ── the withdrawal class (sample) ──`)
  for (const m of gateWithdrawnShown) console.log(`    ${m}`)
}
if (misses.length) {
  console.log(`  ── offending rows (first ${misses.length}) ──`)
  for (const m of misses) console.log(`    ${m}`)
}
if (wrongBinds.length) {
  console.log(`  ── wrong bindings (first ${wrongBinds.length}) ──`)
  for (const m of wrongBinds) console.log(`    ${m}`)
}
console.log(
  decided >= 500
    ? `  VERDICT: quotable — ${decided} decided rows meets the >=500 floor`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the plan requires >=500`,
)
if (verdictsPath) fs.writeFileSync(verdictsPath, JSON.stringify(verdicts), "utf8")
db.close()
process.exit(0)
