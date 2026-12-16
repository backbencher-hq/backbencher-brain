// THE SCALA SOURCE ORACLE (criterion 4 for scala).
//
// scala is decidable from source: `package a.b`, `import a.b.C`, `class X extends Y`, `trait T`,
// `object O`. This reader shares NO code with the analyzer. It scans the corpus itself and asks the
// store three independent questions.
//
//   ARM 1  plant-target : for every `import a.b.C` where the CORPUS declares `a.b.C` in ONE file, the
//                         store must bind the row to a symbol declared in THAT file. A miss or a
//                         bind into a different file is a wrong DECISION.
//   ARM 2  plant-plant  : for every `extends Y` where Y resolves, through what THAT FILE can see, to
//                         exactly one in-corpus declaration, the store must publish a bound edge to a
//                         symbol of that name. A miss is a wrong OMISSION.
//   ARM 3  control-open : for every import of a `java.`/`javax.`/`sun.` FQN the corpus does NOT
//                         declare, the store must NOT bind it to a project symbol. A bind is a WRONG
//                         BINDING — the most serious class, and one a coverage metric cannot see.
//
// The wrong-rate is over DECIDED rows only. Undecidable rows are counted and EXCLUDED, never folded in
// as pass or fail (R2: UNKNOWN is not 0).
//
// ── SEVEN CORRECTIONS THIS ORACLE NEEDED, EACH FOUND BY MEASURING ITS OWN OUTPUT ────────────────
//
//  C1  THE INNER JOIN TRAP IS TOTAL. Every scala `imports` row is FILE-LEVEL
//      (`source_external='(file)'`, `source_symbol_id` NULL) — 27,425 of 28,840. An INNER JOIN on
//      `source_symbol_id` returns ZERO scala imports, and the protobuf oracle's lesson (a WHERE that
//      silently empties an arm) applies exactly. The source file is recovered from the row id
//      (`<proj>:rel:file:<path>:<target>:imports:<line>`) and the query LEFT JOINs.
//
//  C2  `target_symbol_id` SET IS NOT "BOUND TO THE RIGHT THING". My first version scored any non-null
//      target as a pass. The store binds `java.io.InputStream` to a **`type InputStream` declared in
//      `library/src/scala/sys/process/package.scala`** — a leaf-name match, not a resolution. Measured
//      on the qualified population: 2,321 of 3,573 bound rows name a file that does NOT declare the
//      imported FQN. The test is now FILE IDENTITY, not non-nullness.
//
//  C3  A BARE NAME IS NOT A DECIDABLE TARGET (LEDGER §1.52 #6). `self` reports `import Map` /
//      `import i0` as a target and the corpus declares `Map` in hundreds of files; scoring those by
//      leaf name produced 2,321 phantom failures whose bound symbol came from an unrelated file. Only
//      DOTTED specifiers whose FQN is declared in EXACTLY ONE corpus file are decided.
//
//  C4  `scala.*` IS ADJUDICATED, AND NOT BY THIS ARM. scala3 IS the Scala 3 compiler: it ships
//      `library/src/scala/util/Try.scala`, so `import scala.util.Try` names a corpus declaration. But
//      LEDGER §1.61 has already ruled this class — "`scala.*` namespace declared in the corpus —
//      guard 3 correctly refuses (1,965 rows)" — as the analyzer's *intended* behaviour: the shipped
//      library is consumed as an artifact from `project/` (an sbt build), not re-compiled. Putting it
//      in ARM 1 would have the oracle blame the analyzer for a documented design decision, which is
//      the protobuf `refused-external-claim` mistake in a new costume. It is therefore EXCLUDED from
//      ARM 1 and reported as its own disclosed, NOT-SCORED population, with its own count. ARM 1
//      decides only specifiers whose root is not a platform root.
//
//  C5  A FIXTURE DECLARES A PLATFORM PACKAGE. `tests/pos/t8367.scala` says `package java.lang`
//      (deliberately — SI-8367) and `tests/pos/t11788b/java.java` declares `p.java.lang`. So "is it
//      under `java.`?" is not the same question as "is it absent from the corpus?". ARM 3 consults
//      the corpus before declaring a platform specifier undeclared.
//
//  C6  A STDLIB LEAF IS NOT A CORPUS DECLARATION. `java.io.InputStream`'s leaf is declared in the
//      corpus (C2's case). ARM 3 keys on the FULL FQN and never on the leaf.
//
//  C7  AN AMBIGUOUS EXTENDS TARGET IS UNDECIDABLE, NOT A MISS. Resolving `extends Y` against the whole
//      corpus by name is §1.52 #6 again (graphql's 1,452 phantom misses where `Query` lived in 21
//      files). `scala.App` is declared in BOTH `library/src/scala/App.scala` and
//      `library-js/src/scala/App.scala`; Y is resolved only against what the naming file can see — its
//      own package and prefixes, its explicit imports, wildcards and package aliases — and zero or
//      several candidates are counted as undecidable.
//
//   npx tsx validation/second-lanes/scala/oracle-scala.ts <brain.db> <corpus root> [--verdicts <out.json>]
//
// --verdicts writes ONE per-row verdict per DECIDED row ({rowId: "ok"|"wrong"|"unverifiable"}) and does
// NOT change the printed aggregates, arm counters, exit code or baseline numbers. The falsifier
// (falsify-scala-oracle.ts) reads it. A row reads `ok` only when it is correct on the scoring arm AND:
//   IDENTITY  a bound row's target symbol carries the expected name (the imported leaf for ARM 1, the
//             visible declaration's leaf for ARM 2) and, for ARM 2, lives in the declaring file;
//   EVIDENCE  the row's cited source line (corpus file + line_number) is non-blank and names the leaf
//             of the target the row is about. A missing/blank cited line reads UNVERIFIABLE, never OK.
// That makes a repointed target (plant-target) and a blanked cited line (plant-text) observable; a bare
// target_symbol_id non-nullness check is blind to both. The baseline aggregates are unchanged
// (16,367 decided / 1,586 wrong / 9.690%, ARM 1 2,018, ARM 2 12,197, ARM 3 2,152, ARM 4 0).
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const argv = process.argv.slice(2)
const verdictIdx = argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? argv[verdictIdx + 1] : undefined
if (verdictIdx >= 0 && !verdictsPath) throw new Error("--verdicts requires an output path")
const positional = argv.filter(
  (a, i) => !a.startsWith("--") && (verdictIdx < 0 || i !== verdictIdx + 1),
)
const dbPath = positional[0]!
const corpus = positional[1] ?? "<corpus-root>/bb_tests/repositories/scala3"
const db = new Database(dbPath, { readonly: true })

