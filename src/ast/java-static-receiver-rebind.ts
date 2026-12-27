/**
 * JAVA: `Foo.bar(...)` names a member of `Foo`. If `Foo` is a type the project declares, and that
 * type declares `bar`, the row cannot belong to some other class's `bar`.
 *
 * THE LANGUAGE FACT (JLS 6.5.5 / 15.12.1). A qualified method invocation `TypeName.identifier(args)`
 * with a TYPE-NAME qualifier resolves against that type. The name is written in the source, so this is
 * not inference — it is the resolver refusing to use a fact the analyzer already recorded. The
 * analyzer stores the callee path in `metadata.javaCallExpression` (`"Strings.lenientFormat"`); the
 * resolver then binds by bare name with a same-file preference (`r2-bare-name-same-file`) or a global
 * rank (`i13-ranked`), and the nearest same-named declaration wins regardless of what the receiver
 * said.
 *
 * THE THREE CONDITIONS, and the second one is the whole difficulty:
 *
 *   P1 the callee path's receiver is a BARE CAPITALISED NAME (`Foo.bar`, not `a.b.c` and not `foo.bar`)
 *   P2 that name resolves to exactly ONE type declaration **within the source's own build reactor**.
 *      Guava declares `com.google.common.collect.RegularImmutableMap` TWICE (guava/src and
 *      android/guava/src), so a project-wide name lookup sees two candidates and refuses — but the
 *      source compiled against ONE reactor. This is the same build fact guard 3 establishes, and
 *      without it the population collapses from 3,975 to 20. Measured.
 *   P3 that type declares the member. When it declares exactly one, the target is unambiguous and the
 *      row is REBOUND. When it declares several overloads, a class name does not pick an overload —
 *      the same `Maps.toMap` reasoning that governs the override rebind — so the row is REFUSED, not
 *      guessed, and counted as provably mis-owned.
 *
 * MEASURED on guava at commit 640c4d273 (289,019 resolved java rows, 32,489 with a dotted callee):
 *
 *     receiver is a bare type name                  16,543
 *       ... not a type the source reactor declares     468   -> untouched
 *       ... name ambiguous even in one reactor         479   -> untouched
 *       ... bound to a member of THAT type already            -> untouched (correct)
 *       REBINDABLE (exactly one member)              3,975   -> BOUND
 *       PROVABLY MIS-OWNED (N overloads)             5,845   -> REFUSED, not guessed
 *
 * WHAT IS DELIBERATELY OUT OF SCOPE — the declared limit, stated here so the next reader finds it as
 * a ruling rather than a hole:
 *
 *   * `a.b().c()` — a receiver whose type is the RETURN TYPE of another call needs type inference.
 *     MEASURED: 1,148 of the 4,460 oracle-wrong rows are method-call chains and 603 more are fluent
 *     continuations on an earlier line. This campaign has no type checker; those stay unresolved.
 *   * `a.b` — a dotted CHAIN receiver (155 rows) names a field or nested type, not a type name.
 *   * lowercase receivers (`foo.bar`) are values, not types. 15,946 rows.
 *   * JDK receivers (`System.out`) name no project type; they are already external.
 */

/** Which build reactor a path belongs to.
 *  JAVA-R-B-012 (review 2026-12-26): the old rule was the literal `android/` prefix — a Guava-only
 *  assumption that mis-scoped every other multi-module build. The reactors are now read from the
 *  project's own build files through the import guard's `javaReactorRoots` (the same structural
 *  rule guard 3 uses). With fewer than two roots every path is in the single reactor (""). */


import { javaReactorRoots, javaReactorOf } from "./java-import-guard"

/** Package of a java file from the path TAIL, because `guava-gwt/src-super/.../base/super/...`
 *  repeats the package around `super/`.
 *
 *  JAVA-R-B-001 (review 2026-12-26): a path with no `com` segment used to return null, so every
 *  `org.`/`io.`/`net.` project resolved nothing. The fallback reads the standard source-root
 *  marker (`.../src/main/java/org/example/Foo.java` → `org.example`). */
const SOURCE_ROOTS: readonly (readonly string[])[] = [
  ["src", "main", "java"],
  ["src", "test", "java"],
  ["src", "it", "java"],
  ["src", "java"],
]
function packageOf(relativePath: string): string | null {
  const stem = relativePath.endsWith(".java") ? relativePath.slice(0, -5) : relativePath
  const parts = stem.split("/")
  let i = -1
  for (let k = parts.length - 1; k >= 0; k--) if (parts[k] === "com") { i = k; break }
  if (i >= 0 && i < parts.length - 1) return parts.slice(i, parts.length - 1).join(".")
  for (const seq of SOURCE_ROOTS) {
    for (let s = parts.length - seq.length - 1; s >= 0; s--) {
      let hit = true
      for (let j = 0; j < seq.length; j++) if (parts[s + j] !== seq[j]) { hit = false; break }
      if (hit && s + seq.length < parts.length - 1) return parts.slice(s + seq.length, parts.length - 1).join(".")
    }
  }
  return null
}

