/**
 * JAVASCRIPT — A FILE-LEVEL `refused-field-access` ROW WHOSE NAME HAS EXACTLY ONE DECLARATION IN
 * ITS OWN FILE IS THE SAME-FILE CASE, SO A REFUSAL THAT DISCARDED IT MUST BE UNDONE.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * WHY THIS CANNOT BE THE TYPESCRIPT MODULE, MEASURED RATHER THAN ARGUED
 *
 * `typescript-field-access-restore.ts` already exists and is language-parameterized
 * (`languages: readonly string[] = ["typescript", "tsx"]`), so the obvious move is to call it with
 * `["javascript", "jsx"]`. **That restores ZERO.** Its SELECT line is
 *
 *     JOIN brain_symbol ss ON ss.id = r.source_symbol_id
 *
 * and on the React store **1,334 of the 1,768 unbound `refused-field-access` rows are FILE-LEVEL**
 * (`source_symbol_id IS NULL`). A file-level row has no source symbol, so it is invisible to that
 * join — the identical structural blindness that made `file-level-contains-binding.ts` necessary.
 * Measured: **reachable by the existing TypeScript module — 0 of the 799 restorable rows.**
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE DEFECT THIS REPAIRS, AND WHY IT IS POST-REACHABLE WHEN A PARSE-TIME MARKER IS NOT
 *
 * `applyP02BindingGates` stamps `refused-field-access` on every row carrying
 * `metadata.isFieldAccess = 1`, and it lives in `runBoundedPostProcessing` — which `--post` never
 * reaches (the CLI calls `runPostProcessing` directly). By the rule established on this store, a
 * marker written there should be frozen. It is not, and the reason matters:
 *
 *   a PARSE-TIME BOOLEAN is frozen until a re-parse, because no post-time pass recomputes it
 *   (the `javascriptUnresolvedReceiver` marker: 2,568 rows, unmoved by a full post);
 *   a POLICY can be CLEARED by any later pass that REBINDS the row and rewrites its metadata
 *   (measured here: one post cleared 2,928 `refused-field-access` rows, and all 2,928 came back
 *    bound by `structural-declared-both-ends` 2,265 / `owner-member` 637 / `r2-bare-name-same-file` 26).
 *
 * So the 2,928 were repaired BY ACCIDENT, and the 1,768 that remain are the ones no other pass
 * rebinds. This pass repairs those on purpose, with a proof rather than an accident.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE PROOF, AND THE TWO POPULATIONS IT DELIBERATELY LEAVES REFUSED
 *
 * The only declaration of that name in the row's OWN file. Measured on the 1,768 remaining:
 *
 *     EXACTLY ONE same-file declaration   799   -> restored
 *     several same-file declarations        7   -> LEFT REFUSED (arbitrary pick among peers)
 *     no declaration in that file         962   -> LEFT REFUSED, and SILENTLY
 *
 * The 7 are refused for the reason the TypeScript pass states: choosing one of several same-named
 * declarations in the same file is precisely the defect class this campaign exists to remove.
 *
 * The 962 are refused and NOT COUNTED AS A NEAR-MISS. A row whose file never declares the name is
 * not a row this proof almost settled; it is a row outside the class entirely (a host global such
 * as `process.argv`, a Jest global, or a name from an unparsed file). Reporting them as "kept" would
 * imply the evidence ran out there, when in fact it never applied. They are excluded by the
 * candidate query and are not in `scanned`.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * THE THREE GUARDS
 *
 * 1. SCOPE IS THE POLICY, THE NULL TARGET, THE FILE-LEVEL SHAPE, AND THE LANGUAGE. Nothing else.
 * 2. EXACTLY ONE SAME-FILE DECLARATION — the whole proof, resolved against the CURRENT store.
 * 3. THE RESTORE IS A RE-DERIVATION, NEVER A SNAPSHOT PLAYBACK. The target is found by
 *    (file, name) in the live store, so a row whose declaration has since disappeared is left alone.
 *
 * IDEMPOTENT BY CONSTRUCTION: a restored row loses `bindingPolicy` and gains a `target_symbol_id`,
 * and the eligibility predicate requires BOTH the policy and a NULL target, so a second run selects
 * nothing. Asserted by the caller's rerun, not assumed here.
 */

import { parseFileLevelRowId } from "./file-level-contains-binding"

export interface FileLevelFieldAccessRestoreResult {
  /** Rows examined: file-level, policy-carrying, NULL target, with a same-file declaration. */
  scanned: number
  /** Restored to the single same-file declaration of their name. */
  restored: number
  /** Left refused: several same-file declarations of the name (the ambiguous population). */
  keptAmbiguous: number
  /** Rows whose id named no real project file. Excluded from the population, not a near-miss. */
  skippedNoSourceFile: number
}

/** A restore is a RESULT and must be distinguishable from a binding that survived. */
export const FILE_LEVEL_FIELD_ACCESS_RESTORE_BASIS = "r4-field-access-file-level-same-file-restore"

const REFUSAL_POLICY = "refused-field-access"