/** scala's platform roots. A specifier under one of these names published libraries unless the corpus
 *  itself declares it — see C4/C5. `scala.` is included here precisely because C4 excludes it from ARM 1. */
const PLATFORM_ROOTS = new Set(["scala", "java", "javax", "sun"])
const rootOf = (fqn: string): string => fqn.split(".")[0] ?? ""
const isPlatformRoot = (fqn: string): boolean => PLATFORM_ROOTS.has(rootOf(fqn))

// ── corpus scan: what does the CORPUS say, independently of the store? ───────────────────────────
type Decl = { fqn: string; leaf: string; pkg: string; kind: string; file: string; line: number }
type FileRec = {
  pkg: string
  pkgPrefixes: string[]
  decls: Decl[]
  importedName: Map<string, string>
  alias: Map<string, string>
  wildcardPkgs: string[]
}

const corpusFiles: string[] = []
/** C10: the corpus is POLYGLOT. 783 `.java` files declare types that scala `import A.B` names — e.g.
 *  `sbt-test/source-dependencies/java-generic-workaround/A.java` declares `A.B` in the default package
 *  while `sbt-test/macros/macro-type-change-3/A/B.scala` declares `A.B` under `package A`. A scala-only
 *  scan called that FQN unique and scored 7 correct binds as WRONG FILE. Java declarations are scanned
 *  so uniqueness is a property of the CORPUS, not of the scanner. */
const javaFiles: string[] = []
function walk(d: string) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (e.name === ".git") continue
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".scala")) corpusFiles.push(p)
    else if (e.name.endsWith(".java")) javaFiles.push(p)
  }
}
walk(corpus)

/** Strip comments and string/char literals so `// import x` and a quoted `"class Y"` never parse as
 *  code. A hand scanner: scala's grammar is out of scope, the four declaration forms above are in. */
function strip(src: string): string {
  let out = ""
  let i = 0
  const n = src.length
  let state: "code" | "line" | "block" | "str" | "triple" = "code"
  let depth = 0
  while (i < n) {
    const c = src[i]!
    const d = src[i + 1]
    if (state === "code") {
      if (c === "/" && d === "/") { state = "line"; i += 2; continue }
      if (c === "/" && d === "*") { state = "block"; depth = 1; i += 2; continue }
      if (c === '"' && src[i + 1] === '"' && src[i + 2] === '"') { state = "triple"; i += 3; continue }
      if (c === '"') { state = "str"; i++; continue }
      out += c; i++; continue
    }
    if (state === "line") { if (c === "\n") { state = "code"; out += "\n" } i++; continue }
    if (state === "block") {
      if (c === "/" && d === "*") { depth++; i += 2; continue }
      if (c === "*" && d === "/") { depth--; i += 2; if (depth === 0) state = "code"; continue }
      if (c === "\n") out += "\n"
      i++; continue
    }
    if (state === "triple") {
      if (c === '"' && src[i + 1] === '"' && src[i + 2] === '"') { state = "code"; i += 3; continue }
      if (c === "\n") out += "\n"
      i++; continue
    }
    if (c === "\\") { i += 2; continue }
    if (c === '"') { state = "code"; i++ }
    else i++
  }
  return out
}

