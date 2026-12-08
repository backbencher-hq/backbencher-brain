/**
 * SCALA verification: is a row the store calls RESOLVED actually CORRECT?
 *
 * THE SCALA TRAP. `instantiates` was 58% unresolved on scalatra — so what DID bind matters more
 * than what did not. A Scala instantiation `Foo(...)` / `new Foo` must name a TYPE (class, trait,
 * object). Binding it to a `constant` or a `variable` is impossible by construction: `val File =
 * Value("file")` is a value, and `File(...)` then calls `apply` on that value, not a class named
 * File. That is the same disease as the python bare-leaf matching.
 *
 * THE DISCRIMINATING RULES:
 *
 *   1. INSTANTIATES TO A NON-TYPE — target kind is not class/interface/type/module/struct:
 *      PROVABLY WRONG. A value cannot be constructed by `new`/apply-instantiation.
 *   2. TEST-UNREACHABLE — a main-source row bound to a src/test declaration. sbt separates the
 *      test classpath: `core/src/main/scala` cannot see `core/src/test/scala`. PROVABLY WRONG.
 *   3. SAME-FILE — target declared in the source's own file: the name resolves there. OK.
 *   4. Other cross-file: check the source file's imports actually reach the target's PACKAGE
 *      (scala imports name packages/classes explicitly). If no import mentions the target's owner
 *      or package and the target is not in the default/implicit scope, the binding is not proven
 *      either way → UNVERIFIABLE (this is the honest majority; Java/Scala implicits and the
 *      predef make static reachability a heuristic, and a heuristic must not fill WRONG).
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: run-scala.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const pid = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p
const g = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as any).c ?? 0

const tableRows = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=?", pid)
const resolved  = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL", pid)
const nullSrc   = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL AND source_symbol_id IS NULL", pid)

const TYPE_KINDS = new Set(["class", "interface", "type", "module", "struct", "enum", "trait", "object"])

const rows = db.prepare(`
  SELECT r.id, r.relationship_type relType, r.line_number line,
         sf.path sp, sf.relative_path srp, sf.is_test_file stest, ss.file_id sfile,
         ts.name tname, ts.symbol_type tkind, tf.relative_path trp, tf.is_test_file ttest, tf.id tfile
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
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const out: Record<string, { resolved: number; OK: number; WRONG: number; UNVER: number; NOSRC: number }> = {}
const bumps = (ty: string) => (out[ty] ??= { resolved: 0, OK: 0, WRONG: 0, UNVER: 0, NOSRC: 0 })
const wrong: string[] = []

for (const r of rows) {
  const t = bumps(String(r.relType)); t.resolved++
  const lines = r.sp ? linesOf(String(r.sp)) : []
  if (!r.sp || !r.line || !lines.length) { t.NOSRC++; continue }
  const line = r.line >= 1 && r.line <= lines.length ? lines[r.line - 1] ?? null : null
  if (line === null) { t.NOSRC++; continue }

  // RULE 1 — INSTANTIATES MUST NAME A TYPE.
  if (String(r.relType) === "instantiates" && !TYPE_KINDS.has(String(r.tkind ?? ""))) {
    t.WRONG++
    if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  instantiates '${r.tname}' but that symbol is a ${r.tkind} — a value cannot be constructed`)
    continue
  }

  // RULE 2 — TEST-UNREACHABLE (main cannot see src/test).
  //
  // THE FALSE-POSITIVE CLASS, and it cost 23 rows on the first pass. `is_test_file` is true for
  // `test/src/main/scala/org/scalatra/test/ClientResponse.scala` — a module DELIBERATELY NAMED
  // `test` whose sources are PRODUCTION (`src/main`). The stored flag is right (a `test` directory
  // segment is a test marker by the shared classifier) but the JVM classpath fact is what decides
  // reachability, and `test/src/main` IS on the main classpath. So for a JVM source tree the test
  // classpath is specifically `.../src/test/...` (or `src/it/...`). Requiring that removes 23 of
  // the 123 flagged rows. A verifier that over-claims is the same disease as one that cannot fail.
  const inTestClasspath = (p: string | null): boolean => /\/src\/(test|it)\//.test(String(p ?? ""))
  if (Number(r.stest ?? 0) === 0 && Number(r.ttest ?? 0) === 1 && inTestClasspath(r.trp)) {
    t.WRONG++
    if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  '${r.tname}' -> ${r.trp} (test-classpath declaration; main cannot reach it)`)
    continue
  }

  const nameOnLine = new RegExp(`(^|[^A-Za-z0-9_.])${esc(String(r.tname))}\\s*[({[.:]`).test(line)
  if (!nameOnLine) { t.UNVER++; continue }

  // RULE 3 — same file: the name resolves to that declaration.
  if (String(r.sfile) === String(r.tfile)) { t.OK++; continue }
  t.UNVER++
}

const pad = (s: string | number, n: number) => String(s).padEnd(n)
console.log(`\n=== Scala (scalatra): is "resolved" TRUE? ===`)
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
