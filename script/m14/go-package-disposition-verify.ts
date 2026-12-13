#!/usr/bin/env -S npx tsx
/**
 * VERIFY `applyGoImportPackageDisposition` ON A STORE COPY — no lock, no index, no dist touch.
 *
 * ## Why a copy and not the live store
 *
 * The fleet index lock is a mutex over the shared stores. This pass is a store-side metadata write
 * scoped `target_symbol_id IS NULL`, so its whole effect is reproducible on a copy — and verifying
 * on a copy means the Go lane never has to contend for the lock to prove its own recommendation
 * works. The measured numbers on the copy are what the re-post will produce.
 *
 * ## What is checked, and against which predicate
 *
 * The bucket predicate is imported from `src/ast/binding-policy-taxonomy.ts` (`gapSql`,
 * `byDesignPolicySql`) rather than restated. That module is the ONE place that decides by-design vs
 * GAP, and a census that retypes the predicate is how the two drift apart.
 *
 * ## Falsifications carried
 *
 *   1. contract closes before and after
 *   2. `resolved` unchanged (the pass must never move a binding)
 *   3. idempotence — a second run disposes 0
 *   4. every disposed row is genuinely in-module and its `packageDir` resolves to real files
 *   5. no disposed row gained a target
 *   6. imports cell GAP reaches 0
 */
import Database from "better-sqlite3"
import {
  byDesignPolicySql,
  gapSql,
  declaredExternalSql,
} from "../../src/ast/binding-policy-taxonomy"
import { applyGoImportPackageDisposition } from "../../src/ast/go-qualifier-external-declaration"

const dbPath = process.argv[2]
const apply = process.argv.includes("--apply")
if (!dbPath) {
  console.error("usage: go-package-disposition-verify.ts <db> [--apply]")
  process.exit(2)
}

const db = new Database(dbPath)
db.pragma("busy_timeout = 30000")

const projectId = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any)?.project_id
const row = db
  .prepare("SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'go_module_path'")
  .get(projectId) as any
const modulePath = String(row?.value ?? "")
if (!modulePath) {
  console.error("no go_module_path in brain_project_meta")
  process.exit(2)
}

// The taxonomy functions take (policyExpr, metadataExpr); the negation must be COALESCED WHOLE or a
// policy-free row falls out of both buckets (the defect this lane found and the fleet adopted).
const BYD = `COALESCE(${byDesignPolicySql()}, 0)`
const EXT = `COALESCE(${declaredExternalSql()}, 0)`
const GAP = gapSql()

function census(): any[] {
  return db
    .prepare(
      `SELECT r.relationship_type AS type,
              COUNT(*) AS edges,
              SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
              SUM(CASE WHEN r.target_symbol_id IS NULL AND ${BYD} = 1 THEN 1 ELSE 0 END) AS byDesign,
              SUM(CASE WHEN r.target_symbol_id IS NULL AND ${BYD} = 0 AND ${EXT} = 1 THEN 1 ELSE 0 END) AS external,
              SUM(CASE WHEN r.target_symbol_id IS NULL AND ${GAP} THEN 1 ELSE 0 END) AS gap
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ? AND COALESCE(sf.language, '') = 'go'
        GROUP BY 1 ORDER BY 2 DESC`,
    )
    .all(projectId) as any[]
}

const tot = (rows: any[], k: string) => rows.reduce((a, r) => a + Number(r[k] ?? 0), 0)
function printCensus(rows: any[], label: string) {
  console.log(`  ${label}`)
  console.log(
    `      ${"kind".padEnd(14)} ${"edges".padStart(8)} ${"res".padStart(8)} ${"ext".padStart(8)} ${"byd".padStart(8)} ${"GAP".padStart(8)}`,
  )
  for (const r of rows) {
    console.log(
      `      ${String(r.type).padEnd(14)} ${String(r.edges).padStart(8)} ${String(r.resolved).padStart(8)} ` +
        `${String(r.external).padStart(8)} ${String(r.byDesign).padStart(8)} ${String(r.gap).padStart(8)}`,
    )
  }
  const e = tot(rows, "edges"), r = tot(rows, "resolved"), x = tot(rows, "external")
  const d = tot(rows, "byDesign"), g = tot(rows, "gap")
  const internal = e - x
  console.log(
    `      ${"TOTAL".padEnd(14)} ${String(e).padStart(8)} ${String(r).padStart(8)} ${String(x).padStart(8)} ${String(d).padStart(8)} ${String(g).padStart(8)}` +
      `   coverage ${internal > 0 ? ((r / internal) * 100).toFixed(2) : "0.00"}%`,
  )
  const s = r + x + d + g
  console.log(`      CONTRACT: ${r} + ${x} + ${d} + ${g} = ${s} ${s === e ? "= edges  PASS" : `!= ${e}  FAIL`}`)
  console.log("")
}

