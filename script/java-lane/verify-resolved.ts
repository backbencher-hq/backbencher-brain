/**
 * JAVA LANE — IS "RESOLVED" TRUE?
 *
 * `target_symbol_id IS NOT NULL` has always been the definition of "resolved", and nothing has ever
 * checked that the named symbol is the one the source means. This pass checks it, with TWO
 * instruments of deliberately different strength, reported side by side because conflating them
 * would be a lie in whichever direction it leaned.
 *
 * INSTRUMENT 1 — BUILD-TREE CONSISTENCY (population-complete, needs no compiler).
 *   Guava ships two ALTERNATIVE builds of the same library: `guava/src` (JRE) and `android/guava/src`
 *   (Android). 3,476 of 3,748 qualified type names exist in BOTH. A file in `guava/src` is compiled
 *   with `guava/src` on its source path — its `android/` twin is not visible to it — so a binding
 *   from one build to the other cannot be what the source meant. This is decided by the repository
 *   layout, so it covers EVERY row, and it is the number this report leads with.
 *
 * INSTRUMENT 2 — JAVAC CONSTANT-POOL ORACLE (an independent decision-maker).
 *   For rows in Guava's `com.google.common.base` package this pass compiles the package with `javac`
 *   and reads the bytecode back with `javap -c -l`, which records, per SOURCE LINE, the OWNER class
 *   `javac` resolved for every member reference. Comparing the store's target against that owner is
 *   a genuine disagreement test: javac decided the owner, our resolver decided the binding, and
 *   neither was told the other's answer. It reaches only compiled rows, so it is a SAMPLE — large
 *   enough to prove the defect exists, never quoted as a population.
 *
 * WHAT NEITHER INSTRUMENT DOES: it never re-binds. Both read the row the store already wrote and ask
 * whether the source can have meant it. Binding by name is the retracted defect class; these refuse.
 *
 * A KNOWN FALSE-POSITIVE SOURCE, recorded because it inflated an earlier run: `guava-gwt/src-super/
 * .../base/super/com/google/common/base/Platform.java` carries a doubled path, and a naive
 * "everything after com/google/" FQN rule turns it into nonsense that disagrees with everything.
 * `fqnOf` takes the package + stem from the path TAIL, which is correct for every layout Guava uses.
 */
import { existsSync, writeFileSync, readFileSync } from "node:fs"
import Database from "better-sqlite3"

const DB = process.env.JAVA_LANE_DB
const CP = process.env.JAVA_LANE_ORACLE ?? ""
if (!DB || !existsSync(DB)) { console.error(`JAVA_LANE_DB unset or missing: ${DB ?? "(unset)"}`); process.exit(2) }

const TYPES = ["calls", "uses", "references", "instantiates", "imports", "contains",
               "extends", "implements", "overrides", "decorates", "exports"] as const

/** Which BUILD TREE a path belongs to. The alternative pairs are (jre,android), (testlib,atestlib),
 *  (tests,atests): the second name is a build of the same sources, not another part of the project. */
function buildTree(rel: string): string {
  const P: [string, string][] = [
    ["guava/src/", "jre"], ["android/guava/src/", "android"],
    ["guava-testlib/src/", "testlib"], ["android/guava-testlib/src/", "atestlib"],
    ["guava-tests/", "tests"], ["android/guava-tests/", "atests"],
    ["guava-gwt/", "gwt"],
  ]
  for (const [p, n] of P) if (rel.startsWith(p)) return n
  return rel.split("/")[0] ?? "?"
}
const ALT = new Set(["jre|android", "android|jre", "testlib|atestlib", "atestlib|testlib",
                     "tests|atests", "atests|tests"])

/** Package + file stem from the path TAIL — correct for `guava-gwt/src-super/.../base/super/...`. */
function fqnOf(rel: string): string | null {
  const stem = rel.endsWith(".java") ? rel.slice(0, -5) : rel
  const parts = stem.split("/")
  const i = parts.lastIndexOf("com")
  if (i < 0) return null
  return parts.slice(i).join(".")
}

type Row = {
  type: string; line: number; srcFile: string; tgtName: string | null
  tgtFile: string | null; tgtLang: string | null; tgtExternal: string | null
}

const db = new Database(DB, { readonly: true })
const rows = db.prepare(`
  SELECT r.relationship_type AS type, r.line_number AS line,
         f.relative_path AS srcFile, ts.name AS tgtName, tf.relative_path AS tgtFile,
         tf.language AS tgtLang, r.target_external AS tgtExternal
  FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file f ON f.id = s.file_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file tf ON tf.id = ts.file_id
  WHERE f.language = 'java'`).all() as Row[]
db.close()

// The baseline the old definition counted, so the delta is visible.
const db2 = new Database(DB, { readonly: true })
const resolvedByType: Record<string, number> = {}
for (const r of db2.prepare(`
  SELECT r.relationship_type AS t, COUNT(*) AS n FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id JOIN brain_file f ON f.id = s.file_id
  WHERE f.language='java' AND r.target_symbol_id IS NOT NULL GROUP BY t`).all() as any[]) {
  resolvedByType[r.t] = r.n
}
db2.close()

// ── INSTRUMENT 2: load the javac constant-pool oracle when it is available ─────────────────────
let oracle: Record<string, Record<string, [string, string, string][]>> = {}
if (CP && existsSync(CP)) oracle = JSON.parse(readFileSync(CP, "utf8"))

const stat: Record<string, Record<string, number>> = {}
const wrongCross: Record<string, any[]> = {}
const wrongOracle: Record<string, any[]> = {}
for (const t of TYPES) { stat[t] = { resolved: 0, ok: 0, wrongTree: 0, wrongOracle: 0, unverifiable: 0 }
  wrongCross[t] = []; wrongOracle[t] = [] }

