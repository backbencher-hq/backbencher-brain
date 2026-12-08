/**
 * R verification: is a row the store calls RESOLVED actually CORRECT?
 *
 * WHY R IS ITS OWN TRAP. R resolves `x$method()` by the RUNTIME CLASS of `x`, which no static
 * analyzer can know — and the store's own resolver binds such a call to a `property`/`method`
 * symbol chosen project-wide. That is the `r1-qualified-name` shape the lead found in python:
 * a bare leaf matched against a table with no file scoping.
 *
 * THE DISCRIMINATING RULES (each decided by a language fact, never by name presence):
 *
 *   1. TEST-UNREACHABLE (proven in round 4). A production file cannot reference a symbol whose
 *      only declaration lives under tests/ — tests are run by testthat separately and nothing in
 *      R/ sources them. A production row bound to a test-file declaration is PROVABLY WRONG.
 *
 *   2. CROSS-FILE PROPERTY/METHOD WITHOUT REACHABILITY. If the target is a member (`property`,
 *      `method`, `function`) declared in ANOTHER file, the source file must be able to see that
 *      owner at all: it must be in the same package namespace. For ggplot2 (a single package, no
 *      NAMESPACE imports for internal symbols) every R/ file can reach every other, so a cross-
 *      file member binding among R/ files is NOT decidable this way — it is UNVERIFIABLE.
 *
 *   3. `$`-ACCESS ON A VALUE. `x$field` where `x` is not a known object cannot be resolved
 *      statically at all. When the source line's access is `$` the binding is UNVERIFIABLE,
 *      never OK. This is the honest majority for R and the reason an R verifier that reports a
 *      high OK rate is lying.
 *
 * Rows that survive as OK are those where the line NAMES the target and the target is declared
 * in the same file (a local function), which is decided by construction.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: run-r.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const pid = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p

const g = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as any).c ?? 0

// ── THE RECEIPT ────────────────────────────────────────────────────────────────────────────────
const tableRows = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=?", pid)
const resolved  = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL", pid)
const nullSrc   = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL AND source_symbol_id IS NULL", pid)

const rows = db.prepare(`
  SELECT r.id, r.relationship_type relType, r.line_number line,
         sf.path sp, sf.relative_path srp, sf.is_test_file stest,
         ts.name tname, ts.symbol_type tkind, ts.line_start tline,
         tf.relative_path trp, tf.is_test_file ttest, tf.id tfile,
         ss.file_id sfile, ss.name sname
    FROM brain_relationship r
    LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    LEFT JOIN brain_file   sf ON sf.id = ss.file_id
    LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_file   tf ON tf.id = ts.file_id
   WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL`).all(pid) as any[]

const cache = new Map<string, string[]>()
const linesOf = (p: string): string[] => {
  let l = cache.get(p)
  if (!l) { try { l = readFileSync(p, "utf8").split("\n") } catch { l = [] } cache.set(p, l) }
  return l
}

const out: Record<string, { resolved: number; OK: number; WRONG: number; UNVER: number; NOSRC: number }> = {}
const wrong: string[] = []
const bump = (ty: string) => (out[ty] ??= { resolved: 0, OK: 0, WRONG: 0, UNVER: 0, NOSRC: 0 })

for (const r of rows) {
  const t = bump(String(r.relType)); t.resolved++
  if (!r.sp) { t.NOSRC++; continue }
  const lines = linesOf(String(r.sp))
  const line = r.line && r.line >= 1 && r.line <= lines.length ? lines[r.line - 1] ?? null : null
  if (line === null) { t.NOSRC++; continue }

  // RULE 1 — TEST-UNREACHABLE. Proven in round 4: nothing in R/ sources tests/.
  if (Number(r.stest ?? 0) === 0 && Number(r.ttest ?? 0) === 1) {
    t.WRONG++
    if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  bound '${r.tname}' -> ${r.trp} (test-only declaration; production cannot reach it)`)
    continue
  }

  // RULE 3 — `$` access is a runtime dispatch on an unknown object: never OK.
  // The line must actually contain the access to judge it at all.
  const hasDollar = line.includes(`$${String(r.tname)}`)
  const bare = new RegExp(`(^|[^A-Za-z0-9._])${String(r.tname).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\(`).test(line)
  if (!hasDollar && !bare) { t.UNVER++; continue }   // name not even on the line: do not judge

  if (hasDollar) { t.UNVER++; continue }             // R style dispatch: not statically decidable

  // RULE 2 — a bare call that names the target. Decided only when the target is declared in the
  // SAME file (then the name is unambiguously that local), or when the target is an EXTERNAL /
  // base-namespace claim (the line names the function and the store says it is external).
  if (String(r.sfile) === String(r.tfile)) { t.OK++; continue }
  t.UNVER++
}

const pad = (s: string | number, n: number) => String(s).padEnd(n)
console.log(`\n=== R (ggplot2): is "resolved" TRUE? ===`)
console.log(`receipt: table rows=${tableRows}  resolved=${resolved}  resolved_with_NULL_source=${nullSrc}  attributable=${resolved - nullSrc}`)
console.log("")
console.log(pad("type", 14) + pad("resolved", 10) + pad("OK", 9) + pad("WRONG", 8) + pad("UNVER", 9) + pad("NOSRC", 8) + "wrong%")
let TR = 0, TK = 0, TW = 0, TU = 0
for (const ty of Object.keys(out).sort((a, b) => out[b].resolved - out[a].resolved)) {
  const t = out[ty]!; TR += t.resolved; TK += t.OK; TW += t.WRONG; TU += t.UNVER
  console.log(pad(ty, 14) + pad(t.resolved, 10) + pad(t.OK, 9) + pad(t.WRONG, 8) + pad(t.UNVER, 9) + pad(t.NOSRC, 8) + (t.resolved ? (100 * t.WRONG / t.resolved).toFixed(1) + "%" : "-"))
}
console.log(pad("TOTAL", 14) + pad(TR, 10) + pad(TK, 9) + pad(TW, 8) + pad(TU, 9))
console.log(`\nWRONG = ${TW} of ${TR} (${(100 * TW / Math.max(1, TR)).toFixed(2)}%)`)
for (const w of wrong) console.log("  " + w)
