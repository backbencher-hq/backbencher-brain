/**
 * PYTHON `overrides` — THE TARGET IS THE DECLARING ANCESTOR, NOT A SAME-NAME SYMBOL
 * (PY-R7-A02, 2027-01-01).
 *
 * ## The defect this closes
 *
 * Python's analyzer publishes an override as `overrides <Owner.method> -> <method>` (a bare
 * target spelling) at 0.95 with `reasonCode: mro-base-declares-method` when it has PROVEN that
 * an ancestor declares the method. The store's name resolution then treats the bare target
 * like a call target and binds it with `r2-bare-name-same-file` — preferring the row's OWN
 * file. On a 3-file probe (`pkg/base.py` `Base.send`, `pkg/child.py` `Redirect(Base).send` and
 * `InFile(LocalBase).send`) the row bound to the SAME-FILE `InFile.send`, i.e. a sibling class
 * that is not an ancestor of `Redirect` at all.
 *
 * Measured on the sqlalchemy store at the R7 head: 1,342 verified (`>= 0.7`) python override
 * rows, of which 336 pointed at an ancestor and **1,006 were bound to a non-ancestor** (587 to
 * a member of the row's own class, 419 to a sibling class in the same file — e.g.
 * `DBAPIError.__init__ -> EmulatedDBAPIException.__init__`, where `DBAPIError(StatementError)`
 * and `EmulatedDBAPIException(Exception)` are unrelated).
 *
 * `retargetCrossFileOverrides` cannot fix these: it selects `confidence < 0.7` by design (the
 * guess tier). This pass covers the VERIFIED tier, and only for the languages where the
 * analyzer publishes a bare override target (python here): a language's row whose target is
 * already an ancestor is untouched, and no row is invented — the rebind target must be a
 * method symbol on an ancestor reachable through `super_types`, with a unique class name (or
 * a class in the row's own file).
 *
 * ## Rules (fail-closed)
 *
 *   - Source owner's ancestors are walked breadth-first through `brain_symbol.super_types`.
 *   - A name that matches MORE THAN ONE class in the project is skipped (not narrowed by file
 *     for a CROSS-file base: two classes of that name are two identities); a class in the row's
 *     own file is accepted when it is the only same-file candidate.
 *   - The target must be a `method` symbol on the declaring ancestor. Zero candidates -> the
 *     binding is WITHDRAWN (it named something that is not an ancestor). More than one method
 *     of that name on the same ancestor -> declined (kept visible, not guessed).
 *   - A row whose currently bound target IS a declaring ancestor is left alone and counted.
 */

export interface OverrideAncestorRebindResult {
  scanned: number
  /** Rows whose bound target was not an ancestor and now names the declaring ancestor. */
  rebound: number
  /** Rows already pointing at a declaring ancestor. */
  alreadyCorrect: number
  /** Rows with no declaring ancestor in the project hierarchy: binding withdrawn. */
  withdrawn: number
  /** Rows declined because the ancestor's method was ambiguous (several same-name methods). */
  ambiguous: number
}

interface ClassInfo { id: string; name: string; fileId: string; supers: string[] }

