/**
 * JAVA: a `Foo.bar(...)` whose bound target lives in a file that declares NO TYPE NAMED `Foo`.
 *
 * THE BUG THIS REPAIRS (cause C5 of `validation/java-lane/WRONG-CAUSE-TABLE.md`).
 * The source wrote a static invocation `Foo.bar(args)`. The resolver bound `bar` to a symbol in a
 * DIFFERENT file — and that file does not contain a type called `Foo` at all. JLS 6.5.5 scopes the
 * qualifier of a qualified invocation to a TYPE DECLARATION, so the binding contradicts the source
 * text. Measured on guava, 282 rows, 100% of them.
 *
 * THE VERIFIED EXAMPLE:
 *
 *     guava/src/com/google/common/cache/CacheLoader.java:199
 *         ListenableFutureTask.create(() -> loader.reload(key, oldValue).get());
 *     store bound -> guava-gwt/src-super/.../LongAddables.java          (declares no ListenableFutureTask)
 *     correct     -> guava/src/com/google/common/util/concurrent/ListenableFutureTask.java:56
 *                    public static <V extends @Nullable Object> ListenableFutureTask<V> create(Callable<V>)
 *
 * WHY THIS IS NOT THE SHIPPED GUARD. `java-static-receiver-rebind.ts` fixes a NO-TARGET outcome: the
 * receiver names a type in the SOURCE'S OWN PACKAGE and the store bound nowhere useful. It looks up
 * `(reactor, source package, receiver)` and therefore can never see these rows — every one of them is
 * bound CROSS-FILE, and not one has the receiver declared in its own package. That guard's own
 * `receiverNotAType` counter is where these 282 rows currently sit. This module resolves the receiver
 * through the source's IMPORT instead, which is the authoritative statement of what `Foo` means when
 * it is not in the same package.
 *
 * PRECISION IS THE WHOLE PROBLEM. Only 19.9% of static-receiver cross-file bindings are wrong, so
 * ~80% are already correct and a blunt rule here destroys them. The guard therefore acts ONLY on a
 * PROVEN CONTRADICTION, never on a preference. The conditions, in order:
 *
 *   P1  the source wrote `Foo.m()` with `Foo` a BARE CAPITALISED name (from
 *       `metadata.javaCallExpression`, a fact the analyzer already recorded).
 *   P2  THE CONTRADICTION. The bound target's file declares NO type named `Foo`. This is the
 *       discriminating property, and it is measured: on the whole static-type/cross-file cell it
 *       fires on 282 rows and all 282 are genuinely wrong (javac agrees on every one the oracle
 *       reaches), while it fires on ZERO of the 1,121 correct rows in that same cell. Store-wide it
 *       flags 1,866 rows; the oracle reaches 289 of them and all 289 are WRONG, not one OK.
 *   P3  HERITAGE ESCAPE. `B.m()` is legal when `A` declares `m` and `B extends A` (JLS 8.4.8). If the
 *       bound member's owner is an ANCESTOR of the receiver type, the binding is legitimate and is
 *       left alone. Measured: this drops exactly 2 store-wide rows, both genuine inherited static
 *       calls (`ImmutableSet.unsafeDelegate` through a GWT overlay). Small, but real.
 *   P4  `Foo` resolves to exactly ONE type through a SINGLE-TYPE IMPORT `import a.b.Foo;` in the
 *       source file (JLS 7.5.1 — the source states the FQN outright), SCOPED TO THE SOURCE'S OWN
 *       BUILD REACTOR. The reactor scoping is load-bearing for the same reason it is in the shipped
 *       guard: guava declares com.google.common.util.concurrent.ListenableFutureTask in BOTH
 *       `guava/src` and `android/guava/src`, so a project-wide lookup sees two candidates and calls
 *       every such receiver ambiguous. Keyed by reactor it resolves. Measured: 7 rows without it,
 *       1,435 with it.
 *   P5  that type declares `m` exactly once -> REBIND. Several overloads -> REFUSE, because a class
 *       name picks no overload (the same `Maps.toMap` reasoning governing the override rebind).
 *
 * MEASURED on guava (store `4b7814a7…`, 25,501 dotted-callee call rows):
 *
 *     static-type receiver, cross-file                        9,641
 *       bound file DOES declare a `Foo` (correct, untouched)  7,775
 *       CONTRADICTION (bound file declares no `Foo`)          1,866
 *         ... minus legitimate inherited statics                  2
 *         CONTRADICTIONS TO ACT ON                            1,864
 *           ... of which C5 rows                                  282
 *           ... resolvable via single-type import               1,435
 *                 -> REBIND   (declares `m` exactly once)         630
 *                 -> REFUSE   (N overloads)                       805
 *
 * FALSIFIED. Two hooks that would make it unsound, both measured empty:
 *   HOLE-1 the receiver might be a VALUE, not a type (`Foo` is a variable). 0 of 1,864 rows.
 *   HOLE-2 the resolution might disagree with javac. 98 rebinds the oracle reaches, 98 agreements,
 *          0 disagreements. The oracle was NOT used to build the resolver.
 *
 * WHAT IS DELIBERATELY OUT OF SCOPE: on-demand imports (`import a.b.*;`) are NOT treated as proof —
 * two of them can both declare `Foo`, and ruling between them needs a type checker. Those rows are
 * counted and left untouched. Receivers that are not bare capitalised names (values, dotted chains,
 * method-call chains) never reach P1 and are not this module's business.
 */

