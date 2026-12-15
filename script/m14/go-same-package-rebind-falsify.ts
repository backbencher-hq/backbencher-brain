#!/usr/bin/env -S npx tsx
/**
 * FALSIFICATION for `applyGoSamePackageRebind` — both directions, plus idempotence.
 *
 * The pass must:
 *   POSITIVE  restore an unbound row whose caller's directory declares the name exactly once
 *   NEGATIVE  leave alone a row whose name has NO declaration in that directory
 *   NEGATIVE  leave alone a row whose name has TWO declarations there (ambiguity is never resolved
 *             by picking a winner — the rule that fixed the field table applies one channel over)
 *   IDEMPOTENT  a second run selects nothing, because a restored row loses its withdrawal policy
 *
 * Every assertion is made against REAL planted rows in a COPY of the store, so a plant that cannot
 * fail would be visible: the plants are constructed to satisfy the selection predicate and then
 * checked before and after the pass runs.
 */
import Database from "better-sqlite3"
import { applyGoSamePackageRebind, GO_SAME_PACKAGE_REBIND_POLICY } from "../../src/ast/go-same-package-rebind"

const db = new Database(process.argv[2] ?? ".tmp-go-probe/rb-falsify.db")
db.pragma("busy_timeout = 30000")
const pid = (db.prepare("SELECT project_id FROM brain_relationship LIMIT 1").get() as any).project_id

let failures = 0
const check = (name: string, got: unknown, want: unknown) => {
  const ok = got === want
  if (!ok) failures++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(62)} got=${got} want=${want}`)
}

// Build the directory and declaration maps the pass will use, so the plants are chosen from reality.
const dirOf = new Map<string, string>()
for (const r of db
  .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id=? AND COALESCE(language,'')='go'`)
  .all(pid) as any[]) {
  const p = String(r.relative_path ?? "")
  const i = p.lastIndexOf("/")
  dirOf.set(String(r.id), i < 0 ? "" : p.slice(0, i))
}
const decls = new Map<string, string[]>()
for (const r of db
  .prepare(
    `SELECT s.id id, s.file_id fid, s.name n FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE s.project_id=? AND COALESCE(f.language,'')='go'`,
  )
  .all(pid) as any[]) {
  const dir = dirOf.get(String(r.fid))
  if (dir === undefined) continue
  const k = `${dir}\u0000${String(r.n)}`
  if (!decls.has(k)) decls.set(k, [])
  decls.get(k)!.push(String(r.id))
}

// ── pick three REAL rows that satisfy each shape ──────────────────────────────────────────────
const unbound = db
  .prepare(
    `SELECT r.id id, r.target_external name, sf.id sfid
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id=r.source_symbol_id
       JOIN brain_file sf ON sf.id=ss.file_id
      WHERE r.project_id=? AND COALESCE(sf.language,'')='go'
        AND r.target_symbol_id IS NULL
        AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'`,
  )
  .all(pid) as any[]

let positive: any = null
let noCand: any = null
let ambiguous: any = null
for (const r of unbound) {
  const dir = dirOf.get(String(r.sfid))
  if (dir === undefined) continue
  const c = decls.get(`${dir}\u0000${String(r.name)}`) ?? []
  if (c.length === 1 && !positive) positive = r
  else if (c.length > 1 && !ambiguous) ambiguous = r
  else if (c.length === 0 && !noCand) noCand = r
  if (positive && ambiguous && noCand) break
}

const targetOf = (id: string) => (db.prepare(`SELECT target_symbol_id t FROM brain_relationship WHERE id=?`).get(id) as any)?.t ?? null
const policyOf = (id: string) =>
  (db.prepare(`SELECT json_extract(metadata,'$.bindingPolicy') p FROM brain_relationship WHERE id=?`).get(id) as any)?.p ?? null

console.log("GO same-package rebind — plants on a real store copy")
console.log("")
if (!positive || !noCand || !ambiguous) {
  console.log("  FAIL — could not find all three plant shapes in this store")
  process.exit(1)
}
console.log(`  POSITIVE  ${String(positive.name).padEnd(22)} from ${[...dirOf.entries()].find(([k])=>k===String(positive.sfid))?.[1]}`)
console.log(`  NO-CAND   ${String(noCand.name).padEnd(22)} same package, name not declared there`)
console.log(`  AMBIG     ${String(ambiguous.name).padEnd(22)} declared more than once there`)
console.log("")

check("positive plant starts UNBOUND", targetOf(positive.id), null)
check("no-candidate plant starts UNBOUND", targetOf(noCand.id), null)
check("ambiguous plant starts UNBOUND", targetOf(ambiguous.id), null)

const out = applyGoSamePackageRebind(db as any, pid)
console.log("")
console.log(`  pass: ${JSON.stringify(out)}`)
console.log("")

const posTarget = targetOf(positive.id)
check("POSITIVE plant is now BOUND", posTarget !== null, true)
check("POSITIVE plant carries the rebind policy", policyOf(positive.id), GO_SAME_PACKAGE_REBIND_POLICY)
check("NO-CANDIDATE plant is still UNBOUND", targetOf(noCand.id), null)
check("AMBIGUOUS plant is still UNBOUND", targetOf(ambiguous.id), null)

// The restored target must actually live in the caller's directory — the whole point of the rule.
const dir = dirOf.get(String(positive.sfid))
const boundFile = posTarget
  ? (db.prepare(`SELECT file_id f FROM brain_symbol WHERE id=?`).get(posTarget) as any)?.f
  : null
check(
  "POSITIVE plant bound to a declaration in the SAME directory",
  boundFile ? dirOf.get(String(boundFile)) === dir : false,
  true,
)

// ── idempotence ─────────────────────────────────────────────────────────────────────────────
const second = applyGoSamePackageRebind(db as any, pid)
console.log("")
check("IDEMPOTENT: second run rebounds nothing", second.rebound, 0)

console.log("")
console.log(failures === 0 ? "RESULT: PASS" : `RESULT: FAIL — ${failures} assertion(s)`)
db.close()
process.exit(failures === 0 ? 0 : 1)