// ── C12: A SCOPED-ACCESS MODIFIER IS A MODIFIER (found by measuring ARM 3's own residue) ────────
//
// The modifier list above accepted `private ` / `protected ` as bare keywords and NOT their SCOPED
// spellings `private[scala] ` / `protected[this] `. Scala uses the scoped form for exactly the
// declarations an in-corpus library makes private-to-its-own-package, so the scanner silently failed
// to see them. Measured on scala3: `library/src/scala/runtime/PStatics.scala:19` is
// `private[scala] object PStatics`, so `scala.runtime.PStatics` was recorded as DECLARED-BY-NOBODY
// and the three genuine `import scala.runtime.PStatics.VM_MaxArraySize` rows were scored as ARM 3
// wrong bindings. **283 corpus declarations use a scoped modifier**, so this was not a one-file
// rounding error: every one of them was invisible to the declaration model that decides ARM 1's
// uniqueness, ARM 3's absence test and C8's prefix test.
//
// The fix admits an optional `[...]` qualifier after any access modifier. It is a STRICT SUPERSET of
// the old pattern (every line the old one matched, the new one matches), so it can only move rows
// from "undeclared" to "declared" — never the reverse — and the net effect on the wrong-rate is
// measured, not assumed.
const DECL_RE =
  /^(?:(?:final|sealed|abstract|private|protected|open|case|implicit|inline|transparent|erased|lazy)(?:\s*\[[^\]]*\])?\s+)*(class|trait|object|enum|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/

const byPath = new Map<string, FileRec>()
const declFiles = new Map<string, Set<string>>() // fqn -> set of declaring files
/** fqn -> its Decl rows, so `visible()` is a map lookup and not a scan of the whole corpus. */
const declByFqn = new Map<string, Decl[]>()
const decls: Decl[] = []

for (const f of corpusFiles) {
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { continue }
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  const lines = strip(text).split("\n")
  const rec: FileRec = {
    pkg: "", pkgPrefixes: [], decls: [], importedName: new Map(), alias: new Map(), wildcardPkgs: [],
  }
  const isPackageScala = path.basename(rel) === "package.scala"
  const pkgClauses: string[] = []
  const rawImports: string[] = []
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]!
    const pk = /^\s*package\s+([A-Za-z_][A-Za-z0-9_.]*)\s*(?:;|$)/.exec(line)
    if (pk) { pkgClauses.push(pk[1]!); continue }
    const pkObj = /^\s*package\s+object\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(line)
    if (pkObj) {
      const p = pkgClauses.join(".")
      const leaf = pkObj[1]!
      const d: Decl = { fqn: p ? `${p}.${leaf}` : leaf, leaf, pkg: p, kind: "package-object", file: rel, line: li + 1 }
      rec.decls.push(d)
      continue
    }
    const im = /^\s*import\s+(.+)$/.exec(line)
    if (im) { rawImports.push(im[1]!.trim()); continue }
    // TOP-LEVEL declarations only: an indented `class` is a member, and a member is not what an
    // import of the enclosing type names. EXCEPT in `package.scala`, where a top-level `def`/`val`/
    // `type` IS a member of the PACKAGE — `library/src/scala/compiletime/package.scala` line 50 is
    // `def uninitialized`, and `import scala.compiletime.uninitialized` names it at top level. This
    // was ARM 3's dominant remaining false positive (7 of its first 25 rows).
    if (line.length > 0 && !/^\s/.test(line)) {
      const tm = DECL_RE.exec(line)
      if (tm) {
        const p = pkgClauses.join(".")
        const leaf = tm[2]!
        rec.decls.push({ fqn: p ? `${p}.${leaf}` : leaf, leaf, pkg: p, kind: tm[1]!, file: rel, line: li + 1 })
      }
    }
    if (isPackageScala && line.length > 0 && !/^\s/.test(line)) {
      const mm = /^(?:(?:private|protected|final|implicit|inline|lazy|override)\s+)*(def|val|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(line)
      if (mm) {
        const p = pkgClauses.join(".")
        rec.decls.push({ fqn: p ? `${p}.${mm[2]!}` : mm[2]!, leaf: mm[2]!, pkg: p, kind: "package-member", file: rel, line: li + 1 })
      }
    }
  }
  rec.pkg = pkgClauses.join(".")
  const parts = rec.pkg ? rec.pkg.split(".") : []
  for (let i = parts.length; i >= 1; i--) rec.pkgPrefixes.push(parts.slice(0, i).join("."))
  rec.pkgPrefixes.push("")

  for (const raw of rawImports) {
    const clean = raw.replace(/\s+/g, "").replace(/;.*$/, "")
    if (!clean) continue
    if (clean.endsWith("._") || clean.endsWith(".*")) { rec.wildcardPkgs.push(clean.slice(0, -2)); continue }
    const brace = /^([A-Za-z_][A-Za-z0-9_.]*)\.\{(.+)\}$/.exec(clean)
    if (brace) {
      const base = brace[1]!
      for (const itemRaw of brace[2]!.split(",")) {
        const item = itemRaw.trim()
        const as = /^([A-Za-z_$][A-Za-z0-9_$]*)(?:=>([A-Za-z_$][A-Za-z0-9_$]*))?$/.exec(item)
        if (!as) continue
        rec.importedName.set(as[2] ?? as[1]!, `${base}.${as[1]!}`)
      }
      continue
    }
    const as = /^([A-Za-z_][A-Za-z0-9_.]*?)(?:=>([A-Za-z_$][A-Za-z0-9_$]*))?$/.exec(clean)
    if (!as) continue
    const full = as[1]!
    const last = full.split(".").pop()!
    if (as[2]) { rec.importedName.set(as[2], full); rec.alias.set(as[2], full); continue }
    if (/^[A-Z]/.test(last)) rec.importedName.set(last, full)
    else rec.alias.set(last, full)
  }

  byPath.set(rel, rec)
  for (const d of rec.decls) {
    decls.push(d)
    const s = declFiles.get(d.fqn) ?? new Set<string>()
    s.add(d.file)
    declFiles.set(d.fqn, s)
    const dd = declByFqn.get(d.fqn) ?? []
    dd.push(d)
    declByFqn.set(d.fqn, dd)
  }
}

