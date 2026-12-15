#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for `applyGoFieldTypeExternal`.
 *
 * Plants on a real store copy, both directions plus idempotence:
 *
 *   POSITIVE  a field whose declared type names a package this file imports from OUTSIDE the project
 *             -> declared external, and the row records WHICH claim (stdlib-sub vs third-party)
 *   NEGATIVE  a field whose declared type is UNQUALIFIED (project's own package)
 *             -> must NOT be declared external
 *   NEGATIVE  a field name with TWO candidate declared types
 *             -> must NOT be declared external (ambiguity is never resolved by picking a winner)
 *   IDEMPOTENT second run disposes nothing
 *
 * The plants are located by the same evidence the pass uses, so a plant that could not fail would be
 * visible. Where a shape does not exist the test says so instead of silently skipping.
 */
import Database from "better-sqlite3"
import {
  applyGoFieldTypeExternal,
  GO_FIELD_CLAIM_STDLIB_SUB,
  GO_FIELD_CLAIM_THIRD_PARTY,
} from "../../src/ast/go-field-type-external"

const db = new Database(process.argv[2] ?? ".tmp-go-probe/field-falsify.db")
db.pragma("busy_timeout = 30000")
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

let failures = 0
const check = (name: string, got: unknown, want: unknown) => {
  const ok = got === want
  if (!ok) failures++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(60)} got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)
}

// The same evidence the pass uses.
const fieldTypes = new Map<string, Set<string>>()
for (const r of db
  .prepare(
    `SELECT s.name n, s.return_type t FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE s.project_id=? AND COALESCE(f.language,'')='go' AND s.symbol_type='property'
        AND s.return_type IS NOT NULL AND length(trim(s.return_type))>0`,
  )
  .all(pid) as any[]) {
  const n = String(r.n), t = String(r.t).trim()
  if (!fieldTypes.has(n)) fieldTypes.set(n, new Set())
  fieldTypes.get(n)!.add(t)
}
const imps = new Map<string, Map<string, { ext: string[]; int: string[] }>>()
for (const r of db
  .prepare(
    `SELECT i.file_id fid, COALESCE(NULLIF(i.imported_as,''),NULLIF(i.imported_name,'')) q,
            i.import_path p, i.is_external e
       FROM brain_import i JOIN brain_file f ON f.id=i.file_id
      WHERE f.project_id=? AND COALESCE(f.language,'')='go'`,
  )
  .all(pid) as any[]) {
  const q = String(r.q ?? ""), p = String(r.p ?? "")
  if (!q || !p) continue
  const fid = String(r.fid)
  if (!imps.has(fid)) imps.set(fid, new Map())
  const m = imps.get(fid)!
  let e = m.get(q)
  if (!e) { e = { ext: [], int: [] }; m.set(q, e) }
  if (Number(r.e ?? 0) === 1) e.ext.push(p); else e.int.push(p)
}

const rows = db
  .prepare(
    `SELECT r.id id, r.target_external leaf,
            COALESCE(json_extract(r.metadata,'$.callExpression'),
                     json_extract(r.metadata,'$.selectorText')) expr, sf.id sfid
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id=r.source_symbol_id
       JOIN brain_file sf ON sf.id=ss.file_id
      WHERE r.project_id=? AND COALESCE(sf.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
        AND json_extract(r.metadata,'$.isExternalTarget') IS NULL`,
  )
  .all(pid) as any[]

let pos: any = null, negUnqualified: any = null, negAmbiguous: any = null
for (const r of rows) {
  const ce = String(r.expr ?? "").trim()
  const leaf = String(r.leaf ?? "")
  const suf = "." + leaf
  if (!ce.endsWith(suf)) continue
  const recv = ce.slice(0, ce.length - suf.length)
  if (!recv || recv.includes("(")) continue
  const dot = recv.lastIndexOf(".")
  const seg = dot < 0 ? recv : recv.slice(dot + 1)
  const ts = fieldTypes.get(seg)
  if (!ts) continue
  if (ts.size > 1) { if (!negAmbiguous) negAmbiguous = r; continue }
  let t = [...ts][0]!.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  const td = t.indexOf(".")
  if (td < 0) { if (!negUnqualified) negUnqualified = r; continue }
  const q = t.slice(0, td)
  const e = imps.get(String(r.sfid))?.get(q)
  if (e && e.int.length === 0 && e.ext.length === 1 && !pos) pos = r
}

console.log("GO field-type external — plants on a real store copy")
console.log("")
if (!pos) { console.log("  FAIL — no positive plant shape present"); process.exit(1) }
console.log(`  POSITIVE      ${String(pos.expr).padEnd(30)} field type names an external package`)
console.log(`  NEG-UNQUAL    ${String(negUnqualified?.expr ?? "(none)").padEnd(30)} field type has no package qualifier`)
console.log(`  NEG-AMBIG     ${String(negAmbiguous?.expr ?? "(none)").padEnd(30)} field name has >1 candidate type`)
console.log("")

const rec = (id: string) =>
  db.prepare(
    `SELECT json_extract(metadata,'$.isExternalTarget') ext,
            json_extract(metadata,'$.externalClaimKind') kind,
            json_extract(metadata,'$.externalProvenance') prov,
            target_symbol_id t
       FROM brain_relationship WHERE id=?`,
  ).get(id) as any

const before = rec(pos.id)
check("positive starts with no external claim", before.ext, null)

const out = applyGoFieldTypeExternal(db as any, pid)
console.log("")
console.log(`  pass: ${JSON.stringify(out)}`)
console.log("")

const after = rec(pos.id)
check("POSITIVE is now external", Number(after.ext), 1)
check("POSITIVE records WHICH claim it carries", typeof after.kind === "string" && after.kind.length > 0, true)
check(
  "POSITIVE claim is one of the two distinguishable kinds",
  after.kind === GO_FIELD_CLAIM_STDLIB_SUB || after.kind === GO_FIELD_CLAIM_THIRD_PARTY,
  true,
)
check("POSITIVE carries a provenance", typeof after.prov === "string" && after.prov.startsWith("go-field-type-"), true)
check("POSITIVE gained no target (a relabel, not a bind)", after.t, null)

if (negUnqualified) check("NEG-UNQUALIFIED stays undisposed", Number(rec(negUnqualified.id).ext ?? 0), 0)
else console.log("  (skipped NEG-UNQUALIFIED — shape absent in this store)")
if (negAmbiguous) {
  check("NEG-AMBIGUOUS stays undisposed", Number(rec(negAmbiguous.id).ext ?? 0), 0)
  check("NEG-AMBIGUOUS is counted as ambiguous, not silently dropped", out.ambiguousFieldType > 0, true)
} else console.log("  (skipped NEG-AMBIGUOUS — shape absent in this store)")

const second = applyGoFieldTypeExternal(db as any, pid)
console.log("")
check(
  "IDEMPOTENT: second run disposes nothing",
  second.disposedStdlibSub + second.disposedThirdParty,
  0,
)

console.log("")
console.log(failures === 0 ? "RESULT: PASS" : `RESULT: FAIL — ${failures} assertion(s)`)
db.close()
process.exit(failures === 0 ? 0 : 1)
