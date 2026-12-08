/**
 * JAVA STATIC-IMPORT PRECEDENCE GUARD — refuses a binding whose own row contradicts it.
 *
 * THE INVARIANT. If the source file carries a static single-member import that BINDS a name
 * (`import static com.google.common.base.Strings.lenientFormat;`), then a bare use of that name in
 * that file means THAT member. JLS 7.5.3: a single-static-import brings exactly one member into the
 * file's unqualified scope and shadows same-named members of its own type. So a resolved row whose
 * target is declared in a DIFFERENT class cannot be what the line means, and the import is a
 * stronger fact than the name coincidence that produced the binding.
 *
 * WHY THIS IS A REFUSAL AND NOT A REBIND. The evidence names a CONTAINER, not a declaration. Guava's
 * `Strings` declares `lenientFormat(Object)` and `Strings` also has `lenientFormat` overloads; the
 * import says which CLASS, not which overload, and an overload is an identity. Re-binding on the
 * container would be binding by name at one remove — the defect class this campaign retracted. So
 * this guard only ever UNBINDS a row it can prove wrong, and leaves the correct target to the
 * resolver. Zero false bindings is the requirement; a row left unresolved is acceptable, a row bound
 * to the wrong overload is not.
 *
 * WHERE THE EVIDENCE COMES FROM — AND WHERE IT MUST NOT. The analyzer already writes
 * `metadata.importedFrom = "<container>.<member>"` on a bare member edge whose name the file
 * statically imports (`real-java-analyzer.ts`, `attachJavaImportedFromSeam`). That single field is
 * the whole guard: it states the container the SOURCE named, and the row's bound target states the
 * class the RESOLVER chose. When those disagree the row is wrong, and the disagreement is visible
 * with no source read, no compiler, and no join through `source_symbol_id`.
 *
 * NOT JOINING THROUGH `source_symbol_id` IS DELIBERATE (campaign rule, and the trap that has bitten
 * this codebase repeatedly): that column is NULL for 42,872 of the 807,197 rows in the Guava store.
 * An INNER JOIN through it silently verifies a subset while reporting a population. This pass needs
 * only the relationship row, its metadata and the target file, so it is complete over the rows it
 * claims.
 *
 * MEASURED on Guava (3,254 java files, 413,304 resolved rows): 36,879 rows carry `importedFrom`;
 * 5,530 of those contradict their own binding, of which 4,729 are NOT already caught by the
 * cross-build-tree defect (801 overlap). Hand-checked and compiler-adjudicated:
 *   Verify.java:125 `lenientFormat` -> importedFrom `...base.Strings.lenientFormat`,
 *     bound to `base/Platform.java`; the file writes `import static ...Strings.lenientFormat`
 *     (line 17) and javap confirms javac resolves `com.google.common.base.Strings.lenientFormat`.
 */

/** Package + type name from a java relative path, or null when the path has no package root.
 *  Takes the `com` segment from the path TAIL, so Guava's `guava-gwt/src-super/.../base/super/
 *  .../Platform.java` layout — which has the package repeated around a `super/` segment — maps to
 *  `com.google.common.base.Platform` instead of a nonsense name. A naive "everything after
 *  `com/`" rule here produced a 65%-wrong report on the first run of the verifier. */
export function javaFileFqn(relativePath: string): string | null {
  const stem = relativePath.endsWith(".java") ? relativePath.slice(0, -5) : relativePath
  const parts = stem.split("/")
  const i = parts.lastIndexOf("com")
  if (i < 0) return null
  return parts.slice(i).join(".")
}

/** Is `container` the class that declares the target file? Nested types are accepted in both
 *  directions: the import names the OUTER class (`LocalCache.Strength`'s container is `LocalCache`)
 *  while a row may bind the nested symbol itself, whose file-level FQN is the same file. */
export function containerDeclaresTarget(container: string, targetFileFqn: string | null): boolean {
  if (targetFileFqn === null) return false
  if (targetFileFqn === container) return true
  if (targetFileFqn.startsWith(container + ".")) return true
  if (container.startsWith(targetFileFqn + ".")) return true
  return false
}

export interface JavaImportGuardResult {
  /** Rows whose own `importedFrom` contradicts their binding, and were unbound. */
  withdrawn: number
  /** Rows examined: resolved java rows carrying `metadata.importedFrom`. */
  scanned: number
  /** Rows that agree with their import and were left alone — the CONTROL. A guard that reported
   *  `withdrawn === scanned` would be calling every imported binding wrong. */
  agreed: number
  /** Rows that could not be decided because the target file has no package root. Counted, never
   *  dropped silently. */
  undecidable: number
}

/**
 * Apply the guard. Same `(rawDb, projectId)` shape as `applyR1ScopingRefusal` so it can be called
 * from the same place in the pipeline, immediately after that pass.
 *
 * The UPDATE is guarded by `target_symbol_id IS NOT NULL`, so a re-run cannot unbind an already
 * unbound row, and the metadata records WHY — the row keeps its evidence and gains a refusal.
 */