const TYPE_KINDS = new Set(["class", "interface", "enum", "record", "annotation"])

export interface JavaStaticReceiverResult {
  /** Rows rebound to the receiver type's own member. */
  bound: number
  /** Rows refused because the receiver type declares several overloads and a class name picks none. */
  refusedOverloads: number
  /** Dotted-callee call rows examined. */
  scanned: number
  /** Receiver was a bare type name but named no type the source reactor declares. */
  receiverNotAType: number
  /** Receiver name is declared more than once even inside one reactor. */
  receiverAmbiguous: number
  /** Already bound to a member owned by that very type — nothing to do. */
  alreadyCorrect: number
  /** Overload set narrowed to one candidate by the call's ARGUMENT COUNT (added round 2). */
  boundByArity: number
}

/**
 * Rebind and refuse `Foo.bar(...)` rows using the receiver type the source wrote.
 * Idempotent: rebound rows no longer match the WHERE clause.
 */
export function applyJavaStaticReceiverRebind(rawDb: any, projectId: string): JavaStaticReceiverResult {
  const out: JavaStaticReceiverResult = {
    bound: 0, refusedOverloads: 0, scanned: 0, receiverNotAType: 0, receiverAmbiguous: 0, alreadyCorrect: 0,
    boundByArity: 0,
  }

  // Build-file-derived reactors (JAVA-R-B-012). Fewer than two roots means one reactor, and
  // every path maps to the same key — the guard is then inert across modules as it always was.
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
  // Structural reactors when the project has two or more; the legacy `android/` split otherwise
  // (a store without build-file rows keeps the measured behaviour the gate and evidence recorded).
  const reactorOf = (p: string): string => {
    if (reactorRoots.length >= 2) return javaReactorOf(p, reactorRoots) ?? ""
    return p.startsWith("android/") ? "android" : "root"
  }

  // (reactor, package, simple name) -> type symbol ids
  const typeByKey = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS n, s.symbol_type AS k, f.relative_path AS p
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND f.language = 'java'`,
    )
    .all(projectId) as { id: string; n: string; k: string; p: string }[]) {
    if (!TYPE_KINDS.has(String(r.k))) continue
    const pkg = packageOf(String(r.p ?? ""))
    if (pkg === null) continue
    const key = `${reactorOf(String(r.p ?? ""))}\u0000${pkg}\u0000${String(r.n ?? "")}`
    let set = typeByKey.get(key)
    if (!set) { set = new Set(); typeByKey.set(key, set) }
    set.add(String(r.id))
  }

  // (owner type id, member name) -> member symbol ids, with the ARITY each declaration takes.
  // ROUND-2 REVIEW: the analyzer already records `metadata.argumentCount` on every call and the
  // declaration's `parameters` JSON on every method; an overload set with DIFFERENT arities is
  // therefore decidable, and refusing it lost real bindings (measured: `Util.ret1(Object,Object)`
  // / `Util.ret1(ISeq,Object)` — 4,008 ambiguous rows — and `Multi.overloads(int)` vs
  // `overloads(int,int)`). Exactly one arity-matching candidate now binds; an arity that matches
  // none or several still refuses.
  const membersByOwner = new Map<string, string[]>()
  const arityById = new Map<string, { arity: number; variadic: boolean }>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS nm, o.id AS oid, s.parameters AS params
         FROM brain_symbol s
         JOIN brain_symbol o ON o.id = s.owner_symbol_id
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND f.language = 'java'`,
    )
    .all(projectId) as { id: string; nm: string; oid: string; params: string | null }[]) {
    const key = `${String(r.oid)}\u0000${String(r.nm)}`
    let arr = membersByOwner.get(key)
    if (!arr) { arr = []; membersByOwner.set(key, arr) }
    arr.push(String(r.id))
    if (typeof r.params === "string" && r.params.length > 0) {
      try {
        const ps = JSON.parse(r.params)
        if (Array.isArray(ps)) {
          const variadic = ps.some((p: any) => p && (p.variadic === true || (typeof p.type === "string" && p.type.endsWith("..."))))
          arityById.set(String(r.id), { arity: ps.length, variadic })
        }
      } catch { /* a malformed parameter payload is not an arity claim */ }
    }
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.line_number AS ln, r.target_symbol_id AS tid,
              f.relative_path AS srcPath,
              json_extract(r.metadata, '$.javaCallExpression') AS callee,
              json_extract(r.metadata, '$.argumentCount') AS argCount,
              o.id AS tgtOwnerId,
              json_extract(r.metadata, '$.bindingBasis') AS basis
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_file f ON f.id = s.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         LEFT JOIN brain_symbol o ON o.id = ts.owner_symbol_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND r.relationship_type = 'calls'
          AND f.language = 'java'
          AND json_extract(r.metadata, '$.javaCallExpression') LIKE '%.%'
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL`,
    )
    .all(projectId) as {
    id: string; ln: number; tid: string; srcPath: string; callee: string | null
    argCount: number | null; tgtOwnerId: string | null; basis: string | null
  }[]

  const bind = rawDb.prepare(
    // JAVA-R-B-013 (review 2026-12-26): the rebind used to leave `is_cross_file` stale, so a row
    // that just became cross-file still read 0. It is now derived from the two symbol files.
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN (SELECT ts.file_id FROM brain_symbol ts WHERE ts.id = ?)
                                 = (SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = (SELECT r2.source_symbol_id FROM brain_relationship r2 WHERE r2.id = ?))
                            THEN 0 ELSE 1 END,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'bound-java-static-receiver-type',
              '$.bindingBasis', 'static-receiver-type',
              '$.reasonCode', 'the-source-wrote-a-type-name-as-the-receiver-and-that-type-declares-exactly-one-such-member',
              '$.previousTargetSymbolId', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  const refuse = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-java-static-receiver-overloads',
              '$.reasonCode', 'the-source-wrote-a-type-name-as-the-receiver-but-that-type-declares-several-overloads-so-a-class-name-picks-none',
              '$.refusedTargetSymbolId', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const callee = String(r.callee ?? "")
    const dot = callee.lastIndexOf(".")
    if (dot <= 0) continue
    const recv = callee.slice(0, dot)
    const member = callee.slice(dot + 1)
    // P1 — a bare, capitalised receiver; a chain or a lower-case value is not a type name.
    if (recv.length === 0 || recv.indexOf(".") >= 0) continue
    const first = recv.charAt(0)
    if (first < "A" || first > "Z") continue
    if (member.length === 0) continue
    const m0 = member.charAt(0)
    if (!((m0 >= "a" && m0 <= "z") || (m0 >= "A" && m0 <= "Z") || m0 === "_" || m0 === "$")) continue

    const srcPath = String(r.srcPath ?? "")
    const pkg = packageOf(srcPath)
    if (pkg === null) continue
    // P2 — one declaration inside the SOURCE's reactor.
    const tids = typeByKey.get(`${reactorOf(srcPath)}\u0000${pkg}\u0000${recv}`)
    if (!tids) { out.receiverNotAType++; continue }
    if (tids.size !== 1) { out.receiverAmbiguous++; continue }
    const tid = tids.values().next().value as string
    if (r.tgtOwnerId === tid) { out.alreadyCorrect++; continue }
    // P3 — the receiver type must declare the member.
    const cands = membersByOwner.get(`${tid}\u0000${member}`) ?? []
    if (cands.length === 0) { out.receiverNotAType++; continue }
    if (cands.length === 1) {
      const info = bind.run(cands[0], cands[0], r.id, r.tid, r.id, projectId)
      if (Number(info?.changes ?? 0) > 0) out.bound++
      continue
    }
    // ROUND-2 REVIEW: an overload set is arity-decidable. The call's own `argumentCount` (also
    // carried by the analyzer) narrows candidates to those that accept that many arguments; a
    // varargs candidate accepts any count >= its parameter count - 1. Exactly ONE candidate →
    // bind; zero or several → refuse as before (a class name still picks no overload).
    const argCount = typeof r.argCount === "number" ? r.argCount : null
    if (argCount !== null) {
      // JAVA OVERLOAD PHASES: a FIXED-arity match beats a varargs-eligible one (JLS 15.12.2
      // phase 1 before phase 3), so `go(int)` wins over `go(int, String...)` for a 1-arg call.
      const fixed = cands.filter((c) => {
        const a = arityById.get(c)
        return !!a && !a.variadic && argCount === a.arity
      })
      const variadic = cands.filter((c) => {
        const a = arityById.get(c)
        return !!a && a.variadic && argCount >= a.arity - 1
      })
      const matching = fixed.length === 1 ? fixed : variadic
      if (matching.length === 1 && (fixed.length === 1 || fixed.length === 0)) {
        const info = bind.run(matching[0], matching[0], r.id, r.tid, r.id, projectId)
        if (Number(info?.changes ?? 0) > 0) { out.bound++; out.boundByArity++ }
        continue
      }
    }
    const info = refuse.run(r.tid, r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) out.refusedOverloads++
  }
  return out
}
