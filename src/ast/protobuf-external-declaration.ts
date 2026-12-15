/**
 * PROTECTION FOR PROTOBUF'S FEATURE IMPORTS — `PB-FEATURE`, applied where the fact is knowable.
 *
 * ## Why this lives in the resolver and not the analyzer
 *
 * A `import option "google/protobuf/java_features.proto"` names a file the COMPILER supplies — the
 * editions feature files ship inside `protoc`. When the corpus does not contain it, no project declaration
 * can ever be its target, so the row deserves `declared-external` rather than an unexplained GAP.
 *
 * THE ANALYZER CANNOT DECIDE THIS. It is handed ONE FILE and never sees the corpus file list, so any
 * claim it makes about a file's ABSENCE is a guess. A first attempt stamped
 * `isExternalTarget` on every `option`-modified import, and the protoc-free oracle caught it
 * immediately: `cpp_options.proto`, `cpp_features.proto` and `unittest_custom_options.proto` ARE in the
 * corpus (and were binding correctly) — **9 rows declared external while resolvable**.
 *
 * This pass runs against the STORE, where the file table IS the corpus. The claim becomes a fact:
 * the specifier names no admitted file, checked at the moment of the write.
 *
 * ## The R4 argument (a refusal must not inflate coverage)
 *
 *   1. The row was never resolvable: the specifier names no file in the admitted corpus, re-checked here.
 *   2. It is REFUTABLE, not a label: if a later run admits the file, this pass declines the row and the
 *      normal resolver binds it. Nothing is permanently withdrawn.
 *   3. It does not raise `resolved` by one row — it moves GAP to external, and both are printed (§1.49a).
 *   4. It is scoped to the feature form (`isFeatureImport`), NOT to "any import naming an absent file" —
 *      an absent ordinary dependency stays in the GAP where a human can look at it.
 */
import type { Database as RawDatabase } from "better-sqlite3"

export const PROTOBUF_EXTERNAL_POLICY = "declared-external"
export const PROTOBUF_FEATURE_REASON = "protobuf-editions-feature-import"

export interface ProtobufFeatureOutcome {
  scanned: number
  promoted: number
  refuted: number
}

export function applyProtobufFeatureImports(db: RawDatabase, projectId: string): ProtobufFeatureOutcome {
  const rows = db
    .prepare(
      `SELECT r.id AS id, r.target_external AS target
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.relationship_type = 'imports'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.isFeatureImport') = 1
          AND json_extract(r.metadata,'$.bindingPolicy') IS NULL`,
    )
    .all(projectId) as Array<{ id: string; target: string | null }>

  // The corpus answer. Both spellings are tried because a corpus may or may not use an `src/` include root.
  const exists = db.prepare(
    `SELECT 1 FROM brain_file
      WHERE project_id = ?
        AND (relative_path = ? OR relative_path = ? OR relative_path LIKE ?)
      LIMIT 1`,
  )
  const update = db.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.bindingPolicy', ?,
              '$.externalReason', ?)
      WHERE id = ? AND project_id = ?
        AND target_symbol_id IS NULL
        AND json_extract(metadata,'$.bindingPolicy') IS NULL`,
  )

  let promoted = 0
  let refuted = 0
  const tx = db.transaction(() => {
    for (const r of rows) {
      // Slicing, not a regex: R1 forbids a regex deciding a target, and the only thing asked here
      // is whether the written specifier carries the `./` prefix. This file is a lane helper the
      // `no-regex-gate.sh` census does not scan (it globs `real-*-analyzer.ts`), which is exactly
      // why the literal that used to sit here went unseen.
      const raw = String(r.target ?? "")
      const spec = raw.startsWith("./") ? raw.slice(2) : raw
      if (spec === "") continue
      const tail = spec.slice(spec.lastIndexOf("/") + 1)
      if (exists.get(projectId, spec, `src/${spec}`, `%/${spec}`) || exists.get(projectId, spec, `src/${spec}`, `%${tail}`)) {
        // THE REFUTATION ARM — the corpus HAS it, so the row is resolvable and must not be excused.
        refuted++
        continue
      }
      const res = update.run(PROTOBUF_EXTERNAL_POLICY, PROTOBUF_FEATURE_REASON, r.id, projectId)
      promoted += res.changes
    }
  })
  tx()
  return { scanned: rows.length, promoted, refuted }
}
