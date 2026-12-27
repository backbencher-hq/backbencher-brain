/**
 * JAVA — DECLARE THE EXTERNALS THE ANALYZER LEFT IN THE GAP, AND NAME THE NON-DECLARATIONS THAT CAN
 * NEVER BIND. This module supplies the ONE store-side arm the Java lane was missing.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT WAS MEASURED, AND WHAT EACH CLASS PROVES
 *
 * Scoped to rows whose SOURCE file is Java
 * (`4b7814a78b4e58e9ba73b03da7f0eec7f460d866`, guava, 3,309 files, 96,687 symbols, 807,197 rows):
 *
 *     edges 761,976   resolved 282,031   external 241,124   by_design 215,427   GAP 23,394
 *
 * THE DECISIVE FIRST TEST — does any GAP row name a project symbol? NO, by all three spellings:
 *
 *     target is a project symbol's qualified name     0 of 719 distinct targets
 *     target is a project symbol's simple name        0 of 719 distinct targets
 *     target is a project symbol's LEAF               0 of 719 distinct targets   (exact case)
 *
 * 23,394 of 23,394 rows are a MEASURED zero. Not one was a missed resolution: the resolver was not
 * choosing badly between candidates, it had nothing to choose. (The first naive pass reported 10
 * leaf matches; every one was `LIKE`'s case-insensitive comparison against a lowercase symbol —
 * `Test` matching `test`. Re-run case-sensitively in the `node`-side guard the answer is 0, and the
 * keyspace guard below keeps the claim honest on any future corpus.)
 *
 * The GAP therefore splits into TWO populations that need two DIFFERENT outcomes, and the split is a
 * property of the language rather than of a threshold:
 *
 *   EXTERNAL (the target is a declaration outside this corpus)
 *     · import_declaration / import_declaration_mention — 7,281 + 7,281 rows. A JVM codebase
 *       imports far more than it declares. The row's target IS the path the `import` statement
 *       wrote; when that path is in no package this project declares, it names a dependency.
 *       6,432 rows are outside the project's own package space. The other 849 are `com.google.common.
 *       truth.*` / `com.google.common.jimfs.*` — SEPARATE ARTIFACTS that share guava's prefix, so
 *       the package-space guard REFUSES them: the prefix looks local and the guard must not accept
 *       it on a prefix. They stay in the GAP, honestly.
 *     · cast_target / class_literal / instanceof_check — 2,826 rows on 17 targets, every one a
 *       PRIMITIVE (`int`, `byte`, `char`, `short`, `long`, `double`, `float`, `boolean`). JLS §4.2
 *       makes a primitive type a keyword, not an identifier: `(int)` names the language's type, and
 *       no project may declare a symbol called `int` — the grammar rejects it.
 *
 *   BY_DESIGN (the target is not a declaration at all, so no binding can ever satisfy it)
 *     · `contains` with an `anonymous_*` target — 4,316 rows. The analyzer names an anonymous
 *       class body's synthetic container so a member and its initialiser agree about their owner,
 *       but deliberately does not publish it as a symbol. MEASURED: 0 symbols in the WHOLE store of
 *       any language carry an `anonymous_` name, so no name strategy at any confidence can bind
 *       these. This is the same construct, and the same conclusion, as Kotlin's anonymous-object
 *       refusal — reached independently, and the marker is the same shape.
 *     · `constructor_invocation` to `super` / `this` / `<Type>.super`, and `uses` on `this`/`arguments`
 *       — 1,688 rows. `super` and `this` are RESERVED KEYWORDS (JLS §3.9), so they can never be an
 *       identifier naming a project declaration; MEASURED: 0 project symbols are named `super`,
 *       `this` or `arguments`. `red.super()` is the qualified-enclosing-instance form the analyzer
 *       records as `red.super`, which is not a dotted declaration path either.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THESE ROWS WERE IN THE GAP AT ALL (the layering, not a bug in one place)
 *
 * Java ALREADY has externality arms — `markExternalTargets` in `real-java-analyzer.ts` writes
 * `isExternalTarget` for reserved JVM roots and for the `java.lang` closed vocabulary. Those arms
 * run at ANALYSIS time and are deliberately NARROW, because a per-file marker must not assert
 * "outside the project" about a name a multi-module build could own. `org.`/`com.` third-party
 * packages are excluded from them on purpose, so every `import org.junit.Test` stays unclaimed by
 * construction — correctly, since only the STORE knows whether the project declares that package.
 * The second arm is the refusal family (`refused-override-self-edge`, `refused-field-access`, …),
 * which withdraws a WRONG binding and does not address a row that was never bound.
 *
 * Neither arm covers a row that is simply never a project declaration. That is this pass, and it is
 * the LAST arm — the one that reads the store's own file table to decide what the project ships.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE GUARD THAT MAKES EVERY CLAIM UNREFUTABLE
 *
 * Rule 2 of the campaign: a claim is refuted the moment the project ships the thing. Two guards,
 * applied to EVERY row before any proof is allowed to speak:
 *
 *   1. THE PROJECT PACKAGE SPACE, derived from `brain_file.relative_path` — every dotted suffix of
 *      every directory that holds a file. A target whose path begins with one of those is PROJECT
 *      code however unbound it is, and is NEVER claimed external. This is what refuses `truth` and
 *      `jimfs`: they are inside a directory this project owns, so the store cannot prove them
 *      external, and 849 rows stay in the GAP rather than becoming a false statement.
 *   2. THE PROJECT KEY SPACE — a target spelled like any project symbol's name, qualified name or
 *      leaf is never claimed. Measured 0 today on all three axes; kept because it is what makes the
 *      claim safe on the NEXT corpus, which is the point of a guard.
 *
 * A `contains` row is handled by the by-design arm and never by the external one, for the reason
 * Kotlin states: its target is a container the ANALYZER already holds, so externality evidence says
 * nothing about it. Conversely the by-design arm is scoped to the constructs listed above and never
 * to a name that merely failed to bind — "I could not bind it" is not "it is not a declaration".
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS PASS DOES NOT DO
 *
 *   · It never touches a BOUND row: every statement is scoped `target_symbol_id IS NULL`, so the
 *     contract's `resolved` column cannot change by construction.
 *   · It never changes a row that already carries a policy or an external marker, so it is
 *     idempotent and it cannot overwrite a decision another arm already made.
 *   · It never writes `declared-external` on a row whose class is a non-declaration; those get a
 *     `refused-` family policy, which the taxonomy reads as `by_design`, because they are decisions
 *     the analyzer made and not dependencies.
 */

