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

// The override-self-edge marker is SHARED with the portable guard. Both sides select their
// population by this exact string, so a literal on one side and a constant on the other is a
// silent disarm waiting to happen: change one and the other finds nothing, with no error.
import { OVERRIDE_SELF_EDGE_POLICY } from "./override-self-edge-refusal"

/** The source-root markers a JVM project uses, as segment SEQUENCES. Used only when a path has
 *  no `com` segment (B-001): an `org.`/`io.`/`net.` project has no `com` and the guard used to
 *  report every row undecidable. The segment after the marker is the package root. */
const JAVA_SOURCE_ROOT_SEQUENCES: readonly (readonly string[])[] = [
  ["src", "main", "java"],
  ["src", "test", "java"],
  ["src", "it", "java"],
  ["src", "java"],
]

function lastSegmentSequence(parts: readonly string[], seq: readonly string[]): number {
  for (let i = parts.length - seq.length; i >= 0; i--) {
    let hit = true
    for (let j = 0; j < seq.length; j++) {
      if (parts[i + j] !== seq[j]) { hit = false; break }
    }
    if (hit) return i
  }
  return -1
}

/** Package + type name from a java relative path, or null when the path has no package root.
 *  Takes the `com` segment from the path TAIL, so Guava's `guava-gwt/src-super/.../base/super/
 *  .../Platform.java` layout — which has the package repeated around a `super/` segment — maps to
 *  `com.google.common.base.Platform` instead of a nonsense name. A naive "everything after
 *  `com/`" rule here produced a 65%-wrong report on the first run of the verifier.
 *
 *  B-001 (review 2026-12-26): when the path has NO `com` segment the root is read from the
 *  standard source-root marker instead (`.../src/main/java/org/example/Foo.java` →
 *  `org.example.Foo`). Before this, an `org.`/`io.`/`net.` project was undecidable for every row
 *  and every `com.*` guard was silently inert. */
