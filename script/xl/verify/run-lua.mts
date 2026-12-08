/**
 * LUA verification: is a row the store calls RESOLVED actually CORRECT?
 *
 * THE LUA TRAP, stated precisely. Lua binds by lexical scope. Kong opens nearly every module with
 * `local assert = assert`, `local type = type`, `local pairs = pairs` — aliasing the stdlib into a
 * local. So a call to `type(x)` on line 40 of that file means THE LOCAL, and a store row binding it
 * to some OTHER file's `type` property is wrong. Equally, a cross-file binding to a leaf whose only
 * declarations are test files is unreachable: `spec/` is the test tree and nothing under `kong/`
 * requires it.
 *
 * THE DISCRIMINATING RULES (each a language fact, never name presence):
 *
 *   1. TEST-UNREACHABLE — production (kong/) row bound to a spec/ declaration. Proven: only spec/
 *      files `require("spec.…")`; no production module does. PROVABLY WRONG.
 *
 *   2. LEXICAL SHADOW — the row is CROSS-FILE, and the source file declares the same name at file
 *      scope (`local X = …` at column 0 indentation). Then the call cannot be the other file's
 *      symbol: Lua resolves to the nearest lexical binding. PROVABLY WRONG.
 *
 *   3. SAME-FILE — if the target is declared in the source's own file, the lexical binding is that
 *      declaration (rule 2's mirror): OK when the file binds that name, UNVERIFIABLE otherwise.
 *
 * Everything else stays UNVERIFIABLE. An honest "cannot tell" beats a green that means nothing.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: run-lua.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const pid = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p
const g = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as any).c ?? 0

const tableRows = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=?", pid)
const resolved  = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL", pid)
const nullSrc   = g("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL AND source_symbol_id IS NULL", pid)

const rows = db.prepare(`
  SELECT r.id, r.relationship_type relType, r.line_number line,
         sf.path sp, sf.relative_path srp, sf.is_test_file stest, ss.file_id sfile,
         ts.name tname, ts.symbol_type tkind, tf.relative_path trp, tf.path tp, tf.is_test_file ttest, tf.id tfile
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
/** Is the target's declaration a file-local SELF-ALIAS (`local X = X`)? Such a symbol is never exported. */
const isFileLocalAlias = (absPath: string, name: string): boolean => {
  if (!absPath || !name) return false
  const re = new RegExp(`^local\\s+${esc(name)}\\s*=\\s*${esc(name)}\\s*(--.*)?$`)
  return linesOf(absPath).some((l) => re.test(l))
}

/** Does this file bind NAME at lexical (file) scope, i.e. `local NAME =` at zero indentation? */
const fileBindsLocally = (p: string, name: string): boolean => {
  const re = new RegExp(`^local\\s+(?:function\\s+)?${esc(name)}\\b`)
  return linesOf(p).some((l) => re.test(l))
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

  // RULE 1 — TEST-UNREACHABLE
  if (Number(r.stest ?? 0) === 0 && Number(r.ttest ?? 0) === 1) {
    t.WRONG++
    if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  '${r.tname}' -> ${r.trp}  (spec-only declaration; no production module requires spec/)`)
    continue
  }

  const sameFile = String(r.sfile) === String(r.tfile)
  const nameOnLine = new RegExp(`(^|[^A-Za-z0-9_.:$])${esc(String(r.tname))}\\s*[(:{]`).test(line)
  if (!nameOnLine) { t.UNVER++; continue }

  // RULE 2 — LEXICAL SHADOW: cross-file binding, but this file binds the name itself.
  if (!sameFile && fileBindsLocally(String(r.sp), String(r.tname))) {
    t.WRONG++
    if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  '${r.tname}' -> ${r.trp}  BUT this file declares 'local ${r.tname}' (lexical shadow wins)`)
    continue
  }

  // RULE 2b — THE ALIAS TARGET IS FILE-LOCAL, so a CROSS-FILE binding to it is impossible.
  //
  // THE LEAD'S QUESTION, answered in the STORE rather than in the analyzer. Kong opens modules with
  // `local assert = assert`, `local type = type`. Such a declaration is a FILE-SCOPED ALIAS: it is
  // not part of the module's exports, so no other module can ever resolve a call to it. The store
  // nonetheless binds `kong/cmd/quit.lua`'s `assert(...)` to the alias declared in
  // `kong/clustering/rpc/json_rpc_v2.lua` (line 1: `local assert = assert`) — provably wrong.
  //
  // The rule is narrow ON PURPOSE: it fires only when the TARGET's own declaration line is a
  // self-alias (`local X = X`), which is never exported. A plain `local M = {}` that a module
  // returns IS reachable, so that stays UNVERIFIABLE rather than becoming a false positive.
  if (!sameFile && isFileLocalAlias(String(r.tp), String(r.tname))) {
    t.WRONG++
    if (wrong.length < 12) wrong.push(`${r.srp}:${r.line}  '${r.tname}' -> ${r.trp}  BUT the target is a file-local alias 'local ${r.tname} = ${r.tname}' (never exported)`)
    continue
  }

  // RULE 3 — same file: the lexical binding is that declaration.
  if (sameFile) { t.OK++; continue }
  t.UNVER++
}

const pad = (s: string | number, n: number) => String(s).padEnd(n)
console.log(`\n=== Lua (kong): is "resolved" TRUE? ===`)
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