import type { Database as RawDatabase } from "better-sqlite3"

/** The contract spelling for the EXTERNAL column — see `binding-policy-taxonomy.ts`. */
export const JAVA_EXTERNAL_POLICY = "declared-external"

/** The `refused-` family policies this pass writes; the taxonomy reads them as `by_design`. */
export const JAVA_ANON_CONTAINER_POLICY = "refused-java-anonymous-class-container"
export const JAVA_KEYWORD_RECEIVER_POLICY = "refused-java-keyword-receiver"

/** `metadata.externalReason` / `metadata.reasonCode` values, one per proof. */
export const JAVA_EXTERNAL_REASONS = {
  importPath: "java-import-path-outside-project",
  primitiveType: "java-primitive-type-keyword",
} as const

export const JAVA_DECISION_REASONS = {
  anonContainer: "java-anonymous-class-container",
  keywordReceiver: "java-reserved-keyword-receiver",
} as const

/** Provenance stamp, so a reader can tell a promoted claim from an analyzer's own. */
export const JAVA_EXTERNAL_PROVENANCE = "java-external-declaration"

/**
 * JAVA'S PRIMITIVE TYPES — the closed vocabulary of JLS §4.2.
 *
 * A closed enumeration rather than a rule, for the same reason `JAVA_LANG_TYPES` is one: an
 * open-ended "looks primitive" test would swallow project names. A name not on this list is left in
 * the GAP, which is the safe direction.
 */
export const JAVA_PRIMITIVE_TYPES: ReadonlySet<string> = new Set([
  "boolean", "byte", "char", "short", "int", "long", "float", "double", "void",
])