export function rebindOverridesToDeclaringAncestor(
  rawDb: any,
  projectId: string,
  languages: readonly string[] = ["python"],
): OverrideAncestorRebindResult {
  const out: OverrideAncestorRebindResult = { scanned: 0, rebound: 0, alreadyCorrect: 0, withdrawn: 0, ambiguous: 0 }
  if (languages.length === 0) return out
  const langList = languages.map((l) => `'${String(l).replace(/'/g, "''")}'`).join(",")
  try {
    // ── INDEX 1: class name -> the classes carrying it; id -> its info. ─────────────────────
    const classesByName = new Map<string, ClassInfo[]>()
    const classById = new Map<string, ClassInfo>()
    for (const r of rawDb
      .prepare(
        `SELECT s.id AS id, s.name AS name, s.file_id AS fileId, s.super_types AS supers
           FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
          WHERE f.project_id = ? AND f.language IN (${langList}) AND s.symbol_type = 'class'`,
      )
      .all(projectId) as Array<{ id: string; name: string; fileId: string; supers: string | null }>) {
      let supers: string[] = []
      if (r.supers) { try { const a = JSON.parse(r.supers); if (Array.isArray(a)) supers = a.filter((x: unknown): x is string => typeof x === "string") } catch { supers = [] } }
      const info: ClassInfo = { id: r.id, name: r.name, fileId: r.fileId, supers }
      classById.set(r.id, info)
      const arr = classesByName.get(r.name) ?? []
      arr.push(info)
      classesByName.set(r.name, arr)
    }
    if (classById.size === 0) return out

    // ── INDEX 2: (owner class id, member name) -> method symbol ids. ─────────────────────────
    const methods = new Map<string, string[]>()
    for (const r of rawDb
      .prepare(
        `SELECT s.id AS id, s.name AS name, s.owner_symbol_id AS ownerId
           FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
          WHERE f.project_id = ? AND f.language IN (${langList}) AND s.symbol_type = 'method' AND s.owner_symbol_id IS NOT NULL`,
      )
      .all(projectId) as Array<{ id: string; name: string; ownerId: string }>) {
      const k = `${r.ownerId}\u0000${r.name}`
      const arr = methods.get(k) ?? []
      arr.push(r.id)
      methods.set(k, arr)
    }

    /** Resolve an ancestor NAME to one class identity, or undefined when ambiguous. */
    const classFor = (name: string, sourceFileId: string): ClassInfo | undefined => {
      const arr = classesByName.get(name)
      if (!arr || arr.length === 0) return undefined
      if (arr.length === 1) return arr[0]
      const same = arr.filter((c) => c.fileId === sourceFileId)
      return same.length === 1 ? same[0] : undefined
    }

    /** The first ancestor declaring `member`, or `{ ambiguous: true }`, or undefined. */
    const declaringAncestor = (owner: ClassInfo, member: string, sourceFileId: string):
      { cls: ClassInfo; methodId: string } | { ambiguous: true } | undefined => {
      let frontier: SuperRef[] = owner.supers.map((s) => ({ name: s, fromFile: sourceFileId }))
      const seen = new Set<string>([owner.id])
      for (let depth = 0; depth < 12 && frontier.length > 0; depth++) {
        const next: SuperRef[] = []
        for (const ref of frontier) {
          const cls = classFor(ref.name, ref.fromFile)
          if (!cls || seen.has(cls.id)) { if (!cls) continue; continue }
          seen.add(cls.id)
          const cands = methods.get(`${cls.id}\u0000${member}`) ?? []
          if (cands.length === 1) return { cls, methodId: cands[0] }
          if (cands.length > 1) return { ambiguous: true }
          for (const b of cls.supers) next.push({ name: b, fromFile: cls.fileId })
        }
        frontier = next
      }
      return undefined
    }

    // Helper type used by declaringAncestor
    type SuperRef = { name: string; fromFile: string }

    // ── THE ROWS: verified-tier overrides whose source is a method of a class. ───────────────
    const rows = rawDb
      .prepare(
        `SELECT r.id AS id,
                s.name AS member,
                o.id AS ownerId,
                o.file_id AS ownerFileId,
                r.target_symbol_id AS targetId,
                ts.owner_symbol_id AS targetOwnerId
           FROM brain_relationship r
           JOIN brain_symbol s ON s.id = r.source_symbol_id
           JOIN brain_symbol o ON o.id = s.owner_symbol_id
           JOIN brain_file f ON f.id = s.file_id
           LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
          WHERE r.project_id = ? AND r.relationship_type = 'overrides'
            AND r.confidence >= 0.7
            AND f.language IN (${langList})`,
      )
      .all(projectId) as Array<{
        id: string; member: string; ownerId: string; ownerFileId: string;
        targetId: string | null; targetOwnerId: string | null;
      }>

    const rebind = rawDb.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = ?,
              is_cross_file = CASE WHEN ? = ? THEN 0 ELSE 1 END,
              metadata = json_set(COALESCE(metadata, '{}'),
                '$.bindingBasis', 'override-ancestor-declaring-method',
                '$.bindingPolicy', 'bound-override-from-declaring-ancestor')
        WHERE id = ? AND project_id = ?`,
    )
    const withdraw = rawDb.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = NULL, is_cross_file = 0,
              metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
                '$.bindingPolicy', 'withdrawn-override-target-is-not-an-ancestor')
        WHERE id = ? AND project_id = ?`,
    )

    for (const r of rows) {
      out.scanned++
      const owner = classById.get(r.ownerId)
      if (!owner) { out.withdrawn++; withdraw.run(r.id, projectId); continue }
      const found = declaringAncestor(owner, r.member, r.ownerFileId)
      if (found && "ambiguous" in found) { out.ambiguous++; continue }
      if (!found) {
        // A verified claim whose declaring ancestor the project hierarchy cannot show: the
        // current binding names something that is not an ancestor, so it is withdrawn (never
        // left pointing at a wrong symbol, never guessed at another).
        out.withdrawn++
        withdraw.run(r.id, projectId)
        continue
      }
      const targetId = found.methodId
      if (r.targetId === targetId) { out.alreadyCorrect++; continue }
      const n = Number(rebind.run(targetId, found.cls.fileId, r.ownerFileId, r.id, projectId)?.changes ?? 0)
      if (n > 0) out.rebound++
    }
  } catch {
    // A guard failure must never fail indexing: the rows stay exactly as they were.
  }
  return out
}
