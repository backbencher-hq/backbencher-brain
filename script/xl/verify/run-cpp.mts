/**
 * C++ verification: is a row the store calls RESOLVED actually CORRECT?
 *
 * WHY NAME-PRESENCE IS NOT THE CHECK. A same-named binding to the wrong file has the target
 * name on the line by definition, so "is the name there" cannot refute anything.
 *
 * THE PROVABLE RULES — each is a C++ LANGUAGE fact about reachability, not a resemblance test:
 *
 *   R1 — INTERNAL LINKAGE. A namespace-scope `static` function/variable in a `.cc`/`.cpp` has
 *        internal linkage: invisible to every other translation unit. A cross-file row bound to
 *        one is WRONG by the standard. The HEADER exception is part of the rule — `static inline`
 *        in a header is compiled into every including TU on purpose — so headers are excluded.
 *        A `.cc` that is textually `#include`d still shares its includer's TU, so the effective
 *        include closure is consulted before any row is refused.
 *
 *   R2 — PRIVATE MEMBER ACCESS. A `private` member of a class is reachable only from inside that
 *        class (and its friends). A cross-file row bound to a `private` member is WRONG unless the
 *        source file declares that owner type. Verified against source: `test/chrono-test.cc:244`
 *        writes `actual.tm_sec` on a `std::tm`, and the row bound it to `tm_writer::tm_sec`, a
 *        **private** method of a class in `include/fmt/chrono.h` (`chrono.h:1126 private:`).
 *
 *   R3 — NAME PRESENT AND IN THE RIGHT POSITION (refute-only). A `calls` row whose spelling never
 *        reaches call position is refuted. Weakest rule, stated as such: it can only REFUTE.
 *
 * Added as a C++-specific consequence of the campaign's own lesson: `static` is THREE different
 * concepts across the c family. C: internal linkage. C#: a static member, callable anywhere.
 * C++: internal linkage at namespace scope, but a static MEMBER function is callable via its
 * class. So R1 is restricted to targets with NO owner — a `static` member of a class is ordinary
 * accessibility, and refusing it here would withdraw legitimate bindings.
 *
 * UNVERIFIABLE is the default and the majority: C++ binds by overload resolution and template
 * instantiation that the stored AST does not model, so most rows are not decidable from a line.
 * They are NEVER counted OK.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
import { sourceLine, type ResolvedRow, type Verdict } from "./lib-verify.mts"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: run-cpp.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const projectId = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p
const LANG = "cpp"

const t = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(projectId, ...a) as any)?.c ?? 0
const tableRows = t("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?")
const resolvedAll = t("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NOT NULL")
const allLang = t(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
  WHERE r.project_id = ? AND sf.language = ?`, LANG)
const resolvedLang = t(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
  WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`, LANG)
console.log(`RECEIPT (${LANG})`)
console.log(`  brain_relationship table rows          : ${tableRows}`)
console.log(`  resolved rows (all languages)          : ${resolvedAll}`)
console.log(`  ${LANG} rows with a source symbol       : ${allLang}`)
console.log(`  ...of which RESOLVED                   : ${resolvedLang}`)
console.log(`  NOT attributable (NULL source_symbol_id): ${allLang - resolvedLang}`)

// ── include closure: a .cc textually included by another .cc shares its TU ───────────────────
const files = db.prepare("SELECT id, relative_path rp, path p FROM brain_file WHERE project_id = ?").all(projectId) as any[]
const fileById = new Map<string, any>(files.map((f) => [String(f.id), f]))
const fileByRel = new Map<string, any>(files.map((f) => [String(f.rp), f]))
const importsByFile = new Map<string, string[]>()
for (const r of db.prepare("SELECT file_id f, import_path p FROM brain_import WHERE project_id = ?").all(projectId) as any[]) {
  const a = importsByFile.get(String(r.f)) ?? []
  a.push(String(r.p ?? ""))
  importsByFile.set(String(r.f), a)
}
const resolveInclude = (fromRel: string, spec: string): any | null => {
  if (!spec) return null
  const clean = spec.replace(/^["<]|[">]$/g, "")
  const dir = fromRel.slice(0, fromRel.lastIndexOf("/"))
  for (const cand of [`${dir}/${clean}`, clean]) {
    const norm = cand.replace(/\/\.\//g, "/").replace(/^\.\//, "")
    const hit = fileByRel.get(norm) ?? files.find((f) => String(f.rp).endsWith("/" + norm) || String(f.rp) === norm)
    if (hit) return hit
  }
  return null
}
const closureCache = new Map<string, Set<string>>()
const includeClosure = (fileId: string): Set<string> => {
  const cached = closureCache.get(fileId)
  if (cached) return cached
  const out = new Set<string>([fileId])
  let frontier = [fileId]
  for (let d = 0; d < 12 && frontier.length; d++) {
    const next: string[] = []
    for (const fid of frontier) {
      const f = fileById.get(fid)
      if (!f) continue
      for (const spec of importsByFile.get(fid) ?? []) {
        const hit = resolveInclude(String(f.rp), spec)
        if (hit && !out.has(String(hit.id))) { out.add(String(hit.id)); next.push(String(hit.id)) }
      }
    }
    frontier = next
  }
  closureCache.set(fileId, out)
  return out
}
// A .cc textually included by another .cc must inherit that includer's TU.
const includedBy = new Map<string, string[]>()
for (const [fid, specs] of importsByFile) {
  const f = fileById.get(fid)
  if (!f) continue
  for (const spec of specs) {
    const hit = resolveInclude(String(f.rp), spec)
    if (!hit || String(hit.id) === fid) continue
    const a = includedBy.get(String(hit.id)) ?? []
    a.push(fid)
    includedBy.set(String(hit.id), a)
  }
}
const effectiveClosure = (fileId: string, seen = new Set<string>()): Set<string> => {
  const out = new Set<string>(includeClosure(fileId))
  if (seen.has(fileId)) return out
  seen.add(fileId)
  for (const parent of includedBy.get(fileId) ?? []) {
    for (const id of effectiveClosure(parent, seen)) out.add(id)
  }
  return out
}

// ── declared type names per file (for R2's owner test, and for `partial`-style fragments) ────
const declaredTypesByFile = new Map<string, Set<string>>()
for (const s of db.prepare(`SELECT file_id f, name n FROM brain_symbol
   WHERE symbol_type IN ('class','struct','union','interface','enum')`).all() as any[]) {
  let set = declaredTypesByFile.get(String(s.f))
  if (!set) { set = new Set(); declaredTypesByFile.set(String(s.f), set) }
  set.add(String(s.n))
}

const rows = db.prepare(`
  SELECT r.id id, r.relationship_type relType, r.line_number line,
         ss.file_id sfile, sf.path sp, sf.relative_path srp,
         ts.name tname, ts.symbol_type tkind, ts.visibility tvis, ts.is_static tstatic,
         ts.owner_symbol_id towner, own.name oname, own.symbol_type onkind,
         ts.file_id tfile, tf.relative_path trp, r.metadata md
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file   sf ON sf.id = ss.file_id
    LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_file   tf ON tf.id = ts.file_id
    LEFT JOIN brain_symbol own ON own.id = ts.owner_symbol_id
   WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`).all(projectId, LANG) as any[]

const cache = new Map<string, string[]>()
const isHeader = (rp: string) => /\.(h|hpp|hh|hxx|inc|def|inl|ipp|tcc)$/i.test(rp)
const verdicts = new Map<string, Verdict>()
const wrong: { where: string; detail: string; rule: string }[] = []
const ruleHits: Record<string, number> = { R1: 0, R2: 0, R3: 0 }
const unverByReason: Record<string, number> = {}

for (const r of rows) {
  const v = (x: Verdict) => verdicts.set(String(r.id), x)
  if (r.relType === "contains") { v("UNVERIFIABLE"); unverByReason["contains-is-declaration-direction"] = (unverByReason["contains-is-declaration-direction"] ?? 0) + 1; continue }
  if (!r.sp) { v("NO_SOURCE"); unverByReason["no-source-file"] = (unverByReason["no-source-file"] ?? 0) + 1; continue }
  const line = sourceLine({ sourceAbsPath: r.sp, line: r.line } as ResolvedRow, cache)
  if (line === null) { v("NO_SOURCE"); unverByReason["no-source-line"] = (unverByReason["no-source-line"] ?? 0) + 1; continue }

  const tname = String(r.tname ?? "")
  const trp = String(r.trp ?? "")
  const srp = String(r.srp ?? "")
  const crossFile = trp !== srp

  // ── R1: NAMESPACE-SCOPE `static` HAS INTERNAL LINKAGE ──
  // Restricted to targets with NO owner: a `static` MEMBER function is callable through its
  // class anywhere, and refusing it would withdraw legitimate bindings (the C# lesson applied
  // to C++). Headers excluded: `static inline` in a header is compiled into every including TU.
  if (crossFile && r.tstatic === 1 && r.towner == null && !isHeader(trp)
      && !effectiveClosure(String(r.sfile)).has(String(r.tfile))) {
    ruleHits.R1!++
    wrong.push({ rule: "R1-static-internal-linkage", where: `${srp}:${r.line}`, detail: `bound ${tname} (${r.tkind}) to namespace-scope \`static\` in ${trp} — internal linkage, invisible here` })
    v("WRONG"); continue
  }

  // ── R2: A `private` MEMBER IS REACHABLE ONLY INSIDE ITS CLASS ──
  if (crossFile && r.tvis === "private" && r.oname) {
    const ownerIsType = ["class", "struct", "union", "interface", "enum"].includes(String(r.onkind))
    const declaredHere = declaredTypesByFile.get(String(r.sfile))?.has(String(r.oname)) ?? false
    if (ownerIsType && !declaredHere) {
      ruleHits.R2!++
      wrong.push({ rule: "R2-private-outside-owner", where: `${srp}:${r.line}`, detail: `bound ${String(r.oname)}::${tname} (private) declared in ${trp}; this file declares no ${String(r.oname)}` })
      v("WRONG"); continue
    }
  }

  // ── R3: CALL POSITION (refute-only) ──
  if (r.relType === "calls" && tname) {
    const leaf = tname.slice(tname.lastIndexOf("::") + 1).slice(tname.lastIndexOf(".") + 1)
    if (leaf && !line.includes(leaf)) {
      ruleHits.R3!++
      wrong.push({ rule: "R3-name-absent", where: `${srp}:${r.line}`, detail: `bound ${tname}, but the line does not name it: ${line.trim().slice(0, 70)}` })
      v("WRONG"); continue
    }
  }

  v("UNVERIFIABLE")
  unverByReason["no-provable-rule-applied"] = (unverByReason["no-provable-rule-applied"] ?? 0) + 1
}

const byType = new Map<string, { resolved: number; OK: number; WRONG: number; UNVER: number; NOSRC: number }>()
for (const r of rows) {
  const ty = String(r.relType)
  const e = byType.get(ty) ?? { resolved: 0, OK: 0, WRONG: 0, UNVER: 0, NOSRC: 0 }
  e.resolved++
  const vd = verdicts.get(String(r.id))
  if (vd === "OK") e.OK++; else if (vd === "WRONG") e.WRONG++; else if (vd === "NO_SOURCE") e.NOSRC++; else e.UNVER++
  byType.set(ty, e)
}
const pad = (s: string | number, n: number) => String(s).padEnd(n)
console.log(`\n=== ${LANG}: is "resolved" TRUE? ===`)
console.log(pad("type", 14) + pad("resolved", 10) + pad("OK", 8) + pad("WRONG", 9) + pad("UNVER", 9) + pad("NOSRC", 8) + "wrong%")
let TR = 0, TW = 0, TK = 0, TU = 0, TN = 0
for (const [ty, e] of [...byType.entries()].sort((a, b) => b[1].resolved - a[1].resolved)) {
  TR += e.resolved; TW += e.WRONG; TK += e.OK; TU += e.UNVER; TN += e.NOSRC
  console.log(pad(ty, 14) + pad(e.resolved, 10) + pad(e.OK, 8) + pad(e.WRONG, 9) + pad(e.UNVER, 9) + pad(e.NOSRC, 8) +
    (e.resolved ? ((100 * e.WRONG) / e.resolved).toFixed(2) + "%" : "-"))
}
console.log(pad("TOTAL", 14) + pad(TR, 10) + pad(TK, 8) + pad(TW, 9) + pad(TU, 9) + pad(TN, 8))
console.log(`\nWRONG = ${TW} of ${TR} resolved ${LANG} rows (${TR ? ((100 * TW) / TR).toFixed(2) : "-"}%)`)
console.log(`rule hits: R1(static internal linkage)=${ruleHits.R1}  R2(private outside owner)=${ruleHits.R2}  R3(name absent)=${ruleHits.R3}`)
console.log(`\nUNVERIFIABLE reasons:`)
for (const [k, n] of Object.entries(unverByReason).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`)
console.log(`\nWRONG population (first 12):`)
for (const w of wrong.slice(0, 12)) console.log(`  [${w.rule}] ${w.where}  ${w.detail}`)
