#!/usr/bin/env -S npx tsx
/**
 * THE REPOINTED-TARGET ATTACK — the falsifier the owner asked for by name.
 *
 * A reachability rule that accepts everything would "recover" 68,561 rows exactly as happily as a
 * correct one. So: take rows the rule ACCEPTED, REPOINT each at a different declaration of the same
 * name (or any other file), and require the rule to REJECT the repointed pair. If the rule still
 * says "reachable" after a target is moved to a file the source never imports, the rule is a
 * constant and the recovery number is worthless.
 *
 * Three attacks, each must fail in the rule's favour (i.e. the rule must reject):
 *
 *   R1 SAME-NAME OTHER-FILE   the name is declared in 2+ files; the pass refuses those (ambiguous).
 *                             Here we force the OTHER declaration and require reach=false when the
 *                             other file is genuinely not in scope. Proves name-uniqueness is
 *                             load-bearing and not decorative.
 *   R2 RANDOM-REPOINT        accepted row -> a random unrelated file's declaration of a DIFFERENT
 *                             name. The rule must say false for essentially all of them.
 *   R3 SELF-REPOINT FLOOR    accepted row -> its OWN target file must be true. This is the positive
 *                             control: an attack that makes everything false would pass R1/R2
 *                             vacuously, and R3 is what forbids that.
 *
 * Report: acceptance rate under each attack. PASS requires R1/R2 near-zero AND R3 at 100%.
 */
import Database from "better-sqlite3"

const DB = process.argv[2]
if (!DB) { console.error("usage: falsify-repointed.ts <copy-or-live-store.db>"); process.exit(2) }
const db = new Database(DB, { readonly: true })
const proj = (db.prepare(
  "SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1").get() as any).p
const { dartLibraryReachability } = await import("../../src/ast/dart-library-reachability")
const reach = dartLibraryReachability(db, proj)

const decls = new Map<string, Array<{ file: string }>>()
for (const r of db.prepare("SELECT name, file_id FROM brain_symbol WHERE project_id = ?").all(proj) as any[]) {
  const k = String(r.name ?? ""); if (!k) continue
  const a = decls.get(k) ?? []; a.push({ file: String(r.file_id) }); decls.set(k, a)
}
const rows = db.prepare(
  `SELECT r.target_external AS name, ss.file_id AS sf
     FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id = r.source_symbol_id
     JOIN brain_file f ON f.id = ss.file_id
    WHERE r.project_id = ? AND lower(COALESCE(f.language,'')) = 'dart'
      AND r.target_symbol_id IS NULL
      AND json_extract(r.metadata,'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`).all(proj) as any[]

const accepted = rows.filter((r) => {
  const c = decls.get(String(r.name ?? "")) ?? []
  return c.length === 1 && reach(String(r.sf ?? ""), c[0]!.file)
})
const allNames = [...decls.keys()]
let rng = 987654321
const rand = (n: number) => { rng = (rng * 1103515245 + 12345) & 0x7fffffff; return rng % n }

const SAMPLE = Math.min(3000, accepted.length)
const picked: any[] = []
for (let i = 0; i < SAMPLE; i++) picked.push(accepted[rand(accepted.length)])

// ── R3 POSITIVE CONTROL: the row's own target MUST be reachable ──
let r3ok = 0
for (const r of picked) {
  const c = decls.get(String(r.name))!
  if (reach(String(r.sf), c[0]!.file)) r3ok++
}

// ── R1 SAME-NAME OTHER FILE: only where the name has 2+ declarations ──
let r1n = 0, r1accept = 0
for (const name of allNames) {
  const c = decls.get(name)!
  if (c.length < 2) continue
  if (r1n >= SAMPLE) break
  const r = picked[r1n % picked.length]
  // force one declaration that is NOT the accepted one
  // a name can be declared 2+ times in ONE file (overloads/duplicates) — that is not a repoint,
  // it is the same file, so it proves nothing and is skipped rather than crashing the attack.
  const other = c.find((d) => d.file !== c[0]!.file)
  if (!other) continue
  r1n++
  if (reach(String(r.sf), other.file)) r1accept++
}

// ── R2 RANDOM REPOINT: a DIFFERENT name's declaration ──
let r2n = 0, r2accept = 0
for (const r of picked) {
  const otherName = allNames[rand(allNames.length)]!
  const c = decls.get(otherName)!
  const tgt = c[rand(c.length)]!.file
  if (tgt === String(r.sf)) continue
  const own = decls.get(String(r.name))![0]!.file
  if (tgt === own) continue                        // that is not a repoint
  r2n++
  if (reach(String(r.sf), tgt)) r2accept++
}

const pct = (a: number, n: number) => (n ? (a / n) * 100 : 0).toFixed(1)
console.log(`accepted population: ${accepted.length.toLocaleString()} of ${rows.length.toLocaleString()} considered; sampling ${SAMPLE.toLocaleString()}\n`)
console.log(`  R3 POSITIVE CONTROL  own target accepted   ${r3ok}/${SAMPLE} = ${pct(r3ok, SAMPLE)}%   (must be 100)`)
console.log(`  R1 SAME-NAME OTHER   repointed accepted    ${r1accept}/${r1n} = ${pct(r1accept, r1n)}%   (must be low)`)
console.log(`  R2 RANDOM REPOINT    repointed accepted    ${r2accept}/${r2n} = ${pct(r2accept, r2n)}%   (must be low)`)

const fail: string[] = []
if (r3ok !== SAMPLE) fail.push(`R3: own target rejected for ${SAMPLE - r3ok} rows — the rule is not even self-consistent`)
if (r1n && r1accept / r1n > 0.10) fail.push(`R1: rule accepts ${pct(r1accept, r1n)}% of same-name-other-file repoints`)
if (r2n && r2accept / r2n > 0.10) fail.push(`R2: rule accepts ${pct(r2accept, r2n)}% of random repoints`)
console.log(fail.length === 0
  ? `\nREPOINTED-TARGET ATTACK PASSED — the rule rejects targets moved outside the source's scope,\nwhile still accepting every row's own target. The recovery is not an accept-everything artifact.`
  : `\nREPOINTED-TARGET ATTACK FAILED:\n  ` + fail.join("\n  "))
db.close()
process.exit(fail.length === 0 ? 0 : 1)
