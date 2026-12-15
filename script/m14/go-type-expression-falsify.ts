#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for the `typeExpression` emission fix in real-go-analyzer.ts.
 *
 * ## What the fix claims
 *
 * Before: a type REFERENCE emitted by the `emit()` helper wrote `qualifiedType` only when the use was
 * spelled `pkg.Type`. An unqualified use (`AllocMetric`, `*TaskState`, `[]string`) recorded NO
 * expression field, so 814 rows across 8 constructs carried none of `callExpression`, `selectorText`
 * or `qualifiedType`.
 *
 * After: the same helper publishes `typeExpression` with the type node's own text, so every row that
 * reaches it carries a shape.
 *
 * ## Why this is a real falsifier
 *
 * Run it against a store built by the PRE-fix analyzer: it must FAIL (0 rows carry typeExpression).
 * Run it against a store built by the post-fix analyzer: it must PASS. A test that passes on both is
 * measuring nothing, which is the failure mode the campaign has hit repeatedly.
 *
 * Usage:
 *   npx tsx script/m14/go-type-expression-falsify.ts <db> --expect=before|after
 */
import Database from "better-sqlite3"

const dbPath = process.argv[2]
const expect = (process.argv.find((a) => a.startsWith("--expect=")) ?? "--expect=after").split("=")[1]
if (!dbPath) {
  console.error("usage: go-type-expression-falsify.ts <db> --expect=before|after")
  process.exit(2)
}
const db = new Database(dbPath, { readonly: true })

const q = (sql: string) => Number((db.prepare(sql).get() as any)?.n ?? 0)

// Rows that reach the type-reference `emit()` path: references/instantiates/extends/implements.
const TYPE_KINDS = `r.relationship_type IN ('references','instantiates','extends','implements')`

const total = q(
  `SELECT COUNT(*) AS n FROM brain_relationship r
     JOIN brain_symbol s ON s.id = r.source_symbol_id
     JOIN brain_file f ON f.id = s.file_id
    WHERE COALESCE(f.language,'') = 'go' AND ${TYPE_KINDS}`,
)
const withTypeExpr = q(
  `SELECT COUNT(*) AS n FROM brain_relationship r
     JOIN brain_symbol s ON s.id = r.source_symbol_id
     JOIN brain_file f ON f.id = s.file_id
    WHERE COALESCE(f.language,'') = 'go' AND ${TYPE_KINDS}
      AND json_extract(r.metadata,'$.typeExpression') IS NOT NULL`,
)
const withAnyShape = q(
  `SELECT COUNT(*) AS n FROM brain_relationship r
     JOIN brain_symbol s ON s.id = r.source_symbol_id
     JOIN brain_file f ON f.id = s.file_id
    WHERE COALESCE(f.language,'') = 'go' AND ${TYPE_KINDS}
      AND (json_extract(r.metadata,'$.typeExpression') IS NOT NULL
        OR json_extract(r.metadata,'$.qualifiedType') IS NOT NULL)`,
)
// The population this fix was written for: the true analyzer debt (no shape at all).
const noShape = q(
  `SELECT COUNT(*) AS n FROM brain_relationship r
     JOIN brain_symbol s ON s.id = r.source_symbol_id
     JOIN brain_file f ON f.id = s.file_id
    WHERE COALESCE(f.language,'') = 'go' AND ${TYPE_KINDS}
      AND r.target_symbol_id IS NULL
      AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
      AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
      AND json_extract(r.metadata,'$.externalReason') IS NULL
      AND json_extract(r.metadata,'$.callExpression') IS NULL
      AND json_extract(r.metadata,'$.selectorText') IS NULL
      AND json_extract(r.metadata,'$.qualifiedType') IS NULL
      AND json_extract(r.metadata,'$.typeExpression') IS NULL`,
)

console.log(`type-reference rows (go): ${total}`)
console.log(`  carrying typeExpression : ${withTypeExpr}`)
console.log(`  carrying any type shape : ${withAnyShape}`)
console.log(`  carrying NO shape at all: ${noShape}`)
console.log("")

if (expect === "before") {
  const ok = withTypeExpr === 0
  console.log(
    `EXPECT=before: typeExpression must be ABSENT (0 rows). Measured ${withTypeExpr}. ` +
      `${ok ? "PASS — the pre-fix store does not carry the key, so the falsifier can fail." : "FAIL — a pre-fix store already carries it; this test cannot distinguish the fix."}`,
  )
  process.exit(ok ? 0 : 1)
}
const ok = withTypeExpr > 0 && noShape === 0
console.log(
  `EXPECT=after: typeExpression must be present and the no-shape population must be 0. ` +
    `Measured typeExpression ${withTypeExpr}, no-shape ${noShape}. ` +
    `${ok ? "PASS" : "FAIL"}`,
)
db.close()
process.exit(ok ? 0 : 1)
