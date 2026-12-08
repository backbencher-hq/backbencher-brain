/**
 * RUST verification: is a row the store calls RESOLVED actually CORRECT?
 *
 * THE RUST TRAP. A same-named method on a DIFFERENT type is the hazard: `Captures` and a dozen
 * other structs all have methods named `iter`/`get`/`len`, and the resolver picks one project-wide.
 * Rust makes this decidable more often than the other three languages because a method call
 * `recv.method()` requires `recv`'s TYPE to be in scope, and a type is in scope only if the file
 * NAMES it (declares it, or imports it via `use`).
 *
 * THE DISCRIMINATING RULES:
 *
 *   1. INSTANTIATES TO A NON-CONSTRUCTIBLE KIND — Rust can construct structs, enums and enum
 *      VARIANTS (a variant is `Match::new(..)` / `Match { .. }`), so enum_member is legitimate and
 *      must NOT be flagged. What cannot be constructed is a `type` alias target recorded as a
 *      value, `method`, `function`, or `property`: PROVABLY WRONG.
 *   2. TEST-UNREACHABLE — a `crates/` source row bound to a `tests/` declaration. ripgrep declares
 *      `[[test]] path = "tests/tests.rs"` as a SEPARATE target: the library cannot see it.
 *   3. CROSS-FILE METHOD WITH UNREACHABLE OWNER — the classic trap. If the target is a method and
 *      its OWNER TYPE is neither declared in nor imported by the source file, the receiver cannot
 *      be that type, so the method cannot be that method: PROVABLY WRONG. Reachability is by NAME,
 *      which is what Rust itself resolves against.
 *   4. SAME-FILE — the declaration is right there: OK.
 *
 * Rows whose owner IS reachable stay UNVERIFIABLE unless the receiver assignment proves the type:
 * two types both in scope with the same method name is exactly the case a static checker must not
 * guess about.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: run-rust.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const pid = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p
const g = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as any).c ?? 0

const tableRows = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=?", pid)
const resolved  = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL", pid)
const nullSrc   = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL AND source_symbol_id IS NULL", pid)

// Rust-constructible symbol kinds. enum_member is INCLUDED on purpose (verified against source:
// `Match(&'a FlagInfo)` is a variant constructed as `Match::new`).
const CONSTRUCTIBLE = new Set(["struct", "enum", "enum_member", "class", "type", "interface"])

const rows = db.prepare(`
  SELECT r.id, r.relationship_type relType, r.line_number line,
         sf.path sp, sf.relative_path srp, sf.is_test_file stest, ss.file_id sfile,
         ts.name tname, ts.symbol_type tkind, tf.relative_path trp, tf.is_test_file ttest, tf.id tfile,
         owner.name oname, owner.file_id ofile, owner.symbol_type okind
    FROM brain_relationship r
    LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    LEFT JOIN brain_file   sf ON sf.id = ss.file_id
    LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_file   tf ON tf.id = ts.file_id
    LEFT JOIN brain_symbol owner ON owner.id = ts.owner_symbol_id
   WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL`).all(pid) as any[]

const cache = new Map<string, string[]>()
const linesOf = (p: string): string[] => {
  let l = cache.get(p)
  if (!l) { try { l = readFileSync(p, "utf8").split("\n") } catch { l = [] } cache.set(p, l) }
  return l
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// names a source file can reach: its own declarations + its `use` imports
const nameReachableInFile = (absPath: string, name: string): boolean => {
  const lines = linesOf(absPath)
  const useRe = new RegExp(`^\\s*use\\s+.*\\b${esc(name)}\\b`)
  const declRe = new RegExp(`^\\s*(pub(\\([^)]*\\))?\\s+)?(struct|enum|trait|type|fn|const|static|union)\\s+${esc(name)}\\b`)
  const implRe = new RegExp(`^\\s*impl(<[^>]*>)?\\s+.*\\b${esc(name)}\\b`)
  for (const l of lines) if (useRe.test(l) || declRe.test(l) || implRe.test(l)) return true
  return false
}

const out: Record<string, { resolved: number; OK: number; WRONG: number; UNVER: number; NOSRC: number }> = {}
const bumps = (ty: string) => (out[ty] ??= { resolved: 0, OK: 0, WRONG: 0, UNVER: 0, NOSRC: 0 })
const wrong: string[] = []

for (const r of rows) {
  const t = bumps(String(r.relType)); t.resolved++
  const lines = r.sp ? linesOf(String(r.sp)) : []
  if (!r.sp || !r.line || !lines.length) { t.NOSRC++; continue }
  const line = r.line >= 1 && r.line <= lines.length ? lines[r.line - 1] ?? null : null
  if (line === null) { t.NOSRC++; continue }

  // RULE 1 — instantiates must name a constructible kind.
  if (String(r.relType) === "instantiates" && !CONSTRUCTIBLE.has(String(r.tkind ?? ""))) {
    t.WRONG++
    if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  instantiates '${r.tname}' but that symbol is a ${r.tkind}`)
    continue
  }

  // RULE 2 — TEST-UNREACHABLE (crates/ cannot see the tests/ target).
  if (Number(r.stest ?? 0) === 0 && Number(r.ttest ?? 0) === 1) {
    t.WRONG++
    if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  '${r.tname}' -> ${r.trp} (tests/ is a separate [[test]] target)`)
    continue
  }

  const sameFile = String(r.sfile) === String(r.tfile)

  // RULE 3 — cross-file method whose owner type the source file cannot name.
  if (!sameFile && String(r.tkind) === "method" && r.oname) {
    if (!nameReachableInFile(String(r.sp), String(r.oname))) {
      t.WRONG++
      if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  '${r.oname}.${r.tname}' -> ${r.trp}  (owner type '${r.oname}' neither declared nor imported here)`)
      continue
    }
    t.UNVER++; continue
  }

  if (sameFile) { t.OK++; continue }
  t.UNVER++
}

const pad = (s: string | number, n: number) => String(s).padEnd(n)
console.log(`\n=== Rust (ripgrep): is "resolved" TRUE? ===`)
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
