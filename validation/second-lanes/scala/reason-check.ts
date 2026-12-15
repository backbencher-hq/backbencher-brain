#!/usr/bin/env bun
// ─────────────────────────────────────────────────────────────────────────────────────────────
// scala criterion-2 check: does EVERY excluded row carry its reason?
//
// Criterion 2 is "coverage printed, every excluded file reasoned". The denominator instrument
// prints the two ratios and the bucket sum, but it does NOT prove that the rows it set aside as
// `external` are individually justified — a bucket can be numerically right and evidentially
// empty. This script closes that hole for scala specifically: it enumerates the scala-attributed
// rows that lands in the `external` column and reports how many carry no `externalReason`.
//
// ATTRIBUTION IS DELEGATED, NOT RE-INVENTED. This campaign has been burned by audits that
// restated a rule and drifted from it, so both halves come from the instrument's own contract:
//   · symbol rows  -> the source symbol's `brain_file.language` (the indexer's stored verdict,
//                     content-aware; see denominator.ts "THE ROUTING AXIS")
//   · file-level rows -> the id parse in denominator.ts, with `detectLanguageFromPath` as the
//                     fallback for a row whose source file the store no longer holds
// EXTERNAL is the taxonomy's DISJUNCTION (`isExternalTarget = 1` OR `bindingPolicy =
// 'declared-external'`), not just the flag, for the same reason.
//
// USAGE  npx tsx validation/second-lanes/scala/reason-check.ts <brain.db>
// READ-ONLY.
// ─────────────────────────────────────────────────────────────────────────────────────────────
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { isByDesignPolicy } from "../../../src/ast/binding-policy-taxonomy"

const dbPath = process.argv[2]
if (!dbPath) {
  console.error("usage: reason-check.ts <brain.db>")
  process.exit(2)
}
const db = new Database(dbPath, { readonly: true, fileMustExist: true })

const storeLang = new Map<string, string>()
for (const r of db.prepare(`SELECT relative_path p, language l FROM brain_file`).all() as Array<{
  p: string
  l: string
}>)
  storeLang.set(r.p, r.l)

/** File-level row ids — the same parse as the instrument, deliberately copied verbatim so a
 *  disagreement between the two is a bug in ONE of them rather than two different rules. */
const KIND_LINE_TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
const FILE_LEVEL_MARK = ":rel:file:"
function pathFromFileLevelId(id: string): string | null {
  const at = id.indexOf(FILE_LEVEL_MARK)
  if (at < 0) return null
  const rest = id.slice(at + FILE_LEVEL_MARK.length)
  const tail = KIND_LINE_TAIL.exec(rest)
  if (!tail) return null
  const before = rest.slice(0, tail.index)
  const c = before.indexOf(":")
  if (c <= 0) return null
  return before.slice(0, c)
}

type Md = string | null
function parse(md: Md): any {
  if (!md) return null
  try {
    return JSON.parse(md)
  } catch {
    return null
  }
}
/** The taxonomy's external DISJUNCTION — see binding-policy-taxonomy.ts:declaredExternalSql. */
function isExternal(md: Md): boolean {
  const p = parse(md)
  if (!p) return false
  const v = p.isExternalTarget
  const flagged = v === true || v === 1 || v === "true" || v === "1"
  return flagged || p.bindingPolicy === "declared-external"
}
function hasExternalReason(md: Md): boolean {
  const p = parse(md)
  return p != null && p.externalReason != null
}
function policyOf(md: Md): string | null {
  const p = parse(md)
  return p?.bindingPolicy ?? null
}

const stats = {
  scalaExternal: 0,
  scalaExternalMissingReason: 0,
  scalaExternalWithReason: 0,
  scalaByDesign: 0,
  scalaByDesignWithPolicy: 0,
  scalaGap: 0,
  scalaResolvedButStampedExternal: 0,
  gapDetails: [] as Array<{ id: string; policy: string | null }>,
  missingReasonDetail: [] as Array<{ id: string; path: string }>,
  externalReasons: {} as Record<string, number>,
}

/**
 * THE PARTITION IS RESOLVED-FIRST — and getting this wrong the first time is the whole reason this
 * comment is here. A row with a non-NULL `target_symbol_id` is RESOLVED even when it ALSO carries the
 * external flag; that overlap is precisely the defect-4/5 contradiction the audit reports (888 rows
 * bound AND stamped external). Classifying on the flag before the binding inflated this script's GAP
 * to 893,938 against the instrument's 53,578 — a 17x error produced by one reordered test, which is
 * exactly the "accurate when written, false when quoted" failure mode this campaign keeps hitting.
 * `resolved` is read the way the instrument reads it: `target_symbol_id IS NOT NULL`.
 */
function classify(md: Md, resolved: boolean): "resolved" | "external" | "byDesign" | "gap" | "residual" {
  if (resolved) return "resolved"
  if (isExternal(md)) return "external"
  const policy = policyOf(md)
  if (policy != null && policy !== "") return isByDesignPolicy(policy) ? "byDesign" : "residual"
  return "gap"
}

function account(lang: string, id: string, md: Md, resolved: boolean) {
  if (lang !== "scala") return
  if (resolved && isExternal(md)) stats.scalaResolvedButStampedExternal++
  const cls = classify(md, resolved)
  if (cls === "external") {
    stats.scalaExternal++
    if (hasExternalReason(md)) {
      stats.scalaExternalWithReason++
      const reason = parse(md)?.externalReason
      const key = String(reason)
      stats.externalReasons[key] = (stats.externalReasons[key] ?? 0) + 1
    } else {
      stats.scalaExternalMissingReason++
      if (stats.missingReasonDetail.length < 10)
        stats.missingReasonDetail.push({ id, path: pathFromFileLevelId(id) ?? "(symbol row)" })
    }
  } else if (cls === "byDesign") {
    stats.scalaByDesign++
    if (policyOf(md) != null) stats.scalaByDesignWithPolicy++
  } else if (cls === "gap") {
    stats.scalaGap++
    if (stats.gapDetails.length < 10) stats.gapDetails.push({ id, policy: policyOf(md) })
  }
}

// ── symbol-level rows, attributed by the SOURCE symbol's stored file language ───────────────────
for (const r of db
  .prepare(
    `SELECT f.language lang, r.id id, r.metadata md, r.target_symbol_id tid
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file   f ON f.id = s.file_id`
  )
  .iterate() as Iterable<{ lang: string; id: string; md: Md; tid: string | null }>)
  account(r.lang, r.id, r.md, r.tid != null)

// ── file-level rows, attributed by the id parse with the router as fallback ────────────────────
for (const r of db
  .prepare(`SELECT id, metadata md, target_symbol_id tid FROM brain_relationship WHERE id LIKE '%:rel:file:%'`)
  .iterate() as Iterable<{ id: string; md: Md; tid: string | null }>) {
  const p = pathFromFileLevelId(r.id)
  if (!p) continue
  const lang = storeLang.get(p) ?? detectLanguageFromPath(p)
  account(lang, r.id, r.md, r.tid != null)
}

console.log(JSON.stringify(stats, null, 2))
db.close()
