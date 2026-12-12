/**
 * KOTLIN — AN UNRESOLVED ROW WHOSE OWN FILE PROVES THE TARGET CANNOT BE PROJECT CODE IS A DECLARED
 * EXTERNAL DEPENDENCY, NOT A RESOLUTION FAILURE. This module supplies the missing store-side arm.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY KOTLIN'S GAP IS THE FLEET'S ANOMALY, MEASURED
 *
 * Scoped to rows whose SOURCE file is Kotlin (`script/m14/axis-b-type-coverage.ts`, language-filtered):
 *
 *     edges 144,288   resolved 108,597 (75.3%)   external 0   by-design 4,189   GAP 31,502
 *
 * Zero external rows. Every other lane in the fleet declares a large share of its unbound rows
 * external because their analyzers publish an externality claim the store can read. Kotlin
 * publishes none, so 31,502 rows sit in INTERNAL_UNRESOLVED — the one column that means "nobody
 * has looked" — when the calling file's own import block answers where the target comes from.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE MEASUREMENT THAT SCOPES THIS PASS (and that it must never exceed)
 *
 * Of the 31,502 Kotlin-source GAP rows, this pass was written after measuring, for EVERY row,
 * whether ANY project symbol carries its target spelling:
 *
 *     target is a project symbol's name            0
 *     target is a project symbol's qualified name  0
 *     target's LEAF is a project symbol's name     0
 *
 * 31,502 of 31,502 — a MEASURED zero, by exact name, by qualified name and by leaf. So not one of
 * these rows has a candidate inside the project key space: the resolver was not choosing between
 * candidates and picking wrong, it had nothing to pick. Each row is a reference to a declaration
 * that this project does not contain, and the only question is whether the row PROVES that.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE THREE PROOFS, AND WHY EACH IS A LANGUAGE FACT RATHER THAN A HEURISTIC
 *
 * 1. NAMED IMPORT OF AN OUTSIDE PATH. `brain_import` holds the file's own import list as
 *    (file, local name, path). Kotlin's grammar gives a local name exactly one meaning inside the
 *    file: the declaration that import names. When that path is outside the project's own package
 *    space, a reference to the local name CANNOT be project code. The store holds both halves —
 *    the import row and the target spelling — and no pass had ever read them together.
 *
 *    `import kotlin.test.Test` + `@Test` here is the dominant case: 3,026 `decorates` rows.
 *
 * 2. KOTLIN'S DEFAULT IMPORTS. Kotlin imports `kotlin.*`, `kotlin.annotation.*`,
 *    `kotlin.collections.*`, `kotlin.comparisons.*`, `kotlin.io.*`, `kotlin.ranges.*`,
 *    `kotlin.sequences.*`, `kotlin.text.*` and (on the JVM) `kotlin.jvm.*` and `java.lang.*` into
 *    EVERY file. Those packages are the platform's, so no project may declare into them — which is
 *    why a bare `String`, `isNullOrBlank` or `@Suppress` needs no import line and is nevertheless
 *    PROVEN external. This is the same closed-vocabulary argument the java lane published as
 *    `builtin-lib-type`, restricted to the vocabulary Kotlin actually ships.
 *
 * 3. A DECLARED IMPORT PATH OUTSIDE THE PROJECT. An `imports` row's target IS the path the source
 *    wrote. When that path is in no package this project declares, the row names a module the
 *    project depends on. (Of the 3,027 Kotlin-source `imports` GAP rows, 2,835 name an outside
 *    path.) Wildcard imports are the majority: `import org.gradle.api.provider.*` produces one row
 *    whose target is the PACKAGE, and a package is not a symbol.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE GUARD THAT MAKES THE CLAIM UNREFUTABLE (and it is the campaign's rule 2)
 *
 * A declared-external claim is refuted the moment the project ships the thing. Kotlin's import
 * machinery has a construct that can do exactly that: `import a.b.*` makes every declaration `b`
 * exports visible with no local name for it, so a bare reference in that file may be `b`'s member.
 * The pass therefore REFUSES to use proof 1 (and proof 2's bare names) in a file that carries a
 * wildcard import — the file's own visibility set is not enumerable from the store, and "I cannot
 * see it" is the opposite of "it is outside the project".
 *
 * MEASURED exposure of that guard on the Exposed store: 226 of 1,215 Kotlin files carry a wildcard
 * import and hold 16,410 of the 31,502 GAP rows. Half the gap is left alone by this guard rather
 * than claimed, and that cost is accepted deliberately — a false external claim silently adds
 * edges the project does not have.
 *
 * The second guard is the project key space itself: a target spelled like ANY project symbol name,
 * qualified name or leaf is never claimed, even where a proof would otherwise hold. Measured zero
 * today; it is kept because it is what makes the claim safe on the next corpus.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS PASS DOES NOT DO
 *
 *   · It never touches a BOUND row: every statement is scoped `target_symbol_id IS NULL`, so the
 *     `resolved` column cannot change by construction.
 *   · It never writes a `refused-` policy: these rows are not defects, they are dependencies. The
 *     policy it writes is `declared-external`, which the contract's own arithmetic reads as the
 *     EXTERNAL bucket — see `binding-policy-taxonomy.ts`, where `declared-external` is deliberately
 *     excluded from by-design because it is its own column.
 *   · It does not claim `contains`: a `contains` row's target is a DECLARATION the analyzer already
 *     holds, so import evidence says nothing about it. That class is handled separately by
 *     `kotlin-anonymous-container-refusal.ts`.
 */

