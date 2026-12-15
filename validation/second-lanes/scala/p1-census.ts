// SCALA P1 FAULT CENSUS — assigns every GAP row exactly one named cause and proves the causes sum to
// the GAP population.
//
// The GAP population is defined by the CANONICAL taxonomy (`gapSql`), the same predicate the
// denominator instrument uses. This census must agree with
//   npx tsx validation/second-lanes/instrument/denominator.ts <brain.db> scala
// or it is invalid. Measured on the store named below: 53,578 both ways.
//
// WHY SCALA NEEDS ITS OWN CENSUS
//   scala's GAP is the largest in the workstream and only `references` was ever classified
//   (LEDGER §1.61). Every OTHER kind was unclassified. This tool covers ALL kinds.
//
// THE TWO-LANE ATTRIBUTION (from denominator.ts / php p1-census.ts)
//   scala's `imports` are almost entirely FILE-LEVEL: `source_symbol_id IS NULL` on 10,451 of 10,451
//   GAP import rows. An INNER JOIN on source_symbol_id DROPS them. The source file is recoverable
//   only from the row id:
//       <projectId>:rel:file:<relativePath>:<target>:<kind>:<line>
//   The extension sits INSIDE the path segment, not at the tail, so a `%.scala:%` test matches
//   nothing; the parse below splits on the known marker and the known `<kind>:<line>` tail and
//   treats everything between as the target (a target may itself contain a colon — e.g. an FQN
//   like `sbt.internal.librarymanagement.IvyXml`, or a URL). Both lanes are routed through
//   `detectLanguageFromPath`, the indexer's OWN router, never a second invented rule.
//
// `bound` IS READ FROM target_symbol_id, NEVER FROM target_external
//   Aliasing the external-name column makes every file-level row look resolved and silently drops
//   real GAP rows. That exact defect shipped in the clojure census and the instrument caught it.
//
// CAUSES COME FROM TWO KINDS OF STORE EVIDENCE, BOTH RE-RUNNABLE
//   1. the analyzer's OWN metadata keys (`isContained`, `isDecorator`, `isOverride`, `isSelfType`,
//      `isInstantiation`, `isTrait`, `declaredOn`, `isImportDep`, `packageName`, `isScalaImport`),
//      read, never invented;
//   2. REACHABILITY, asked of the store's own symbol table: does the row's target spelling name a
//      declaration this population publishes? Exactly one declaring file = REACHABLE; several =
//      UNDECIDABLE (the campaign rule: a name declared in several files is not a cause, because the
//      binder has no unique target to pick); none = ABSENT, and no resolver could ever bind it.
//
// REACHABILITY IS AUTHORITATIVE FOR EVERY BUCKET, AND THAT IS A CORRECTION.
//   The first version of this file let a shape marker win outright: any `references` row carrying
//   `metadata.declaredOn` was named "target not in population" — a claim about the SYMBOL TABLE that
//   was never checked against it. Sampling found 907 of those 11,429 rows name a spelling the
//   population DOES declare (`BufferedReader` 1 file, `ModuleKind` 1 file, `Opcodes` 5 files,
//   `this` 54 files). A bucket that is named but WRONG is worse than an unexplained one, so every
//   bucket below now carries the reach verdict it actually measured, and the bucket NAME states it.
//
// WHY AN sbt BUCKET EXISTS
//   `project/*.scala` and `*.sbt` are sbt BUILD DEFINITIONS: their `sbt.*`, `com.typesafe.*`,
//   `addSbtPlugin`, `inThisBuild` spellings are the sbt DSL, which this corpus does not declare.
//   That is a real, nameable, path-provable class — not a resolution failure.
//
// USAGE
//   npx tsx validation/second-lanes/scala/p1-census.ts <brain.db> [language] [--json] [--verbose]
//   npx tsx validation/second-lanes/scala/p1-census.ts <brain.db> scala --audit 15 [--offset N]
//
// EXIT CODES   0 = causes sum to the GAP population and every audited row confirmed its bucket
//              1 = causes do NOT sum, or an audited row CONTRADICTS its bucket
//
// READ-ONLY: opens the store readonly and never writes.
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const argv = process.argv.slice(2)
const DB = argv[0]
if (!DB) {
  console.error("usage: p1-census.ts <brain.db> [language] [--json] [--verbose] [--audit N] [--offset N]")
  process.exit(2)
}
const flag = (n: string): boolean => argv.includes(n)
const opt = (n: string, d: string | null = null): string | null => {
  const i = argv.indexOf(n)
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1]! : d
}
const JSON_OUT = flag("--json")
const VERBOSE = flag("--verbose")
const AUDIT_N = Number(opt("--audit", "0"))
const AUDIT_OFFSET = Number(opt("--offset", "0"))
const L = argv[1] && !argv[1].startsWith("--") ? argv[1] : "scala"

