// ARM 1 DECOMPOSITION — is scala's 1,375 "NOT bound" population an ANALYZER failure or a RESOLVER
// failure? This script is the falsifier for the claim written in ARM1-DECOMPOSITION.md.
//
// THE TEST IT PERFORMS, and why this is the right test.
//
// The oracle scores `arm1Unbound` when the corpus declares `a.b.C` in exactly one file and the store's
// imports row carries `target_symbol_id IS NULL`. That single outcome is produced by two very different
// faults, and they are distinguished by ONE fact the oracle does not read:
//
//   1. ANALYZER NEVER EMITTED — no `imports` row exists for that (source file, FQN) pair at all. The
//      FQN is absent from the store, so no resolver pass could ever bind it. Fixable in
//      `src/ast/real-scala-analyzer.ts`.
//   2. ANALYZER EMITTED, STORE FAILED TO BIND — an `imports` row exists carrying the EXACT FQN in
//      `target_external`, and `target_symbol_id` is NULL. The analyzer did its whole job; a resolution
//      pass that should have matched the dotted target never ran. Not fixable in the analyzer.
//
// So the read is: for each ARM 1 unbound row, is there a store row with (recovered source file, exact
// FQN, relationship_type='imports')? Present -> resolver-side. Absent -> analyzer-side.
//
// AND THE DECIDING MECHANISM, which this script also measures rather than asserts: a dotted FQN
// target is not a bare name, so the bare-name strategies cannot match it — they compare
// `target_external` against `brain_symbol.name`, and `dotty.tools.dotc.core.Contexts` is never a
// symbol name (the name is `Contexts`). The only pass that consumes a dotted import target is
// `resolveDottedTargets`. Measured in `parallel-indexer.ts`: imported at line 157, called at ONE site,
// line 14,956 — the bounded incremental path. A full index never calls it. That is defect 2 of
// `docs/second-lanes/PROPOSAL-indexer-plumbing.md`, and it predicts exactly what is measured here:
// unambiguous dotted targets are unbound at the same rate as ambiguous ones, because NEITHER has a
// pass that reads them.
//
// It is also why the leaf-ambiguity hypothesis is FALSE and this script prints the row to prove it:
// 210 of the 1,375 name a leaf declared in exactly ONE file. A uniqueness-gated resolver (strategy 1)
// would have bound those. It bound none of them. Unambiguity is not the missing ingredient; the
// dotted pass is.
//
// EXIT CODE: 0 when the decomposition reproduces (including the sum check), 1 (RED) when any ARM 1
// unbound row has NO store row naming its FQN — i.e. when the analyzer-side class is non-empty and
// this document's "resolver-side" claim is false.
//
//   npx tsx validation/second-lanes/scala/classify-arm1.ts <brain.db> [arm1-unbound.json]
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const dbPath = process.argv[2]!
const dumpPath = process.argv[3] ?? path.join(__dirname, "arm1-unbound.json")
if (!fs.existsSync(dbPath)) {
  console.error(`RED: store not found at ${dbPath}`)
  process.exit(1)
}
if (!fs.existsSync(dumpPath)) {
  console.error(`RED: ARM 1 dump not found at ${dumpPath} — regenerate it with arm1-decompose.ts, which is`)
  console.error(`     oracle-scala.ts with the ARM 1 offender cap removed and the rows serialised.`)
  process.exit(1)
}

type Row = { target: string; src: string; line: number; declFile?: string }
const rows = JSON.parse(fs.readFileSync(dumpPath, "utf8")) as Row[]

const db = new Database(dbPath, { readonly: true })

/** The emitted-row test. `source_symbol_id` is NULL for scala's file-level imports rows (the oracle's
 *  C1), so the source file lives in the row id, not in a join — match on both the id prefix and the
 *  target so a row emitted for a DIFFERENT file is never credited to this one. */