const crossTree = new Set<Row>()
for (const r of rows) {
  const S = stat[r.type]; if (!S) continue
  S.resolved++
  // INSTRUMENT 1 — population-complete.
  if (r.tgtFile === null) { S.unverifiable++; continue }
  const a = buildTree(r.srcFile), b = buildTree(r.tgtFile)
  if (ALT.has(`${a}|${b}`)) {
    crossTree.add(r)
    S.wrongTree++
    if (wrongCross[r.type].length < 12) wrongCross[r.type].push({ src: r.srcFile, line: r.line, tgt: r.tgtName, tgtFile: r.tgtFile, srcTree: a, tgtTree: b })
  }
}

// ── INSTRUMENT 2 over the compiled subset ─────────────────────────────────────────────────────
let oracleClasses = Object.keys(oracle).length
let compared = 0, oOk = 0, oWrong = 0, oNoBytecode = 0, oNoLine = 0, oNotAtLine = 0
for (const r of rows) {
  const S = stat[r.type]; if (!S) continue
  // A row already proven wrong by instrument 1 is not re-counted here; the two columns are disjoint
  // so a reader cannot add them and double-count one bad binding.
  if (crossTree.has(r)) continue
  // `contains` IS EXCLUDED FROM THE ORACLE ARM, and the exclusion is a measured correction, not a
  // convenience. A `contains` row is a MEMBER DECLARATION, and a declaration line legitimately
  // mentions other owners in its initializer:
  //     public static final Charset US_ASCII = StandardCharsets.US_ASCII;   // Charsets.java:44
  // javac records owner `java.nio.charset.StandardCharsets` on that line, so an owner comparison
  // calls the CORRECT `contains Charsets.US_ASCII` row wrong. Measured cost of not excluding it:
  // 12 false WRONG rows out of 12. `contains` is verified by instrument 1 only, and by the
  // declaration-name check in the corpus gate; this arm cannot decide it.
  if (r.type === "contains") continue
  const fq = fqnOf(r.srcFile)
  if (fq === null || oracle[fq] === undefined) { oNoBytecode++; continue }
  const per = oracle[fq][String(r.line)]
  if (per === undefined) { oNoLine++; continue }
  const hits = per.filter(([, n]) => n === r.tgtName)
  if (hits.length === 0) { oNotAtLine++; continue }
  compared++
  const tf = fqnOf(r.tgtFile ?? "")
  const owners = new Set(hits.map(([o]) => o))
  const agree = tf !== null && [...owners].some((o) => tf === o || tf.startsWith(o + ".") || o.startsWith(tf + "."))
  if (agree) { S.ok++; oOk++ } else {
    S.wrongOracle++; oWrong++
    if (wrongOracle[r.type].length < 12) wrongOracle[r.type].push({ src: r.srcFile, line: r.line, tgt: r.tgtName, tgtFile: r.tgtFile, javacOwners: [...owners].slice(0, 3) })
  }
}

// ── REPORT ─────────────────────────────────────────────────────────────────────────────────────
console.log(`\nJAVA "RESOLVED" VERIFICATION — two independent instruments`)
console.log(`resolved java rows examined: ${rows.length}`)
console.log(`instrument 1 (build-tree consistency): population-complete, no compiler needed`)
console.log(`instrument 2 (javac constant-pool oracle): ${oracleClasses} compiled classes; `
  + `${compared} rows compared; ${oNoBytecode} no bytecode, ${oNoLine} no line entry, ${oNotAtLine} name not at line\n`)
console.log(`type          resolved   OK(javac)   WRONG(tree)   WRONG(javac)   unverifiable`)
let T = { r: 0, ok: 0, wt: 0, wo: 0, un: 0 }
for (const t of TYPES) {
  const S = stat[t]
  console.log(`${t.padEnd(13)} ${String(S.resolved).padStart(9)} ${String(S.ok).padStart(11)} ${String(S.wrongTree).padStart(13)} ${String(S.wrongOracle).padStart(14)} ${String(S.unverifiable).padStart(13)}`)
  T.r += S.resolved; T.ok += S.ok; T.wt += S.wrongTree; T.wo += S.wrongOracle; T.un += S.unverifiable
}
console.log(`${"TOTAL".padEnd(13)} ${String(T.r).padStart(9)} ${String(T.ok).padStart(11)} ${String(T.wt).padStart(13)} ${String(T.wo).padStart(14)} ${String(T.un).padStart(13)}`)
console.log(`\nRECEIPT (instrument 1, population-complete): resolved ${T.r} = provably-wrong ${T.wt} + consistent ${T.r - T.wt}`)
console.log(`  "consistent" means NOT PROVABLY WRONG by build-tree layout. It is not a correctness proof.`)
console.log(`RECEIPT (instrument 2, sample): compared ${compared} = ok ${oOk} + WRONG ${oWrong}`
  + ` (${(100 * oWrong / Math.max(1, compared)).toFixed(2)}% of compared rows)`)
console.log(`  oracle coverage ${compared}/${T.r} resolved rows = ${(100 * compared / Math.max(1, T.r)).toFixed(2)}% — A SAMPLE, never a population.`)

if (process.env.JAVA_LANE_OUT) {
  writeFileSync(process.env.JAVA_LANE_OUT, JSON.stringify({ stat, totals: T, oracle: { compared, oOk, oWrong, oNoBytecode, oNoLine, oNotAtLine }, wrongCross, wrongOracle }, null, 1))
  console.log(`\nwritten: ${process.env.JAVA_LANE_OUT}`)
}
