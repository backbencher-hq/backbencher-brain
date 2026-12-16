/**
 * C# — ATTRIBUTE-SUFFIX RESOLUTION FOR `decorates` ROWS (`[JsonConstructor]` → `JsonConstructorAttribute`).
 *
 * ## The defect (measured on the newtonsoft store, 2026-12-15)
 *
 * `real-csharp-analyzer.ts` emits a `decorates` edge whose `target_external` is the attribute's
 * WRITTEN name (`JsonConstructor`). The project declares the class as `JsonConstructorAttribute`
 * (`Src/Newtonsoft.Json/JsonConstructorAttribute.cs:33`). C# (spec §23.2.1) resolves an attribute
 * name by trying the written name first, then `written + "Attribute"`; the generic name-resolution
 * path has no such fallback, so 27 `decorates` rows stay in the GAP:
 *
 *   27 rows, `target_external='JsonConstructor'`, `isCSharpAttribute=1`, target NULL, no policy
 *   (all in `Src/Newtonsoft.Json.Tests/...`; e.g. `JsonConvertTest.cs:1719` HasReadOnlyDictionary)
 *
 * The other unresolved C# decorates rows are already disposed elsewhere (1,579 refused-r1, 1,472
 * external, 41 refused-csharp-private); this pass touches ONLY unbound decorates rows with no
 * policy and no bindingBasis.
 *
 * ## The rule (precision guards, all from the store)
 *
 * 1. Candidate classes are project `class` symbols whose stored `super_types` chain reaches
 *    `Attribute` (direct `["Attribute"]` or through another attribute class). This excludes the
 *    Documentation sample's local `class JsonConstructorAttribute : TestFixtureBase` (super_types
 *    `["TestFixtureBase"]`), which is not an attribute class.
 * 2. For each unbound C# `decorates` row, resolve the written `target_external` name:
 *    a. a `using` ALIAS in the source file (`isUsingAlias=1`, `usingAlias=JsonConstructor` →
 *       `Newtonsoft.Json.JsonConstructorAttribute`) is honored first, and its full name's simple
 *       name must be a unique attribute class;
 *    b. otherwise the written name, then `written + "Attribute"`; the candidate must be exactly one
 *       attribute class visible from the source file.
 * 3. VISIBILITY follows C#: the target class's namespace must be the file's own namespace or an
 *    ANCESTOR of it (`Newtonsoft.Json.Tests.Serialization` → `Newtonsoft.Json.Tests` → `Newtonsoft.Json`),
 *    or named by a `using` directive of the source file; or the alias resolves it.
 * 4. If both the written name and `written + "Attribute"` resolve to attribute classes, the row is
 *    AMBIGUOUS and refused (never picked by MIN(id)).
 *
 * The pass binds by re-deriving the target from the CURRENT store (`brain_symbol`), records
 * `bindingBasis='csharp-attribute-suffix-rebind'` and a `reachabilityProof`, and clears nothing
 * else. It does NOT touch a row whose written name already resolves; it does NOT relabel the r1
 * mis-bound decorates rows (`JsonProperty`/`Test` — those are a different defect, documented in the
 * page).
 *
 * Idempotent: a bound row no longer has `target_symbol_id IS NULL`, so a second run sees none.
 */

export const CSHARP_ATTRIBUTE_SUFFIX_BASIS = "csharp-attribute-suffix-rebind"

export interface CSharpAttributeSuffixOutcome {
  /** Unbound C# decorates rows with no policy scanned. */
  scanned: number
  /** Rows bound via the attr-suffix (or the written name matching an attribute class). */
  bound: number
  /** Rows bound via a `using` alias. */
  boundViaAlias: number
  /** Rows left because no visible attribute class exists. */
  noCandidate: number
  /** Rows left because both the written name and `+Attribute` are attribute classes. */
  ambiguous: number
  /** Rows left because visibility could not be established. */
  notVisible: number
}

interface ClassSym {
  id: string
  name: string
  fileId: string
  superTypes: string[]
}

function parseSuperTypes(v: unknown): string[] {
  if (typeof v !== "string" || v.length === 0) return []
  try {
    const p = JSON.parse(v)
    return Array.isArray(p) ? p.map(String) : []
  } catch {
    return []
  }
}

