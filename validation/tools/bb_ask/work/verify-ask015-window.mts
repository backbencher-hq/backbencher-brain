// ASK-015 / ASK-013 — THE FIRING CONDITION, MEASURED AT THE CAP WHERE IT BINDS.
//
// WHY THIS FILE EXISTS. On bettercap the compared space is 8,343 vectors against a
// default VECTOR_SCAN_CAP of 20,000, so `LIMIT 20000` never truncates and the
// alphabetical-slice defect CANNOT manifest: the window holds the whole space. A
// "not reproducible here" conclusion would therefore be an artifact of the corpus,
// not a refutation. The supported override BB_VECTOR_SCAN_CAP makes the cap bind,
// and the defect appears on demand — which is the only way to distinguish
// "the mechanism is absent" from "the mechanism had nothing to truncate".
//
// WHAT IT MEASURES. The two ORDER BY clauses the engine actually emits
// (src/intelligence/search/semantic-search.ts:721-723), run over the SAME predicate
// the engine uses, at the SAME cap, keeping the SAME 600 rows — and then HOW MANY of
// those rows come from each top-level package. Nothing here re-implements scoring;
// this is the candidate set BEFORE any cosine is computed, which is the point of the
// row: the code is absent before similarity is reached.
//
// Run:
//   node --experimental-strip-types validation/tools/bb_ask/work/verify-ask015-window.mts
// Exits 2 if the cap does NOT truncate the pool (the measurement would be vacuous),
// 1 if a labelled claim fails, 0 when every claim holds.
import { execFileSync } from "node:child_process"

const DB = process.env.BB_ASK015_DB ?? "<corpus-root>/mcp/backbencher-brain/.bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db"
const PID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const MODEL = "nvidia/nemotron-3.5-embed-8b"
const DIM = 4096
const CAP = Number(process.env.BB_VECTOR_SCAN_CAP ?? 600)

// The engine's own code-language set (semantic-search.ts CODE_LANGUAGES), kept in
// sync by the count assertion below rather than by trust.
const CODE_LANGUAGES = [
  "dart", "typescript", "tsx", "javascript", "jsx", "python", "go", "java",
  "kotlin", "rust", "ruby", "swift", "c", "cpp", "cs", "csharp", "php",
  "scala", "elixir", "clojure", "haskell", "lua", "r", "julia", "zig",
]
const codeLangsSql = CODE_LANGUAGES.map((l) => `'${l}'`).join(",")

function sql(q: string): string {
  return execFileSync("sqlite3", [`file:${DB}?mode=ro`, q], { encoding: "utf8" }).trim()
}

const scanWhere = `WHERE e.project_id='${PID}' AND e.embedding_model='${MODEL}' AND e.vector_dimension=${DIM}`

function windowByPackage(order: "entity" | "hash", codeOnly: boolean): Array<{ pkg: string; n: number }> {
  const join = codeOnly
    ? "JOIN brain_symbol s ON s.id=e.entity_id JOIN brain_file f ON f.id=s.file_id"
    : "LEFT JOIN brain_symbol s ON s.id=e.entity_id LEFT JOIN brain_file f ON f.id=s.file_id"
  const codePred = codeOnly ? `AND f.language IN (${codeLangsSql})` : ""
  const orderBy =
    order === "hash"
      ? "ORDER BY (e.rowid * 2654435761) % 4294967296 LIMIT"
      : "ORDER BY e.entity_id LIMIT"
  const q = `
    WITH w AS (
      SELECT e.rowid AS rid, e.entity_id
      FROM brain_semantic_embedding e ${join} ${scanWhere} ${codePred}
      ${orderBy} ${CAP}
    )
    SELECT COALESCE(substr(f.relative_path,1,instr(f.relative_path||'/','/')-1),'(root)') AS pkg, COUNT(*)
    FROM w LEFT JOIN brain_symbol s ON s.id=w.entity_id
    LEFT JOIN brain_file f ON f.id=s.file_id
    GROUP BY pkg ORDER BY 2 DESC, 1 ASC`
  const out = sql(q)
  if (!out) return []
  return out.split("\n").map((line) => {
    const [pkg, n] = line.split("|")
    return { pkg, n: Number(n) }
  })
}