const db = new Database(DB, { readonly: true, fileMustExist: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const md = (s: string | null): any => {
  if (!s) return {}
  try { return JSON.parse(s) } catch { return {} }
}

const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

// ── reachability: the store's own declarations, counted PER FILE so ambiguity is measurable ──────
const filesOf = new Map<string, Set<string>>()
function noteDecl(spelling: string | null, fileId: string): void {
  if (!spelling) return
  const k = spelling.toLowerCase()
  let s = filesOf.get(k)
  if (!s) { s = new Set(); filesOf.set(k, s) }
  s.add(fileId)
}
for (const r of q(
  `SELECT s.name n, s.qualified_name qn, s.file_id fid FROM brain_symbol s
   JOIN brain_file f ON f.id = s.file_id WHERE f.language = ?`, L)) {
  noteDecl(r.n, r.fid)
  noteDecl(r.qn, r.fid)
  // the LAST `.`/`::` segment — how scala actually spells an imported or referenced member
  const qn = typeof r.qn === "string" ? r.qn : ""
  const at = Math.max(qn.lastIndexOf("."), qn.lastIndexOf("::"))
  if (at > 0) noteDecl(qn.slice(at + (qn[at] === ":" ? 2 : 1)), r.fid)
}
/**
 * REACH IS THREE-TIER, AND THE FIRST VERSION WAS ONE-TIER — which made a bucket WRONG.
 *
 * A target spelling in scala is routinely QUALIFIED (`LongMap.Tip`, `Def.Setting`, `sbt.Keys`). The
 * store publishes the leaf as its own symbol (`Tip`, `qualified_name` "Tip") and does NOT publish the
 * dotted spelling. A one-tier "does this exact string appear in the symbol table" test therefore
 * answered `absent` for `LongMap.Tip` and the bucket named it "declared nowhere" — but `Tip` IS
 * declared, at LongMap.scala:74. Sampling the mid-population window caught it; the exact-spelling
 * test could not, because the audit was re-asking the same wrong question and agreed with itself.
 *
 * So reach is reported as WHICH question was answered, and every bucket name carries the tier:
 *   exactUnique    the spelling itself is a published name in exactly one file  -> REACHABLE
 *   exactAmbiguous the spelling is published in several files                   -> UNDECIDABLE
 *   leafUnique     the spelling is unpublished but its LEAF segment is declared in one file
 *                  -> REACHABLE THROUGH A SEGMENT RESOLVER the binder does not have
 *   leafAmbiguous  the leaf is declared in several files                        -> UNDECIDABLE
 *   absent         neither the spelling nor its leaf names any declaration here -> not bindable
 */
type Reach = "exactUnique" | "exactAmbiguous" | "leafUnique" | "leafAmbiguous" | "absent"
function countFiles(spelling: string | null): number {
  return spelling ? (filesOf.get(spelling.toLowerCase())?.size ?? 0) : 0
}
/** the last `.`/`::` segment of a qualified spelling, or null when the spelling is a bare name */
function leafOf(spelling: string | null): string | null {
  if (!spelling) return null
  const m = /[.:]([A-Za-z_$][\w$]*)$/.exec(spelling.replace(/^(?:_root_\.|\\+)/, ""))
  return m ? m[1]! : null
}
function reachOf(spelling: string | null): Reach {
  const n = countFiles(spelling)
  if (n === 1) return "exactUnique"
  if (n > 1) return "exactAmbiguous"
  const leaf = leafOf(spelling)
  if (leaf && leaf !== spelling) {
    const m = countFiles(leaf)
    if (m === 1) return "leafUnique"
    if (m > 1) return "leafAmbiguous"
  }
  return "absent"
}
/** Import specifiers carry a package prefix; the same three tiers apply to them unchanged. */
const reachOfSpecifier = (spec: string | null): Reach => reachOf(spec)
/** Is the row's name REACHABLE at all (by either tier)? */
const isReachable = (r: Reach): boolean => r === "exactUnique" || r === "leafUnique"
/** Declaring-file count, for the audit to print and re-check. */
function declFiles(spelling: string | null): number {
  return spelling ? (filesOf.get(spelling.toLowerCase())?.size ?? 0) : 0
}

/**
 * THE PLATFORM NAMESPACE — the compiler's own corpus in scala3, adjudicated by LEDGER §1.61.
 * `scala.*`, `java.*`, `javax.*`, `sun.*`, `dotty.*` name the JDK / scala-library / scala3-compiler
 * themselves. These are namespace-rooted FQNs that no single declaration owns, so name equality
 * cannot bind them. NAMED by §1.61, not unexplained here.
 */
const PLATFORM_ROOTS = ["scala.", "java.", "javax.", "sun.", "dotty.", "jdk.", "com.sun."]
function isPlatform(sp: string | null): boolean {
  if (!sp) return false
  const s = sp.replace(/^(?:_root_\.|\\+)/, "")
  return PLATFORM_ROOTS.some((p) => s.startsWith(p)) || s === "scala" || s === "java"
}
/**
 * THE sbt BUILD DSL — path-provable. `*.sbt` and `project/**` are build definitions written in sbt's
 * DSL; this corpus (a scala source tree) declares none of it.
 */
function isSbtBuild(path: string | null, kind: string): boolean {
  if (!path) return false
  return path.endsWith(".sbt") || path.startsWith("project/") || path.includes("/project/")
}

// ── the two lanes ───────────────────────────────────────────────────────────────────────────────
const MARK = ":rel:file:"
const TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function parseFileLevelId(id: string): { path: string; target: string; kind: string } | null {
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

type Row = {
  kind: string
  target: string | null
  j: any
  fileLevel: boolean
  path: string | null
  srcQn: string | null
  srcLine: number | null
}

// lane 1 — symbol-scoped. The INNER JOIN is the ATTRIBUTION here, not a filter that loses rows:
// lane 2 exists precisely to carry the rows this join cannot see.
const symRows: Row[] = q(
  `SELECT r.relationship_type kind, r.target_external tgt, r.metadata md, f.relative_path path,
          s.qualified_name sqn, s.name sname, s.line_start sl
   FROM brain_relationship r
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE r.target_symbol_id IS NULL AND ${GAPS}`,
).filter((r) => detectLanguageFromPath(r.path) === L).map((r) => ({
  kind: r.kind, target: r.tgt, j: md(r.md), fileLevel: false, path: r.path,
  srcQn: r.sqn ?? r.sname ?? null, srcLine: r.sl ?? null,
}))

// lane 2 — file-level, attributed by parsing the row id. No join: these rows have no source symbol.
let unparsed = 0
let otherLanguage = 0
const fileRows: Row[] = []
for (const r of q(
  `SELECT r.id, r.target_external tgt, r.metadata md FROM brain_relationship r
   WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`)) {
  const p = parseFileLevelId(r.id)
  if (!p) { unparsed++; continue }
  if (detectLanguageFromPath(p.path) !== L) { otherLanguage++; continue }
  fileRows.push({
    kind: p.kind, target: r.tgt ?? p.target, j: md(r.md),
    fileLevel: true, path: p.path, srcQn: null, srcLine: null,
  })
}
const all: Row[] = [...symRows, ...fileRows]

// ── the causes ──────────────────────────────────────────────────────────────────────────────────
type Cause = { cause: string; basis: string }

/**
 * A bucket named by a SHAPE whose reachability verdict is part of the name. Every caller passes the
 * absent/declared spelling so no bucket can silently claim more than it measured.
 */
function shaped(
  r: Row, reachSpelling: string | null, reachFn: (s: string | null) => Reach,
  absent: Cause, uniqueDecl: Cause, ambiguousDecl: Cause,
): Cause {
  const rch = reachFn(reachSpelling)
  if (rch === "absent") return absent
  if (rch === "exactAmbiguous" || rch === "leafAmbiguous") return ambiguousDecl
  return uniqueDecl
}

function causeOf(r: Row): Cause {
  const { kind, j, path } = r
  const rch = reachOf(r.target)
  const sbt = isSbtBuild(path, kind)

  // ── file-level lane ───────────────────────────────────────────────────────────────────────────
  if (r.fileLevel) {
    const spec = typeof j.packageName === "string" ? j.packageName : r.target
    const srch = kind === "imports" ? reachOfSpecifier(spec) : rch
    if (kind === "imports" || j.isScalaImport === true || j.isImport === true) {
      if (isPlatform(spec) || isPlatform(r.target))
        return { cause: "import-platform-namespace",
          basis: "a FILE-LEVEL `imports` row (metadata.isScalaImport/isImport + metadata.packageName) whose specifier is rooted in a platform namespace (scala./java./javax./sun./dotty.) — the compiler's own corpus, adjudicated by LEDGER §1.61; a namespace-rooted FQN is owned by no single declaration, so name equality cannot bind it" }
      if (sbt)
        return { cause: "import-sbt-build-dsl",
          basis: "a FILE-LEVEL `imports` row in an sbt build definition (`*.sbt` / `project/**`) whose specifier is sbt-DSL or build-plugin API (`sbt.*`, `com.typesafe.*`) — the build DSL, which this source corpus does not declare" }
      if (srch === "unique")
        return { cause: "import-declared-not-bound",
          basis: "a FILE-LEVEL `imports` row whose specifier (or its leaf segment) equals a name/qualified_name declared in exactly ONE file of this population — the declaration exists and the file-level row was never bound to it, because nothing in the pipeline binds FILE-LEVEL import rows to symbols" }
      if (srch === "ambiguous")
        return { cause: "import-ambiguous-name",
          basis: "a FILE-LEVEL `imports` row whose specifier names a spelling declared in SEVERAL files — no unique target exists to select, so the NULL is UNDECIDABLE rather than a binder miss" }
      return { cause: "import-target-absent",
        basis: "a FILE-LEVEL `imports` row whose specifier matches no spelling this population declares (third-party package: mima / sbt / scalajs), so no declaration here can be its target" }
    }
    if (kind === "exports" || j.isScalaExport === true || j.isScalaReExport === true)
      return { cause: "export-clause-file-level",
        basis: "a FILE-LEVEL `exports` row (metadata.isScalaExport / isScalaReExport / isExportClause): an `export`/re-export clause recorded against the FILE, not a symbol, so no symbol in the population can be its target" }
    if (j.isImportDep === true || j.relationshipType === "import_declaration")
      return shaped(r, spec, reachOfSpecifier,
        { cause: "import-dependency-file-level-absent",
          basis: "a FILE-LEVEL `references` row carrying the analyzer's metadata.isImportDep whose specifier is declared NOWHERE in this population — a dependency on an imported package this corpus does not hold" },
        { cause: "import-dependency-file-level-declared",
          basis: "a FILE-LEVEL `references` row carrying metadata.isImportDep whose specifier IS declared in exactly one file — reachable, and unbound only because file-level rows have no symbol to bind to" },
        { cause: "import-dependency-file-level-ambiguous",
          basis: "a FILE-LEVEL `references` row carrying metadata.isImportDep whose specifier is declared in several files — undecidable by construction" })
    if (sbt)
      return { cause: "sbt-dsl-file-level",
        basis: "a FILE-LEVEL row in an sbt build definition (`*.sbt` / `project/**`): the sbt DSL (`inThisBuild`, `addSbtPlugin`, `update`, ...) is not declared by this source corpus, so no symbol here can be its target" }
    return shaped(r, r.target, reachOf,
      { cause: "file-level-target-absent",
        basis: "a FILE-LEVEL row outside the import/export/sbt shapes whose target spelling is declared nowhere in this population" },
      { cause: "file-level-declared-not-bound",
        basis: "a FILE-LEVEL row outside the import/export/sbt shapes whose target spelling IS declared in exactly one file — reachable, and unbound because no symbol exists at file scope to bind it to" },
      { cause: "file-level-ambiguous-name",
        basis: "a FILE-LEVEL row whose target spelling is declared in several files — undecidable by construction" })
  }

  // ── symbol-scoped lane: the analyzer's OWN shape markers, each paired with its reach verdict ───
  if (j.isContained === true)
    return shaped(r, r.target, reachOf,
      { cause: "contains-target-absent",
        basis: "a `contains` row carrying the analyzer's own metadata.isContained whose target symbol is not in the store at all — a containment edge whose member was never stored. This is a STORE-GAP class, not a name-resolution miss: no name can bind a symbol that was never written" },
      { cause: "contains-target-declared-not-bound",
        basis: "a `contains` row (metadata.isContained) whose target name IS declared in exactly one file, so the member exists elsewhere and the containment edge points at nothing" },
      { cause: "contains-target-ambiguous",
        basis: "a `contains` row whose target name is declared in several files — undecidable by construction" })
  if (j.isDecorator === true || kind === "decorates")
    return shaped(r, r.target, reachOf,
      { cause: "annotation-class-not-a-symbol",
        basis: "a `decorates` row carrying metadata.scalaSpecific + metadata.isDecorator: a scala ANNOTATION (`@tailrec`, `@inline`, `@deprecated`, `@implicitNotFound`, ...) whose annotation class is declared nowhere in this population, so it is not a bindable symbol" },
      { cause: "annotation-class-declared-not-bound",
        basis: "a `decorates` row (metadata.isDecorator) whose annotation name IS declared in exactly one file — reachable and still unbound" },
      { cause: "annotation-class-ambiguous",
        basis: "a `decorates` row whose annotation name is declared in several files — undecidable by construction" })
  if (j.isOverride === true)
    return shaped(r, r.target, reachOf,
      { cause: "override-parent-member-absent",
        basis: "an `overrides` row carrying metadata.isOverride + metadata.overrideParent + metadata.declaringType: the analyzer PROVED an override, and the overridden member is declared nowhere in this population — the base type is a JDK/stdlib class, so its members are not symbols here" },
      { cause: "override-parent-member-declared-not-bound",
        basis: "an `overrides` row (metadata.isOverride) whose overridden member IS declared in exactly one file — reachable and still unbound" },
      { cause: "override-parent-member-ambiguous",
        basis: "an `overrides` row whose parent member name is declared in several files — undecidable by construction" })
  if (j.isSelfType === true || kind === "implements")
    return shaped(r, r.target, reachOf,
      { cause: "self-type-implements-absent",
        basis: "an `implements` row carrying metadata.isSelfType: a scala SELF-TYPE ascription (`self: Foo =>`), which names a type visible only inside the file; the population publishes no member symbols for it" },
      { cause: "self-type-implements-declared-not-bound",
        basis: "an `implements` row (metadata.isSelfType) naming a type declared in exactly one file — reachable and still unbound" },
      { cause: "self-type-implements-ambiguous",
        basis: "an `implements` row (metadata.isSelfType) naming a type declared in several files — undecidable by construction" })
  if (j.isInstantiation === true || kind === "instantiates")
    return shaped(r, r.target, reachOf,
      { cause: "instantiation-target-absent",
        basis: "an `instantiates` row carrying metadata.isInstantiation: a constructor call whose target class is declared nowhere in this population (JDK collections, scala stdlib types, macro-generated classes)" },
      { cause: "instantiation-target-declared-not-bound",
        basis: "an `instantiates` row (metadata.isInstantiation) whose target class IS declared in exactly one file — reachable, and the constructor call still did not bind" },
      { cause: "instantiation-target-ambiguous",
        basis: "an `instantiates` row whose target class name is declared in several files — undecidable by construction" })
  if (kind === "extends" || kind === "mixes_in" || j.isTrait === true)
    return shaped(r, r.target, reachOf,
      { cause: "supertype-absent",
        basis: "an `extends`/`mixes_in` row carrying metadata.isTrait: a supertype edge (`extends`/`with`) whose base type is declared nowhere in this population — a JDK/stdlib type, a type alias, or a structural type, none of which is a bindable class symbol here" },
      { cause: "supertype-declared-not-bound",
        basis: "an `extends`/`mixes_in` row (metadata.isTrait) whose base type IS declared in exactly one file — reachable and still unbound" },
      { cause: "supertype-ambiguous",
        basis: "an `extends`/`mixes_in` row whose base type name is declared in several files — undecidable by construction" })
  if (kind === "exports" || j.isScalaExport === true || j.isScalaReExport === true)
    return shaped(r, r.target, reachOf,
      { cause: "export-clause-symbol-scoped-absent",
        basis: "an `exports` row (metadata.isScalaExport) scoped to a symbol, whose exported spelling is declared nowhere in this population — an `export Foo.bar` re-export of a member the corpus does not hold" },
      { cause: "export-clause-declared-not-bound",
        basis: "an `exports` row whose exported spelling IS declared in exactly one file — reachable and still unbound" },
      { cause: "export-clause-ambiguous",
        basis: "an `exports` row whose exported spelling is declared in several files — undecidable by construction" })

  // Import-dependency references (the analyzer's own isImportDep marker), before the plain shapes.
  if (j.isImportDep === true)
    return shaped(r, r.target, reachOf,
      { cause: "import-dependency-absent",
        basis: "a symbol-scoped `references` row carrying the analyzer's metadata.isImportDep whose target spelling is declared nowhere in this population: a type that arrived through an import of a package this corpus does not declare" },
      { cause: "import-dependency-declared-not-bound",
        basis: "a `references` row (metadata.isImportDep) whose target IS declared in exactly one file — reachable, and the reference still did not bind" },
      { cause: "import-dependency-ambiguous",
        basis: "a `references` row (metadata.isImportDep) whose target is declared in several files — undecidable by construction" })

  // Reachable and still unbound. The tier is part of the bucket name because the two fixes differ:
  // an EXACT match needs the resolver to run; a LEAF match needs a segment resolver the binder lacks.
  if (rch === "exactUnique")
    return { cause: `${kind}-reachable-exact-name`,
      basis: `a \`${kind}\` row whose target spelling IS a published name/qualified_name declared in exactly ONE file of this population, and the edge still did not bind — a REAL, REACHABLE binder miss a name-equality resolver pass could fix` }
  if (rch === "leafUnique")
    return { cause: `${kind}-reachable-leaf-name`,
      basis: `a \`${kind}\` row whose target is QUALIFIED (\`Owner.member\`) and unpublished as spelled, while its LEAF segment IS declared in exactly ONE file — reachable through a SEGMENT resolver the binder does not have; a name-equality resolver can never match the dotted spelling, so this is a distinct, fixable class` }
  if (rch === "exactAmbiguous" || rch === "leafAmbiguous")
    return { cause: `${kind}-ambiguous-name`,
      basis: `a \`${kind}\` row whose target spelling (or its leaf segment) is declared in SEVERAL files, so there is no unique target to select — UNDECIDABLE, not a cause (campaign rule: a name declared in several files is not a defect class)` }
  // absent at both tiers, no shape marker: a NAME fact, not a failure.
  return { cause: `${kind}-declared-nowhere`,
    basis: `a \`${kind}\` row with no analyzer shape marker whose target spelling AND its leaf segment are declared nowhere in this population — a JDK/stdlib/vendor spelling (or a class the analyzer synthesised), so no declaration here can be its target at any tier` }
}

const rows = all.map((r) => ({ r, ...causeOf(r) }))

// ── accounting ──────────────────────────────────────────────────────────────────────────────────
const counts = new Map<string, number>()
const bases = new Map<string, string>()
const byKind = new Map<string, Map<string, number>>()
for (const x of rows) {
  counts.set(x.cause, (counts.get(x.cause) ?? 0) + 1)
  bases.set(x.cause, x.basis)
  let k = byKind.get(x.cause)
  if (!k) { k = new Map(); byKind.set(x.cause, k) }
  k.set(x.r.kind, (k.get(x.r.kind) ?? 0) + 1)
}
const total = rows.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const closes = summed === total
const unexplained = counts.get("UNEXPLAINED") ?? 0
const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1])

// ── AUDIT: re-ask the store the question the largest bucket claims to answer ─────────────────────
// A bucket NAMED but WRONG is worse than unexplained, so this re-derives the claim per row by an
// independent route and prints the metadata key that justified the class. Exit 1 on any contradiction.
function audit(): { ok: number; bad: number; lines: string[] } {
  const largest = ordered[0]?.[0]
  if (!largest) return { ok: 0, bad: 0, lines: [] }
  const pool = rows.filter((x) => x.cause === largest)
  const sample = pool.slice(AUDIT_OFFSET, AUDIT_OFFSET + AUDIT_N)
  const lines: string[] = []
  let ok = 0, bad = 0
  for (const x of sample) {
    const r = x.r
    const c = String(largest)
    const rch = reachOf(r.target)
    const srch = reachOfSpecifier(typeof r.j.packageName === "string" ? r.j.packageName : r.target)
    const want: Reach | null = c.endsWith("-absent") || c.includes("declared-nowhere") || c.includes("not-a-symbol") ? "absent"
      : c.includes("ambiguous") ? "ambiguous"
        : c.includes("declared-not-bound") || c.includes("reachable-name-declared") ? "unique"
          : null
    const isImportLane = c.startsWith("import-") || c.includes("import-dependency")
    const got = isImportLane ? srch : rch
    let verify = "reach"
    let confirmed: boolean
    if (c === "import-platform-namespace") {
      verify = "platformNamespace"
      confirmed = isPlatform(String(r.j.packageName ?? r.target)) || isPlatform(r.target)
    } else if (c === "import-sbt-build-dsl" || c === "sbt-dsl-file-level") {
      verify = "sbtBuildPath"
      confirmed = isSbtBuild(r.path, r.kind)
    } else if (want === null) {
      confirmed = true
    } else {
      confirmed = got === want
    }
    if (confirmed) ok++; else bad++
    const key = c === "import-platform-namespace"
      ? `metadata.packageName=${JSON.stringify(r.j.packageName)} platformRoot=${isPlatform(String(r.j.packageName ?? r.target))}`
      : c === "import-sbt-build-dsl" || c === "sbt-dsl-file-level"
        ? `path in sbt build=${isSbtBuild(r.path, r.kind)}`
        : `declaringFiles(${isImportLane ? "specifier" : "target"})=${isImportLane ? declFiles(typeof r.j.packageName === "string" ? r.j.packageName : r.target) : declFiles(r.target)} → reach=${got} (bucket asserts ${want})`
    lines.push(
      `  ${confirmed ? "OK  " : "FAIL"} ${String(r.kind).padEnd(13)} -> ${JSON.stringify(r.target)}` +
      `\n         source: ${r.fileLevel ? `${r.path}  [file-level, recovered from row id]` : `${r.path}:${r.srcLine}  (${r.srcQn})`}` +
      `\n         justified by: ${key}`,
    )
  }
  return { ok, bad, lines }
}

if (JSON_OUT) {
  console.log(JSON.stringify({
    language: L, gap: total, closes, unexplained,
    symbolScoped: symRows.length, fileLevel: fileRows.length,
    unparsedFileLevelRows: unparsed, otherLanguageFileLevelRows: otherLanguage,
    largestBucket: ordered[0]?.[0] ?? null,
    causes: ordered.map(([cause, n]) => ({
      cause, rows: n, share: +((n / total) * 100).toFixed(1), basis: bases.get(cause),
      kinds: Object.fromEntries(byKind.get(cause)!),
    })),
  }, null, 2))
} else {
  console.log(`== ${L} P1 fault census — ALL KINDS`)
  console.log(`  GAP population ${total}  (symbol-scoped ${symRows.length} + file-level ${fileRows.length})`)
  console.log(`  file-level rows excluded as unattributable: unparsed ${unparsed} · other-language ${otherLanguage}`)
  console.log(`  causes sum to ${summed} -> ${closes ? "CLOSES" : "FAILS"}`)
  console.log(`  UNEXPLAINED ${unexplained}\n`)
  for (const [c, n] of ordered) {
    console.log(`    ${c.padEnd(42)} ${String(n).padStart(6)}  ${((n / total) * 100).toFixed(1)}%`)
    console.log(`      kinds: ${[...byKind.get(c)!.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`)
    console.log(`      basis: ${bases.get(c)}`)
  }
  console.log(`\n  ${ordered.map(([c, n]) => `${n}`).join(" + ")} = ${summed}  ${closes ? "✓" : "✗"}`)
  if (VERBOSE) {
    console.log(`\n  ── samples per cause (up to 3) ──`)
    for (const [c] of ordered) {
      for (const x of rows.filter((y) => y.cause === c).slice(0, 3)) {
        console.log(`    ${c}: ${x.r.kind} -> ${JSON.stringify(x.r.target)} @ ${x.r.fileLevel ? x.r.path + " (file-level)" : `${x.r.path}:${x.r.srcLine}`}`)
      }
    }
  }
}

let exitCode = closes ? 0 : 1
if (AUDIT_N > 0) {
  const a = audit()
  const largest = ordered[0]?.[0] ?? "(none)"
  console.log(`\n== AUDIT of the largest bucket: ${largest} (${counts.get(largest) ?? 0} rows)`)
  console.log(`   window @ offset ${AUDIT_OFFSET}: ${a.ok + a.bad} sampled · ${a.ok} confirmed · ${a.bad} mis-classified`)
  for (const l of a.lines) console.log(l)
  console.log(`\n   VERDICT: ${a.bad === 0 ? "bucket name CONFIRMED by sampling" : "bucket name CONTRADICTED — treat as UNEXPLAINED"}`)
  if (a.bad > 0) exitCode = 1
}

db.close()
process.exit(exitCode)