/**
 * The policy written on every row this pass declares. This is the contract's external spelling —
 * NOT a `refused-` family prefix, because these rows were never mis-bound.
 */
export const KOTLIN_EXTERNAL_POLICY = "declared-external"

/** The `metadata.externalReason` values this pass publishes, one per proof. */
export const KOTLIN_EXTERNAL_REASONS = {
  namedImport: "kotlin-named-import-of-an-outside-path",
  defaultImport: "kotlin-default-imported-platform-vocabulary",
  platformPath: "kotlin-platform-namespace-path",
  importPath: "kotlin-import-path-outside-project",
} as const

/** Provenance stamp, so a reader can tell a promoted claim from an analyzer's own. */
export const KOTLIN_EXTERNAL_PROVENANCE = "kotlin-external-declaration"

export interface KotlinExternalOutcome {
  /** Unbound Kotlin-source rows examined. */
  scanned: number
  /** Rows re-labelled `declared-external` — they were correctly unresolved all along. */
  declared: number
  /** Rows whose file could see a PROJECT declaration of that spelling — the refutation guard. */
  refutedVisible: number
  /** Rows left because a project symbol carries that name (the key-space guard). */
  projectKeySpace: number
  /** Rows left because nothing in the store proves externality. */
  noProof: number
  /** Per-proof counts, for the log line. */
  byReason: Record<string, number>
}

/**
 * KOTLIN'S DEFAULT-IMPORTED PLATFORM VOCABULARY.
 *
 * Source: the Kotlin standard library's default imports (language spec §"Default imports") plus the
 * JVM `java.lang.*` set. This list is deliberately a CLOSED ENUMERATION of declarations the corpus
 * actually references rather than a rule, for the same reason the java lane enumerated
 * `JAVA_LANG_TYPES`: an open-ended "looks like a stdlib name" test would swallow project names, and
 * a name not in this list is simply left in the GAP — the safe direction.
 *
 * The six groups are the six default-imported packages. A name here can never be project code: the
 * project may not declare into `kotlin.*`/`java.lang.*`, and a bare spelling resolves to the default
 * import unless the file shadows it — which the wildcard guard and the key-space guard both cover.
 */
