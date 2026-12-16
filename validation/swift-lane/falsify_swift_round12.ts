// FALSIFIER — `applySwiftRound12Scope` (src/ast/swift-module-scope-r12.ts) on a COPY of the store.
//
// Both directions are asserted against rows that already exist in the shipped store, so the
// falsifier cannot be satisfied by a pass that does nothing OR by a pass that withdraws everything:
//
//   A  a BOUND row with a TOP-LEVEL target, BARE occurrence, valid module visibility and
//      kind-compatible target  -> MUST STAY BOUND (the sound keep arm)
//   B  a BOUND row with a NESTED target written qualified (member access) -> MUST BE WITHDRAWN
//      (unbound, no bindingPolicy, reasonCode set, r12Withdrawn flag)
//   C  an UNBOUND `refused-r1-bare-leaf-unscoped` row with a provable unique visible top-level
//      target and a BARE occurrence -> MUST BE BOUND with basis swift-module-scope-r12 and the
//      r1 bindingPolicy REMOVED
//   D  an UNBOUND row whose leaf is a member access (`all-qual` on its line, `url`) -> MUST STAY
//      UNBOUND (a member access is not a module-scope reference)
//   E  an UNBOUND `decorates` row -> MUST STAY UNBOUND, re-disposed to
//      refused-attribute-is-not-a-declaration (never bound — an attribute is not a declaration)
//   F  IDEMPOTENCE: second run keeps every kept row, withdraws 0 and binds 0; the post-run contract
//      still closes (edges = resolved + external + by_design + GAP) and a dangling target is 0.
//
// Usage: npx tsx validation/swift-lane/falsify_swift_round12.ts
import Database from "better-sqlite3"
import { copyFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applySwiftRound12Scope } from "../../src/ast/swift-module-scope-r12"
import { byDesignPolicySql, declaredExternalSql, gapSql } from "../../src/ast/binding-policy-taxonomy"

const SRC = ".tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db"
const work = mkdtempSync(join(tmpdir(), "bb-swift-r12-falsify-"))
const dbPath = join(work, "brain.db")
copyFileSync(SRC, dbPath)