import { javaReactorRoots, javaReactorOf } from "./java-import-guard"

/** Package of a java file from the path TAIL. The GWT overlay root
 *  `guava-gwt/src-super/com/google/common/base/super/com/google/common/base/` repeats the package
 *  around `super/`, so the LAST `com` segment is the one that starts the package.
 *
 *  JAVA-R-B-001 (review 2026-12-26): a path with no `com` segment used to return null, so every
 *  `org.`/`io.`/`net.` project was unresolved here. The fallback reads the source-root marker. */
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

/** Only REAL type declarations. `type` is a generic type PARAMETER (`V`), and treating it as a
 *  declaration makes every file containing `<V>` look like it declares a type `V`. */
const TYPE_KINDS = new Set(["class", "interface", "enum", "record", "annotation"])

export interface JavaStaticCrossFileReceiverResult {
  /** Dotted-callee call rows examined (P1 passed). */
  scanned: number
  /** Rows rebound to the receiver type's own single declaration. */
  bound: number
  /** Rows whose receiver type declares N overloads — refused rather than guessed. */
  refusedOverloads: number
  /** Rows where the bound file DOES declare the receiver type — the correct bindings, untouched. */
  consistent: number
  /** Rows left alone because the member is inherited from a supertype of the receiver type — a class
   *  name picks no overload there (JLS 8.4.8). */
  inheritedMember: number
  /** Contradictions the source's single-type import could not resolve to exactly one type. */
  unresolved: number
  /** Rows where the resolved type declares no such member at all — cannot be the target. */
  noSuchMember: number
  /** Overload set narrowed to one candidate by the call's ARGUMENT COUNT (round 2). */
  boundByArity: number
}

/**
 * Repair `Foo.bar(...)` rows bound to a file that contains no type named `Foo`.
 * Idempotent: a rebound row's new owner IS the receiver type, so P2 no longer matches it.
 */
