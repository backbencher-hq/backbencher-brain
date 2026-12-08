/**
 * C verification: is a row the store calls RESOLVED actually CORRECT?
 *
 * WHY NAME-PRESENCE IS NOT THE CHECK. The lead's first version asked "does the target's name
 * appear on the line" and passed 28,317 of 28,317. A same-named binding to the wrong file has
 * the name on the line BY DEFINITION, so that check cannot fail. This one uses C's OWN LINKAGE
 * MODEL, which decides rows by construction rather than by resemblance.
 *
 * THE THREE PROVABLE RULES, each a language fact rather than a heuristic:
 *
 *   R1 — STATIC LINKAGE IS INTERNAL. A symbol declared `static` in a `.c` file has internal
 *        linkage: it is invisible to every other translation unit. So a row whose source file
 *        differs from the target file, where the target is `static` and lives in a `.c` (not a
 *        header), is WRONG by the C standard's own rules.
 *        THE HEADER EXCEPTION IS PART OF THE RULE, not a patch: `static inline` in a HEADER is
 *        compiled into every including TU on purpose, so that binding is CORRECT. Measured on
 *        redis: `sdsAllocSize` (`sds.h:192`), `kvobjBits` (`object.h:136`) and
 *        `resetClientCommandDuration` (`server.h:1792`) are all `static inline` headers and all
 *        legitimate. Excluding headers removed 2,438 would-be false positives.
 *
 *   R2 — A MACRO IS PER TRANSLATION UNIT. `#define X` in file B is not visible in file A unless
 *        A (transitively) includes B. When the target is a macro in a file outside the source
 *        file's include closure, the binding is WRONG. This is the class that bound
 *        `RedisModule_Alloc` (a function-pointer in `src/redismodule.h`) to the `#define
 *        RedisModule_Alloc malloc` that `modules/vector-sets/expr.c:16` writes for its OWN TU.
 *
 *   R3 — THE NAME MUST BE ON THE LINE. A resolved row whose target name does not occur on the
 *        source line at all cannot be that target. This is the weakest rule and it is stated as
 *        such: it can only ever REFUTE, never affirm. It is included because a WRONG it produces
 *        is unarguable, and because it catches bindings the two structural rules miss.
 *
 * EVERYTHING ELSE IS UNVERIFIABLE, never OK. C has no module system: a cross-file call to an
 * `extern` function is legitimate whether or not the including file repeats the prototype, so
 * "the source file does not include the target's header" is NOT evidence of a wrong binding and
 * is deliberately not used as one.
 *
 * `contains` IS EXCLUDED FROM THIS PASS and reported separately: it points at a DECLARATION
 * nested inside the source symbol's span, so the target name need not appear on `line_number`
 * and the direction is reversed versus every usage edge. Verifying it needs a span test, not a
 * line test.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
import { sourceLine, type ResolvedRow, type Verdict } from "./lib-verify.mts"

const dbPath = process.argv[2]
if (!dbPath) { console.error("usage: run-c.mts <brain.db>"); process.exit(2) }
const db = new Database(dbPath, { readonly: true })
const projectId = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p

const LANG = process.argv[3] ?? "c"

// ── RECEIPT ──────────────────────────────────────────────────────────────────────────────────
const t = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(projectId, ...a) as any)?.c ?? 0
const tableRows = t("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?")
const resolvedAll = t("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NOT NULL")
const resolvedLang = t(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
  WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`, LANG)
const resolvedLangNoSource = t(`SELECT COUNT(*) c FROM brain_relationship r
  LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id LEFT JOIN brain_file sf ON sf.id = ss.file_id
  WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`, LANG)
console.log(`RECEIPT (${LANG})`)
console.log(`  brain_relationship table rows          : ${tableRows}`)
console.log(`  resolved rows (all languages)          : ${resolvedAll}`)
console.log(`  resolved rows whose SOURCE is ${LANG.padEnd(7)}  : ${resolvedLang}`)
console.log(`  ...of which attributable to a source   : ${resolvedLangNoSource}`)
console.log(`  NOT attributable (NULL source_symbol_id): ${resolvedLang - resolvedLangNoSource}`)

// ── include closure, so a macro's reachability is a fact and not a guess ─────────────────────
const files = db.prepare("SELECT id, relative_path rp, path p FROM brain_file WHERE project_id = ?").all(projectId) as any[]
const fileById = new Map<string, any>(files.map((f) => [String(f.id), f]))
const fileByRel = new Map<string, any>(files.map((f) => [String(f.rp), f]))
const importsByFile = new Map<string, string[]>()
for (const r of db.prepare("SELECT file_id f, import_path p FROM brain_import WHERE project_id = ?").all(projectId) as any[]) {
  const a = importsByFile.get(String(r.f)) ?? []
  a.push(String(r.p ?? ""))
  importsByFile.set(String(r.f), a)
}
/** Resolve a C include specifier to a stored file, by suffix match on the relative path. */
const resolveInclude = (fromRel: string, spec: string): any | null => {
  if (!spec || spec.startsWith("<")) return null
  const clean = spec.replace(/^"|"$/g, "")
  const dir = fromRel.slice(0, fromRel.lastIndexOf("/"))
  for (const cand of [`${dir}/${clean}`, clean, clean.replace(/^(\.\.\/)+/, "")]) {
    const norm = cand.replace(/\/\.\//g, "/").replace(/^\.\//, "")
    const hit = fileByRel.get(norm) ?? files.find((f) => String(f.rp).endsWith("/" + norm) || String(f.rp) === norm)
    if (hit) return hit
  }
  return null
}
/** Transitive include closure of a source file (bounded — a C tree can be cyclic via guards). */
const closureCache = new Map<string, Set<string>>()
const includeClosure = (fileId: string, depth = 0): Set<string> => {
  const cached = closureCache.get(fileId)
  if (cached) return cached
  const out = new Set<string>([fileId])
  if (depth > 12) return out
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
/**
 * A `.c` file that is TEXTUALLY `#include`d by another `.c` file is never compiled on its own;
 * its effective translation unit is the includer's. redis's `src/ae_epoll.c`, `ae_select.c`,
 * `ae_kqueue.c` and `ae_evport.c` are all included by `src/ae.c`, so a macro in `ae.h` or
 * `redisassert.h` — included by `ae.c` — IS reachable from them. Without this, 9 `panic` /
 * `AE_NOTUSED` rows were called WRONG when the binding is correct: a false positive, which
 * this campaign forbids.
 */
const includedBy = new Map<string, string[]>()
for (const [fid, specs] of importsByFile) {
  const f = fileById.get(fid)
  if (!f) continue
  for (const spec of specs) {
    const hit = resolveInclude(String(f.rp), spec)
    if (!hit) continue
    if (String(hit.id) === fid) continue
    const a = includedBy.get(String(hit.id)) ?? []
    a.push(fid)
    includedBy.set(String(hit.id), a)
  }
}
/** The include closure that actually applies to a TU containing this file. */
const effectiveClosure = (fileId: string, seen = new Set<string>()): Set<string> => {
  const out = new Set<string>(includeClosure(fileId))
  if (seen.has(fileId)) return out
  seen.add(fileId)
  for (const parent of includedBy.get(fileId) ?? []) {
    for (const id of effectiveClosure(parent, seen)) out.add(id)
  }
  return out
}

// ── the row set ──────────────────────────────────────────────────────────────────────────────
const rows = db.prepare(`
  SELECT r.id id, r.relationship_type relType, r.line_number line,
         ss.file_id sfile, sf.path sp, sf.relative_path srp,
         ts.file_id tfile, ts.name tname, ts.symbol_type tkind, ts.is_static tstatic,
         tf.relative_path trp, tf.path tp,
         r.metadata md
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file   sf ON sf.id = ss.file_id
    LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    LEFT JOIN brain_file   tf ON tf.id = ts.file_id
   WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`).all(projectId, LANG) as any[]

const cache = new Map<string, string[]>()
const isHeader = (rp: string) => /\.(h|hpp|hxx|hh|inl|ipp)$/i.test(rp)

const verdicts = new Map<string, Verdict>()
const wrong: { where: string; detail: string; rule: string }[] = []
const ruleHits: Record<string, number> = { R1: 0, R2: 0, R3: 0 }
const unverByReason: Record<string, number> = {}

for (const r of rows) {
  const v = (verdict: Verdict) => { verdicts.set(String(r.id), verdict) }

  // contains: declaration direction, out of scope for this pass (reported separately)
  if (r.relType === "contains") { v("UNVERIFIABLE"); unverByReason["contains-is-declaration-direction"] = (unverByReason["contains-is-declaration-direction"] ?? 0) + 1; continue }
  if (!r.sp) { v("NO_SOURCE"); unverByReason["no-source-file"] = (unverByReason["no-source-file"] ?? 0) + 1; continue }
  const line = sourceLine({ sourceAbsPath: r.sp, line: r.line } as ResolvedRow, cache)
  if (line === null) { v("NO_SOURCE"); unverByReason["no-source-line"] = (unverByReason["no-source-line"] ?? 0) + 1; continue }

  const tname = String(r.tname ?? "")
  const trp = String(r.trp ?? "")
  const srp = String(r.srp ?? "")
  const crossFile = String(r.sfile) !== String(r.tfile)

  // ── R1: INTERNAL LINKAGE IS INVISIBLE ACROSS TRANSLATION UNITS ──
  // `static` in a `.c` file has internal linkage. Two exceptions are PART OF THE RULE, not
  // patches, and both were measured as false positives before they were added:
  //   (a) `static inline` in a HEADER is compiled into every including TU by design.
  //   (b) C files that are TEXTUALLY INCLUDED still share a TU. redis's `src/ae.c:33-41`
  //       writes `#include "ae_epoll.c"`, so `aeApiPoll`'s `static` in `ae_epoll.c` IS
  //       visible in `ae.c` — 15 rows this rule wrongly called WRONG before (b) existed.
  //       The include is recorded in `brain_import`, so this is a fact, not a guess.
  if (crossFile && r.tstatic === 1 && !isHeader(trp) && !effectiveClosure(String(r.sfile)).has(String(r.tfile))) {
    // Only a CALLABLE target can be a call/use target; a same-named field read is a different
    // edge and this rule says nothing about it (`blocked.c:247` binds `shared.ok`, a struct
    // field, and is not a function call at all).
    const callableKinds = new Set(["function", "method", "constructor", "macro"])
    const byTypeRule = r.relType === "calls" ? callableKinds.has(String(r.tkind)) : true
    if (byTypeRule) {
      ruleHits.R1!++
      wrong.push({ rule: "R1-static-cross-TU", where: `${srp}:${r.line}`, detail: `bound ${tname} (${r.tkind}) to \`static\` in ${trp} — internal linkage, not in this TU` })
      v("WRONG"); continue
    }
  }

  // ── R2: A MACRO IS PER TRANSLATION UNIT ──
  if (r.tkind === "macro" && crossFile) {
    const reach = effectiveClosure(String(r.sfile))
    if (!reach.has(String(r.tfile))) {
      ruleHits.R2!++
      wrong.push({ rule: "R2-macro-outside-include-closure", where: `${srp}:${r.line}`, detail: `bound ${tname} to macro in ${trp}, not in this TU's include closure` })
      v("WRONG"); continue
    }
  }

  // ── R3: THE NAME MUST BE ON THE LINE, IN THE POSITION THE EDGE CLAIMS (refute-only) ──
  //
  // Two sub-tests, both refute-only. The second exists because the first one passed
  // `addReply(c, shared.ok)` as a CALL to intset.c's `static void ok(void)`: the name IS on the
  // line, so a presence test cannot see that it is a STRUCT FIELD READ, not a call. A `calls`
  // row whose spelling never reaches call position is refuted outright.
  const leaf = tname.slice(tname.lastIndexOf("::") + 1).slice(tname.lastIndexOf(".") + 1)
  const md = (() => { try { return JSON.parse(String(r.md ?? "{}")) } catch { return {} } })()
  const quals = [md.qualified, md.qualifiedType, md.selectorText, md.callExpression].filter((x: any) => typeof x === "string")
  const anyQ = quals.some((q: string) => line.includes(q) || line.includes(q.slice(q.lastIndexOf("::") + 1)))
  if (tname && !line.includes(leaf) && !anyQ) {
    ruleHits.R3!++
    wrong.push({ rule: "R3-name-absent", where: `${srp}:${r.line}`, detail: `bound ${tname}, but the line names neither it nor its leaf: ${line.trim().slice(0, 80)}` })
    v("WRONG"); continue
  }
  if (r.relType === "calls" && leaf) {
    // Call position: `name(` somewhere on the line, OR a function-pointer deref `(*name)(`.
    const esc = leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const callPos = new RegExp(`(?<![\\w$])${esc}\\s*\\(`).test(line) || new RegExp(`\\(\\s*\\*\\s*${esc}\\s*\\)`).test(line)
    // A row bound to a NON-callable target while the spelling sits in call position would also
    // be suspect, but that is a different judgement and is left to the kind census.
    if (!callPos) {
      ruleHits.R3!++
      wrong.push({ rule: "R3-not-call-position", where: `${srp}:${r.line}`, detail: `calls row bound ${tname} (${r.tkind} in ${trp}), but the line never calls it: ${line.trim().slice(0, 70)}` })
      v("WRONG"); continue
    }
  }

  v("UNVERIFIABLE")
  unverByReason["no-provable-rule-applied"] = (unverByReason["no-provable-rule-applied"] ?? 0) + 1
}

// ── report ──────────────────────────────────────────────────────────────────────────────────
const byType = new Map<string, { resolved: number; OK: number; WRONG: number; UNVER: number; NOSRC: number }>()
for (const r of rows) {
  const ty = String(r.relType)
  const e = byType.get(ty) ?? { resolved: 0, OK: 0, WRONG: 0, UNVER: 0, NOSRC: 0 }
  e.resolved++
  const vd = verdicts.get(String(r.id))
  if (vd === "OK") e.OK++
  else if (vd === "WRONG") e.WRONG++
  else if (vd === "NO_SOURCE") e.NOSRC++
  else e.UNVER++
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
console.log(`rule hits: R1(static cross-TU)=${ruleHits.R1}  R2(macro outside closure)=${ruleHits.R2}  R3(name absent)=${ruleHits.R3}`)
console.log(`\nUNVERIFIABLE reasons:`)
for (const [k, n] of Object.entries(unverByReason).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`)
console.log(`\nWRONG population (first 25):`)
for (const w of wrong.slice(0, 25)) console.log(`  [${w.rule}] ${w.where}  ${w.detail}`)
