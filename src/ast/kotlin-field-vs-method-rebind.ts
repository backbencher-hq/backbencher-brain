/**
 * KOTLIN: a `calls` row bound to a PROPERTY when the same file declares a function of that name.
 *
 * WHY THIS EXISTS
 * ---------------
 * `kotlin-calls-to-property-refusal` withdraws every call whose target property is declared with a
 * non-function type (8,629 rows last round). That is correct for the majority — `var distinct: Boolean`
 * called as `distinct()` has no function to bind to. But **303** of those rows have a function of the
 * target's NAME in the same file, so the binding can be MOVED rather than discarded.
 *
 * This runs BEFORE the refusal, exactly as the rust pair does. Run the other way round, the refusal
 * withdraws the recoverable rows along with the unrecoverable ones.
 *
 * THE TIERS, measured on the Exposed store
 * ----------------------------------------
 *     resolvable by exactly ONE candidate function   109
 *     resolvable by a SINGLE SIGNATURE among several 194
 *     ambiguous                                        0
 *                                          TOTAL =  303
 *
 * Note `owner` resolves **0** here: Kotlin's function symbols do not carry an owner in this store, so
 * an owner rule — which is what settled 984 rows in Java — settles nothing in Kotlin. Each language's
 * discriminator has to be measured, not copied. (Rust resolved by signature; Java by owner; Kotlin here
 * by single-signature, with one-candidate as the first tier in both.)
 *
 * IDEMPOTENT: a rebound row no longer targets a property.
 */

export interface KotlinFieldVsMethodRebind {
  scanned: number
  rebound: number
  refusedAmbiguous: number
}

const REBIND_BASIS = "r2-property-name-resolved-to-same-file-function"

export function applyKotlinFieldVsMethodRebind(
  rawDb: any,
  projectId: string,
): KotlinFieldVsMethodRebind {
  const out: KotlinFieldVsMethodRebind = { scanned: 0, rebound: 0, refusedAmbiguous: 0 }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, ts.name AS tname, ts.file_id AS tfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'kotlin'
          AND COALESCE(ts.symbol_type, '') = 'property'`,
    )
    .all(projectId) as Array<{ id: string; tname: string; tfid: string }>

  if (rows.length === 0) return out

  const candidates = rawDb.prepare(
    `SELECT id, COALESCE(parameters, '') AS sig
       FROM brain_symbol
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
  const now = Date.now()

  for (const row of rows) {
    const cands = candidates.all(row.tfid, row.tname) as Array<{ id: string; sig: string }>
    if (cands.length === 0) continue
    out.scanned++

    if (cands.length === 1) {
      const ch = rebind.run(cands[0].id, REBIND_BASIS, now, row.id, projectId)
      if (Number((ch as { changes?: number }).changes || 0) > 0) out.rebound++
      continue
    }
    const sigs = new Set(cands.map((m) => m.sig))
    if (sigs.size === 1) {
      const ch = rebind.run(cands[0].id, REBIND_BASIS, now, row.id, projectId)
      if (Number((ch as { changes?: number }).changes || 0) > 0) out.rebound++
      continue
    }
    out.refusedAmbiguous++
  }

  return out
}