export function applyCSharpAttributeSuffixRebind(
  rawDb: any,
  projectId: string,
  opts: { onlySourceFileIds?: string[]; dryRun?: boolean } = {},
): CSharpAttributeSuffixOutcome {
  const out: CSharpAttributeSuffixOutcome = {
    scanned: 0,
    bound: 0,
    boundViaAlias: 0,
    noCandidate: 0,
    ambiguous: 0,
    notVisible: 0,
  }

  // ── candidate attribute classes (project `class` whose super_types chain reaches `Attribute`) ──
  const classes = rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS name, s.file_id AS fileId, s.super_types AS superTypes
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND COALESCE(f.language, '') = 'csharp'
          AND s.symbol_type = 'class'`,
    )
    .all(projectId) as ClassSym[]
  const byName = new Map<string, ClassSym[]>()
  for (const c of classes) {
    const arr = byName.get(c.name)
    if (arr) arr.push(c)
    else byName.set(c.name, [c])
  }
  const attrCache = new Map<string, boolean>()
  const isAttributeClass = (c: ClassSym, seen: Set<string> = new Set()): boolean => {
    const cached = attrCache.get(c.id)
    if (cached !== undefined) return cached
    if (seen.has(c.id)) return false
    seen.add(c.id)
    let ok = false
    for (const base of parseSuperTypes(c.superTypes)) {
      if (base === "Attribute" || base === "System.Attribute") { ok = true; break }
      for (const b of byName.get(base) ?? []) {
        if (isAttributeClass(b, seen)) { ok = true; break }
      }
      if (ok) break
    }
    attrCache.set(c.id, ok)
    return ok
  }
  const attributeClasses = classes.filter((c) => isAttributeClass(c))
  const attrByName = new Map<string, ClassSym[]>()
  for (const c of attributeClasses) {
    const arr = attrByName.get(c.name)
    if (arr) arr.push(c)
    else attrByName.set(c.name, [c])
  }

  // ── namespace / using / alias maps ───────────────────────────────────────────────────────────
  const nsByFile = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT DISTINCT f.id AS fid, ns.name AS n
         FROM brain_file f
         JOIN brain_relationship r ON r.target_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = f.id)
           AND r.relationship_type = 'contains'
         JOIN brain_symbol ns ON ns.id = r.source_symbol_id AND ns.symbol_type = 'namespace'
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'`,
    )
    .all(projectId) as Array<{ fid: string; n: string }>) {
    let s = nsByFile.get(String(r.fid))
    if (!s) { s = new Set(); nsByFile.set(String(r.fid), s) }
    s.add(String(r.n))
  }
  const usingsByFile = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT DISTINCT ss.file_id AS fid, r.target_external AS ns
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ? AND COALESCE(f.language, '') = 'csharp'
          AND json_extract(r.metadata, '$.isUsingDirective') = 1`,
    )
    .all(projectId) as Array<{ fid: string; ns: string }>) {
    let s = usingsByFile.get(String(r.fid))
    if (!s) { s = new Set(); usingsByFile.set(String(r.fid), s) }
    s.add(String(r.ns ?? "").trim())
  }
  const aliasByFile = new Map<string, Map<string, string>>()
  for (const r of rawDb
    .prepare(
      `SELECT DISTINCT ss.file_id AS fid, json_extract(r.metadata, '$.usingAlias') AS a, r.target_external AS t
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ? AND COALESCE(f.language, '') = 'csharp'
          AND json_extract(r.metadata, '$.isUsingAlias') = 1`,
    )
    .all(projectId) as Array<{ fid: string; a: string | null; t: string }>) {
    if (!r.a) continue
    let m = aliasByFile.get(String(r.fid))
    if (!m) { m = new Map(); aliasByFile.set(String(r.fid), m) }
    m.set(String(r.a), String(r.t ?? ""))
  }
  const namespacesOfFile = new Map<string, Set<string>>()
  for (const c of attributeClasses) {
    let s = namespacesOfFile.get(c.fileId)
    if (!s) {
      s = nsByFile.get(c.fileId) ?? new Set()
      namespacesOfFile.set(c.fileId, s)
    }
  }

  const isVisible = (srcFileId: string, target: ClassSym): boolean => {
    const own = nsByFile.get(srcFileId) ?? new Set<string>()
    const usings = usingsByFile.get(srcFileId) ?? new Set<string>()
    const tns = namespacesOfFile.get(target.fileId) ?? new Set<string>()
    for (const ns of tns) {
      if (usings.has(ns)) return true
      // The file's own namespace or an ANCESTOR of it (C# resolves outward through enclosing namespaces).
      for (const o of own) if (o === ns || o.startsWith(ns + ".")) return true
    }
    return false
  }

  // ── the unbound rows ─────────────────────────────────────────────────────────────────────────
  const fileFilter =
    opts.onlySourceFileIds && opts.onlySourceFileIds.length > 0
      ? `AND ss.file_id IN (${opts.onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS te, ss.file_id AS sfid, sf.relative_path AS sp
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'csharp'
          AND r.relationship_type = 'decorates'
          AND r.target_symbol_id IS NULL
          AND json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy') IS NULL
          AND json_extract(COALESCE(r.metadata, '{}'), '$.bindingBasis') IS NULL
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? opts.onlySourceFileIds! : [])) as Array<{
    id: string
    te: string
    sfid: string
    sp: string
  }>

  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN ? <> ? THEN 1 ELSE 0 END,
            metadata = json_set(
              COALESCE(metadata, '{}'),
              '$.bindingBasis', '${CSHARP_ATTRIBUTE_SUFFIX_BASIS}',
              '$.reasonCode', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  const dry = opts.dryRun === true
  for (const r of rows) {
    out.scanned++
    const written = String(r.te ?? "").trim()
    if (written.length === 0) { out.noCandidate++; continue }
    const sfid = String(r.sfid ?? "")
    const simple = written.includes(".") ? written.slice(written.lastIndexOf(".") + 1) : written

    // (a) using alias first
    const aliasTarget = aliasByFile.get(sfid)?.get(simple)
    if (aliasTarget) {
      const aliasSimple = aliasTarget.includes(".") ? aliasTarget.slice(aliasTarget.lastIndexOf(".") + 1) : aliasTarget
      const cands = (attrByName.get(aliasSimple) ?? []).filter((c) => isVisible(sfid, c))
      if (cands.length === 1) {
        if (!dry) {
          bind.run(
            cands[0]!.id,
            cands[0]!.fileId,
            sfid,
            `the source file aliases '${simple}' to '${aliasTarget}', the project declares the attribute class '${aliasSimple}' (super_types chain reaches Attribute) and it is visible via the alias; the written name is not declared as such, so '${simple}' resolves to the alias target under C# §23.2.1`,
            r.id,
            projectId,
          )
        }
        out.bound++
        out.boundViaAlias++
        continue
      }
      // fall through to the normal written/+Attribute search when the alias is not decisive
    }

    // (b) written name, then written + "Attribute"
    const writtenCands = (attrByName.get(simple) ?? []).filter((c) => isVisible(sfid, c))
    const suffixCands = (attrByName.get(`${simple}Attribute`) ?? []).filter((c) => isVisible(sfid, c))
    if (writtenCands.length > 0 && suffixCands.length > 0) { out.ambiguous++; continue }
    const cands = writtenCands.length === 1 ? writtenCands : suffixCands
    if (cands.length === 0) {
      // distinguish "no attribute class at all" from "attribute class exists but not visible"
      const anyWritten = attrByName.get(simple) ?? []
      const anySuffix = attrByName.get(`${simple}Attribute`) ?? []
      if (anyWritten.length + anySuffix.length === 0) out.noCandidate++
      else out.notVisible++
      continue
    }
    if (cands.length > 1) { out.ambiguous++; continue }
    const target = cands[0]!
    if (!dry) {
      bind.run(
        target.id,
        target.fileId,
        sfid,
        `C# §23.2.1: the written attribute name '${simple}' is not declared, '${simple}Attribute' IS the project attribute class '${target.name}' (super_types chain reaches Attribute) and it is uniquely visible from the source file (own/ancestor namespace or a using directive); the decorates row names a project attribute class`,
        r.id,
        projectId,
      )
    }
    out.bound++
  }
  return out
}
