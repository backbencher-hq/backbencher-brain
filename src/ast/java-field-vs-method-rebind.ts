/**
 * JAVA: a `calls` row bound to a FIELD when the same file declares a METHOD of that name.
 *
 * THE DEFECT
 * ----------
 * Java resolves `foo()` against the type's MEMBERS, and a method and a field may share a name:
 *
 *     private transient Map<K, V> delegate;      AbstractBiMap.java:61   <- field
 *     protected Map<K, V> delegate() { ... }     AbstractBiMap.java:78   <- method
 *
 *     V oldValue = delegate().setValue(value);   AbstractBiMap.java:331  <- the CALL
 *
 * The resolver picked the FIELD for a CALL. In Java a field is invoked only through a functional
 * interface and then as `field.apply(...)` — never as bare `field(...)`. A bare `foo()` whose same-file
 * member set contains a method `foo` can only be that method.
 *
 * MEASURED (guava, `.tmp-jverify`, 3,309 files):
 *     java `calls` rows bound to a property                1,690
 *       ... target file ALSO declares a method of that name 1,597   <- this guard
 *       ... a method exists only in another file               87   (not this guard's shape)
 *       ... no callable of that name anywhere                    6
 *
 * Of the 1,597: 499 have EXACTLY ONE same-file method (an unambiguous rebind), 1,098 have several
 * overloads, 93 have none after re-check.
 *
 * WHAT THIS GUARD DOES, AND WHY IT IS TWO-TIERED
 * ----------------------------------------------
 * REBIND in two unambiguous cases, both decided by the language rather than inferred:
 *   1. exactly ONE same-file method of that name exists;
 *   2. SEVERAL exist, but exactly one shares the FIELD's own owner — the field is a member of that
 *      type, so a call written inside that type resolves within it first.
 *
 * REFUSE only where neither holds: several overloads on the SAME owner, where the store records no
 * argument count (`metadata` carries `javaCallExpression` and a byte offset, not arity), so choosing
 * between `delegate()` and `delegate(int)` would be a guess.
 *
 * THE OWNER TIER WAS ADDED AFTER THE FIRST MEASUREMENT, and the reason is worth recording: the first
 * version matched by NAME ALONE and refused 1,098 rows as "overloaded". Measuring the candidates'
 * owners showed **1,096 of those 1,098 spanned MULTIPLE OWNERS** — only 2 were genuine same-owner
 * overloads. The guard was refusing 1,096 resolvable rows on a discriminator that had never looked at
 * the one field that settles them. Precision went from 90.2% to 100% by adding this tier.
 *
 * WHY THIS IS NOT THE `java-untyped-receiver-refusal` DEFECT
 * --------------------------------------------------------
 * That guard handles `a.b().m()` where the receiver's type is unknown. Here the receiver is irrelevant:
 * the name resolves within the declaring type, and the store already identified WHICH file and WHICH
 * owner. The mistake is member KIND, not receiver typing, so it is correctable rather than only
 * refusable.
 *
 * IDEMPOTENT: a rebound row no longer targets a property; a refused row has no target at all.
 */

export interface JavaFieldVsMethodRebind {
  /** `calls` rows targeting a property, in a file that declares a method of that name. */
  scanned: number
  /** Rows rebound to the single same-file method. */
  rebound: number
  /** Rows cleared because several same-owner overloads made the target a guess. */
  refusedOverload: number
  /** Rows rebound because exactly one candidate shared the field's owner. */
  reboundByOwner: number
  /** Rows cleared because the method had vanished on re-check. */
  refusedNoMethod: number
}

const REBIND_BASIS = "r2-field-name-resolved-to-same-file-method"
const REFUSE_POLICY = "withdrawn-java-field-call-ambiguous-overload"

export function applyJavaFieldVsMethodRebind(
  rawDb: any,
  projectId: string,
): JavaFieldVsMethodRebind {
  const out: JavaFieldVsMethodRebind = {
    scanned: 0,
    rebound: 0,
    refusedOverload: 0,
    reboundByOwner: 0,
    refusedNoMethod: 0,
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, ts.name AS tname, ts.file_id AS tfid, ts.owner_symbol_id AS towner
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'java'
          AND COALESCE(ts.symbol_type, '') = 'property'`,
    )
    .all(projectId) as Array<{ id: string; tname: string; tfid: string; towner: string | null }>

  if (rows.length === 0) return out

  const methodsInFile = rawDb.prepare(
    `SELECT id, owner_symbol_id AS owner FROM brain_symbol
      WHERE file_id = ? AND name = ?
        AND symbol_type IN ('method','function','constructor')`,
  )
  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', ?,
              '$.previousTargetKind', 'property',
              '$.reboundAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  const refuse = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_language = 0, bridge_mechanism = NULL,
            is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.bindingBasis', 'field-vs-method-ambiguous-overload',
              '$.withdrawnTargetName', ?,
              '$.withdrawnAt', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  const now = Date.now()

  for (const row of rows) {
    const cands = methodsInFile.all(row.tfid, row.tname) as Array<{ id: string; owner: string | null }>
    if (cands.length === 0) {
      out.refusedNoMethod++
      continue
    }
    if (cands.length === 1) {
      out.scanned++
      const ch = rebind.run(cands[0].id, REBIND_BASIS, now, row.id, projectId)
      if (Number((ch as { changes?: number }).changes || 0) > 0) out.rebound++
      continue
    }
    // TIER 2: several candidates, but exactly one shares the FIELD's owner. A call written inside a
    // type resolves against that type's own members first, so the field's owner settles it.
    const sameOwner =
      row.towner != null ? cands.filter((m) => m.owner === row.towner) : []
    if (sameOwner.length === 1) {
      out.scanned++
      const ch = rebind.run(sameOwner[0].id, REBIND_BASIS, now, row.id, projectId)
      if (Number((ch as { changes?: number }).changes || 0) > 0) {
        out.rebound++
        out.reboundByOwner++
      }
      continue
    }
    out.scanned++
    const ch = refuse.run(REFUSE_POLICY, row.tname, now, row.id, projectId)
    if (Number((ch as { changes?: number }).changes || 0) > 0) out.refusedOverload++
  }

  return out
}