/** The single file declaring this FQN, or null when undeclared or declared in several files. C3/C7. */
function uniqueDeclFile(fqn: string): string | null {
  const s = declFiles.get(fqn)
  if (!s || s.size !== 1) return null
  return [...s][0]!
}

// Java declarations (C10). Package + every class/interface/enum/record, NESTED ONES INCLUDED under
// their enclosing prefix, because `import a.A.B` names a nested type. A flat regex would have registered
// `class B` only as `B` and left `A.B` looking like a single-file scala declaration — which is exactly
// how the first version scored 6 correct binds as WRONG FILE.
const JAVA_TYPE = /\b(class|interface|enum|record|@interface)\s+([A-Za-z_$][A-Za-z0-9_$]*)/
for (const f of javaFiles) {
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { continue }
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  const body = strip(text)
  const pk = /^\s*package\s+([A-Za-z_][A-Za-z0-9_.]*)\s*;?/m.exec(body)
  const pkg = pk ? pk[1]! : ""
  const stack: string[] = []      // enclosing type names, innermost last
  let pending: string | null = null // a type name whose body has not opened yet
  let depth = 0
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!
    if (c === "{") {
      depth++
      if (pending) { stack.push(pending); pending = null }
      continue
    }
    if (c === "}") {
      if (stack.length > 0 && depth === stack.length) stack.pop()
      depth--
      continue
    }
    if (c === "<" || c === "(") continue
    if (/[A-Za-z_$@]/.test(c)) {
      const head = body.slice(i, i + 160)
      const m = JAVA_TYPE.exec(head)
      if (m) {
        const leaf = m[2]!
        const enclosing = [pkg, ...stack].filter((x) => x.length > 0).join(".")
        const fqn = enclosing ? `${enclosing}.${leaf}` : leaf
        const set = declFiles.get(fqn) ?? new Set<string>()
        set.add(rel)
        declFiles.set(fqn, set)
        pending = leaf
        i += m.index + m[0].length - 1
      }
    }
  }
}

// ── store side ───────────────────────────────────────────────────────────────────────────────────
const IMPORTS = db
  .prepare(
    `SELECT r.id, r.target_external te, r.target_symbol_id tsid, r.line_number ln,
            json_extract(r.metadata,'$.isExternalTarget') isext,
            json_extract(r.metadata,'$.externalReason') extreason,
            f.relative_path srcfile
       FROM brain_relationship r
       LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
       LEFT JOIN brain_file   f ON f.id = s.file_id
      WHERE r.relationship_type = 'imports'`,
  )
  .all() as any[]

/** C1: the source file, from the joined symbol's file or from the file-level row id. */
function rowFile(r: any): string {
  if (typeof r.srcfile === "string" && r.srcfile.length > 0) return r.srcfile
  const m = /:rel:file:(.+):imports:\d+$/.exec(String(r.id ?? ""))
  if (!m) return ""
  const body = m[1]!
  const t = String(r.te ?? "")
  const cut = body.length - t.length - 1
  if (cut > 0 && body.slice(cut + 1) === t) return body.slice(0, cut)
  return body
}