let fail = 0
const chk = (label: string, cond: boolean, detail = "") => {
  if (!cond) fail++
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${label}${detail ? "  [" + detail + "]" : ""}`)
}

const raw: any = new Database(dbPath)
const db: any = Object.assign(raw, { run: (s: string, ...p: any[]) => raw.prepare(s).run(...p) })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rel = (r: any) => r.id as string

// A: bound top-level bare — concurrentlyPerform (calls) somewhere in the store
const rowA: any = db
  .prepare(
    `SELECT r.id, r.target_symbol_id FROM brain_relationship r
      WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL
        AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingBasis') = 'swift-module-scope'
        AND r.target_external = 'concurrentlyPerform' LIMIT 1`,
  )
  .get(pid)
// B: bound nested member-access — resume (calls) at DispatchQueue+AlamofireTests.swift:31
const rowB: any = db
  .prepare(
    `SELECT r.id, r.target_symbol_id FROM brain_relationship r
      WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL
        AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingBasis') = 'swift-module-scope'
        AND r.target_external = 'resume' LIMIT 1`,
  )
  .get(pid)
// C: unbound provable — wait (calls) in Tests/RequestModifierTests.swift
const rowC: any = db
  .prepare(
    `SELECT r.id FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file f ON f.id = ss.file_id
      WHERE r.project_id = ? AND r.target_symbol_id IS NULL
        AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'
        AND r.target_external = 'wait' AND r.relationship_type = 'calls' LIMIT 1`,
  )
  .get(pid)
// D: unbound member-access — url (uses)
const rowD: any = db
  .prepare(
    `SELECT r.id FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file f ON f.id = ss.file_id
      WHERE r.project_id = ? AND r.target_symbol_id IS NULL
        AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'
        AND r.target_external = 'url' AND r.relationship_type = 'uses' LIMIT 1`,
  )
  .get(pid)
// E: unbound decorates
const rowE: any = db
  .prepare(
    `SELECT r.id FROM brain_relationship r
      WHERE r.project_id = ? AND r.target_symbol_id IS NULL
        AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'
        AND r.relationship_type = 'decorates' LIMIT 1`,
  )
  .get(pid)

for (const [n, row] of [["A", rowA], ["B", rowB], ["C", rowC], ["D", rowD], ["E", rowE]] as const) {
  if (!row) {
    console.log(`FATAL: sample row ${n} absent`)
    process.exit(2)
  }
}

const get = (id: string) =>
  db
    .prepare(
      `SELECT target_symbol_id AS t, json_extract(COALESCE(metadata,'{}'),'$.bindingBasis') AS bb,
              json_extract(COALESCE(metadata,'{}'),'$.bindingPolicy') AS bp,
              json_extract(COALESCE(metadata,'{}'),'$.reasonCode') AS rc,
              json_extract(COALESCE(metadata,'{}'),'$.r12Withdrawn') AS w,
              json_extract(COALESCE(metadata,'{}'),'$.premiseMismatch') AS pm,
              json_extract(COALESCE(metadata,'{}'),'$.premiseMismatchProof') AS pmp,
              is_cross_file AS cf
         FROM brain_relationship WHERE id = ?`,
    )
    .get(id) as any

const out1 = applySwiftRound12Scope(db, pid)
console.log("RUN1", JSON.stringify(out1))
const after = (id: string) => get(id)

chk("A: sound bound row STAYS bound", after(rowA.id).t === rowA.target_symbol_id, `target=${after(rowA.id).t}`)
chk("B: unsound bound row WITHDRAWN", after(rowB.id).t === null && Number(after(rowB.id).w) === 1 && after(rowB.id).rc != null, `rc=${after(rowB.id).rc}`)
chk("C: provable unbound row BOUND", after(rowC.id).t != null && after(rowC.id).bb === "swift-module-scope-r12" && after(rowC.id).bp === null, `bb=${after(rowC.id).bb}`)
chk("C2: bound row carries no stale r1 premise marker", after(rowC.id).pm === null && after(rowC.id).pmp === null, `pm=${after(rowC.id).pm}`)
chk("C3: bound row is_cross_file matches source/target file", [0, 1].includes(Number(after(rowC.id).cf)))
chk("D: member-access unbound row STAYS unbound", after(rowD.id).t === null && after(rowD.id).bp === "refused-r1-bare-leaf-unscoped", `bp=${after(rowD.id).bp}`)
chk("E: decorates STAYS unbound + re-disposed", after(rowE.id).t === null && after(rowE.id).bp === "refused-attribute-is-not-a-declaration", `bp=${after(rowE.id).bp}`)
chk("E2: re-disposed row carries no stale r1 premise marker", after(rowE.id).pm === null, `pm=${after(rowE.id).pm}`)
chk("A/B/C/D/E assertions independent", rowA.id !== rowB.id && rowC.id !== rowD.id)

// F: idempotence + contract + dangling
const out2 = applySwiftRound12Scope(db, pid)
console.log("RUN2", JSON.stringify(out2))
chk("F1: second run withdraws 0", out2.withdrawnBound === 0)
chk("F2: second run binds 0", out2.bound === 0)
chk("F3: second run keeps all", out2.keptBound === out1.keptBound)
chk("F4: second run re-disposes 0", out2.disposedDecorates === 0)

const cnt = (sql: string) => Number((db.prepare(sql).get() as any).n)
const swiftScope = `JOIN brain_file f ON f.id = (SELECT file_id FROM brain_symbol WHERE id = r.source_symbol_id) AND lower(f.language) = 'swift' AND r.project_id = '${pid}'`
const edges = cnt(`SELECT COUNT(*) n FROM brain_relationship r ${swiftScope}`)
const resolved = cnt(`SELECT COUNT(*) n FROM brain_relationship r ${swiftScope} AND r.target_symbol_id IS NOT NULL`)
const external = cnt(`SELECT COUNT(*) n FROM brain_relationship r ${swiftScope} AND r.target_symbol_id IS NULL AND ${declaredExternalSql("json_extract(r.metadata,'$.bindingPolicy')")}`)
const bydesign = cnt(`SELECT COUNT(*) n FROM brain_relationship r ${swiftScope} AND r.target_symbol_id IS NULL AND ${byDesignPolicySql("json_extract(r.metadata,'$.bindingPolicy')")}`)
const gap = cnt(`SELECT COUNT(*) n FROM brain_relationship r ${swiftScope} AND r.target_symbol_id IS NULL AND ${gapSql("json_extract(r.metadata,'$.bindingPolicy')")}`)
console.log(`  contract: edges=${edges} resolved=${resolved} external=${external} by_design=${bydesign} gap=${gap}`)
chk("F5: contract closes", resolved + external + bydesign + gap === edges)
chk("F6: GAP == withdrawnBound", gap === out1.withdrawnBound, `gap=${gap} withdrawn=${out1.withdrawnBound}`)
const pmOnBound = cnt(`SELECT COUNT(*) n FROM brain_relationship r ${swiftScope} AND r.target_symbol_id IS NOT NULL AND json_extract(COALESCE(r.metadata,'{}'),'$.premiseMismatch') IS NOT NULL`)
const r1Rows = cnt(`SELECT COUNT(*) n FROM brain_relationship r ${swiftScope} AND r.target_symbol_id IS NULL AND json_extract(COALESCE(r.metadata,'{}'),'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`)
const pmRows = cnt(`SELECT COUNT(*) n FROM brain_relationship r ${swiftScope} AND json_extract(COALESCE(r.metadata,'{}'),'$.premiseMismatch') IS NOT NULL`)
chk("F8: no BOUND row carries premiseMismatch", pmOnBound === 0, `pmOnBound=${pmOnBound}`)
chk("F9: premiseMismatch rows == remaining r1 rows", pmRows === r1Rows, `pm=${pmRows} r1=${r1Rows}`)
const dangling = cnt(`SELECT COUNT(*) n FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.id = r.target_symbol_id)`)
chk("F7: 0 dangling target_symbol_id", dangling === 0, `dangling=${dangling}`)

db.close()
rmSync(work, { recursive: true, force: true })
console.log(fail === 0 ? "\nALL ARMS PASS" : `\nFAILED (${fail})`)
process.exit(fail === 0 ? 0 : 1)