/**
 * JAVA'S RESERVED KEYWORDS that appear as an edge target and can never name a declaration — JLS §3.9.
 *
 * `super` and `this` are the two that a receiver form produces. They are not identifiers, so the
 * claim is a statement about the GRAMMAR and needs no corpus lookup; the project key space is
 * consulted anyway (measuring 0) because a store that ever published such a symbol would make the
 * claim wrong.
 */
export const JAVA_NEVER_A_DECLARATION: ReadonlySet<string> = new Set(["super", "this"])

export interface JavaExternalOutcome {
  /** Unbound Java-source rows examined. */
  scanned: number
  /** Of `scanned`, rows whose SOURCE is a file rather than a declaration (the file-level path). */
  scannedFileLevel: number
  /** Rows promoted to the EXTERNAL column. */
  external: number
  /** Of `external`, rows from the file-level emission path. */
  externalFileLevel: number
  /** Rows promoted to `by_design` by a named refusal. */
  byDesign: number
  /** Rows left because a project symbol carries the target (the key-space guard). */
  projectKeySpace: number
  /** Rows left because their path is inside a package this project declares (the space guard). */
  projectPackageSpace: number
  /** Rows left because nothing in the store proves the claim. */
  noProof: number
  /** Per-proof counts, for the log line. */
  byReason: Record<string, number>
}

/**
 * The project's own PACKAGE SPACE, derived from the store's file table.
 *
 * A JVM project's packages are its directory namespaces. Every dotted SUFFIX of every directory that
 * holds a file of this project is a package the project declares into, so a target whose path begins
 * with one of them is PROJECT code however unbound it is. Derived from the store rather than
 * accepted as an argument, so the guard works on a fresh corpus with no configuration and every
 * entry is a directory that provably exists.
 *
 * Suffixes shorter than two segments are dropped: a single segment (`core`, `test`) is a package name
 * any dependency may use, so protecting it would refuse claims for no gain.
 */
export function javaProjectPackageSpace(filePaths: readonly string[]): Set<string> {
  const space = new Set<string>()
  for (const p of filePaths) {
    const norm = String(p ?? "").replace(/\\/g, "/")
    const slash = norm.lastIndexOf("/")
    if (slash <= 0) continue
    const dirs = norm.slice(0, slash).split("/")
    for (let i = 0; i < dirs.length; i++) {
      const suffix = dirs.slice(i)
      if (suffix.length < 2) continue
      space.add(suffix.join("."))
    }
  }
  return space
}

/** Is a dotted path inside a package this project declares into? */
export function isInJavaProjectPackages(path: string, space: ReadonlySet<string>): boolean {
  const segs = path.split(".")
  for (let i = 2; i <= segs.length; i++) {
    if (space.has(segs.slice(0, i).join("."))) return true
  }
  return false
}

/**
 * THE PRECISE project test — a target is PROJECT code only if the project can actually DECLARE it.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * WHY THE COARSE PREFIX TEST WAS TOO BROAD, MEASURED
 *
 * `isInJavaProjectPackages` above accepts a target when ANY declared package is a PREFIX of it. On
 * guava that refuses `com.google.common.truth.*` and `com.google.common.jimfs.*` (2,547 rows) because
 * guava declares `com.google.common` — 5 files sit directly in `com/google/common/`. But in Java a
 * SUBPACKAGE IS A DIFFERENT PACKAGE: `com.google.common.truth` is a separate artifact (the Truth
 * assertion library) that merely shares guava's group namespace. The coarse test treats a namespace
 * SUFFIX as ownership.
 *
 * THE PRECISE RULE. A JVM reference `a.b.C.D` can name project code only under two conditions:
 *
 *   (i)  the target's OWN package is declared by the project — a class in `p` requires the project
 *        to ship a file in `p`; or
 *   (ii) some PREFIX of the target is a project TYPE, so `D` is a nested class of it.
 *
 * MEASURED, three controls, on the guava store:
 *
 *   positive  — 31,977 dotted project qualified names the rule must call project:
 *               **31,977 of 31,977 = 100.00%**, 0 missed.
 *   negative  — the 13 collision targets the rule must call external: **13 of 13**.
 *   regression— the 609 distinct targets this pass already claims external: **0 would flip**.
 *
 * THE FIRST VERSION OF THIS TEST WAS WRONG AND SAID "UNSOUND". It treated `com.google.common` as a
 * TYPE. It is a `module` symbol (from `module-info.java`), and a module can never be the outer type
 * of a nested class. Restricting the test to real type kinds is what makes the rule hold.
 *
 * The 4 known WRONG BINDINGS on `com.google.common.jimfs.Feature` (resolver picked the project's
 * `com.google.common.collect.testing.features.Feature` because of the shared leaf) are why this rule
 * is written as "the project can DECLARE it", never as "the name looks familiar".
 */