const EXTENDS = db
  .prepare(
    `SELECT r.id, r.target_external te, r.target_symbol_id tsid, r.line_number ln,
            json_extract(r.metadata,'$.isExternalTarget') isext,
            json_extract(r.metadata,'$.externalReason') extreason,
            f.relative_path srcfile
       FROM brain_relationship r
       LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
       LEFT JOIN brain_file   f ON f.id = s.file_id
      WHERE r.relationship_type = 'extends'`,
  )
  .all() as any[]

/** symbol id -> {name, file}: C2 needs the FILE a bound symbol lives in. */
const symInfo = new Map<string, { name: string; file: string }>()
for (const s of db
  .prepare(`SELECT s.id, s.name, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id`)
  .all() as any[]) {
  symInfo.set(s.id, { name: s.name, file: s.p })
}
const boundSym = (tsid: any) =>
  typeof tsid === "string" && tsid.length > 0 ? symInfo.get(tsid) ?? null : null

// ── VERDICT-MODE HELPERS (per-row ok | wrong | unverifiable) ─────────────────────────────────────
// The falsifier plants two things: a target repointed at a differently-named declaration (store copy)
// and the cited source line blanked (corpus copy). For either to be observable the verdict must read
// the corpus line and the bound symbol's identity, not merely `target_symbol_id IS NOT NULL`. The
// scoring counters above are NOT touched by this block; it only records a verdict per decided row.
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
const decide = (rid: string, v: Verdict): void => { verdicts[rid] = v }
/** Character-scan word match (no regex literal, lane rule): `name` occurs in `line` bounded by
 *  non-identifier characters, so `C` does not match inside `Cat` or `_C`. */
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
const linesByFile = new Map<string, string[] | null>()
function sourceLines(rel: string): string[] | null {
  if (!linesByFile.has(rel)) {
    try { linesByFile.set(rel, fs.readFileSync(path.join(corpus, rel), "utf8").split("\n")) }
    catch { linesByFile.set(rel, null) }
  }
  return linesByFile.get(rel)!
}
/** The cited source line, or null when the file/line cannot be read. */
function citedLine(rel: string, ln: any): string | null {
  const n = Number(ln)
  if (!rel || !Number.isFinite(n) || n < 1) return null
  const ls = sourceLines(rel)
  if (!ls || n > ls.length) return null
  return ls[n - 1]!
}
const lineBlank = (rel: string, ln: any): boolean => {
  const raw = citedLine(rel, ln)
  return raw === null || raw.trim() === ""
}
/** The import STATEMENT starting at the cited line: a multi-line `import java.io.{` brace group has
 *  its member names on the following lines, so join until the closing `}` (bounded). Returns null when
 *  the cited line is missing/blank — the cited line itself is what must be non-blank and is what a
 *  plant-text blanks. */
function importStatement(rel: string, ln: any): string | null {
  const first = citedLine(rel, ln)
  if (first === null || first.trim() === "") return null
  const open = first.indexOf("{")
  if (open < 0 || first.indexOf("}", open) >= 0) return first
  const ls = sourceLines(rel)
  if (!ls) return first
  const start = Number(ln) - 1
  let st = first
  let k = start
  while (k + 1 < ls.length && k - start < 40) {
    k++
    st += "\n" + ls[k]
    if (ls[k]!.indexOf("}") >= 0) break
  }
  return st
}
/** The extends STATEMENT starting at the cited line: `object O extends` followed by the base on the
 *  next line (e.g. tests/pos/i9213.scala:6) joins the comma-continued lines, bounded. Returns null
 *  when the cited line is missing/blank — the cited line itself is what must be non-blank (plant-text). */
function extendsStatement(rel: string, ln: any): string | null {
  const first = citedLine(rel, ln)
  if (first === null || first.trim() === "") return null
  const ls = sourceLines(rel)
  if (!ls) return first
  const start = Number(ln) - 1
  let st = first
  let k = start
  if (st.trimEnd().endsWith("extends")) {
    while (k + 1 < ls.length && k - start < 15) {
      k++
      const l = ls[k]!
      st += "\n" + l
      if (!l.trimEnd().endsWith(",")) break
    }
  }
  return st
}

type Offender = { target: string; src: string; line: any; detail: string }
const arm1Off: Offender[] = []
/** ARM 1's SERIOUS half: a bind into a file that does not declare the imported FQN (C2). Kept in its
 *  own buffer so a crowd of "not bound" rows cannot hide it from the printed report. */
const arm1WrongOff: Offender[] = []
const arm2Off: Offender[] = []
const arm3Off: Offender[] = []