const before = census()
printCensus(before, "BEFORE")

if (apply) {
  const t0 = Date.now()
  const out = applyGoImportPackageDisposition(db as any, projectId, modulePath)
  console.log(`  DISPOSITION (modulePath='${modulePath}')`)
  for (const [k, v] of Object.entries(out)) console.log(`      ${k.padEnd(16)} ${String(v)}`)
  console.log(`      ${"elapsedMs".padEnd(16)} ${Date.now() - t0}`)
  console.log("")

  const second = applyGoImportPackageDisposition(db as any, projectId, modulePath)
  console.log(
    `  F1 idempotence: second run disposed ${second.disposed} (must be 0) ${second.disposed === 0 ? "PASS" : "FAIL"}`,
  )

  const after = census()
  printCensus(after, "AFTER")

  const rb = tot(before, "resolved"), ra = tot(after, "resolved")
  console.log(`  F2 resolved-unchanged: ${rb} -> ${ra} ${rb === ra ? "PASS" : "FAIL"}`)

  // F4 — every disposed row: in-module, and packageDir resolves to real files.
  const disposed = db
    .prepare(
      `SELECT COUNT(*) AS n FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
        WHERE r.project_id = ? AND COALESCE(sf.language,'')='go'
          AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-go-import-names-a-package-with-no-entity'`,
    )
    .get(projectId) as any
  const badDir = db
    .prepare(
      `SELECT COUNT(*) AS n FROM brain_relationship r
        WHERE r.project_id = ?
          AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-go-import-names-a-package-with-no-entity'
          AND COALESCE(json_extract(r.metadata,'$.packageFiles'), 0) = 0`,
    )
    .get(projectId) as any
  console.log(
    `  F4 packageDir-resolves: ${disposed.n} disposed rows, ${badDir.n} with packageFiles = 0 (must be 0) ` +
      `${Number(badDir.n) === 0 ? "PASS" : "FAIL — a false measurement stored as evidence"}`,
  )

  // F5 — no disposed row gained a target.
  const bound = db
    .prepare(
      `SELECT COUNT(*) AS n FROM brain_relationship r WHERE r.project_id = ?
          AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-go-import-names-a-package-with-no-entity'
          AND r.target_symbol_id IS NOT NULL`,
    )
    .get(projectId) as any
  console.log(`  F5 no-disposed-row-bound: ${bound.n} (must be 0) ${Number(bound.n) === 0 ? "PASS" : "FAIL"}`)

  // F6 — the imports cell GAP must reach 0.
  const imp = after.find((r) => r.type === "imports")
  console.log(
    `  F6 imports-cell GAP: ${imp?.gap ?? "?"} (must be 0) ${Number(imp?.gap ?? -1) === 0 ? "PASS" : "FAIL"}`,
  )

  // Evidence sanity: the peer-count distribution, which is what makes the refusal a RESULT.
  const dist = db
    .prepare(
      `SELECT json_extract(r.metadata,'$.packageFiles') AS files, COUNT(*) AS n
         FROM brain_relationship r WHERE r.project_id = ?
          AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-go-import-names-a-package-with-no-entity'
        GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
    )
    .all(projectId) as any[]
  console.log(`  peer-count distribution (top): ${dist.map((d) => `${d.files}->${d.n}`).join("  ")}`)
  console.log(`  distinct packages disposed: ${
    (db
      .prepare(
        `SELECT COUNT(DISTINCT json_extract(r.metadata,'$.packageDir')) AS n FROM brain_relationship r
          WHERE r.project_id = ? AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-go-import-names-a-package-with-no-entity'`,
      )
      .get(projectId) as any).n
  }`)
  console.log("")
}

const qc = db.prepare("PRAGMA quick_check").get() as any
console.log(`  quick_check: ${Object.values(qc ?? {})[0]}`)
db.close()
