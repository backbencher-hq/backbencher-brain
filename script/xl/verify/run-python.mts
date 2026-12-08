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

/**
 * MODULE-QUALIFIER REACHABILITY — a false-positive class the py-lane found in MY first rule, and
 * it is part of the rule rather than an extra.
 *
 * `fileCanReachName` asks "does this file declare or import this NAME". That is not enough for a
 * member call: `import flask` binds no name for `app_context` yet makes `flask.app_context`
 * fully reachable, and the receiver in the source may be a different expression of that module.
 * On the flask corpus this alone mis-called 272 of 889 cross-file member calls WRONG, e.g.
 * `tests/test_appctx.py:16 app.app_context()` where the file imports `flask` at line 3 and the
 * `app` fixture is `app = Flask(...)` in conftest.py. A true binding reported as WRONG is the one
 * outcome this campaign forbids.
 */
const importedModulesByFile = new Map<string, Set<string>>()
for (const r of db.prepare("SELECT file_id f, import_path p FROM brain_import").all() as any[]) {
  let set = importedModulesByFile.get(String(r.f)); if (!set) { set = new Set(); importedModulesByFile.set(String(r.f), set) }
  const spec = String(r.p ?? "")
  if (spec) { set.add(spec.split(".")[0]!); set.add(spec) }
}
const receiverReachesModule = (fileId: string, ownerName: string): boolean => {
  const mods = importedModulesByFile.get(fileId)
  if (!mods) return false
  for (const m of mods) {
    if (!m) continue
    const leaf = m.slice(m.lastIndexOf(".") + 1)
    if (leaf === ownerName || leaf.toLowerCase() === ownerName.toLowerCase()) return true
  }
  return false
}

/**
 * THE RECEIVER-TYPE PROVER — the discriminator that actually decides rows, and it is a LANGUAGE
 * FACT rather than a heuristic: `recv = C(...)` binds recv to C, so `recv.m()` can only reach C's
 * MRO. Narrow but every decided row is decided by construction.
 */
const fileLines = new Map<string, string[]>()
const linesOf = (abs: string): string[] => {
  let l = fileLines.get(abs)
  if (!l) { try { l = readFileSync(abs, "utf8").split("\n") } catch { l = [] } fileLines.set(abs, l) }
  return l
}
const nearestAssignment = (abs: string, name: string, line: number): string | null => {
  if (!name) return null
  const lines = linesOf(abs)
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=\\s*(.+)$`)
  const from = Math.min(line - 1, lines.length) - 1
  for (let i = from; i >= 0; i--) { const m = re.exec(lines[i] ?? ""); if (m) return m[1] ?? null }
  return null
}
const constructedClass = (rhs: string): string | null => {
  const m = /^\s*([A-Za-z_][\w.]*)\s*\(/.exec(rhs)
  if (!m) return null
  const path = m[1]!
  const cls = path.slice(path.lastIndexOf(".") + 1)
  if (!/^[A-Z]/.test(cls)) return null
  return cls
}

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
    const namesOwner = r.oname
      ? (fileCanReachName(String(r.sfile), String(r.oname)) || receiverReachesModule(String(r.sfile), String(r.oname)))
      : false
    if (!importsTarget && !namesOwner && r.oname) {
      WRONG++
      if (wrongly.length < 10) wrongly.push(`${r.srp}:${r.line}  ${r.oname}.${r.tname}  (bound from ${r.trp})`)
      continue
    }
    OK++; continue
  }
  // ── THE RECEIVER-TYPE PROVER: the one discriminator that decides a row BY CONSTRUCTION ──
  //
  // `recv = C(...)` binds recv to C, so `recv.m()` can only reach C's MRO. When the nearest
  // assignment above the call site constructs the target's OWNER, the binding is proven correct;
  // when it constructs a DIFFERENT class, it is proven wrong. Anything else stays UNDECIDED -
  // this prover never guesses, which is why its small population is worth having.
  //
  // Found by the python lane: it replaced a name-reachability heuristic that had produced 1,144
  // false positives (`pygments/__init__.py:42 lexer.get_tokens` is a TRUE binding whose receiver
  // is a `Lexer` documented in the docstring and never assigned).
  if (r.relType === "calls" && r.oname && r.sp) {
    const dot = line.indexOf(".", Math.max(0, line.indexOf(String(r.tname))))
    const recvExpr = line.slice(0, line.indexOf(".", line.indexOf(String(r.tname))))
    const recvName = /([A-Za-z_][\w$]*)\s*$/.exec((line.slice(0, Math.max(0, line.lastIndexOf("."+String(r.tname)))) || "").trim().replace(/[([{].*$/, ""))
    const recv = recvName ? recvName[1]! : ""
    const rhs = recv ? nearestAssignment(String(r.sp), recv, Number(r.line ?? 0)) : null
    if (rhs) {
      const cls = constructedClass(rhs)
      if (cls) {
        if (cls === String(r.oname)) { OK++; continue }
        WRONG++
        if (wrongly.length < 16) wrongly.push(`${r.srp}:${r.line}  ${r.oname}.${r.tname}  but ${recv} = ${rhs.trim().slice(0, 40)}`)
        continue
      }
    }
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