let arm1 = 0, arm1Unbound = 0, arm1WrongFile = 0, arm1Un = 0
let arm2 = 0, arm2Miss = 0, arm2Un = 0
let arm3 = 0, arm3Wrong = 0, arm3Un = 0
/** ARM 4: bound-to-a-symbol while also stamped external. */
let arm4 = 0, arm4Contradicted = 0, arm4Un = 0, arm4LeafMismatch = 0
const arm4Off: Offender[] = []
/** C9's disclosed, NOT-SCORED population: package specifiers a lowercase leaf marks as a package. */
const lowercasePlatformBindings: Offender[] = []
/** C4's disclosed, NOT-SCORED population. */
let platformDeclaredNotScored = 0
let bareSpecifierUndecidable = 0

// ── ARM 1 + ARM 3 ───────────────────────────────────────────────────────────────────────────────
for (const r of IMPORTS) {
  const src = rowFile(r)
  const te = String(r.te ?? "")
  if (te === "") { arm1Un++; continue }
  // the row's source must be a .scala file: this oracle adjudicates the scala lane only
  if (!/\.scala$/.test(src)) { arm1Un++; continue }
  if (te.endsWith("._") || te.endsWith(".*")) { arm1Un++; continue } // wildcard: names a package, not a type

  // ARM 4 (an INDEPENDENT instrument, not a fourth question about the corpus): a row the store BINDS to a
  // project symbol must not simultaneously carry an external claim. Both facts are on ONE row, so this
  // arm needs no corpus model at all — it cannot share the corpus scanner's blind spots.
  // MEASURED, and it is the sharpest finding of this oracle: 796 imports rows are bound AND stamped
  // `isExternalTarget: true`, every one of them platform-rooted. `import scala.util.Try` is bound to
  // `library/src/scala/util/Try.scala:Try` and ALSO carries `externalReason: "scala-stdlib"` with the
  // proof "the admitted corpus cannot declare [scala] ... and the file declares no symbol of that
  // spelling" — while the bound symbol sits in that very hierarchy. A row cannot be both resolved and
  // absent.
  if (isPlatformRoot(te) && boundSym(r.tsid) && r.isext === 1) {
    arm4++
    // C11: the bound symbol must at least bear the imported LEAF. `scala.quoted.staging` bound to a
    // constant named `staging` in `.../config/Printers.scala` is a leaf-name collision, not a resolved
    // row, so the "bound AND external" contradiction does not apply to it — it belongs to ARM 3's class.
    // Measured: 84 of 796 such rows are leaf collisions; excluding them is not a discount, it is
    // putting them in the arm that describes them.
    const leafWanted = te.slice(te.lastIndexOf(".") + 1)
    if (boundSym(r.tsid)!.name !== leafWanted) { arm4LeafMismatch++; arm4Un++; continue }
    if (r.extreason === "scala-stdlib" || r.extreason === "builtin-lib-type") {
      // decided: the claim's own proof text is falsified by the row's own binding
      arm4Contradicted++
      if (arm4Off.length < 20) {
        const bb = boundSym(r.tsid)!
        arm4Off.push({ target: te, src, line: r.ln, detail: `bound ${bb.name} @ ${bb.file} AND externalReason=${r.extreason}` })
      }
      // verdict mode: an ARM 4 contradiction is WRONG; a blank/missing cited line is unverifiable, never ok.
      decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
    } else {
      arm4Un++
    }
  }

  // C8: A NESTED TYPE IS DECLARED IF ITS LONGEST DECLARED PREFIX IS. `scala.Tuple.IsMappedBy` names a
  // member of `trait Tuple` (`library/src/scala/Tuple.scala:276`); my scanner records top-level
  // declarations only, so the full FQN is absent while its owner is present. The store bound those rows
  // to the member symbol — CORRECTLY — and the first version scored them as wrong bindings.
  const hasDeclaredPrefix = (fqn: string): boolean => {
    const segs = fqn.split(".")
    for (let i = segs.length - 1; i >= 2; i--) if (declFiles.has(segs.slice(0, i).join("."))) return true
    return false
  }
  // C9: A LOWERCASE LEAF NAMES A PACKAGE, NOT A TYPE. `import java.lang` / `import java.util.concurrent`
  // are package imports; a type-only declaration model cannot decide package membership, so these are
  // DISCLOSED and not scored rather than guessed. (They are not clean: the store binds `java.lang` to a
  // class `lang` declared by `tests/pos/t11788b/java.java` under package `p`. That is a real mis-bind the
  // oracle can SEE but cannot yet PROVE, and a lead should look at it.)
  const leafSeg = te.slice(te.lastIndexOf(".") + 1)
  if (!/^[A-Z]/.test(leafSeg) && !declFiles.has(te)) {
    if (isPlatformRoot(te) && boundSym(r.tsid)) {
      const bb = boundSym(r.tsid)!
      lowercasePlatformBindings.push({ target: te, src, line: r.ln, detail: `bound -> ${bb.name} @ ${bb.file}` })
    }
    arm1Un++
    continue
  }
  // ARM 3 — a platform FQN the corpus does not declare must not be bound (C5/C6/C8).
  if (isPlatformRoot(te) && !declFiles.has(te) && !hasDeclaredPrefix(te)) {
    arm3++
    const b = boundSym(r.tsid)
    if (b) {
      arm3Wrong++
      if (arm3Off.length < 25) {
        arm3Off.push({ target: te, src, line: r.ln, detail: `bound -> ${b.name} @ ${b.file}` })
      }
      // verdict mode: a bind into the corpus is WRONG; a blank/missing cited line is unverifiable, never ok.
      decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
    } else {
      // verdict mode: an unbound control row is OK only when its cited import statement actually names
      // the absent leaf (a multi-line brace group is joined, bounded, to its closing brace).
      const raw3 = importStatement(src, r.ln)
      if (raw3 === null) decide(r.id, "unverifiable")
      else if (!wordOccurs(raw3, leafSeg)) decide(r.id, "wrong")
      else decide(r.id, "ok")
    }
    continue
  }

  // C3: a bare specifier is not a name a corpus-wide index can adjudicate.
  if (!te.includes(".")) { bareSpecifierUndecidable++; arm1Un++; continue }

  const declFile = uniqueDeclFile(te)
  if (declFile === null) { arm1Un++; continue }

  // C4: the corpus declares this FQN, but under a platform root -> the ledger's adjudicated class.
  if (isPlatformRoot(te)) { platformDeclaredNotScored++; continue }

  // ARM 1 — the corpus HAS this declaration, in exactly one file. The row must bind into THAT file.
  arm1++
  const b = boundSym(r.tsid)
  if (!b) {
    arm1Unbound++
    if (arm1Off.length < 25) {
      arm1Off.push({ target: te, src, line: r.ln, detail: `NOT bound · declared in ${declFile}` })
    }
    decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
  } else if (b.file !== declFile) {
    arm1WrongFile++
    if (arm1WrongOff.length < 40) {
      arm1WrongOff.push({ target: te, src, line: r.ln, detail: `declared in ${declFile} · bound ${b.name} @ ${b.file}` })
    }
    decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
  } else {
    // Verdict mode: the cited import statement must be non-blank and name the imported leaf, and the
    // bound symbol must BE a declaration carrying that leaf (a repointed target is a different name
    // -> wrong). A multi-line brace group is joined to its closing brace; the cited line is what must
    // be non-blank (a plant-text blanks it).
    const raw1 = importStatement(src, r.ln)
    if (raw1 === null) decide(r.id, "unverifiable")
    else if (!wordOccurs(raw1, leafSeg)) decide(r.id, "wrong")
    else if (b.name !== leafSeg) decide(r.id, "wrong")
    else decide(r.id, "ok")
  }
}