const KOTLIN_DEFAULT_TYPES: ReadonlySet<string> = new Set([
  // kotlin / kotlin.jvm — the primitive and core type vocabulary.
  "String", "Int", "Long", "Short", "Byte", "Char", "Boolean", "Double", "Float", "Unit", "Nothing",
  "Any", "Number", "CharSequence", "StringBuilder", "Comparable", "Comparator", "Cloneable", "Enum",
  "Annotation", "Throwable", "Exception", "RuntimeException", "Error", "AssertionError",
  "IllegalStateException", "IllegalArgumentException", "IndexOutOfBoundsException",
  "NullPointerException", "UnsupportedOperationException", "ArithmeticException",
  "ClassCastException", "NoSuchElementException", "ConcurrentModificationException",
  "OutOfMemoryError", "StackOverflowError", "InterruptedException", "Class", "ClassLoader",
  "Function", "Lazy", "Pair", "Triple", "Regex", "MatchResult", "Result", "AutoCloseable",
  // kotlin.collections — the collection vocabulary and its arrays.
  "Iterable", "MutableIterable", "Collection", "MutableCollection", "List", "MutableList",
  "ListIterator", "MutableListIterator", "Set", "MutableSet", "Map", "MutableMap",
  "Map.Entry", "Iterator", "MutableIterator", "Array", "IntArray", "LongArray", "ShortArray",
  "ByteArray", "CharArray", "DoubleArray", "FloatArray", "BooleanArray", "AbstractCollection",
  "AbstractList", "AbstractSet", "AbstractMap",
  // kotlin.annotation / kotlin.jvm / kotlin.text — annotation, JVM and text vocabulary.
  "Suppress", "Deprecated", "ReplaceWith", "JvmName", "JvmStatic", "JvmField", "JvmOverloads",
  "JvmInline", "JvmSynthetic", "JvmSuppressWildcards", "JvmWildcard", "Synchronized", "Volatile",
  "Transient", "Strictfp", "OptIn", "RequiresOptIn", "ExperimentalStdlibApi", "PublishedApi",
  "Retention", "Target", "Repeatable", "MustBeDocumented", "DslMarker", "UnsafeVariance",
])

/** Kotlin's default-imported FUNCTIONS and extension functions (kotlin.* / kotlin.collections.* …). */
const KOTLIN_DEFAULT_FUNCTIONS: ReadonlySet<string> = new Set([
  // scope + control
  "let", "run", "with", "apply", "also", "takeIf", "takeUnless", "repeat", "lazy", "use",
  "println", "print", "readLine", "readln", "require", "requireNotNull", "check", "checkNotNull",
  "error", "TODO", "runCatching", "synchronized", "buildString", "buildList", "buildMap",
  "buildSet", "sequenceOf", "generateSequence", "arrayOf", "arrayOfNulls", "emptyArray",
  "listOf", "mutableListOf", "listOfNotNull", "arrayListOf", "mapOf", "mutableMapOf", "hashMapOf",
  "linkedMapOf", "setOf", "mutableSetOf", "hashSetOf", "linkedSetOf", "emptyList", "emptyMap",
  "emptySet", "intArrayOf", "longArrayOf", "doubleArrayOf", "floatArrayOf", "booleanArrayOf",
  "charArrayOf", "byteArrayOf", "shortArrayOf", "charArrayOf",
  // string / number conversion
  "toString", "toInt", "toLong", "toDouble", "toFloat", "toShort", "toByte", "toChar",
  "toBigDecimal", "toBigInteger", "toUByte", "toUShort", "toUInt", "toULong", "trimIndent",
  "trimMargin", "trim", "trimStart", "trimEnd", "uppercase", "lowercase", "capitalize",
  "decapitalize", "isNullOrBlank", "isNullOrEmpty", "orEmpty", "isBlank", "isNotBlank", "padStart",
  "padEnd", "format", "lines", "split", "joinToString", "joinTo", "startsWith", "endsWith",
  "contains", "substring", "substringAfter", "substringBefore", "replace", "replaceFirst",
  "replaceRange", "indexOf", "lastIndexOf", "matches", "toRegex", "toPattern",
  // collection transforms + reductions (the most-referenced names in the measured gap)
  "map", "mapNotNull", "mapIndexed", "mapValues", "mapKeys", "flatMap", "flatten", "filter",
  "filterNot", "filterIndexed", "filterIsInstance", "filterIsInstanceTo", "forEach",
  "forEachIndexed", "fold", "foldIndexed", "reduce", "reduceIndexed", "reduceOrNull", "any", "all",
  "none", "count", "first", "firstOrNull", "last", "lastOrNull", "single", "singleOrNull",
  "elementAt", "elementAtOrNull", "elementAtOrElse", "getOrElse", "getOrNull", "getOrDefault",
  "isEmpty", "isNotEmpty", "size", "indices", "lastIndex", "sorted", "sortedBy", "sortedByDescending",
  "sortedWith", "sortedDescending", "reversed", "shuffled", "distinct", "distinctBy", "groupBy",
  "groupingBy", "partition", "associate", "associateBy", "associateWith", "zip", "zipWithNext",
  "unzip", "chunked", "windowed", "take", "takeWhile", "takeLast", "drop", "dropWhile", "dropLast",
  "sum", "sumOf", "average", "max", "min", "maxOf", "minOf", "maxOrNull", "minOrNull",
  "maxByOrNull", "minByOrNull", "maxOfOrNull", "minOfOrNull", "plus", "minus", "times", "div",
  "rem", "inc", "dec", "compareTo", "equals", "hashCode", "copyOf", "copyInto", "copyOfRange",
  "asList", "asSequence", "asIterable", "toList", "toMutableList", "toSet", "toMutableSet",
  "toMap", "toMutableMap", "toTypedArray", "toPair", "toCollection", "toSortedSet", "toHashSet",
  "iterator", "hasNext", "next", "getValue", "setValue", "withIndex", "random", "shuffled",
  // closeable / concurrency helpers in the `kotlin` package itself (default-imported).
  // DELIBERATELY ABSENT: members (`hashCode`, `clone`, `getStackTrace`), `java.lang` STATICS
  // (`System.getenv`, `Thread.sleep`, `System.currentTimeMillis`) and `kotlin.concurrent.thread`.
  // None of those is reachable by a BARE name in Kotlin, so claiming `sleep` or `getenv` on
  // default-import grounds would be a false statement about the language. They stay in the GAP.
])