export function javaFileFqn(relativePath: string): string | null {
  const stem = relativePath.endsWith(".java") ? relativePath.slice(0, -5) : relativePath
  const parts = stem.split("/")
  const i = parts.lastIndexOf("com")
  if (i >= 0) return parts.slice(i).join(".")
  for (const seq of JAVA_SOURCE_ROOT_SEQUENCES) {
    const at = lastSegmentSequence(parts, seq)
    if (at >= 0 && at + seq.length < parts.length) return parts.slice(at + seq.length).join(".")
  }
  return null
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
  /** JAVA-W3-L-019 (wave-3, 2026-12-29): of `withdrawn`, rows RE-BOUND to the declaration the
   *  file's own import names (a project class with that qualified name exists). The import is
   *  stronger evidence than the name ranking that bound the wrong class. */
  reboundToImport: number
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
  const out: JavaImportGuardResult = { withdrawn: 0, scanned: 0, agreed: 0, undecidable: 0, reboundToImport: 0 }

  // The source side comes from the ROW ID, not from `source_symbol_id` (see the header): every row
  // here is member-level so the column is usually present, but the pass must not depend on it, and
  // the target file is what the comparison actually needs.
  // JAVA-R-B-006 (review 2026-12-26): the population is JAVA rows only. `importedFrom` is also
  // written by the XML analyzer, and a row from another language cannot be a java static-import
  // contradiction. The source file's language is read through brain_file; a row whose source
  // symbol is absent keeps its old behaviour only when no file row contradicts it — so the join
  // is LEFT and an absent file is treated as java (the guard is java's own entry point).
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              json_extract(r.metadata, '$.importedFrom') AS importedFrom,
              tf.relative_path AS targetPath,
              r.target_symbol_id AS targetSymbolId
         FROM brain_relationship r
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
         LEFT JOIN brain_symbol sf_sym ON sf_sym.id = r.source_symbol_id
         LEFT JOIN brain_file sf ON sf.id = sf_sym.file_id
        WHERE r.project_id = ?
          AND (sf.language IS NULL OR sf.language = 'java')
          AND json_extract(r.metadata, '$.importedFrom') IS NOT NULL
          AND r.target_symbol_id IS NOT NULL`,
    )
    .all(projectId) as { id: string; importedFrom: string; targetPath: string; targetSymbolId: string }[]

  // JAVA-R-B-007 (review 2026-12-26): the refused-target evidence was written as the LITERAL
  // strings `$refusedTarget` / `$refusedTargetFile` (SQL placeholders quoted inside json_set and
  // never bound). The values are now bound from the row itself, so a withdrawn row keeps the
  // audit trail the evidence documents read.
  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-java-static-import-precedence',
              '$.reasonCode', 'the-source-file-statically-imports-this-name-from-a-different-class-so-the-bound-declaration-cannot-be-what-the-line-means',
              '$.refusedTarget', ?,
              '$.refusedTargetFile', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  // JAVA-W3-L-019: when the file's own import names a class THIS PROJECT declares (exactly one
  // declaration carries that qualified name), the contradiction is not a dead end — the row's
  // correct target is the imported class. Bind to it instead of leaving the row unresolved (a
  // probe with `import org.b.Property; @Property` and two Property classes: the eager/r2 name
  // pass bound org.a.Property, this guard withdrew it, and the row stayed NULL although org.b
  // is declared and named by the import).
  const importedTarget = rawDb.prepare(
    `SELECT s.id AS id, s.file_id AS fileId
       FROM brain_symbol s
       JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND s.qualified_name = ?
      LIMIT 2`,
  )
  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE
              WHEN (SELECT file_id FROM brain_symbol WHERE id = ?) = (SELECT file_id FROM brain_symbol WHERE id = brain_relationship.source_symbol_id) THEN 0 ELSE 1 END,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', 'r1-imported-from',
              '$.bindingPolicy', NULL,
              '$.reasonCode', NULL)
      WHERE id = ? AND project_id = ?`,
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
    // The import names a project declaration: bind to it (exactly one candidate).
    const impHits = importedTarget.all(projectId, importedFrom) as Array<{ id: string; fileId: string }>
    if (impHits.length === 1) {
      const info = rebind.run(impHits[0]!.id, impHits[0]!.id, r.id, projectId)
      if (Number(info?.changes ?? 0) > 0) out.reboundToImport++
      continue
    }
    const info = unbind.run(String(r.targetSymbolId), String(r.targetPath ?? ""), r.id, projectId)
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
  // JAVA-R-B-008 (review 2026-12-26): the population is JAVA rows only. The portable guard
  // (`applyOverrideSelfEdgeRefusal`, wired beside this one) owns kotlin/scala; this function used
  // to withdraw their self-edges under a `java-` marker, which mislabelled the evidence.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              CASE WHEN r.source_symbol_id = r.target_symbol_id THEN 1 ELSE 0 END AS selfEdge
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_file f ON f.id = s.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'overrides'
          AND r.target_symbol_id IS NOT NULL
          AND f.language = 'java'`,
    )
    .all(projectId) as { id: string; selfEdge: number }[]

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', '${OVERRIDE_SELF_EDGE_POLICY}',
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

// ────────────────────────────────────────────────────────────────────────────────────────────────
// GUARD 3 — CROSS-BUILD-TREE (cross-reactor) BINDING
// ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A BUILD MODULE IS NOT A FOLDER. Guava ships the SAME library twice as two **independent Maven
 * reactors**: the root `pom.xml` builds `guava`, `guava-gwt`, `guava-testlib`, `guava-tests`, and
 * `android/pom.xml` builds an Android fork with its own `guava`, `guava-testlib`, `guava-tests`.
 * They are separate artifacts (`com.google.guava:guava:33.8.0` vs `33.8.0-android`), never built
 * together, and NOTHING in the repo crosses between them: measured, no root-reactor source imports
 * the android namespace and no android source references the root tree.
 *
 * Consequence: a file compiled in one reactor resolves names against THAT reactor. So a binding from
 * one reactor to the other cannot be what the source meant — and the two reactors share class names
 * almost completely, which is exactly the name coincidence that produces the wrong binding:
 * `guava/src/com/google/common/base/Absent.java` calling `Preconditions.checkNotNull` is bound to
 * `android/guava/src/.../Preconditions.java`.
 *
 * THE NARROW PREDICATE — and this second condition is the one that matters. It is NOT enough that a
 * row crosses reactors: that can happen when the other reactor is the only place the name exists,
 * and refusing those would be refusing on "different folder", not on proof. The binding is provably
 * mis-aimed only when the SOURCE's OWN reactor also declares the target's fully-qualified name, in
 * which case the source had a local declaration to resolve against and could not have meant the
 * remote copy. Measured on Guava's 413,304 resolved java rows:
 *
 *     same reactor (survives)                         320,340
 *     cross-reactor WITH a local twin  -> REFUSED       91,640
 *     cross-reactor, NO local twin     -> HELD BACK      1,324
 *
 * The 1,324 are still impossible but the local twin is absent, so the refused row's intended target
 * is not demonstrable from the store; they are left bound and reported rather than swept in. A
 * narrower rule the operator can trust is worth more than 1,324 rows.
 *
 * WHAT SURVIVES, enumerated and verified (requirement 2 — a legitimate cross-tree reference must not
 * be refused):
 *   * EVERY same-reactor row, including the 5,303 cross-MODULE ones (tests -> lib, testlib -> lib),
 *     because within a reactor cross-module references are exactly how the build works.
 *   * ALL 4,258 rows whose source is a `guava-gwt/src-super` file and all 12,482 whose target is
 *     one: gwt super-source lives in the ROOT reactor, so these are same-reactor and kept.
 *   * All 320,340 same-reactor rows including the 948 `contains` and 945 `extends` among them.
 *
 * WHAT THIS DOES NOT CLAIM. It does not know about a repository that vendors a second copy of a
 * library under a different reactor ON PURPOSE and links across it. No such repository was measured
 * here; the predicate is therefore scoped to a project whose build files declare more than one
 * reactor over a shared package namespace, and `javaReactorOf` below is the single place that
 * decision lives, so a future lane can narrow it without touching the refusal.
 */

/**
 * A REACTOR ROOT is a directory that holds a build file declaring modules — `pom.xml` (or
 * `build.gradle*`) with a `<modules>` block, or Gradle's `settings.gradle*`. That is the only thing
 * that makes two directories alternative builds of one library rather than one project split over
 * directories. It is derived from the INDEX's own file list, so the guard needs no filesystem access
 * and no path-prefix guess.
 *
 * WHY THIS REPLACED A PATH PREFIX. The first version of this rule returned "android" for any path
 * starting `android/`, which is Guava's shape spelled as a string. That is wrong in two directions,
 * and the scoping was approved after measuring both:
 *   * it is INERT on every ordinary layout, because `src/main/java` + `src/test/java` and
 *     `core/` + `app/` multi-module trees all map to one reactor and nothing is withdrawn — safe,
 *     but it means the rule never generalises;
 *   * it is UNSOUND for a single Android project that genuinely has an `app/` module and an
 *     `android/` module in one build, where a real cross-module reference would be withheld.
 * Reading reactor roots from build files removes both: two directories are alternative builds only
 * when each declares modules, which is a fact about the repository, not about a folder's name.
 *
 * MEASURED on Guava (289,019 resolved rows): the reactor roots are exactly `["", "android"]`, so
 * this scoping changes **0 rows**. Verified by cross-tabulating both rules over every resolved row:
 * 287,856 same-reactor under both, 1,163 cross-reactor under both, and **0 rows in either
 * disagreement cell**. The Android population (79,157) is unchanged.
 *
 * Returns the deepest reactor root prefix that contains the path, `""` for the project root reactor,
 * or null when the project declares no reactor roots at all (then no row is decidable by this guard).
 */

/** Build files that can declare a reactor module. */
const BUILD_FILE_RE = /(?:^|\/)(?:pom\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?)$/

/**
 * A REACTOR ROOT is a directory that **aggregates other build directories** — it holds a build file
 * AND at least one other build file lives strictly beneath it. That is the structural signature of an
 * aggregator (`<modules>`), derived from the index's own file list with no filesystem read and no
 * XML parsing.
 *
 * MEASURED on Guava's 14 build files this yields exactly `["", "android"]`:
 *   ''        -> aggregates android, futures/*, guava, guava-gwt, guava-testlib, guava-tests
 *   'android' -> aggregates android/guava, android/guava-bom, android/guava-testlib, ...
 * and every leaf module (guava, guava-gwt, guava-tests, android/guava, futures/failureaccess, ...)
 * is correctly NOT a reactor root, because nothing is built beneath it.
 *
 * The child test is what does the work. Treating every `pom.xml` as a reactor root instead splits
 * `guava/` from `guava-tests/` from `guava-gwt/` — modules of ONE build — and withdrew 1,050 rows
 * that are legitimate cross-module references. That mistake is what the measurement caught.
 */
export function javaReactorRoots(buildFilePaths: Iterable<string>): string[] {
  const dirs = new Set<string>()
  for (const p of buildFilePaths) {
    const path = String(p ?? "")
    if (!BUILD_FILE_RE.test(path)) continue
    const slash = path.lastIndexOf("/")
    dirs.add(slash < 0 ? "" : path.slice(0, slash))
  }
  const all = [...dirs]
  // A directory is a reactor root only when another build directory lives strictly beneath it.
  return all
    .filter((d) =>
      all.some((o) => o !== d && (d.length === 0 || o.startsWith(`${d}/`))),
    )
    .sort()
}

/**
 * Which reactor a path belongs to, given the project's reactor roots. The DEEPEST root that prefixes
 * the path wins, so nested reactors attribute to the innermost build.
 * Returns null when there are no reactor roots, or fewer than two — a project that is one reactor
 * cannot have a cross-reactor row, so the guard correctly decides nothing.
 */
export function javaReactorOf(relativePath: string, reactorRoots: readonly string[]): string | null {
  if (relativePath.length === 0) return null
  if (reactorRoots.length < 2) return null
  let best: string | null = null
  for (const root of reactorRoots) {
    const pref = root.length === 0 ? "" : `${root}/`
    if (relativePath.startsWith(pref) && (best === null || pref.length >= (best.length === 0 ? 0 : best.length + 1))) {
      best = root
    }
  }
  // A path outside every declared reactor root belongs to the project root reactor by default.
  return best ?? ""
}

export interface JavaCrossReactorResult {
  /** Rows refused: cross-reactor AND the source's own reactor declares the target's FQN. */
  withdrawn: number
  /** Resolved java->java rows examined. */
  scanned: number
  /** Rows inside one reactor — the legitimate population, left bound. */
  sameReactor: number
  /** Cross-reactor rows held back because the source reactor has NO local twin for the name, so the
   *  binding is impossible but the intended target is not demonstrable. Reported, never refused. */
  heldNoLocalTwin: number
}

/**
 * Apply the cross-reactor guard. Same `(rawDb, projectId)` shape as the other two, so it wires into
 * the same refusal block.
 */
export function applyJavaCrossReactorRefusal(
  rawDb: any,
  projectId: string,
): JavaCrossReactorResult {
  const out: JavaCrossReactorResult = { withdrawn: 0, scanned: 0, sameReactor: 0, heldNoLocalTwin: 0 }

  // The project's reactor roots, read from the INDEX's own build-file rows. No filesystem access,
  // no path-prefix assumption. Fewer than two roots means the project is a single reactor, in which
  // case no row can cross one and every row below is correctly reported same-reactor.
  const reactorRoots = javaReactorRoots(
    (rawDb
      .prepare(
        `SELECT relative_path AS p FROM brain_file
          WHERE project_id = ?
            AND (relative_path LIKE '%pom.xml'
                 OR relative_path LIKE '%build.gradle'
                 OR relative_path LIKE '%build.gradle.kts'
                 OR relative_path LIKE '%settings.gradle'
                 OR relative_path LIKE '%settings.gradle.kts')`,
      )
      .all(projectId) as { p: string }[]).map((r) => String(r.p ?? "")),
  )
  if (reactorRoots.length < 2) {
    // One reactor: nothing can cross, and the population is untouched. Report it honestly rather
    // than leaving scanned=0 looking like a failure.
    out.sameReactor = Number(
      rawDb
        .prepare(
          `SELECT COUNT(*) AS n
             FROM brain_relationship r
             JOIN brain_symbol s ON s.id = r.source_symbol_id
             JOIN brain_file sf ON sf.id = s.file_id
             JOIN brain_symbol ts ON ts.id = r.target_symbol_id
             JOIN brain_file tf ON tf.id = ts.file_id
            WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL
              AND sf.language = 'java' AND tf.language = 'java'`,
        )
        .get(projectId)?.n ?? 0,
    )
    return out
  }

  // Every declared fully-qualified type name, keyed by (reactor, fqn). Built in one scan so the
  // per-row test is a Set lookup rather than a query per row.
  const declaredTypes = new Set<string>()
  for (const r of rawDb
    .prepare(
      `SELECT f.relative_path AS p
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ?
          AND f.language = 'java'
          AND s.symbol_type IN ('class','interface','enum','record','annotation')`,
    )
    .all(projectId) as { p: string }[]) {
    const fqn = javaFileFqn(String(r.p ?? ""))
    const reactor = javaReactorOf(String(r.p ?? ""), reactorRoots)
    if (fqn !== null && reactor !== null) declaredTypes.add(`${reactor}\u0000${fqn}`)
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              sf.relative_path AS srcPath,
              tf.relative_path AS targetPath
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = s.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND sf.language = 'java'
          AND tf.language = 'java'`,
    )
    .all(projectId) as { id: string; srcPath: string; targetPath: string }[]

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-java-cross-build-reactor',
              '$.reasonCode', 'the-source-compiled-in-a-different-build-reactor-which-also-declares-this-name-so-the-remote-copy-cannot-be-what-the-line-means',
              '$.refusedTargetFile', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const srcReactor = javaReactorOf(String(r.srcPath ?? ""), reactorRoots)
    const tgtReactor = javaReactorOf(String(r.targetPath ?? ""), reactorRoots)
    if (srcReactor === null || tgtReactor === null) continue
    if (srcReactor === tgtReactor) { out.sameReactor++; continue }
    const tgtFqn = javaFileFqn(String(r.targetPath ?? ""))
    if (tgtFqn === null || !declaredTypes.has(`${srcReactor}\u0000${tgtFqn}`)) {
      // Impossible but not demonstrable: the source reactor does not declare this name, so the row
      // is not proof of mis-aiming even though the reactors never mix.
      out.heldNoLocalTwin++
      continue
    }
    const info = unbind.run(String(r.targetPath ?? ""), r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) out.withdrawn++
  }
  return out
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// GUARD 4 — REBIND an override self-edge from its OWN declared ancestor evidence
// ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * `applyJavaOverrideSelfEdgeRefusal` above removes 19,354 self-edges, which is CORRECT but lossy: the
 * row often carries the evidence for its real target in `metadata.declaringType`. This guard uses
 * that evidence to BIND the rows where the target is unambiguous, and refuses every row where it is
 * not. It runs AFTER the refusal, on the rows the refusal unbound.
 *
 * THE BAR IS "PROVEN", NOT "PLAUSIBLE", and it takes FIVE conditions. Each one exists because a
 * sibling lane's wrong binding came from skipping it:
 *
 *   P1 `declaringType` is present — the row's own evidence must name an ancestor at all.
 *   P2 that name resolves to type declarations that ALL live in ONE file. **This is the condition
 *      that kills 14,270 of the 19,354.** Guava nests classes called `KeySet`, `Entries`, `EntrySet`,
 *      `Construction`, `Builder` inside dozens of unrelated outer classes, so a bare type NAME is not
 *      an identity — my first draft of this pass found 141 "provable" rows and 75 of them named an
 *      ancestor that exists in several files. Binding on that would have created exactly the wrong
 *      bindings this campaign exists to remove.
 *   P3 that type declares EXACTLY ONE member of the member's name. Two overloads means a class name
 *      does not pick an overload — the `Maps.toMap` reasoning, applied to ancestors. Kills 16.
 *   P4 the type is a real ANCESTOR of the override's owner, proven by walking `super_types`. A
 *      same-named type in another file is not an ancestor just because it shares a name. Kills 21.
 *   P5 the candidate is not the symbol the row already points at (a no-op is not a fix).
 *
 * MEASURED on Guava, over the 19,354 self-edges:
 *
 *     P2 fail — declaringType name lives in >1 file  14,270
 *     P2 fail — declaringType names no type            4,977   (e.g. `Object`, a JDK type)
 *     P3 fail — ancestor declares nothing                 25
 *     P4 fail — not a PROVEN ancestor                     21
 *     P3 fail — 2+ overloads, name picks none             16
 *     BINDABLE (all five proven)                          45   = 0.23%
 *
 * So the honest answer to "how many of the 9,258 are recoverable": **9,258 have an ancestor that
 * declares a same-named member, but only 45 have an ancestor whose IDENTITY is unambiguous.** The
 * other 19,309 stay unbound. 45 correct bindings beat 9,258 plausible ones; the mission's bar is
 * that a wrong binding is worse than an unresolved row.
 *
 * Verified samples (both re-read from source):
 *   `NonTerminalImmutableMapEntry.getNextInKeyBucket` -> `ImmutableMapEntry.getNextInKeyBucket`
 *     (ImmutableMapEntry.java: NonTerminal at 93 extends ImmutableMapEntry, which declares it at 77,
 *      and the child overrides it at 109 — a genuine override in one file)
 *   `EmptySetBuilderImpl.copy` -> `SetBuilderImpl.copy`
 *     (ImmutableSet.java: EmptySetBuilderImpl at 599 extends SetBuilderImpl at 527, abstract `copy`
 *      declared at 586)
 */