// ── ARM 2 ───────────────────────────────────────────────────────────────────────────────────────
/** resolve a written type name against what THIS file can see (C7). */
function visible(rec: FileRec, written: string): Decl[] {
  const clean = written.replace(/\[.*$/, "").replace(/\s+/g, "")
  if (!clean || /[^A-Za-z0-9_$.]/.test(clean) || /^(super|this)$/.test(clean)) return []
  const segs = clean.split(".")
  if (segs.some((s) => s === "" )) return []
  const first = segs[0]!
  const out: Decl[] = []
  for (const d of rec.decls) if (d.leaf === first && (segs.length === 1 || d.fqn.endsWith(clean))) out.push(d)
  if (segs.length === 1) {
    for (const p of rec.pkgPrefixes) out.push(...(declListOf(p ? `${p}.${clean}` : clean)))
    const imp = rec.importedName.get(clean)
    if (imp) out.push(...declListOf(imp))
    for (const wp of rec.wildcardPkgs) out.push(...declListOf(`${wp}.${clean}`))
  } else {
    out.push(...declListOf(clean))
    for (const p of rec.pkgPrefixes) out.push(...declListOf(p ? `${p}.${clean}` : clean))
    const aliasTarget = rec.importedName.get(first) ?? rec.alias.get(first)
    if (aliasTarget) out.push(...declListOf(`${aliasTarget}.${segs.slice(1).join(".")}`))
  }
  const uniq = new Map<string, Decl>()
  for (const d of out) uniq.set(d.fqn, d)
  return [...uniq.values()]
}
const declListOf = (fqn: string): Decl[] => declByFqn.get(fqn) ?? []

for (const r of EXTENDS) {
  const src = typeof r.srcfile === "string" ? r.srcfile : ""
  if (!/\.scala$/.test(src)) { arm2Un++; continue }
  const rec = byPath.get(src)
  if (!rec) { arm2Un++; continue }
  const te = String(r.te ?? "").replace(/\[.*$/, "").replace(/\s+/g, "")
  if (te === "") { arm2Un++; continue }
  // a platform-rooted target is consumed as an artifact — C4's class again, not scored here
  if (isPlatformRoot(te) && !declFiles.has(te)) { arm2Un++; continue }
  const cands = visible(rec, te)
  if (cands.length !== 1) { arm2Un++; continue } // zero: not a corpus declaration · many: C7 undecidable
  const want = cands[0]!
  // a platform-rooted target the corpus DOES declare is C4's adjudicated class, not scored
  if (isPlatformRoot(want.fqn)) { platformDeclaredNotScored++; continue }
  arm2++
  const b = boundSym(r.tsid)
  const leaf = want.leaf
  if (!b) {
    arm2Miss++
    if (arm2Off.length < 25) {
      arm2Off.push({ target: te, src, line: r.ln, detail: `declared ${want.fqn} @ ${want.file} · extends NOT bound` })
    }
    decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
  } else if (b.name !== leaf) {
    arm2Miss++
    if (arm2Off.length < 25) {
      arm2Off.push({ target: te, src, line: r.ln, detail: `MIS-BIND leaf ${leaf} -> ${b.name} @ ${b.file}` })
    }
    decide(r.id, lineBlank(src, r.ln) ? "unverifiable" : "wrong")
  } else {
    // Verdict mode: the cited extends statement must be non-blank and name the base's leaf (a
    // multi-line `object O extends\n  C(...)` joins its continuation, bounded). The bound symbol's
    // name is already the baseline check `b.name !== leaf`; a repoint to another name lands there as
    // arm2Miss before this branch, and a repoint at a different-named declaration is wrong either way.
    const raw2 = extendsStatement(src, r.ln)
    if (raw2 === null) decide(r.id, "unverifiable")
    else if (!wordOccurs(raw2, leaf)) decide(r.id, "wrong")
    else decide(r.id, "ok")
  }
}

const decided = arm1 + arm2 + arm3 + arm4Contradicted
const wrong = arm1Unbound + arm1WrongFile + arm2Miss + arm3Wrong + arm4Contradicted
const rate = decided === 0 ? NaN : (wrong / decided) * 100

console.log(`scala source oracle over ${corpus}`)
console.log(`  WINDOW: COMPLETE — ${corpusFiles.length} of ${corpusFiles.length} .scala files scanned, no sample and no cap`)
console.log(`  corpus: ${corpusFiles.length} .scala files · ${decls.length} top-level declarations · ${declFqnCount()} distinct FQNs`)
console.log(`  store : ${IMPORTS.length} imports rows · ${EXTENDS.length} extends rows`)
console.log(`  ARM 1 plant-target : ${arm1} decided · ${arm1Unbound} NOT bound · ${arm1WrongFile} bound into the WRONG file`)
console.log(`  ARM 2 plant-plant  : ${arm2} decided · ${arm2Miss} visible-in-corpus extends not bound`)
console.log(`  ARM 3 control-open : ${arm3} decided · ${arm3Wrong} WRONGLY bound to a project symbol`)
console.log(`  ARM 4 self-contradiction: ${arm4Contradicted} decided · ${arm4Contradicted} rows whose bound symbol matches the imported leaf AND that are stamped external`)
console.log(`         (excluded from ARM 4: ${arm4LeafMismatch} rows where the bind is a leaf-name collision — ARM 3's class, not a contradiction)`)
console.log(`  undecidable (excluded, never folded in): ${arm1Un + arm2Un}  (of which ${bareSpecifierUndecidable} bare specifiers)`)
console.log(`  disclosed, NOT SCORED (LEDGER §1.61's adjudicated class): ${platformDeclaredNotScored} platform-rooted imports/extends naming a corpus declaration`)
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"}`)
if (lowercasePlatformBindings.length > 0) {
  console.log(`  DISCLOSED, NOT SCORED (C9): ${lowercasePlatformBindings.length} lowercase-leaf platform specifiers name a PACKAGE and are bound to a project symbol:`)
  for (const o of lowercasePlatformBindings.slice(0, 10)) console.log(`    ${o.target}  <- ${o.src}:${o.line}  ${o.detail}`)
}
for (const [label, off] of [["ARM 4", arm4Off], ["ARM 1 (not bound)", arm1Off], ["ARM 1 (WRONG FILE)", arm1WrongOff], ["ARM 2", arm2Off], ["ARM 3", arm3Off]] as const) {
  if (off.length === 0) { console.log(`  ${label}: no offending rows`); continue }
  console.log(`  ${label} offending rows (first ${off.length}):`)
  for (const o of off) console.log(`    ${o.target}  <- ${o.src}:${o.line}  ${o.detail}`)
}
console.log(
  decided >= 500
    ? `  VERDICT: quotable — ${decided} decided rows meets the >=500 floor`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the plan requires >=500`,
)
function declFqnCount(): number { return declFiles.size }
if (verdictsPath) fs.writeFileSync(verdictsPath, JSON.stringify(verdicts), "utf8")
db.close()
process.exit(0)
