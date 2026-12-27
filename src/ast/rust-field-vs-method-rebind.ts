/**
 * RUST: a `calls` row bound to a STRUCT FIELD when the same file declares a function of that name.
 *
 * THE DEFECT — the rust counterpart of the java field-vs-method bug
 * ---------------------------------------------------------------
 *     `col1.len()`      crates/core/flags/doc/help.rs:32
 *     bound to `len: usize`  (a struct field, globset/src/lib.rs:321)
 * while the CALLING file declares `fn len(...)` or the name resolves to a method.
 *
 * The existing `rust-calls-to-field-refusal` guard REFUSES every call whose target is a field
 * (1,811 rows), because for most of them the true target is in the standard library and not in the
 * corpus. But that guard is all-or-nothing, and measurement shows it is throwing away bindings that
 * ARE recoverable within the project:
 *
 *     rust `calls` rows with a same-file callable of the target name   1,138
 *       exactly ONE candidate method/function                          536   <- unambiguous
 *       several, all sharing ONE signature and ONE owner               381   <- true duplicates
 *       several with genuinely different signatures                    221   <- refuse
 *
 * TOTAL RECOVERABLE: 917 of the 1,138. The other 673 keep the existing refusal.
 *
 * WHY OWNER IS NOT THE DISCRIMINATOR HERE, UNLIKE JAVA
 * ----------------------------------------------------
 * In java the field's `owner_symbol_id` cleanly identifies the method (984 of 1,098 cases). In Rust
 * only **591 of 3,192** callable symbols carry an owner at all, so an owner rule would resolve almost
 * nothing. What IS populated is `parameters`, so the discriminator used here is that the candidates
 * collapse to a SINGLE SIGNATURE — measured above: all 381 multi-candidate same-signature rows also
 * share one owner, so they are duplicates rather than overloads.
 *
 * ORDERING: this must run BEFORE `applyRustFieldCallRefusal`, which clears every field-call binding.
 * A rebound row no longer targets a field, so the refusal then passes over it.
 *
 * IDEMPOTENT: a rebound row no longer matches the property-target predicate.
 */

export interface RustFieldVsMethodRebind {
  scanned: number
  rebound: number
  refusedAmbiguous: number
}

const REBIND_BASIS = "r2-field-name-resolved-to-same-file-function"

export function applyRustFieldVsMethodRebind(
  rawDb: any,
  projectId: string,
): RustFieldVsMethodRebind {
  const out: RustFieldVsMethodRebind = { scanned: 0, rebound: 0, refusedAmbiguous: 0 }

  // Review 2026-12-26 (RUST-B-08): the candidate functions are searched in the CALLER's file
  // (`ss.file_id`), which is what the header's measurement ("the CALLING file declares `fn len`)
  // describes. Selecting only `ts.file_id` (the FIELD's declaring file) searched the wrong file, so
  // a field declared in another file never found a local function of the same name.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, ts.name AS tname, ts.file_id AS tfid, ss.file_id AS sfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NOT NULL
          AND COALESCE(sf.language, '') = 'rust'
          AND COALESCE(ts.symbol_type, '') = 'property'`,
    )
    .all(projectId) as Array<{ id: string; tname: string; tfid: string; sfid: string }>

  if (rows.length === 0) return out

  // `parameters` is the populated discriminator in this store (owner is not).
  const candidates = rawDb.prepare(
    `SELECT id, COALESCE(parameters, '') AS sig, COALESCE(owner_symbol_id, '') AS owner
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
    // The caller's file first (the measured rule); the field's own file is kept as a fallback when
    // the caller declares nothing under the name, so the pre-fix recoveries in that file survive.
    let cands = candidates.all(row.sfid, row.tname) as Array<{ id: string; sig: string; owner: string }>
    if (cands.length === 0) cands = candidates.all(row.tfid, row.tname) as Array<{ id: string; sig: string; owner: string }>
    if (cands.length === 0) continue
    out.scanned++

    if (cands.length === 1) {
      const ch = rebind.run(cands[0].id, REBIND_BASIS, now, row.id, projectId)
      if (Number((ch as { changes?: number }).changes || 0) > 0) out.rebound++
      continue
    }

    // Several candidates: rebind only when they collapse to ONE signature (duplicates, not overloads).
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