/**
 * Restore file-level `refused-field-access` rows to their file's single same-named declaration.
 *
 * @param rawDb a better-sqlite3 handle (or a Bun sqlite handle exposing `.prepare`).
 * @param projectId the project whose rows to repair.
 * @param languages language scope. Scoping exists because the refusal's premise is a claim about
 *   ONE language's member-access shapes, and a premise measured on one language must not be assumed
 *   for another. Defaults to JavaScript's family.
 */
export function applyFileLevelFieldAccessRestore(
  rawDb: any,
  projectId: string,
  languages: readonly string[] = ["javascript", "jsx"],
): FileLevelFieldAccessRestoreResult {
  const out: FileLevelFieldAccessRestoreResult = {
    scanned: 0,
    restored: 0,
    keptAmbiguous: 0,
    skippedNoSourceFile: 0,
  }

  const langs = languages.length > 0 ? [...languages] : ["javascript", "jsx"]
  const langSql = `(${langs.map(() => "?").join(",")})`

  // File-level shape is REQUIRED on the source side: this pass exists because no other pass can
  // see those rows. A symbol-scoped row belongs to the TypeScript module's scope, not this one.
  //
  // THE FILE IS RESOLVED IN MEMORY, NOT WITH A CORRELATED LIKE. A first cut joined
  // `ON r.id LIKE '%' || bf.relative_path || '%'` with an ORDER BY length(...) inside a scalar
  // subquery, which is one scan of the file table PER ROW — the same shape that made an earlier
  // probe of mine run for ten minutes and never finish. The file list is read once and the row-id
  // parser (the instrument's own proven one) supplies the path; the map answers in O(1) and a path
  // that is not a real project file simply finds no entry, so nothing can be invented.
  const fileRows = rawDb
    .prepare(`SELECT id, relative_path AS rel, language AS lang FROM brain_file WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string; rel: string; lang: string }>
  const fileIdByPath = new Map<string, string>()
  const langByFileId = new Map<string, string>()
  for (const f of fileRows) {
    fileIdByPath.set(String(f.rel), String(f.id))
    langByFileId.set(String(f.id), String(f.lang ?? "").toLowerCase())
  }
  const langSet = new Set(langs.map((l) => l.toLowerCase()))

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS leaf
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.relationship_type = 'uses'
          AND r.source_symbol_id IS NULL
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') = ?
          AND COALESCE(r.target_external, '') <> ''`,
    )
    .all(projectId, REFUSAL_POLICY) as Array<{ id: string; leaf: string }>
  /** The declarations of a NAME in one file. More than one means the row is not provable. */
  const candidatesIn = rawDb.prepare(
    `SELECT s.id AS id FROM brain_symbol s
      WHERE s.file_id = ? AND s.name = ?
      ORDER BY s.line_start IS NULL, s.line_start LIMIT 3`,
  )

  const restore = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 0,
            metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy'),
              '$.bindingBasis', ?,
              '$.fieldAccessRestore', json_object('name', ?, 'declaringFile', ?),
              '$.fieldAccessRestoreProof', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND json_extract(metadata, '$.bindingPolicy') = ?`,
  )

  for (const r of rows) {
    // The row id's own `:rel:file:` anchor is the authority for WHICH FILE, and it is validated
    // against the store's real file list — a path that is not a real project file cannot bind.
    const parsed = parseFileLevelRowId(String(r.id))
    if (!parsed) {
      out.skippedNoSourceFile++
      continue
    }
    const fileRow = fileIdByPath.get(parsed.path)
    if (!fileRow) {
      out.skippedNoSourceFile++
      continue
    }
    // LANGUAGE SCOPE is applied here because the file is now known. A row outside the requested
    // languages is not this pass's business and is not counted as scanned.
    if (langSet.size > 0 && !langSet.has(langByFileId.get(fileRow) ?? "")) continue
    // A qualified spelling (`A.b`) names the member `b`; the declaration looked for is the LEAF,
    // which is the same reading the measurement used to size this population.
    const raw = String(r.leaf)
    const name = raw.includes(":") ? raw.slice(raw.lastIndexOf(":") + 1) : raw
    if (!name) continue
    const cands = candidatesIn.all(fileRow, name) as Array<{ id: string }>
    // NO DECLARATION IN THIS FILE IS NOT A NEAR-MISS — it is outside the class. Silent by design.
    if (cands.length === 0) continue
    out.scanned++
    if (cands.length > 1) {
      out.keptAmbiguous++
      continue
    }
    const target = cands[0]!
    const ok = restore.run(
      target.id,
      FILE_LEVEL_FIELD_ACCESS_RESTORE_BASIS,
      name,
      parsed.path,
      `the field-access refusal withdrew this file-level row on a premise that does not hold here: ` +
        `the name '${name}' has EXACTLY ONE declaration in the row's own file, which is the ` +
        `same-file case this campaign's rule singles out as provable for a member-access row`,
      r.id,
      projectId,
      REFUSAL_POLICY,
    )
    if (Number(ok?.changes ?? 0) > 0) out.restored++
  }

  return out
}