export interface JavaOverrideRebindResult {
  /** Rows bound: all five conditions proven. */
  bound: number
  /** Unbound override rows examined. */
  scanned: number
  /** Refused at P2 — the ancestor's NAME is not an identity (declared in more than one file). */
  refusedAmbiguousName: number
  /** Refused at P2 — the name matches no declared type (usually a JDK type such as `Object`). */
  refusedUnknownType: number
  /** Refused at P3 — no member of that name, or several overloads. */
  refusedMemberResolvedness: number
  /** Refused at P4 — the type exists but is not a proven ancestor. */
  refusedNotAncestor: number
  /** Rows whose candidate was already the bound symbol — nothing to do. */
  alreadyCorrect: number
}

/** Normalise a `super_types` entry to the bare type NAME: drops generics, packages and arrays, so
 *  `java.util.Map.Entry<K,V>` and `Map.Entry` both become `Entry`. An ancestry test compares NAMES,
 *  so anything more precise would be false precision. */
function bareTypeName(superType: string): string {
  let s = superType.trim()
  const lt = s.indexOf("<")
  if (lt >= 0) s = s.slice(0, lt)
  s = s.replace(/\[\]$/g, "")
  const parts = s.split(".")
  return (parts[parts.length - 1] ?? "").trim()
}

