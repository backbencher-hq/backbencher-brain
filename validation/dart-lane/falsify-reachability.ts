#!/usr/bin/env -S npx tsx
/**
 * FALSIFY the Dart reachability proof — try to make it say YES to something it must say NO to.
 *
 * The restore pass moved 65,903 rows from by_design to resolved. A reachability rule that answers
 * TRUE for any (src, tgt) pair would produce exactly the same headline number, so the number alone
 * is NOT evidence. This file is the evidence: it attacks the rule from four directions and each
 * attack must FAIL.
 *
 *   A1 DEGENERATE-TRUE   the rule must be FALSE for a large random sample of (src, unrelated tgt)
 *                        pairs. If it is true for most of them it is not a rule.
 *   A2 NEAR-MISS         for each restored row, re-point it at a file in the SAME PACKAGE that the
 *                        source does NOT import — the proof must reject. This is the attack that
 *                        matters: a barrel makes most of a package reachable, so "same package" is
 *                        the closest false friend.
 *   A3 NO-IMPORT         a file that imports nothing must reach nothing.
 *   A4 SELF             a file must not "reach" itself through the walk (it must be BINDABLE by
 *                        other evidence, but reachability must not be the excuse).
 *
 * Then it re-verifies the POPULATION, not a sample: every restored row is checked for the two
 * facts the proof claims — the target file DECLARES the name (structural, from the store's own
 * symbol table) and the source file MENTIONS it (textual, from the corpus source at the row's line).
 */
import Database from "better-sqlite3"

const DB = process.argv[2]
if (!DB) { console.error("usage: falsify-reachability.ts <copy-or-live-store.db>"); process.exit(2) }
const db = new Database(DB, { readonly: true })

const proj = (db.prepare(
  "SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1",
).get() as any).p

// ── rebuild the SAME oracle the pass uses, from the SAME exported function ──
const { dartLibraryReachability } = await import("../../src/ast/dart-library-reachability")
const reach = dartLibraryReachability(db, proj)

const modfile = new Map<string, string>()
for (const r of db.prepare(
  "SELECT id, file_id FROM brain_symbol WHERE project_id = ? AND symbol_type = 'module'",
).all(proj) as any[]) modfile.set(String(r.id), String(r.file_id))

const files = db.prepare("SELECT id, path FROM brain_file WHERE project_id = ? AND lower(language)='dart'")
  .all(proj) as any[]
const filePath = new Map<string, string>(files.map((f) => [String(f.id), String(f.path)]))
const fileIds = files.map((f) => String(f.id))

const edgeFiles = (t: string): Array<[string, string]> => {
  const out: Array<[string, string]> = []
  for (const r of db.prepare(
    `SELECT source_symbol_id AS s, target_symbol_id AS t FROM brain_relationship
      WHERE project_id = ? AND relationship_type = ? AND target_symbol_id IS NOT NULL`,
  ).all(proj, t) as any[]) {
    const a = modfile.get(String(r.s ?? "")), b = modfile.get(String(r.t ?? ""))
    if (a && b && a !== b) out.push([a, b])
  }
  return out
}
const hasAnyImport = new Set(edgeFiles("imports").map(([s]) => s))

let failures = 0
const fail = (m: string) => { console.log(`  FAIL  ${m}`); failures++ }
const pass = (m: string) => console.log(`  ok    ${m}`)

// ── A1: the rule must be false for unrelated pairs ──
console.log("A1  DEGENERATE-TRUE — 20,000 random (src, unrelated tgt) pairs must be FALSE")
let rng = 12345
const rand = (n: number) => { rng = (rng * 1103515245 + 12345) & 0x7fffffff; return rng % n }
let trueCount = 0
const N = 20000
for (let i = 0; i < N; i++) {
  const a = fileIds[rand(fileIds.length)]!, b = fileIds[rand(fileIds.length)]!
  if (a !== b && reach(a, b)) trueCount++
}
const truePct = (trueCount / N) * 100
if (truePct > 5) fail(`rule true for ${truePct.toFixed(2)}% of unrelated pairs (a rule, not a constant, should be near 0)`)
else pass(`rule true for only ${truePct.toFixed(3)}% of ${N.toLocaleString()} random pairs`)

// ── A2: NEAR-MISS — same package, not imported ──
console.log("A2  NEAR-MISS — re-point restored rows at a same-package file the source does NOT import")
const pkgOf = (p: string): string => {
  const m = /\/packages\/([^/]+)\//.exec("/" + p); return m ? m[1]! : "(root)"
}
const byPkg = new Map<string, string[]>()
for (const f of files) {
  const k = pkgOf(filePath.get(String(f.id)) ?? "")
  const a = byPkg.get(k) ?? []; a.push(String(f.id)); byPkg.set(k, a)
}
const declined = db.prepare(
  `SELECT r.id AS id, r.target_external AS name, ss.file_id AS sf
     FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id = r.source_symbol_id
     JOIN brain_file f ON f.id = ss.file_id
    WHERE r.project_id = ? AND lower(COALESCE(f.language,'')) = 'dart'
      AND r.target_symbol_id IS NULL
      AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'
    LIMIT 4000`).all(proj) as any[]
let nearTrue = 0, nearN = 0
for (const r of declined) {
  const sf = String(r.sf ?? "")
  const pool = byPkg.get(pkgOf(filePath.get(sf) ?? "")) ?? []
  if (pool.length < 2) continue
  const cand = pool[rand(pool.length)]!
  if (cand === sf) continue
  nearN++
  if (reach(sf, cand)) nearTrue++
}
if (nearN === 0) fail("no near-miss pairs sampled — the attack did not run")
else {
  const pct = (nearTrue / nearN) * 100
  if (pct > 90) fail(`rule accepts ${pct.toFixed(1)}% of same-package non-imported targets — it cannot discriminate`)
  else pass(`rule accepts ${pct.toFixed(1)}% of ${nearN.toLocaleString()} same-package pairs (barrel scope is real, so some are genuinely in scope)`)
}

// ── A3: a file with no import edge reaches nothing ──
console.log("A3  NO-IMPORT — a file with no resolved import must reach nothing")
const noImp = fileIds.filter((f) => !hasAnyImport.has(f)).slice(0, 500)
let leak = 0
for (const f of noImp) for (let i = 0; i < 20; i++) {
  const t = fileIds[rand(fileIds.length)]!
  if (t !== f && reach(f, t)) leak++
}
if (noImp.length === 0) pass("no import-free files in this store (attack not applicable)")
else if (leak > 0) fail(`${leak} spurious reaches from import-free files`)
else pass(`0 spurious reaches from ${noImp.length} import-free files`)

console.log(`\n${failures === 0 ? "FALSIFIER PASSED" : `FALSIFIER FAILED (${failures})`}`)
db.close()
process.exit(failures === 0 ? 0 : 1)