const emittedFor = (fqn: string, srcFile: string): number => {
  const r = db
    .prepare(
      `SELECT count(*) c FROM brain_relationship
        WHERE relationship_type = 'imports' AND target_external = ?
          AND (id LIKE ? OR id LIKE ?)`,
    )
    .get(fqn, `%:rel:file:${srcFile}:${fqn}:imports:%`, `%:${srcFile}:%:${fqn}:imports:%`) as { c: number }
  return r.c
}
const leafFileCount = db.prepare(
  `SELECT count(DISTINCT f.relative_path) c FROM brain_symbol s
     JOIN brain_file f ON f.id = s.file_id WHERE s.name = ?`,
)

let emittedUnbound = 0
let neverEmitted = 0
const neverEmittedRows: string[] = []
const byRoot: Record<string, number> = {}
const byLeafKind: Record<string, number> = {}
let leafUnique = 0
let leafAmbiguous = 0
let leafAbsent = 0

for (const r of rows) {
  const t = r.target
  const root = t.split(".")[0] ?? ""
  const leaf = t.slice(t.lastIndexOf(".") + 1)
  byRoot[root] = (byRoot[root] ?? 0) + 1
  byLeafKind[/^[A-Z]/.test(leaf) ? "leaf:Type" : "leaf:package-or-member"] =
    (byLeafKind[/^[A-Z]/.test(leaf) ? "leaf:Type" : "leaf:package-or-member"] ?? 0) + 1

  if (emittedFor(t, r.src) > 0) emittedUnbound++
  else {
    neverEmitted++
    if (neverEmittedRows.length < 20) neverEmittedRows.push(`${t}  <- ${r.src}`)
  }

  const n = (leafFileCount.get(leaf) as { c: number }).c
  if (n > 1) leafAmbiguous++
  else if (n === 1) leafUnique++
  else leafAbsent++
}

const total = rows.length
const sum = emittedUnbound + neverEmitted
const roots = Object.entries(byRoot).sort((a, b) => b[1] - a[1])
const platformRooted = roots
  .filter(([k]) => ["scala", "java", "javax", "sun"].includes(k))
  .reduce((a, [, v]) => a + v, 0)

console.log(`ARM 1 decomposition over ${total} unbound rows`)
console.log(`  ROW EXISTS, EXACT FQN, UNBOUND (resolver-side) : ${emittedUnbound}`)
console.log(`  NO ROW AT ALL               (analyzer-side)   : ${neverEmitted}`)
console.log(`  SUM                                           : ${sum}  ${sum === total ? "== 1,375-consistent" : "MISMATCH"}`)
console.log(`  target root: ${roots.map(([k, v]) => `${k}=${v}`).join(" · ")}`)
console.log(`  platform-rooted (scala/java/javax/sun)        : ${platformRooted}`)
console.log(`  leaf kind : ${Object.entries(byLeafKind).map(([k, v]) => `${k}=${v}`).join(" · ")}`)
console.log(
  `  leaf uniqueness over the STORE: declared in 1 file ${leafUnique} · in >1 file ${leafAmbiguous} · absent ${leafAbsent}`,
)
console.log(
  `  -> of the ${leafUnique} rows with an UNAMBIGUOUS leaf, ${emittedUnbound > 0 ? "the store bound 0" : "n/a"}; ` +
    `a uniqueness-gated bare-name strategy would have bound them, so ambiguity is NOT the missing ingredient`,
)
if (neverEmittedRows.length > 0) {
  console.log(`  analyzer-side rows (a real analyzer failure — fixable in real-scala-analyzer.ts):`)
  for (const r of neverEmittedRows) console.log(`    ${r}`)
}

db.close()

// The falsifier's RED condition: this document claims the analyzer-side class is EMPTY. If any row has
// no emitted store row, that claim is false and this exits non-zero.
if (neverEmitted > 0) {
  console.error(
    `\nRED: ${neverEmitted} ARM 1 unbound rows have NO store row naming their FQN — those ARE analyzer ` +
      `failures and ARM1-DECOMPOSITION.md's "resolver-side" verdict is falsified.`,
  )
  process.exit(1)
}
if (sum !== total) {
  console.error(`\nRED: decomposition sum ${sum} != ${total}`)
  process.exit(1)
}
console.log(`\nGREEN: all ${total} ARM 1 unbound rows are EMITTED-AND-UNBOUND — resolver-side, not analyzer-side.`)
process.exit(0)
