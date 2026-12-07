/**
 * JAVA LANE — CONSTRUCTED-CORPUS GATE.
 *
 * Reads the ISOLATED store built from the constructed corpus (see validation/java-lane/REPORT.md)
 * and asserts two properties a wrong fix would break. Exit 1 names the offending rows.
 *
 * THE CORPUS IS CONSTRUCTED, NOT A DOWNLOADED REAL-WORLD REPO, and that limitation is why this
 * gate asserts PROPERTIES OF THE STORE rather than reproducing a survey: the only Java in the
 * available corpora is one 30-line Hello.java across 24 JS/TS/Go repos, so there is no external
 * Java population to measure. What a constructed corpus CAN settle is the correctness of a claim
 * RULE, because the rule's inputs (imports, same-package declarations, heritage) are exactly what
 * a few files can state unambiguously — and javac adjudicates them, which is stronger evidence
 * than any hand-written expectation.
 *
 * ARM 1 (COLLISION — campaign rule 2). A claim on a name THIS FILE resolves to a project
 *   declaration is refutable. Not "the project declares the name anywhere" — that is the false
 *   positive this gate shipped in its first draft and was corrected on compiler evidence, see
 *   `resolveToProject` below.
 *
 * ARM 2 (JDK SHAPES). The JDK types the corpus uses the way real code uses them are DECLARED
 *   external, not left looking broken.
 */
import { existsSync } from "node:fs"
import Database from "better-sqlite3"

const DB = process.env.JAVA_LANE_DB
if (!DB || !existsSync(DB)) {
  console.error(`JAVA_LANE_DB unset or missing: ${DB ?? "(unset)"}`)
  process.exit(2)
}
const db = new Database(DB, { readonly: true })
const REF = new Set(["calls", "uses", "references", "instantiates"])

type Row = { rt: string; tid: string | null; tgt: string | null; path: string; line: number; ext: unknown; proof: unknown }
const rows = db.prepare(`
  SELECT r.relationship_type AS rt, r.target_symbol_id AS tid, r.target_external AS tgt,
         f.relative_path AS path, r.line_number AS line,
         json_extract(r.metadata,'$.isExternalTarget') AS ext,
         json_extract(r.metadata,'$.externalProof') AS proof
  FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file f ON f.id = s.file_id
  WHERE f.language = 'java'`).all() as Row[]

const ref = rows.filter((r) => REF.has(r.rt))
const claimed = (r: Row) => r.ext === 1

// ── THE REFUTATION KEY SPACE, FILE-SCOPED. ────────────────────────────────────────────────────
// `declaredEverywhere` is the whole-corpus name set. `perFile` records, for each file, the names
// that file ITSELF resolves to a project declaration: a same-package type declaration, or a
// single-type import of a project path (JLS 7.5.1 — the import SHADOWS a same-package type).
const javaFiles = db.prepare(`SELECT id, relative_path AS p FROM brain_file WHERE language='java'`).all() as { id: string; p: string }[]
const syms = db.prepare(`SELECT s.name AS n, s.file_id AS fid, s.symbol_type AS k FROM brain_symbol s
  JOIN brain_file f ON f.id=s.file_id WHERE f.language='java'`).all() as { n: string; fid: string; k: string }[]
const imports = db.prepare(`SELECT f.relative_path AS p, i.imported_name AS n, i.import_path AS ip
  FROM brain_import i JOIN brain_file f ON f.id=i.file_id WHERE f.language='java'`).all() as { p: string; n: string; ip: string }[]
db.close()

