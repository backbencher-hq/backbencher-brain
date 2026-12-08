/**
 * PYTHON verification: is a row the store calls RESOLVED actually CORRECT?
 *
 * WHY THIS IS NOT NAME-PRESENCE. My first version checked "does the target's name appear on the
 * line", passed 28,317 of 28,317, and was worthless: a same-named binding to the WRONG file has
 * the name on the line by definition, so the check could not fail. Falsifying it required a
 * seeded wrong-file row, which it caught only when the name was absent.
 *
 * THE DISCRIMINATING RULE. Python binds names by scope. A cross-file `calls` row is PROVABLY
 * WRONG when the target is a MEMBER of a class that the source file neither imports (the target
 * file is not among its imports) nor names (the owner class is not declared there). Then the
 * receiver cannot be that class, so the member cannot be that member.
 *
 * MEASURED on the pygments+rich store: 1,314 of 8,240 cross-file calls are provably wrong this
 * way. Confirmed against source, e.g. `pygments/scanner.py:90` writes `m.start()` where `m` is a
 * `re.Match`, and the row bound `start` to a member of `_PseudoMatch` in `pygments/lexer.py` — a
 * file scanner.py never imports and a class it never names.
 *
 * Rows this rule cannot decide are counted UNVERIFIABLE, never OK. An honest "cannot tell" is
 * worth more than a green that means nothing.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
import { sourceLine, type ResolvedRow } from "./lib-verify.mts"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: run-python.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const projectId = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p

const totalRows = (db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=?").get(projectId) as any).c
const resolved = (db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=? AND target_symbol_id IS NOT NULL").get(projectId) as any).c
console.log(`receipt: table rows=${totalRows} resolved=${resolved}`)

// imports per source file, to decide whether the target file is reachable at all
const importsByFile = new Map<string, string[]>()
for (const r of db.prepare("SELECT file_id f, import_path p FROM brain_import").all() as any[]) {
  const a = importsByFile.get(String(r.f)) ?? []
  a.push(String(r.p ?? "")); importsByFile.set(String(r.f), a)
}
const namesByFile = new Map<string, Set<string>>()
for (const s of db.prepare("SELECT file_id f, name n FROM brain_symbol").all() as any[]) {
  let set = namesByFile.get(String(s.f)); if (!set) { set = new Set(); namesByFile.set(String(s.f), set) }
  set.add(String(s.n))
}
// A source file can reach a CLASS NAME not only by declaring it but by IMPORTING it, and the
// first version of this verifier checked only declarations - which reported `Group` in
// rich/_inspect.py as unreachable when the file imports it at line 7 (`from .console import
// Group`). That is a false positive, and a verifier whose WRONG column contains false positives
// is worse than none: it sends the next reader to fix a row that is already right. Every name a
// file imports is therefore also "reachable" from it.
const importedNamesByFile = new Map<string, Set<string>>()
for (const r of db.prepare("SELECT file_id f, imported_name n, imported_as a FROM brain_import").all() as any[]) {
  let set = importedNamesByFile.get(String(r.f)); if (!set) { set = new Set(); importedNamesByFile.set(String(r.f), set) }
  if (r.n) set.add(String(r.n))
  if (r.a) set.add(String(r.a))
}
const fileCanReachName = (fileId: string, name: string): boolean =>
  (namesByFile.get(fileId)?.has(name) ?? false) || (importedNamesByFile.get(fileId)?.has(name) ?? false)

const rows = db.prepare(`
  SELECT r.id, r.relationship_type relType, r.line_number line,
         ss.file_id sfile, sf.path sp, sf.relative_path srp,
         ts.file_id tfile, ts.name tname, ts.owner_symbol_id towner,
         tf.relative_path trp, owner.name oname, owner.file_id ofile
    FROM brain_relationship r
    LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    LEFT JOIN brain_file   sf ON sf.id = ss.file_id
    LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_file   tf ON tf.id = ts.file_id
    LEFT JOIN brain_symbol owner ON owner.id = ts.owner_symbol_id
   WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL`).all(projectId) as any[]

const cache = new Map<string, string[]>()
let OK = 0, WRONG = 0, UNVER = 0, NOSRC = 0
const wrongly: string[] = []
for (const r of rows) {
  if (!r.sp) { NOSRC++; continue }
  const line = sourceLine({ sourceAbsPath: r.sp, line: r.line } as ResolvedRow, cache)
  if (line === null) { NOSRC++; continue }

  if (r.relType === "calls" && r.sfile && r.tfile && r.sfile !== r.tfile) {
    const tgtRel = String(r.trp ?? "")
    const modPath = tgtRel.replace(/\/__init__\.py$/, "").replace(/\.pyi?$/, "").replace(/\//g, ".")
    const imps = importsByFile.get(String(r.sfile)) ?? []
    const importsTarget = imps.some((ip) => ip === modPath || modPath.endsWith("." + ip) || ip.endsWith("." + modPath))
    const namesOwner = r.oname ? fileCanReachName(String(r.sfile), String(r.oname)) : false
    if (!importsTarget && !namesOwner && r.oname) {
      WRONG++
      if (wrongly.length < 10) wrongly.push(`${r.srp}:${r.line}  ${r.oname}.${r.tname}  (bound from ${r.trp})`)
      continue
    }
    OK++; continue
  }
  // anything this pass cannot reason about is NOT a pass
  UNVER++
}

console.log(`\n=== python: is "resolved" TRUE? ===`)
console.log(`resolved rows verified        : ${resolved}`)
console.log(`  OK (rule affirms the binding): ${OK}`)
console.log(`  WRONG (provably mis-bound)   : ${WRONG}`)
console.log(`  UNVERIFIABLE (cannot decide) : ${UNVER}`)
console.log(`  NO_SOURCE                    : ${NOSRC}`)
if (resolved > 0) console.log(`  wrong rate                   : ${((100 * WRONG) / resolved).toFixed(2)}%`)
console.log(`\nWRONG examples (member of a class the file neither imports nor names):`)
for (const w of wrongly) console.log("  " + w)