export function applyJavaStaticImportPrecedenceGuard(
  rawDb: any,
  projectId: string,
): JavaImportGuardResult {
  const out: JavaImportGuardResult = { withdrawn: 0, scanned: 0, agreed: 0, undecidable: 0 }

  // The source side comes from the ROW ID, not from `source_symbol_id` (see the header): every row
  // here is member-level so the column is usually present, but the pass must not depend on it, and
  // the target file is what the comparison actually needs.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              json_extract(r.metadata, '$.importedFrom') AS importedFrom,
              tf.relative_path AS targetPath
         FROM brain_relationship r
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND json_extract(r.metadata, '$.importedFrom') IS NOT NULL
          AND r.target_symbol_id IS NOT NULL`,
    )
    .all(projectId) as { id: string; importedFrom: string; targetPath: string }[]

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-java-static-import-precedence',
              '$.reasonCode', 'the-source-file-statically-imports-this-name-from-a-different-class-so-the-bound-declaration-cannot-be-what-the-line-means',
              '$.refusedTarget', '$refusedTarget',
              '$.refusedTargetFile', '$refusedTargetFile')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const importedFrom = String(r.importedFrom ?? "")
    const dot = importedFrom.lastIndexOf(".")
    if (dot <= 0) { out.undecidable++; continue }
    const container = importedFrom.slice(0, dot)
    const targetFqn = javaFileFqn(String(r.targetPath ?? ""))
    if (targetFqn === null) { out.undecidable++; continue }

    if (containerDeclaresTarget(container, targetFqn)) { out.agreed++; continue }

    // CONTRADICTION: the source imports this name from `container`; the row points elsewhere.
    const info = unbind.run(r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) out.withdrawn++
    void targetFqn
  }
  return out
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// THE `overrides` VERDICT — a self-edge is not an override.
// ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * `overrides` had NO verdict: no compiler-oracle row reached it and its cross-build-tree count was
 * zero, so it was the one type in this lane that no instrument examined. It is now examined, and
 * the verdict needs no compiler because it is a matter of what the edge MEANS.
 *
 * AN OVERRIDE EDGE MUST NAME THE OVERRIDDEN MEMBER, WHICH IS DECLARED IN AN ANCESTOR. A row whose
 * target IS its own source says "this method overrides itself" — true of nothing. MEASURED on
 * Guava's 20,180 `overrides` rows: **19,354 have `source_symbol_id = target_symbol_id`**, all 20,180
 * are same-file, and only 826 name a different symbol at all.
 *
 * The cause is visible in the analyzer: when no ancestor in the file declares the method it falls
 * back to `first-parent-guess` (confidence 0.5) and emits the target as the member's bare NAME, which
 * the resolver then matches against the nearest declaration — the method's own. The row's metadata
 * already carries the ancestor in `declaringType` (`Absent.isPresent` carries
 * `declaringType: "Optional"`), so the evidence for the CORRECT target is present; the binding just
 * ignored it.
 *
 * THIS PASS REFUSES RATHER THAN REBINDS, for the same reason as the import guard: `declaringType`
 * names a TYPE, and a type can declare several same-named overloads. Re-binding on it would be
 * binding by name at one remove. The self-edge is provably wrong, so it is removed; finding the
 * right overload is the resolver's job. MEASURED: the ancestor declares the member for 9,258 of the
 * 19,354 (so those are recoverable by a later overload-aware pass) and does NOT for 10,096 (so the
 * `first-parent-guess` fabricated an ancestor relationship entirely — the guess tier is answering a
 * question the evidence cannot support).
 */
export interface JavaOverrideSelfEdgeResult {
  /** Self-target overrides unbound. */
  withdrawn: number
  /** Override rows examined. */
  scanned: number
  /** Rows that named a different symbol and were left alone — the CONTROL. */
  crossSymbol: number
}

export function applyJavaOverrideSelfEdgeRefusal(
  rawDb: any,
  projectId: string,
): JavaOverrideSelfEdgeResult {
  const out: JavaOverrideSelfEdgeResult = { withdrawn: 0, scanned: 0, crossSymbol: 0 }
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              CASE WHEN r.source_symbol_id = r.target_symbol_id THEN 1 ELSE 0 END AS selfEdge
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.relationship_type = 'overrides'
          AND r.target_symbol_id IS NOT NULL`,
    )
    .all(projectId) as { id: string; selfEdge: number }[]

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-override-self-edge',
              '$.reasonCode', 'an-override-edge-must-name-the-overridden-member-in-an-ancestor-and-this-row-named-its-own-declaration',
              '$.refusedOverrideDeclaringType', json_extract(COALESCE(metadata, '{}'), '$.declaringType'))
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  for (const r of rows) {
    out.scanned++
    if (!r.selfEdge) { out.crossSymbol++; continue }
    const info = unbind.run(r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) out.withdrawn++
  }
  return out
}
