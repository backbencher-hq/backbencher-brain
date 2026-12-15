#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for `applyGoExternalQualifierDisposition`.
 *
 * Both directions, on real planted rows in a copy of the store:
 *
 *   POSITIVE  a row whose qualifier IS an external import -> declared-external, naming that path
 *   NEGATIVE  a row whose qualifier matches NO import      -> stays refused (the refusal is honest:
 *             a bare variable's type is genuinely unknown)
 *   NEGATIVE  a row whose qualifier matches an INTERNAL import -> untouched (that is the binder's
 *             population, and disposing of it here would steal a bindable row)
 *   IDEMPOTENT second run disposes nothing
 *
 * The plants are selected FROM the real store by the same predicate the pass uses, so a plant that
 * could not fail would be visible. Where a shape does not exist in the store the test says so rather
 * than silently skipping.
 */
import Database from "better-sqlite3"
import { applyGoExternalQualifierDisposition, GO_EXTERNAL_QUALIFIER_POLICY } from "../../src/ast/go-external-qualifier"

const db = new Database(process.argv[2] ?? ".tmp-go-probe/ext-falsify.db")
db.pragma("busy_timeout = 30000")
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

let failures = 0
const check = (name: string, got: unknown, want: unknown) => {
  const ok = got === want
  if (!ok) failures++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(64)} got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)
}

// imports per file, split exactly as the pass does
const ext = new Map<string, Set<string>>()
const int = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT i.file_id fid, COALESCE(NULLIF(i.imported_as,''),NULLIF(i.imported_name,'')) q, i.is_external e
       FROM brain_import i JOIN brain_file f ON f.id=i.file_id
      WHERE f.project_id=? AND COALESCE(f.language,'')='go'`,
  )
  .all(pid) as any[]) {
  const fid = String(r.fid), q = String(r.q ?? "")
  if (!q) continue
  const m = Number(r.e ?? 0) === 1 ? ext : int
  if (!m.has(fid)) m.set(fid, new Set())
  m.get(fid)!.add(q)
}

const rows = db
  .prepare(
    `SELECT r.id id, sf.id sfid, json_extract(r.metadata,'$.callExpression') ce
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id=r.source_symbol_id
       JOIN brain_file sf ON sf.id=ss.file_id
      WHERE r.project_id=? AND COALESCE(sf.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy')='refused-unvalidated-qualifier'`,
  )
  .all(pid) as any[]

let posRow: any = null, negNoImport: any = null, negInternal: any = null
for (const r of rows) {
  const ce = typeof r.ce === "string" ? r.ce.trim() : ""
  const dot = ce.indexOf(".")
  if (dot <= 0) { if (!negNoImport) negNoImport = r; continue }
  const q = ce.slice(0, dot)
  const isExt = ext.get(String(r.sfid))?.has(q) ?? false
  const isInt = int.get(String(r.sfid))?.has(q) ?? false
  if (isExt && !isInt && !posRow) posRow = r
  else if (isInt && !negInternal) negInternal = r
  else if (!isExt && !isInt && !negNoImport) negNoImport = r
}

const policyOf = (id: string) =>
  (db.prepare(`SELECT json_extract(metadata,'$.bindingPolicy') p FROM brain_relationship WHERE id=?`).get(id) as any)?.p
const specOf = (id: string) =>
  (db.prepare(`SELECT json_extract(metadata,'$.externalSpecifier') s FROM brain_relationship WHERE id=?`).get(id) as any)?.s
const targetOf = (id: string) =>
  (db.prepare(`SELECT target_symbol_id t FROM brain_relationship WHERE id=?`).get(id) as any)?.t

console.log("GO external-qualifier disposition — plants on a real store copy")
console.log("")
if (!posRow) { console.log("  FAIL — no positive plant shape present"); process.exit(1) }
console.log(`  POSITIVE   ${String(posRow.ce).padEnd(24)} qualifier is an EXTERNAL import`)
console.log(`  NEG-NOIMPORT ${String(negNoImport?.ce ?? "(none found)").padEnd(22)} qualifier matches no import`)
console.log(`  NEG-INTERNAL ${String(negInternal?.ce ?? "(none found)").padEnd(22)} qualifier matches an INTERNAL import`)
console.log("")

check("positive starts refused-unvalidated-qualifier", policyOf(posRow.id), "refused-unvalidated-qualifier")

const out = applyGoExternalQualifierDisposition(db as any, pid)
console.log("")
console.log(`  pass: ${JSON.stringify(out)}`)
console.log("")

check("POSITIVE is now declared-external", policyOf(posRow.id), GO_EXTERNAL_QUALIFIER_POLICY)
check("POSITIVE names the external package it proved", typeof specOf(posRow.id) === "string" && specOf(posRow.id).length > 0, true)
check("POSITIVE gained no target (a relabel, not a bind)", targetOf(posRow.id), null)
if (negNoImport) check("NEG-NOIMPORT stays refused", policyOf(negNoImport.id), "refused-unvalidated-qualifier")
else console.log("  (skipped NEG-NOIMPORT — shape absent in this store)")
if (negInternal) check("NEG-INTERNAL stays refused", policyOf(negInternal.id), "refused-unvalidated-qualifier")
else console.log("  (skipped NEG-INTERNAL — shape absent in this store)")

const second = applyGoExternalQualifierDisposition(db as any, pid)
console.log("")
check("IDEMPOTENT: second run disposes nothing", second.disposed, 0)

console.log("")
console.log(failures === 0 ? "RESULT: PASS" : `RESULT: FAIL — ${failures} assertion(s)`)
db.close()
process.exit(failures === 0 ? 0 : 1)