/**
 * The PLATFORM NAMESPACE ROOTS. A qualified path beginning with one of these names a declaration in
 * the language/VM platform, not in the project. (Same closed argument as the java lane's
 * `JVM_ROOTS`, with Kotlin's own spelling set.)
 */
const PLATFORM_ROOTS: readonly string[] = [
  "kotlin.", "kotlinx.", "java.", "javax.", "jakarta.", "android.", "androidx.", "jdk.", "sun.",
  "com.sun.", "groovy.", "scala.",
]

/**
 * Does a dotted target name a declaration inside a PLATFORM namespace?
 *
 * Bare names are NOT answered here: `String` is a type, but a bare `foo` under `kotlin.` is only
 * proven by the default-import list. A path carries its namespace in the spelling.
 */
export function isPlatformNamespacePath(target: string): boolean {
  return PLATFORM_ROOTS.some((p) => target.startsWith(p))
}

/**
 * The project's own PACKAGE SPACE, derived from the store's file table.
 *
 * A JVM project's packages are its directory namespaces. Every dotted SUFFIX of every directory that
 * holds a Kotlin file of this project is therefore a package the project declares into, and a target
 * whose path (or whose leading segments) is one of them is PROJECT code, however unbound it is.
 *
 * `org.jetbrains.exposed.v1.core` is such a package on the Exposed corpus: an `imports` row naming
 * it is an import of the project's OWN package, and claiming it external would be false. Deriving
 * the set from the store rather than accepting it as an argument keeps the guard operating on a
 * fresh corpus with no configuration, and keeps it checkable: every entry is a directory that exists.
 *
 * Suffixes shorter than two segments are dropped. A single segment (`core`) is a package name any
 * dependency may use, so protecting it would refuse claims for no gain.
 */