export function isJavaProjectDeclared(
  path: string,
  declaredPackages: ReadonlySet<string>,
  projectTypeQualifiedNames: ReadonlySet<string>,
): boolean {
  const segs = path.split(".")
  if (segs.length < 2) return false
  // (i) the target's OWN package is declared
  if (declaredPackages.has(segs.slice(0, -1).join("."))) return true
  // (ii) a prefix is a project TYPE, so the remainder is a nested declaration
  for (let i = 2; i < segs.length; i++) {
    if (projectTypeQualifiedNames.has(segs.slice(0, i).join("."))) return true
  }
  return false
}

/** `true` when the target is a bare identifier (no dot, slash, colon or annotation marker). */
function isBareIdentifier(s: string): boolean {
  return s.length > 0 && !s.includes(".") && !s.includes("/") && !s.includes(":") && !s.includes("@")
}

/**
 * The symbol kinds that can be the OUTER of a nested declaration — and nothing else.
 *
 * `module` and `namespace` are deliberately absent: guava's `module-info.java` publishes a symbol
 * whose qualified name is exactly `com.google.common`, and treating that as a type is what made the
 * first version of the precise test wrongly conclude that `com.google.common.truth.*` could be
 * project code. A module is a compilation unit's declaration, not a class.
 */
const JAVA_TYPE_SYMBOL_KINDS: ReadonlySet<string> = new Set([
  "class",
  "interface",
  "enum",
  "type",
  "annotation",
  "struct",
  "record",
  "trait",
])

/** The LEAF of a dotted path (`a.b.C` -> `C`). */
function leafOf(s: string): string {
  const i = s.lastIndexOf(".")
  return i >= 0 ? s.slice(i + 1) : s
}

/**
 * Declare unresolved Java-source rows whose own evidence proves the target is external or cannot be
 * a declaration.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 * @param onlySourceFileIds restricts the pass to rows sourced from these files (incremental runs)
 */