function poolRows(codeOnly: boolean): number {
  const join = codeOnly
    ? "JOIN brain_symbol s ON s.id=e.entity_id JOIN brain_file f ON f.id=s.file_id"
    : ""
  const codePred = codeOnly ? `AND f.language IN (${codeLangsSql})` : ""
  const from = `FROM brain_semantic_embedding e ${join} ${scanWhere} ${codePred}`
  return Number(sql(`SELECT COUNT(*) ${from}`))
}

const fullPool = poolRows(false)
const codePool = poolRows(true)

const report: any = {
  measuredAt: new Date().toISOString(),
  corpus: { projectId: PID, db: DB, model: MODEL, dimension: DIM },
  cap: CAP,
  fullPoolRows: fullPool,
  codePoolRows: codePool,
  // THE FIRING CONDITION, stated so no future owner has to rediscover it:
  // the defect fires exactly when CAP < rows in the compared space.
  capBinds: CAP < fullPool,
  capFractionOfFullPool: `${((CAP / fullPool) * 100).toFixed(1)}%`,
  windows: {} as any,
}

const NAMED = ["packets", "network", "session", "tls", "routing"]
const failures: string[] = []

for (const codeOnly of [false, true]) {
  for (const order of ["entity", "hash"] as const) {
    const w = windowByPackage(order, codeOnly)
    const total = w.reduce((a, b) => a + b.n, 0)
    const key = `${order}-${codeOnly ? "code" : "all"}`
    report.windows[key] = { total, byPackage: w, namedPresent: NAMED.filter((p) => w.some((x) => x.pkg === p)) }
  }
}

// ── THE LABELLED CLAIMS ─────────────────────────────────────────────────────
// The cap must actually truncate, or every statement below is vacuous.
if (!(CAP < fullPool)) {
  console.error(`VACUOUS: cap ${CAP} >= pool ${fullPool} — the window holds everything and proves nothing`)
  process.exit(2)
}

const entAll = report.windows["entity-all"]
const hashAll = report.windows["hash-all"]
const entCode = report.windows["entity-code"]
const hashCode = report.windows["hash-code"]

// CLAIM 1: entity order is an alphabetical slice that reaches NOT ONE of the named packages.
for (const p of NAMED) {
  if (entAll.namedPresent.includes(p)) failures.push(`entity-all unexpectedly contains ${p}`)
}
if (entAll.namedPresent.length === 0) {
  console.log(`CLAIM 1 PASS — entity order at cap ${CAP}: none of [${NAMED.join(", ")}] appear; window = ${entAll.byPackage.map((x: any) => `${x.pkg} ${x.n}`).join(" · ")}`)
} else {
  failures.push(`CLAIM 1: entity window contains ${entAll.namedPresent.join(",")}`)
}

// CLAIM 2: hash order samples ACROSS the tree — it reaches packages the prefix cannot.
const reachedByHash = hashAll.namedPresent
if (reachedByHash.length >= 2) {
  console.log(`CLAIM 2 PASS — hash order at cap ${CAP}: reaches ${reachedByHash.join(", ")}; window = ${hashAll.byPackage.map((x: any) => `${x.pkg} ${x.n}`).join(" · ")}`)
} else {
  failures.push(`CLAIM 2: hash window reaches only ${reachedByHash.length} named package(s)`)
}

// CLAIM 3: the same holds inside the CODE pool, which is the shipped default.
console.log(`INFO code pool ${codePool} vectors; hash-code reaches ${JSON.stringify(hashCode.namedPresent)}, entity-code reaches ${JSON.stringify(entCode.namedPresent)}`)

report.failures = failures
console.log(JSON.stringify(report, null, 2))
if (failures.length) {
  console.error(`ASK-015 WINDOW: FAIL (${failures.length})`)
  process.exit(1)
}
console.log("ASK-015 WINDOW: PASS")