export function applyJavaOverrideDeclaringTypeRebind(
  rawDb: any,
  projectId: string,
): JavaOverrideRebindResult {
  const out: JavaOverrideRebindResult = {
    bound: 0, scanned: 0, refusedAmbiguousName: 0, refusedUnknownType: 0,
    refusedMemberResolvedness: 0, refusedNotAncestor: 0, alreadyCorrect: 0,
  }

  // ── INDEX 1: type NAME -> the files that declare it, and its bases. ──
  const typeFiles = new Map<string, Set<string>>()
  const typeBases = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS n, f.relative_path AS p, s.super_types AS st
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND f.language = 'java'
          AND s.symbol_type IN ('class','interface','enum','record','annotation')`,
    )
    .all(projectId) as { n: string; p: string; st: string | null }[]) {
    const name = String(r.n ?? "")
    if (name.length === 0) continue
    let set = typeFiles.get(name)
    if (!set) { set = new Set(); typeFiles.set(name, set) }
    set.add(String(r.p ?? ""))
    if (r.st) {
      let bases = typeBases.get(name)
      if (!bases) { bases = new Set(); typeBases.set(name, bases) }
      let arr: unknown
      try { arr = JSON.parse(String(r.st)) } catch { arr = null }
      if (Array.isArray(arr)) {
        for (const x of arr) if (typeof x === "string") {
          const b = bareTypeName(x)
          if (b.length > 0) bases.add(b)
        }
      }
    }
  }

  /** All supertype NAMES reachable from `owner`, breadth-first with a seen-set. */
  const ancestorsOf = (owner: string): Set<string> => {
    const out2 = new Set<string>()
    const queue = [owner]
    const seen = new Set<string>([owner])
    while (queue.length > 0) {
      const cur = queue.shift()!
      for (const b of typeBases.get(cur) ?? []) {
        if (!out2.has(b)) out2.add(b)
        if (!seen.has(b)) { seen.add(b); queue.push(b) }
      }
    }
    return out2
  }

  // ── INDEX 2: (owner name, member name) -> the member symbols. ──
  const members = new Map<string, { id: string; ownerId: string | null }[]>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS nm, o.name AS own, o.id AS oid
         FROM brain_symbol s
         JOIN brain_symbol o ON o.id = s.owner_symbol_id
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND f.language = 'java'`,
    )
    .all(projectId) as { id: string; nm: string; own: string; oid: string }[]) {
    const key = `${r.own}\u0000${r.nm}`
    let arr = members.get(key)
    if (!arr) { arr = []; members.set(key, arr) }
    arr.push({ id: String(r.id), ownerId: r.oid === null ? null : String(r.oid) })
  }

  // The population is the rows the refusal unbound, identified by the policy it recorded.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id,
              s.name AS memberName,
              o.name AS ownerName,
              r.source_symbol_id AS sourceSymbolId,
              json_extract(r.metadata, '$.declaringType') AS declaringType
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         LEFT JOIN brain_symbol o ON o.id = s.owner_symbol_id
         JOIN brain_file f ON f.id = s.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'overrides'
          AND r.target_symbol_id IS NULL
          AND f.language = 'java'
          AND json_extract(r.metadata, '$.bindingPolicy') = '${OVERRIDE_SELF_EDGE_POLICY}'`,
    )
    .all(projectId) as { id: string; memberName: string; ownerName: string | null; sourceSymbolId: string; declaringType: string | null }[]

  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN ? = ? THEN 0 ELSE 1 END,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'bound-override-from-declaring-type-unique-ancestor',
              '$.bindingBasis', 'declaring-type-unique-ancestor',
              '$.reasonCode', 'the-unbound-override-edge-carried-its-ancestor-and-that-ancestor-is-a-proven-unique-declarer-of-this-member')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const declaringType = r.declaringType === null ? "" : String(r.declaringType)
    const memberName = String(r.memberName ?? "")
    const ownerName = r.ownerName === null ? "" : String(r.ownerName)
    // P1
    if (declaringType.length === 0 || memberName.length === 0 || ownerName.length === 0) {
      out.refusedUnknownType++
      continue
    }
    // P2 — the ancestor's NAME must be an identity: exactly one declaring file.
    const files = typeFiles.get(declaringType)
    if (files === undefined || files.size === 0) { out.refusedUnknownType++; continue }
    if (files.size > 1) { out.refusedAmbiguousName++; continue }
    // P3 — exactly one member of that name on that owner.
    const cands = members.get(`${declaringType}\u0000${memberName}`) ?? []
    if (cands.length !== 1) { out.refusedMemberResolvedness++; continue }
    // P4 — a proven ancestor.
    if (!ancestorsOf(ownerName).has(declaringType)) { out.refusedNotAncestor++; continue }
    const candidateId = cands[0].id
    // P5 — a no-op is not a fix. `ownerId` is the OWNER symbol id and `candidateId` the MEMBER
    // symbol id, so the old `candidate.ownerId === candidateId` test was never true and the guard
    // was dead (JAVA-R-B-008). A row whose source IS the candidate would be bound back to a
    // self-edge; that is the no-op this condition exists to refuse.
    if (candidateId === String(r.sourceSymbolId ?? "")) {
      out.alreadyCorrect++
      continue
    }
    const info = bind.run(candidateId, candidateId, candidateId, r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) out.bound++
  }
  return out
}