export function applyJavaStaticCrossFileReceiverRebind(
  rawDb: any,
  projectId: string,
): JavaStaticCrossFileReceiverResult {
  const out: JavaStaticCrossFileReceiverResult = {
    scanned: 0, bound: 0, refusedOverloads: 0, consistent: 0, inheritedMember: 0, unresolved: 0, noSuchMember: 0,
    boundByArity: 0,
  }

  // Build-file-derived reactors (JAVA-R-B-012). Fewer than two roots falls back to the legacy
  // `android/` split so a store with no build-file rows keeps the measured population.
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
  const reactorOf = (p: string): string => {
    if (reactorRoots.length >= 2) return javaReactorOf(p, reactorRoots) ?? ""
    return p.startsWith("android/") ? "android" : "root"
  }

  // ---- declaration graph ----------------------------------------------------
  // (file path, simple name) -> type symbol ids: what file declares which type.
  const typesByFile = new Map<string, Map<string, Set<string>>>()
  // (reactor, fqn) -> type symbol ids: what an `import a.b.Foo;` resolves to.
  const typesByFqn = new Map<string, Set<string>>()

  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS n, s.symbol_type AS k, s.qualified_name AS qn,
              f.relative_path AS p
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND f.language = 'java'`,
    )
    .all(projectId) as { id: string; n: string; k: string; qn: string | null; p: string }[]) {
    const id = String(r.id)
    const p = String(r.p ?? "")
    if (!TYPE_KINDS.has(String(r.k))) continue
    const simple = String(r.n ?? "")

    let byName = typesByFile.get(p)
    if (!byName) { byName = new Map(); typesByFile.set(p, byName) }
    let set = byName.get(simple)
    if (!set) { set = new Set(); byName.set(simple, set) }
    set.add(id)

    const qn = String(r.qn ?? "")
    // Only a declaration whose qualified name is the file's own FQN is a TOP-LEVEL type. A nested
    // type's qualified name is `Outer.Inner` and must not be importable as `Outer.Inner` unless the
    // source really wrote that — which the FQN map naturally handles, since no import path equals it.
    if (qn) {
      const key = `${reactorOf(p)}\u0000${qn}`
      let fset = typesByFqn.get(key)
      if (!fset) { fset = new Set(); typesByFqn.set(key, fset) }
      fset.add(id)
    }
  }

  // (owner type id, member name) -> member symbol ids, with each declaration's ARITY (round 2):
  // the analyzer records `argumentCount` on the call and `parameters` on the method, so an overload
  // set with different arities is decidable. Exactly one arity-matching candidate binds; an arity
  // that matches none or several still refuses.
  const membersByOwner = new Map<string, string[]>()
  const arityById = new Map<string, { arity: number; variadic: boolean }>()
  // symbol id -> owner symbol id, for the heritage escape.
  const ownerOf = new Map<string, string>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS id, s.name AS nm, s.owner_symbol_id AS oid, s.parameters AS params
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND f.language = 'java'`,
    )
    .all(projectId) as { id: string; nm: string; oid: string | null; params: string | null }[]) {
    const oid = r.oid === null ? "" : String(r.oid)
    if (!oid) continue
    ownerOf.set(String(r.id), oid)
    const key = `${oid}\u0000${String(r.nm)}`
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
      } catch { /* malformed parameter payload is not an arity claim */ }
    }
  }

  // supertype edges, for the heritage escape (JLS 8.4.8).
  const supersOf = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT r.source_symbol_id AS s, r.target_symbol_id AS t
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND r.relationship_type IN ('extends', 'implements')
          AND r.target_symbol_id IS NOT NULL
          AND f.language = 'java'`,
    )
    .all(projectId) as { s: string; t: string }[]) {
    let set = supersOf.get(String(r.s))
    if (!set) { set = new Set(); supersOf.set(String(r.s), set) }
    set.add(String(r.t))
  }

  const ancestryCache = new Map<string, Set<string>>()
  const ancestryOf = (tid: string): Set<string> => {
    const hit = ancestryCache.get(tid)
    if (hit) return hit
    const seen = new Set<string>()
    let frontier = new Set<string>([tid])
    for (let depth = 0; depth < 12 && frontier.size > 0; depth++) {
      const next = new Set<string>()
      for (const t of frontier) {
        for (const s of supersOf.get(t) ?? []) {
          if (!seen.has(s)) { seen.add(s); next.add(s) }
        }
      }
      frontier = next
    }
    ancestryCache.set(tid, seen)
    return seen
  }

  // single-type imports: source file -> set of imported FQNs
  const singleImports = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT f.relative_path AS p, i.import_path AS ip
         FROM brain_import i
         JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND f.language = 'java'`,
    )
    .all(projectId) as { p: string; ip: string | null }[]) {
    const ip = String(r.ip ?? "").trim()
    if (!ip) continue
    // `import a.b.*;` is NOT proof: two on-demand imports may both declare `Foo`.
    if (ip.endsWith(".*")) continue
    let set = singleImports.get(String(r.p))
    if (!set) { set = new Set(); singleImports.set(String(r.p), set) }
    set.add(ip)
  }

  // ---- candidate rows -------------------------------------------------------
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.line_number AS ln, r.target_symbol_id AS tid,
              f.relative_path AS srcPath, tf.relative_path AS tgtPath,
              json_extract(r.metadata, '$.javaCallExpression') AS callee,
              json_extract(r.metadata, '$.argumentCount') AS argCount
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id
         JOIN brain_file f ON f.id = s.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND r.relationship_type = 'calls'
          AND f.language = 'java'
          AND json_extract(r.metadata, '$.javaCallExpression') LIKE '%.%'
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL`,
    )
    .all(projectId) as {
    id: string; ln: number; tid: string; srcPath: string; tgtPath: string
    callee: string | null; argCount: number | null
  }[]

  const bind = rawDb.prepare(
    // JAVA-R-B-013 (review 2026-12-26): derive `is_cross_file` from the two symbol files, so a
    // rebind that just crossed a file boundary no longer leaves the flag at its old value.
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN (SELECT ts.file_id FROM brain_symbol ts WHERE ts.id = ?)
                                 = (SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = (SELECT r2.source_symbol_id FROM brain_relationship r2 WHERE r2.id = ?))
                            THEN 0 ELSE 1 END,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'bound-java-static-cross-file-receiver-type',
              '$.bindingBasis', 'static-receiver-single-type-import',
              '$.reasonCode', 'the-source-wrote-a-type-name-as-the-receiver-but-the-bound-file-declares-no-such-type-so-the-import-names-the-real-one',
              '$.previousTargetSymbolId', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
  const refuse = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0, bridge_mechanism = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-java-static-cross-file-receiver-overloads',
              '$.reasonCode', 'the-bound-file-declares-no-type-named-after-the-receiver-and-the-imported-type-declares-several-overloads-so-a-class-name-picks-none',
              '$.refusedTargetSymbolId', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    const callee = String(r.callee ?? "")
    const dot = callee.lastIndexOf(".")
    if (dot <= 0) continue
    const recv = callee.slice(0, dot)
    const member = callee.slice(dot + 1)

    // P1 — a bare, capitalised receiver. A chain or a lowercase value is not a type name.
    if (recv.length === 0 || recv.indexOf(".") >= 0) continue
    const first = recv.charAt(0)
    if (first < "A" || first > "Z") continue
    if (member.length === 0) continue
    const m0 = member.charAt(0)
    if (!((m0 >= "a" && m0 <= "z") || (m0 >= "A" && m0 <= "Z") || m0 === "_" || m0 === "$")) continue
    out.scanned++

    const srcPath = String(r.srcPath ?? "")
    const tgtPath = String(r.tgtPath ?? "")

    // P2 — THE CONTRADICTION. The bound file must NOT declare a type named `recv`.
    if (typesByFile.get(tgtPath)?.get(recv)) { out.consistent++; continue }

    // P4 — resolve `recv` through a single-type import, scoped to the source's reactor.
    const imported = singleImports.get(srcPath)
    if (!imported) { out.unresolved++; continue }
    const recvFqns: string[] = []
    for (const ip of imported) if (ip.endsWith("." + recv)) recvFqns.push(ip)
    if (recvFqns.length === 0) { out.unresolved++; continue }
    const resolved = new Set<string>()
    for (const ip of recvFqns) {
      for (const tid of typesByFqn.get(`${reactorOf(srcPath)}\u0000${ip}`) ?? []) resolved.add(tid)
    }
    if (resolved.size !== 1) { out.unresolved++; continue }
    const tid = resolved.values().next().value as string

    // P5 — the receiver type must declare the member; one declaration rebinds, several refuse.
    //
    // The heritage escape lives HERE and nowhere else (JLS 8.4.8: `B.m()` is legal when `A` declares
    // `m` and `B extends A`). It must be checked on the RESOLVED type's ancestry, not on the bound
    // owner's, because `Sub.make()` shadowing `Base.make` means the shadow is the right target — a
    // check against the bound owner would wrongly skip it. An earlier draft had both checks; the
    // falsifier's mutant C proved the owner-side one unreachable, and it was removed rather than
    // left as belt-and-braces that no arm can ever fail.
    const cands = membersByOwner.get(`${tid}\u0000${member}`) ?? []
    if (cands.length === 0) {
      // The resolved type does not declare it. If a SUPERTYPE does, the member is inherited and a
      // class name still picks no overload — so the binding is not provably retargetable here.
      const inheritedFromSuper = Array.from(ancestryOf(tid))
        .some((a) => (membersByOwner.get(`${a}\u0000${member}`) ?? []).length > 0)
      if (inheritedFromSuper) { out.inheritedMember++; continue }
      out.noSuchMember++
      continue
    }
    if (cands.length === 1) {
      const info = bind.run(cands[0], cands[0], r.id, r.tid, r.id, projectId)
      if (Number(info?.changes ?? 0) > 0) out.bound++
      continue
    }
    // ROUND 2: arity-decidable overload set. Fixed-arity matches beat varargs-eligible ones
    // (JLS 15.12.2 phase 1 before phase 3); exactly one → bind, else refuse.
    const argCount = typeof r.argCount === "number" ? r.argCount : null
    if (argCount !== null) {
      const fixed = cands.filter((c) => { const a = arityById.get(c); return !!a && !a.variadic && argCount === a.arity })
      const variadic = cands.filter((c) => { const a = arityById.get(c); return !!a && a.variadic && argCount >= a.arity - 1 })
      const matching = fixed.length === 1 ? fixed : (fixed.length === 0 ? variadic : [])
      if (matching.length === 1) {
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