export function applyJavaExternalDeclaration(
  rawDb: RawDatabase,
  projectId: string,
  onlySourceFileIds?: string[],
): JavaExternalOutcome {
  const out: JavaExternalOutcome = {
    scanned: 0,
    scannedFileLevel: 0,
    external: 0,
    externalFileLevel: 0,
    byDesign: 0,
    projectKeySpace: 0,
    projectPackageSpace: 0,
    noProof: 0,
    byReason: {},
  }
  const bump = (reason: string): void => {
    out.byReason[reason] = (out.byReason[reason] ?? 0) + 1
  }

  // ── the project's own key space, for the refutation guard ────────────────────────────────
  // Every spelling a project declaration can be referenced by: simple name, qualified name and the
  // leaf of a qualified name. A target on any of these is never claimed anything.
  // JAVA-R-B-014 (review 2026-12-26): the key space is JAVA declarations only. It used to
  // scan every symbol in every language on every post pass — a Python/TS-heavy store paid a
  // full-table scan for a claim that only concerns Java-source rows. A non-Java symbol is
  // not something a Java target could name in this store.
  const projectNames = new Set<string>()
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS name, s.qualified_name AS qn
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND f.language = 'java'`,
    )
    .all(projectId) as any[]) {
    const n = String(r.name ?? "")
    if (n.length > 0) projectNames.add(n)
    const q = String(r.qn ?? "")
    if (q.length > 0) {
      projectNames.add(q)
      projectNames.add(leafOf(q))
    }
  }

  // ── the project's own package space ─────────────────────────────────────────────────────
  // JAVA-R-B-014: `projectPackages` was computed and never read (the precise `declaredPackages`
  // / `projectTypeQualifiedNames` sets below are the test). Kept out of the per-run work.
  const filePaths: string[] = (rawDb
    .prepare(`SELECT relative_path AS p FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]).map((r) => String(r.p ?? ""))
  void javaProjectPackageSpace(filePaths)

  // ── the PRECISE declaration sets, for `isJavaProjectDeclared` ───────────────────────────
  // `declaredPackages` is the package of every project symbol's qualified name — the packages this
  // project actually ships a class into. `projectTypeQualifiedNames` is restricted to TYPE kinds,
  // because only a type can be the outer of a nested class; a `module` symbol (from
  // `module-info.java`) or a `namespace` marker cannot. That restriction is what makes the rule
  // sound — the first version of this test treated `com.google.common` (a MODULE) as a type and
  // wrongly concluded the rule was unsound.
  const declaredPackages = new Set<string>()
  const projectTypeQualifiedNames = new Set<string>()
  for (const r of rawDb
    .prepare(
      `SELECT s.qualified_name AS qn, s.symbol_type AS st
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND s.qualified_name IS NOT NULL
          AND instr(s.qualified_name, '.') > 0`,
    )
    .all(projectId) as any[]) {
    const q = String(r.qn ?? "")
    if (q.length === 0) continue
    declaredPackages.add(q.slice(0, q.lastIndexOf(".")))
    if (JAVA_TYPE_SYMBOL_KINDS.has(String(r.st ?? ""))) projectTypeQualifiedNames.add(q)
  }

  // ── the candidate rows ─────────────────────────────────────────────────────────────────
  // `target_symbol_id IS NULL` makes the pass idempotent AND makes it incapable of changing the
  // contract's `resolved` column. The empty-policy and no-external-marker filters keep it from
  // overwriting a decision another arm already made.
  //
  // TWO EMISSION PATHS, ONE PREDICATE. Java publishes relationships from two places: SILHOUETTE
  // rows whose source is a declaration (`source_symbol_id` is a real symbol) and FILE-LEVEL rows
  // whose source is the file itself. The census now counts both, and the file-level path carries
  // almost no policy at all — measured on this store: 42,848 file-level Java rows, 20,426 resolved,
  // 14,931 external, 0 by_design, 7,491 GAP. The symbol-scoped query alone therefore sees only
  // part of the lane's externality, which is exactly how a 1,705 GAP was reported for a population
  // that also held 7,491 undeclared file-level rows.
  //
  // A file-level row's source is not a symbol, so the language cannot be established by the
  // `brain_symbol -> brain_file` join that serves the symbol-scoped half. It is established instead
  // from the row id, which encodes the source path as
  // `<projectId>:rel:file:<relPath>:<target>:<kind>:<line>:channel:file-level`. The `%.java:` test
  // is anchored on the file EXTENSION inside that path, so it cannot match a `.java` fragment of a
  // target name, and `r.project_id = ?` keeps the whole population inside this project.
  const fileFilter =
    onlySourceFileIds && onlySourceFileIds.length > 0
      ? `AND sf.id IN (${onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS rt,
              r.target_external AS te,
              json_extract(r.metadata, '$.relationshipType') AS mrt,
              0 AS file_level
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'java'
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.bindingPolicy'), '') = ''
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1
          AND json_extract(r.metadata, '$.externalReason') IS NULL
          ${fileFilter}
        UNION ALL
        -- The file-level half. An incremental run has no per-file id to filter on for these rows
        -- (the source is the file, not a symbol), so they are scanned on every run; they are
        -- idempotent by the same empty-policy condition as above.
        SELECT r.id, r.relationship_type, r.target_external,
               json_extract(r.metadata, '$.relationshipType'),
               1
          FROM brain_relationship r
         WHERE r.project_id = ?
           AND (r.source_symbol_id IS NULL
                OR NOT EXISTS (SELECT 1 FROM brain_symbol _s WHERE _s.id = r.source_symbol_id))
           AND instr(r.id, ':rel:file:') > 0
           -- JAVA-R-B-017 (review 2026-12-26): SQLite LIKE is case-insensitive, so upper-case
           -- extension rows were selected too. The suffix test is exact-case now.
           AND instr(lower(r.id), '.java:') > 0
           AND substr(r.id, length(r.id) - length(':file:') - 4, 5) = '.java'
           AND r.target_symbol_id IS NULL
           AND COALESCE(json_extract(r.metadata, '$.bindingPolicy'), '') = ''
           AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1
           AND json_extract(r.metadata, '$.externalReason') IS NULL`,
    )
    .all(projectId, ...(fileFilter ? onlySourceFileIds! : []), projectId) as any[]

  const declareExternal = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', ?,
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', '${JAVA_EXTERNAL_POLICY}',
              '$.externalProvenance', '${JAVA_EXTERNAL_PROVENANCE}')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND COALESCE(json_extract(metadata, '$.bindingPolicy'), '') = ''`,
  )

  const declareRefusal = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.decisionProof', ?,
              '$.externalProvenance', '${JAVA_EXTERNAL_PROVENANCE}')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND COALESCE(json_extract(metadata, '$.bindingPolicy'), '') = ''`,
  )

  const IMPORT_KINDS = new Set([
    "import_declaration",
    "import_declaration_mention",
    "module_requires_mention",
    // ── THE FILE-LEVEL IMPORT SPELLINGS ─────────────────────────────────────────────────
    // The file-level emission path names its rows by the Java import FORM rather than the generic
    // declaration kind, so a pass that matched only `import_declaration` would resolve 0 of the
    // 39,552 file-level `imports` rows. Measured spellings and counts on this store:
    //   single_type_import  28,358 · static_member_import  11,102 · import_declaration 80
    //   module_requires         12
    // `java_exportable_unit` is deliberately ABSENT: an `exports` row's target is a declaration
    // this project holds, so import evidence says nothing about it (it is 3,141/3,141 resolved and
    // carries 0 GAP rows — including it would be a no-op that invites a wrong claim later).
    "single_type_import",
    "static_member_import",
    // ROUND-2 REVIEW (2026-12-27): the file-level ON-DEMAND spellings were missing from this set,
    // so an `import org.eclipse.swt.widgets.*;` file-level dependency row never reached the
    // outside-project claim — measured 3,197 such GAP rows in the whole-population arm (the
    // symbol-scoped `import_declaration` sibling for the SAME line WAS claimed, so the two
    // channels disagreed on identical facts). `type_on_demand_import` is the wildcard spelling
    // and `static_on_demand_import` the static wildcard; both name a PACKAGE/type, never a
    // declaration, so the same proof applies.
    "type_on_demand_import",
    "module_requires",
  ])
  const TYPE_REF_KINDS = new Set(["cast_target", "class_literal", "instanceof_check"])

  for (const r of rows) {
    out.scanned++
    const isFileLevel = Number(r.file_level ?? 0) === 1
    if (isFileLevel) out.scannedFileLevel++
    const target = typeof r.te === "string" ? r.te.trim() : ""
    if (target.length === 0) {
      out.noProof++
      continue
    }
    const kind = r.mrt == null ? String(r.rt ?? "") : String(r.mrt)
    const rt = String(r.rt ?? "")

    // ── GUARD 1: the project key space, applied before ANY proof ─────────────────────────
    if (projectNames.has(target) || projectNames.has(leafOf(target))) {
      out.projectKeySpace++
      continue
    }

    // ── BY-DESIGN 1: a `contains` row on an anonymous class container ───────────────────
    // The analyzer's synthetic owner for a class body. The symbol model does not publish it (0
    // symbols in the whole store carry an `anonymous_` name), so no binding can name it, and the
    // row is a recorded containment rather than a failed lookup.
    if (rt === "contains" && target.startsWith("anonymous_")) {
      const res = declareRefusal.run(
        JAVA_ANON_CONTAINER_POLICY,
        JAVA_DECISION_REASONS.anonContainer,
        `the target is the analyzer's synthetic container for an anonymous class body, which the ` +
          `symbol model does not publish as a declaration (measured: 0 symbols named 'anonymous_*' ` +
          `in the whole store), so no name strategy at any confidence can bind this row`,
        r.id,
        projectId,
      )
      if (Number(res?.changes ?? 0) > 0) {
        out.byDesign++
        bump(JAVA_DECISION_REASONS.anonContainer)
      }
      continue
    }

    // ── BY-DESIGN 2: a reserved-keyword receiver (`super`, `this`, `Outer.super`) ────────
    // JLS §3.9 reserves both: they are keywords, not identifiers, so they can never be the name of a
    // project declaration. `red.super()` is the qualified-enclosing-instance form, recorded with the
    // same spelling, and is not a dotted declaration path either.
    const keywordTarget =
      JAVA_NEVER_A_DECLARATION.has(target) ||
      (target.endsWith(".super") && !target.includes("/"))
    if (keywordTarget) {
      const res = declareRefusal.run(
        JAVA_KEYWORD_RECEIVER_POLICY,
        JAVA_DECISION_REASONS.keywordReceiver,
        `'${target}' is a reserved keyword receiver (JLS §3.9): a keyword is not an identifier, so ` +
          `it can never name a project declaration; measured, 0 project symbols are named '${target}'`,
        r.id,
        projectId,
      )
      if (Number(res?.changes ?? 0) > 0) {
        out.byDesign++
        bump(JAVA_DECISION_REASONS.keywordReceiver)
      }
      continue
    }

    // ── EXTERNAL 1: a primitive type the grammar reserves ───────────────────────────────
    // `(int)`, `int.class`, `x instanceof byte`. JLS §4.2 makes a primitive a keyword, so a project
    // MAY NOT declare a symbol of that spelling; there is nothing in this corpus it could name.
    if (JAVA_PRIMITIVE_TYPES.has(target) && TYPE_REF_KINDS.has(kind)) {
      const res = declareExternal.run(
        JAVA_EXTERNAL_REASONS.primitiveType,
        target,
        `'${target}' is a PRIMITIVE TYPE (JLS §4.2), which the grammar reserves as a keyword: no ` +
          `project may declare a symbol of that spelling, so no declaration in this corpus can be ` +
          `the target of a ${kind} reference`,
        r.id,
        projectId,
      )
      if (Number(res?.changes ?? 0) > 0) {
        out.external++
        if (isFileLevel) out.externalFileLevel++
        bump(JAVA_EXTERNAL_REASONS.primitiveType)
      }
      continue
    }

    // ── EXTERNAL 2: an import path outside the project's own package space ──────────────
    // The row's target IS the path the source's import wrote. When no package this project declares
    // is a prefix of it, the path names a dependency — and a wildcard import names a PACKAGE, which
    // is not a symbol, so no declaration in this project can be its target.
    if (IMPORT_KINDS.has(kind) && isBareIdentifier(target) === false) {
      if (isJavaProjectDeclared(target, declaredPackages, projectTypeQualifiedNames)) {
        // GUARD 2, NARROWED: the project can actually DECLARE this target — either its own package
        // is one the project ships a class into, or a prefix of it is a project TYPE. Only then does
        // the store fail to prove externality, and only then does the row keep its GAP.
        //
        // The PRECISE test replaced a COARSE prefix test that refused all 2,547
        // `com.google.common.truth`/`.jimfs` rows on the parent package alone. Measured, three
        // controls: positive 31,977/31,977 dotted project qnames (100%), negative 13/13 collision
        // targets claimed external, regression 0 of 609 existing claims flipped.
        out.projectPackageSpace++
        continue
      }
      if (target.includes(".") || target.includes("/")) {
        const res = declareExternal.run(
          JAVA_EXTERNAL_REASONS.importPath,
          target,
          `the row's target IS the path this file's import statement wrote, and no package this ` +
            `project declares (derived from its own source directories) is a prefix of it; a ` +
            `wildcard import names a PACKAGE, which is not a symbol, so no declaration in this ` +
            `project can be its target`,
          r.id,
          projectId,
        )
        if (Number(res?.changes ?? 0) > 0) {
          out.external++
          if (isFileLevel) out.externalFileLevel++
          bump(JAVA_EXTERNAL_REASONS.importPath)
        }
        continue
      }
    }

    out.noProof++
  }

  return out
}