const declaredEverywhere = new Set(syms.map((s) => s.n))
const projectPaths = new Set(syms.map((s) => s.fid))
// file -> package, from the path (src/main/java/com/example/core/Order.java -> com.example.core)
const pkgOf = (p: string): string => {
  const m = p.match(/src\/(?:main|test)\/java\/(.+)\/[^/]+$/)
  return m ? m[1].replace(/\//g, ".") : ""
}
// type declarations by (package, simple name)
const typeByPkg = new Map<string, Set<string>>()
for (const s of syms) {
  if (!["class", "interface", "enum", "record"].includes(s.k)) continue
  const f = javaFiles.find((x) => x.id === s.fid)
  if (!f) continue
  const key = pkgOf(f.p)
  if (!typeByPkg.has(key)) typeByPkg.set(key, new Set())
  typeByPkg.get(key)!.add(s.n)
}
// project qualified type names, for import adjudication
const projectQualified = new Set<string>()
for (const [pkg, names] of typeByPkg) for (const n of names) projectQualified.add(`${pkg}.${n}`)

/**
 * DOES THIS FILE RESOLVE `name` TO PROJECT CODE?
 * Precedence (JLS 7.5.1 / 6.5.5): a single-type import binds the simple name and shadows a
 * same-package type; a same-package type shadows java.lang.*; on-demand imports never shadow.
 */
function resolveToProject(file: string, name: string): boolean {
  const imps = imports.filter((i) => i.p === file && i.n === name)
  // a single-type import wins over everything below it
  for (const i of imps) {
    if (i.ip && projectQualified.has(i.ip)) return true
    if (i.ip && !projectQualified.has(i.ip)) return false
  }
  return typeByPkg.get(pkgOf(file))?.has(name) ?? false
}

// ATTRIBUTION IS PART OF THE RESULT. On the constructed corpus every claim is this lane's, but on a
// real corpus (Guava) the store also carries claims from `parallel-indexer.ts` statements 2b/2c and
// from branches this lane does not own. Reporting them as one number would attribute another
// author's defect to this lane AND hide this lane's own. The split uses each row's own proof text:
// this lane's branch B writes the JDK-vocabulary suffix, nothing else does.
const isOwnLane = (r: Row): boolean =>
  typeof r.proof === "string" && r.proof.includes("JDK java.lang vocabulary")
const collisionsAll = ref.filter(
  (r) => !r.tid && claimed(r) && r.tgt !== null && resolveToProject(r.path, r.tgt))
const collisions = collisionsAll.filter((r) => isOwnLane(r))
const collisionsOther = collisionsAll.filter((r) => !isOwnLane(r))

// the named fixture, asserted directly so the arm cannot pass by accident
const shadowPkg = ref.filter((r) => r.path.includes("/collide/") && r.tgt === "List")
const shadowClaimed = shadowPkg.filter(claimed)

/**
 * ARM 3 — A RESERVED-PLATFORM TARGET IS NEVER BOUND TO A PROJECT DECLARATION.
 *
 * This arm exists because ARM 1 and ARM 2 BOTH PASSED on the mutant that reverts the analyzer's
 * store-channel emission (measured: the mutant scored ARM 1 = 0 refutable, ARM 2 = 26/29 declared)
 * while the mutant was in fact WRONG. The store-level promotion in `parallel-indexer.ts` statement
 * 2c re-labels `languageNamespace` rows as external, so every `decls === 0` row still read
 * "declared" under ARM 2 — but the three `java.util.List` rows were not unresolved at all: they
 * had been name-bound to the corpus's own `com.example.collide.List` class. A `java.`-prefixed
 * target cannot be a project declaration (JLS 6.1 reserves the namespace), so that binding is
 * false, and a false binding is worse than an unresolved row.
 *
 * Without this arm the gate could not see the only thing the mutant actually broke — the exact
 * vacuous-check failure mode the campaign's rule 4 warns about.
 */
const reservedBound = ref.filter((r) => {
  if (!r.tid || r.tgt === null) return false
  if (!/^javax?\./.test(r.tgt)) return false
  return true
})

const JDK = ["java.util.Objects", "java.util.Collections", "java.util.Arrays", "java.util.List",
             "java.util.Map", "java.util.Optional", "java.util.ArrayList", "String"]
const jdkRows = ref.filter((r) => r.tgt !== null && JDK.includes(r.tgt))
const jdkDeclared = jdkRows.filter(claimed)
const jdkBroken = jdkRows.filter((r) => !r.tid && !claimed(r))

const bad: string[] = []
if (collisions.length > 0) {
  bad.push(`ARM 1 FAIL: ${collisions.length} claim(s) THIS LANE makes on a name THIS FILE resolves to project code:`)
  for (const c of collisions.slice(0, 10)) bad.push(`   ${c.path}:${c.line} ${c.rt} -> ${c.tgt}`)
}
if (collisionsOther.length > 0) {
  // NOT this lane's failure, and saying so is the point: the claim came from a branch this lane does
  // not own (parallel-indexer.ts 2b/2c, or a pre-existing analyzer path). Naming it prevents two
  // opposite errors — hiding a real defect because it is not mine, and charging it to this lane.
  console.log(`NOTE: ${collisionsOther.length} refutable claim(s) come from OTHER branches (not this lane):`)
  for (const c of collisionsOther.slice(0, 8)) console.log(`   ${c.path}:${c.line} ${c.rt} -> ${c.tgt}`)
}
if (shadowClaimed.length > 0) {
  bad.push(`ARM 1 FAIL: ${shadowClaimed.length} claim(s) on bare \`List\` in the shadowing package:`)
  for (const c of shadowClaimed.slice(0, 10)) bad.push(`   ${c.path}:${c.line} ${c.rt} -> ${c.tgt}`)
}
if (reservedBound.length > 0) {
  bad.push(`ARM 3 FAIL: ${reservedBound.length} reserved-platform target(s) BOUND to a project declaration:`)
  for (const c of reservedBound.slice(0, 10)) bad.push(`   ${c.path}:${c.line} ${c.rt} -> ${c.tgt} (bound id ${c.tid})`)
}
if (jdkBroken.length > 0) {
  bad.push(`ARM 2 FAIL: ${jdkBroken.length} JDK-shape row(s) neither bound nor declared external:`)
  for (const c of jdkBroken.slice(0, 10)) bad.push(`   ${c.path}:${c.line} ${c.rt} -> ${c.tgt}`)
}

console.log(`corpus referential rows: ${ref.length}   declared names (whole corpus): ${declaredEverywhere.size}`)
console.log(`ARM 1  refutable claims (this lane): ${collisions.length}  (other branches: ${collisionsOther.length})   shadow-pkg bare-List rows: ${shadowPkg.length} (claimed ${shadowClaimed.length})`)
console.log(`ARM 2  JDK-shape rows: ${jdkRows.length} -> declared external ${jdkDeclared.length}, broken ${jdkBroken.length}`)
console.log(`ARM 3  reserved-platform targets bound to a project declaration: ${reservedBound.length}`)
if (bad.length > 0) { console.log(bad.join("\n")); process.exit(1) }
console.log("PASS")
process.exit(0)