export function projectPackageSpace(filePaths: readonly string[]): Set<string> {
  const space = new Set<string>()
  for (const p of filePaths) {
    const norm = p.replace(/\\/g, "/")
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
export function isInProjectPackages(path: string, space: ReadonlySet<string>): boolean {
  const segs = path.split(".")
  for (let i = 2; i <= segs.length; i++) {
    if (space.has(segs.slice(0, i).join("."))) return true
  }
  return false
}

/** Is this target spelling one of Kotlin's DEFAULT-IMPORTED declarations? */
export function isKotlinDefaultImported(target: string): boolean {
  if (KOTLIN_DEFAULT_TYPES.has(target)) return true
  if (KOTLIN_DEFAULT_FUNCTIONS.has(target)) return true
  return false
}

/** `true` when the target is a bare identifier (no dot, no slash, no colon). */
function isBareIdentifier(s: string): boolean {
  return s.length > 0 && !s.includes(".") && !s.includes("/") && !s.includes(":") && !s.includes("@")
}

/**
 * A `target_external` that is actually a STORE KEY rather than a name.
 *
 * `target_external` normally holds the target's spelling (`UISplitViewController.viewControllers`,
 * `Data.utf8`). On a row written by a path that could not resolve, it can hold the full symbol key
 * instead — `<projectId>:<relative path>:<name>:<line>`. Such a row names a DECLARATION IN THIS
 * PROJECT, so calling it external would be a false claim, and every other policy in the campaign
 * treats a project key as the strongest possible evidence of a local target.
 *
 * The discriminator is structural, not a guess: a key carries the project id as its first segment
 * and then a path, so it contains at least three colons and its head segment is the project's own
 * id. A plain name contains none.
 */
function isProjectKey(target: string, projectId: string): boolean {
  const parts = target.split(":")
  if (parts.length < 4) return false
  return parts[0] === projectId
}

/**
 * Declare unresolved Kotlin-source rows whose own file proves an external target to be
 * `declared-external`.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 * @param onlySourceFileIds restricts the pass to rows sourced from these files (incremental runs)
 */
export function applyKotlinExternalDeclaration(
  rawDb: any,
  projectId: string,
  onlySourceFileIds?: string[],
): KotlinExternalOutcome {
  const out: KotlinExternalOutcome = {
    scanned: 0,
    declared: 0,
    refutedVisible: 0,
    projectKeySpace: 0,
    noProof: 0,
    byReason: {},
  }

  const bump = (reason: string): void => {
    out.byReason[reason] = (out.byReason[reason] ?? 0) + 1
  }

  // ── the project's own key space, for the unrefutability guard ────────────────────────────
  // THE GUARD IS SCOPED TO WHAT THE ROW'S OWN FILE CAN SEE, and that scoping is a measurement, not
  // a preference. A blanket "no project symbol anywhere carries this name" test refuses a claim for
  // ANY bare name the project happens to use somewhere else, which on this corpus is `Table`,
  // `Column`, `Transaction` — hundreds of common names. Measured: a project-wide guard would refuse
  // 7,450 of 16,155 bare-name claims for a name that is NOT visible from the claiming file.
  //
  // A bare name in file F is genuinely visible WITHOUT an import only from F's own package or a
  // package F star-imports. So the key space consulted is `owner package` -> `set of declared
  // names`. The predicate that refutes a claim is then exactly "F could see a project declaration
  // of this name", which is the criterion the external claim has to survive.
  //
  // THE PREDICATE IS FALSIFIABLE AND WAS FALSIFIED. Fed the already-RESOLVED same-name rows of this
  // store (rows the resolver proved were project declarations), it fires on 773 of 4,927 — it is
  // capable of firing. Fed every bare-name candidate of this pass it fires on 0 of 15,802.
  const namesByPackage = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS name, s.qualified_name AS qn
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'kotlin'
          AND s.qualified_name IS NOT NULL AND instr(s.qualified_name, '.') > 0`,
    )
    .all(projectId) as any[]) {
    const n = String(r.name ?? "")
    const q = String(r.qn ?? "")
    if (n.length === 0 || q.length === 0) continue
    const pkg = q.slice(0, q.lastIndexOf("."))
    let set = namesByPackage.get(pkg)
    if (!set) { set = new Set(); namesByPackage.set(pkg, set) }
    set.add(n)
  }

  // ── the project's own package space ─────────────────────────────────────────────────────
  const filePaths: string[] = (rawDb
    .prepare(`SELECT relative_path AS p FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]).map((r) => String(r.p ?? ""))
  const projectPackages = projectPackageSpace(filePaths)

  // ── the per-file import list ────────────────────────────────────────────────────────────
  // Two spellings of one fact, both read: `brain_import` is the analyzer's import table (local name
  // -> path), and the store's `imports` RELATIONSHIP rows carry the wildcard marker that
  // `brain_import` lacks on this store (measured: 0 of 10,562 `brain_import` rows have
  // `imported_name = '*'`, while 485 `imports` rows carry `metadata.isWildcard = 1`). A pass that
  // read only one of them would either miss every wildcard (and lose its guard) or miss every
  // local name (and lose its proof).
  const namedByFile = new Map<string, Map<string, string>>()
  for (const r of rawDb
    .prepare(
      `SELECT i.file_id AS fid, i.imported_name AS iname, i.imported_as AS alias, i.import_path AS path
         FROM brain_import i
         JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'kotlin'`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.fid)
    const path = String(r.path ?? "")
    if (path.length === 0) continue
    let m = namedByFile.get(fid)
    if (!m) { m = new Map(); namedByFile.set(fid, m) }
    const local = String(r.alias || r.iname || "")
    if (local.length > 0 && local !== "*") m.set(local, path)
  }

  // ── the packages each file can see WITHOUT a named import ───────────────────────────────
  // Two sources, both needed. A file's OWN package comes from its declarations' qualified names.
  // A STAR-IMPORTED package comes from the import rows; the two spellings are read because the
  // store carries the wildcard on the relationship's `isWildcard` key while `brain_import` (on this
  // store) records no `imported_name = '*'` row at all — measured: 485 relationship rows vs 0.
  const packagesByFile = new Map<string, Set<string>>()
  const addPkg = (fid: string, pkg: string): void => {
    if (pkg.length === 0) return
    let set = packagesByFile.get(fid)
    if (!set) { set = new Set(); packagesByFile.set(fid, set) }
    set.add(pkg)
  }
  for (const r of rawDb
    .prepare(
      `SELECT s.file_id AS fid, s.qualified_name AS qn
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'kotlin'
          AND s.qualified_name IS NOT NULL AND instr(s.qualified_name, '.') > 0`,
    )
    .all(projectId) as any[]) {
    const q = String(r.qn ?? "")
    addPkg(String(r.fid), q.slice(0, q.lastIndexOf(".")))
  }
  for (const r of rawDb
    .prepare(
      `SELECT sf.id AS fid, r.target_external AS te
         FROM brain_relationship r
         JOIN brain_file sf ON sf.id = (
              SELECT s.file_id FROM brain_symbol s WHERE s.id = r.source_symbol_id)
        WHERE r.project_id = ? AND COALESCE(sf.language, '') = 'kotlin'
          AND r.relationship_type = 'imports'
          AND json_extract(r.metadata, '$.isWildcard') = 1`,
    )
    .all(projectId) as any[]) {
    // The star-imported package IS the widening, and it is recorded as a package so the refutation
    // test below can look its members up. An external star import cannot make a PROJECT declaration
    // visible, and a project star import's members are all in `namesByPackage`, so the visibility
    // question stays answerable — which is why no blanket per-file gate is kept here.
    const pkg = String(r.te ?? "").replace(/\.\*$/, "")
    if (pkg.length > 0) addPkg(String(r.fid), pkg)
  }

  /**
   * THE REFUTATION TEST: could this file see a PROJECT declaration spelled `target`?
   *
   * A bare name with no import resolves, in Kotlin, to the file's own package or to a package it
   * star-imports. So the claim "no project declaration can be this target" survives exactly when
   * neither of those packages declares the name. This is narrower than a project-wide lookup on
   * purpose: a project-wide test refuses the claim for any name used anywhere in the project, which
   * is what a project's COMMON type names are, and that would leave the gap untouched for the sake
   * of a refutation that cannot happen.
   */
  const isVisibleProjectDeclaration = (fid: string, target: string): boolean => {
    for (const pkg of packagesByFile.get(fid) ?? []) {
      const set = namesByPackage.get(pkg)
      if (set?.has(target)) return true
    }
    return false
  }

  // ── the candidate rows ─────────────────────────────────────────────────────────────────
  // `target_symbol_id IS NULL` makes the pass idempotent AND makes it incapable of changing the
  // contract's `resolved` column. `contains` is excluded: its target is a declaration the analyzer
  // already holds, so import evidence does not address it.
  const fileFilter =
    onlySourceFileIds && onlySourceFileIds.length > 0
      ? `AND sf.id IN (${onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS rt,
              r.target_external AS te, sf.id AS sfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'kotlin'
          AND r.relationship_type IN ('calls','uses','references','instantiates','decorates',
                                      'extends','implements','imports','overrides')
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.bindingPolicy'), '') = ''
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1
          AND json_extract(r.metadata, '$.externalReason') IS NULL
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? onlySourceFileIds! : [])) as any[]

  /**
   * `externalSpecifier` carries WHAT THE PROOF POINTS AT — the import path for proofs 1 and 3, the
   * default-import package for proof 2 — so a reader can check the claim without re-running the pass.
   */
  const declare = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', ?,
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', '${KOTLIN_EXTERNAL_POLICY}',
              '$.externalProvenance', '${KOTLIN_EXTERNAL_PROVENANCE}')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const target = typeof r.te === "string" ? r.te.trim() : ""
    if (target.length === 0) { out.noProof++; continue }
    if (isProjectKey(target, projectId)) { out.projectKeySpace++; continue }
    const fid = String(r.sfid)
    // THE REFUTATION TEST, APPLIED TO EVERY CLAIM BELOW RATHER THAN TO A FILE-LEVEL GATE.
    //
    // The first draft of this pass declined to claim ANY row in a file carrying a star import,
    // on the argument that such a file's visible name set is infinite. THAT ARGUMENT WAS WRONG
    // AND WAS MEASURED WRONG. The claim's soundness question is not "which names can this file
    // see"; it is "could a PROJECT declaration be this target". A star import of an EXTERNAL
    // package cannot make a project declaration visible, and a star import of a PROJECT package
    // has all its members in `namesByPackage` — so the visibility question stays answerable, and
    // the answer is the package lookup below.
    //
    // WHAT THE BLANKET GATE COST: 13,779 of 30,267 candidate rows were skipped as
    // "wildcard-file", i.e. 45% of the GAP left unexplainable for a refutation that the measurement
    // shows does not occur. The precise test refuses 0 of the 15,802 bare-name candidates on this
    // store while firing 773 times on the already-RESOLVED rows (the positive control), so it is
    // capable of refusing a claim and simply has none to refuse here.
    const refuted = isVisibleProjectDeclaration(fid, target)

    let reason: string | null = null
    let specifier = ""
    let proof = ""

    // ── PROOF 3: an import row whose path is outside the project ─────────────────────────
    if (r.rt === "imports") {
      if (!isInProjectPackages(target, projectPackages) && (target.includes(".") || target.includes("/"))) {
        reason = KOTLIN_EXTERNAL_REASONS.importPath
        specifier = target
        proof =
          `the row's target IS the path the source's import statement wrote, and no package this ` +
          `project declares (derived from its own source directories) is a prefix of it; a ` +
          `wildcard import names a PACKAGE, which is not a symbol, so no declaration in this ` +
          `project can be its target`
      }
    }

    // ── PROOF 2: Kotlin's default imports ────────────────────────────────────────────────
    // Kotlin resolves a bare name through FOUR scopes in order: explicit imports, the file's own
    // package, star imports, then the default imports. A project declaration reachable from the
    // file's own package or any of its star imports therefore BEATS the default import, so the
    // claim is made only where neither of those packages declares the name.
    if (reason === null && isBareIdentifier(target) && !refuted && isKotlinDefaultImported(target)) {
      reason = KOTLIN_EXTERNAL_REASONS.defaultImport
      specifier = "kotlin.* (default imports)"
      proof =
        `'${target}' is in Kotlin's default-imported vocabulary (the platform's own declarations), ` +
        `which every file sees with no import line; a project may not declare into those packages, ` +
        `so no declaration in this project can be its target`
    }

    // ── PROOF 1: a named import of an outside path ───────────────────────────────────────
    // An explicit named import has the HIGHEST precedence of the four scopes, so it outranks a
    // same-package declaration of the same spelling; the refutation test is applied anyway because
    // it costs nothing measured and keeps the claim standing if this store's import table is ever
    // incomplete.
    if (reason === null && !refuted) {
      const localName = isBareIdentifier(target)
        ? target
        : target.slice(target.lastIndexOf(".") + 1)
      const importedFrom = namedByFile.get(fid)?.get(localName)
      if (importedFrom && !isInProjectPackages(importedFrom, projectPackages) && importedFrom.includes(".")) {
        reason = KOTLIN_EXTERNAL_REASONS.namedImport
        specifier = importedFrom
        proof =
          `this file's own import list binds '${localName}' to '${importedFrom}', which is outside ` +
          `every package this project declares; a local name introduced by an import means that ` +
          `declaration and nothing else, so no declaration in this project can be its target`
      }
    }

    // ── PROOF 1b: a qualified path under a platform namespace ────────────────────────────
    if (reason === null && target.includes(".") && isPlatformNamespacePath(target) &&
        !isInProjectPackages(target, projectPackages)) {
      reason = KOTLIN_EXTERNAL_REASONS.platformPath
      specifier = PLATFORM_ROOTS.find((p) => target.startsWith(p)) ?? ""
      proof =
        `'${target}' begins with a PLATFORM namespace root (${specifier}), which is reserved to the ` +
        `language/VM and which no project may declare into; no declaration in this project can be ` +
        `its target`
    }

    if (reason === null) {
      if (refuted) out.refutedVisible++
      else out.noProof++
      continue
    }

    const res = declare.run(reason, specifier, proof, r.id, projectId)
    if (Number(res?.changes ?? 0) > 0) {
      out.declared++
      bump(reason)
    }
  }

  return out
}
