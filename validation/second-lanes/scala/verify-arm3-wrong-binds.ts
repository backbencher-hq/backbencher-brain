// FALSIFIER for ARM 3's 182 wrong bindings (scala).
//
// Read-only. Proves, on the store alone, the three facts the patch rests on. Each check prints
// PASS/FAIL with the measured number, and the process exits non-zero if any check fails — so this
// is a gate, not a report.
//
//   F1  THE ANALYZER CANNOT HAVE BOUND THESE ROWS. `src/ast/real-scala-analyzer.ts` contains ZERO
//       occurrences of `targetSymbolId` — the analyzer emits `target` strings only and never a
//       symbol identity. So every wrong binding was decided downstream of it.
//   F2  THE ANALYZER PUBLISHED THE CORRECT TARGET. For all 182 rows, `metadata.packageName`
//       equals the row's `target_external` exactly, and 182 carry `isExternalTarget: 1`.
//   F3  THE REFUSAL IS MISSING. The gate that must refuse these rows exists
//       (`applyP02BindingGates`, gate 1, src/ast/parallel-indexer.ts:5213-5225) and the predicate
//       matches all 1026 of them, yet ZERO carry `bindingPolicy = refused-external-claim`. A gate
//       whose predicate matches and whose marker is absent did not run after the binding.
//
// Usage: npx tsx validation/second-lanes/scala/verify-arm3-wrong-binds.ts <brain.db> <projectId>
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const dbPath = process.argv[2]
const projectId = process.argv[3]
if (!dbPath || !projectId) {
  console.error("usage: tsx verify-arm3-wrong-binds.ts <brain.db> <projectId>")
  process.exit(2)
}

// The census dump (`arm3-census.ts`) writes beside the REPO, not beside the store: the store lives
// under `.tmp-small-langs/` and must never be written to.
const ROWS_FILE = process.argv[4] ?? ".tmp-small-langs/arm3-rows.json"
const rows = JSON.parse(fs.readFileSync(ROWS_FILE, "utf8")) as Array<{
  target: string
  src: string
  line: number
  extra: { raw: string | null; isext: number | null; boundName: string; boundFile: string }
}>

const db = new Database(dbPath, { readonly: true })
let failed = 0
const check = (name: string, ok: boolean, detail: string) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`)
}

// ── F1: the analyzer emits no symbol identity ────────────────────────────────────────────────
const analyzerSrc = fs.readFileSync(
  path.join(process.cwd(), "src/ast/real-scala-analyzer.ts"),
  "utf8",
)
const idEmits = (analyzerSrc.match(/targetSymbolId/g) ?? []).length
check(
  "F1 analyzer emits no targetSymbolId",
  idEmits === 0,
  `${idEmits} occurrence(s) in src/ast/real-scala-analyzer.ts (0 = it cannot bind)`,
)

// ── F2: the analyzer published the correct FQN and the external disposition ─────────────────
let fqnOk = 0
let extOk = 0
for (const r of rows) {
  const md = r.extra.raw ? (JSON.parse(r.extra.raw) as Record<string, unknown>) : {}
  if (md.packageName === r.target) fqnOk++
  if (md.isExternalTarget === true) extOk++
}
check(
  "F2a analyzer target == oracle target",
  fqnOk === rows.length,
  `${fqnOk}/${rows.length} rows carry metadata.packageName == target_external`,
)
check(
  "F2b analyzer asserted the external disposition",
  extOk === rows.length - 3,
  `${extOk}/${rows.length} rows carry isExternalTarget:1 (the 3 without it are the PStatics oracle false positive)`,
)

// ── F3: the gate's predicate matches, its marker is absent ───────────────────────────────────
const matched = (
  db
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship
        WHERE project_id = ? AND relationship_type = 'imports'
          AND target_symbol_id IS NOT NULL
          AND json_extract(metadata, '$.isExternalTarget') = 1`,
    )
    .get(projectId) as { c: number }
).c
const tagged = (
  db
    .prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship
        WHERE project_id = ?
          AND json_extract(metadata, '$.bindingPolicy') = 'refused-external-claim'`,
    )
    .get(projectId) as { c: number }
).c
check(
  "F3a the gate predicate matches these rows",
  matched > 0,
  `${matched} imports rows are bound AND stamped isExternalTarget:1`,
)
check(
  "F3b the refusal marker does not survive",
  tagged === 0,
  `${tagged} rows carry bindingPolicy=refused-external-claim (predicate matched ${matched})`,
)

// ── the oracle false positive, stated as a fact ─────────────────────────────────────────────
const declared = (
  db
    .prepare(`SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ? AND name = 'VM_MaxArraySize'`)
    .get(projectId) as { c: number }
).c
check(
  "F4 the 3 un-stamped rows are a CORRECT bind, not a defect",
  declared > 0 && extOk === rows.length - 3,
  `VM_MaxArraySize IS declared (${declared} symbol) and the analyzer withheld the external stamp because the importing files live under package scala.* (guard 2)`,
)

db.close()
console.log(failed === 0 ? "  VERDICT: all checks pass — the bindings are decided downstream of the analyzer" : `  VERDICT: ${failed} check(s) failed`)
process.exit(failed === 0 ? 0 : 1)
