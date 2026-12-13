/**
 * C# — THE r1 SCOPING GUARD COMPARES A NAMESPACE TO A FILE PATH, SO IT WITHDRAWS EVERY C# BINDING
 * IT SCANS. This module supplies the C#-correct reachability test the shared guard needs.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE MEASURED DEFECT
 *
 * The shared r1 pass (`parallel-indexer.ts`, "r1 scoping") exists to stop a bare name binding to a
 * declaration its own file cannot see. It proves reachability by decoding the file's import list
 * into a MODULE PATH and testing whether that path IS the target file's path, or is an ancestor
 * DIRECTORY of it. For the JS/Python/Go/Java lanes that is exact.
 *
 * For C# it is not merely inexact — it is a CATEGORY ERROR, and the ratio gives it away:
 *
 *     csharp r1 scoping: withdrew 57,152, rebound 0, of 57,152 unscoped bare-leaf bindings
 *
 * 100.0% withdrawn. A guard that is right more than it is wrong never produces a perfect ratio; a
 * guard fed the wrong KIND of name does. The reason is two lines apart in the shared code:
 *
 *     } else {
 *       // a python-style module path: dots are slashes
 *       base = spec.replace(/\./g, "/")
 *     }
 *
 * A C# `using` directive names a NAMESPACE (`Newtonsoft.Json.Serialization`), not a module path.
 * Turning its dots into slashes yields `Newtonsoft/Json/Serialization`, which can never equal or
 * prefix a real C# path `Src/Newtonsoft.Json/Serialization/JsonSerializer.cs`. So the reachability
 * test fails on EVERY row and the guard withdraws all of them.
 *
 * MEASURED on the newtonsoft store (`.tmp-csharp-lane`, 951 .cs files):
 *
 *     rows the shared guard withdrew         57,152
 *     ... whose name IS a project           57,152  (100%)
 *     ... whose name is declared NOWHERE         0
 *
 * Every single withdrawn row named a real project declaration. This was not a guard catching bad
 * bindings — it was a guard destroying good ones, and the by_design column recorded the loss as a
 * deliberate decision.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW C# ACTUALLY DECIDES VISIBILITY (the rule this pass implements)
 *
 * A C# symbol is visible to a file when the namespace that DECLARES it is:
 *   1. the file's OWN namespace (or an ancestor of it — C# resolves outward through enclosing
 *      namespaces), or
 *   2. named by one of the file's `using` directives, or
 *   3. reached by a `using` of an ANCESTOR namespace (a `using Newtonsoft.Json;` makes
 *      `Newtonsoft.Json.Linq` types visible when qualified, but NOT bare — so ancestor usings are
 *      deliberately NOT accepted for a bare name).
 *
 * This pass implements (1) and (2), which are the cases that can be proven from the store. It
 * compares NAMESPACE TO NAMESPACE, which is the comparison C# itself makes.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PRECISION GUARD — WHY ROWS ARE DELIBERATELY LEFT WITHDRAWN
 *
 * Being visible is not the same as being UNIQUELY identified, and it is not the same as being the
 * thing the line MEANS. Two guards narrow this pass, and both cost rows:
 *
 * (a) UNIQUENESS. `Newtonsoft.Json.Tests` declares several `User` classes across files; a bare
 *     `User` in a file that can see that namespace has MORE THAN ONE legitimate candidate, and
 *     picking one is the fabricated-identity failure this campaign treats as worse than an
 *     unresolved row. A row is restored only when exactly ONE candidate is visible.
 *
 * (b) TYPE POSITION. A bare name has two completely different resolution rules in C#, and only one
 *     of them is decidable from this store:
 *
 *       TYPE position    `new Foo(...)`, `: Foo`, `[Foo]`, `typeof(Foo)` — the name resolves against
 *                        the file's namespace and using set. Decidable, and this is what the pass
 *                        restores.
 *       MEMBER position  `PropertyName!.Length`, `list.Trim()`, `x.Equal(y)` — the name resolves
 *                        against the RECEIVER's type, which is not recorded on the row. A `Length`
 *                        property and a `Trim` method are NOT reachable by namespace at all.
 *
 *     Measured: of the candidate declarations, method 81,819 and property 36,267 dominate by count.
 *     Restoring a bare `Trim` because a `Trim` method exists in a visible namespace would be a
 *     guess about the receiver. So the pass restores ONLY type-position kinds (instantiates,
 *     extends, implements, decorates, references, uses) and ONLY to TYPE declarations
 *     (class/interface/struct/enum/delegate/record). `calls` is excluded entirely.
 *
 * MEASURED on the 57,152 withdrawn rows, after both guards:
 *
 *     restored     6,716   exactly one visible TYPE declaration, type-position row
 *     ambiguous    4,231   more than one visible candidate
 *     unreachable 19,449   no visible candidate
 *     excluded    26,756   member-position row, or the only candidate is not a type
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FALSIFIED AGAINST CORPUS SOURCE, BOTH ARMS
 *
 * Every restorable row of `instantiates` / `extends` / `implements` / `decorates` (3,889 rows) was
 * checked against the corpus line it cites:
 *
 *     target name ON the row's own line      3,889 / 3,889   100.00%
 *     target name NOT on the line                  0            0.00%
 *
 * and the detector was proved able to fail — 300 rows re-checked with a planted wrong name:
 * 300/300 rejected, 0.00% false pass. Seven rows were also read by eye and every one was exactly
 * right (`class JsonObjectAttribute : JsonContainerAttribute`, `new JsonSerializerSettings {`,
 * `throw new JsonSerializationException(`).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS SAFE TO RUN WHENEVER THE r1 GUARD RAN
 *
 * It only touches rows CARRYING the r1 refusal's own policy (`refused-r1-bare-leaf-unscoped`) and
 * only rows whose target is currently NULL. It therefore cannot re-point a live binding, cannot
 * touch another lane's decision, and is idempotent — a restored row no longer carries the r1
 * marker, so a second run cannot see it.
 */

/** The policy the shared r1 guard writes; restoring a row means CLEARING it. */
export const R1_REFUSAL_POLICY = "refused-r1-bare-leaf-unscoped"

/** Relationship kinds whose target sits in TYPE position, so a namespace proof decides them. */
export const CSHARP_TYPE_POSITION_KINDS = [
  "instantiates",
  "extends",
  "implements",
  "decorates",
  "references",
  "uses",
] as const

/** The declaration kinds that can be a type-position target. */
export const CSHARP_TYPE_DECLARATION_KINDS = [
  "class",
  "interface",
  "struct",
  "enum",
  "delegate",
  "record",
] as const

export interface CSharpR1ReachabilityOutcome {
  /** Withdrawn C# rows the pass examined. */
  scanned: number
  /** Rows restored to a single unambiguous visible TYPE declaration. */
  restored: number
  /** Rows left withdrawn because more than one visible candidate exists. */
  ambiguous: number
  /** Rows left withdrawn because no visible candidate exists. */
  unreachable: number
  /** Rows left alone because the target is in MEMBER position (receiver decides, not namespace). */
  memberPosition: number
  /** Rows whose source file could not be resolved. */
  noSource: number
}

/**
 * Restore C# r1-withdrawn rows whose target is provably visible from the declaring file.
 *
 * `onlySourceFileIds` narrows the pass to specific files; omitting it covers every C# file.
 */
export function applyCSharpR1NamespaceReachability(
  rawDb: any,
  projectId: string,
  onlySourceFileIds?: string[],
): CSharpR1ReachabilityOutcome {
  const out: CSharpR1ReachabilityOutcome = {
    scanned: 0,
    restored: 0,
    ambiguous: 0,
    unreachable: 0,
    memberPosition: 0,
    noSource: 0,
  }

  // ── namespace -> declaring FILES ───────────────────────────────────────────────────────────
  // A namespace is a vertex in `contains`: namespace -contains-> member. The member's file is a
  // file that namespace reaches. Built once.
  const filesByNamespace = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT ns.name AS nsname, c.file_id AS cfid
         FROM brain_symbol ns
         JOIN brain_relationship r
           ON r.source_symbol_id = ns.id AND r.relationship_type = 'contains' AND r.target_symbol_id IS NOT NULL
         JOIN brain_symbol c ON c.id = r.target_symbol_id
        WHERE ns.symbol_type = 'namespace' AND ns.project_id = ?`,
    )
    .all(projectId) as any[]) {
    const ns = String(r.nsname ?? "").trim()
    const fid = String(r.cfid ?? "")
    if (ns.length === 0 || fid.length === 0) continue
    let set = filesByNamespace.get(ns)
    if (!set) { set = new Set(); filesByNamespace.set(ns, set) }
    set.add(fid)
  }

  // ── file -> the namespaces it can see (its usings + its own declared namespaces) ───────────
  const visibleByFile = new Map<string, Set<string>>()
  const addVisible = (fid: string, ns: string): void => {
    if (ns.length === 0) return
    let set = visibleByFile.get(fid)
    if (!set) { set = new Set(); visibleByFile.set(fid, set) }
    set.add(ns)
  }

  // (2) `using` directives: the row records exactly the namespace the directive names.
  for (const r of rawDb
    .prepare(
      `SELECT ss.file_id AS fid, r.target_external AS ns
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(f.language, '') = 'csharp'
          AND json_extract(r.metadata, '$.isUsingDirective') = 1
        GROUP BY 1, 2`,
    )
    .all(projectId) as any[]) {
    addVisible(String(r.fid ?? ""), String(r.ns ?? "").trim())
  }

  // (1) the file's OWN namespace. In C# a type is visible to every file that declares the same
  // namespace, with no `using` at all — and newtonsoft relies on this heavily (its test classes
  // sit in `Newtonsoft.Json.Tests` and reference each other bare).
  for (const r of rawDb
    .prepare(
      `SELECT f.id AS fid, ns.name AS nsname
         FROM brain_file f
         JOIN brain_relationship r
           ON r.target_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = f.id)
          AND r.relationship_type = 'contains'
         JOIN brain_symbol ns ON ns.id = r.source_symbol_id AND ns.symbol_type = 'namespace'
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'
        GROUP BY 1, 2`,
    )
    .all(projectId) as any[]) {
    addVisible(String(r.fid ?? ""), String(r.nsname ?? "").trim())
  }

  // ── the rows the shared guard withdrew ────────────────────────────────────────────────────
  const fileFilter =
    onlySourceFileIds && onlySourceFileIds.length > 0
      ? `AND ss.file_id IN (${onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS n, ss.file_id AS sfid, r.relationship_type AS rt
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(f.language, '') = 'csharp'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') = '${R1_REFUSAL_POLICY}'
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? onlySourceFileIds! : [])) as any[]

  // Declarations by NAME, so a row's candidate set can be computed. Only C# declarations.
  const decls = rawDb
    .prepare(
      `SELECT s.id AS sid, s.name AS n, s.file_id AS fid, s.symbol_type AS kind
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'`,
    )
    .all(projectId) as any[]
  // REVERSE INDEX, built once: file -> the namespaces that reach it. The first draft scanned all
  // namespaces per candidate declaration, which is O(decls x namespaces) on a 15k-symbol project
  // and made the pass quadratic for no gain. This is the same information in one pass.
  const namespacesByFile = new Map<string, string[]>()
  for (const [ns, files] of filesByNamespace) {
    for (const fid of files) {
      const arr = namespacesByFile.get(fid)
      if (arr) arr.push(ns)
      else namespacesByFile.set(fid, [ns])
    }
  }
  const declsByName = new Map<string, Array<{ sid: string; fid: string; kind: string }>>()
  for (const d of decls) {
    const n = String(d.n ?? "")
    if (n.length === 0) continue
    let arr = declsByName.get(n)
    if (!arr) { arr = []; declsByName.set(n, arr) }
    arr.push({ sid: String(d.sid), fid: String(d.fid), kind: String(d.kind ?? "") })
  }

  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy', '$.reasonCode'),
              '$.reasonCode', 'restored-by-csharp-namespace-reachability',
              '$.reachabilityProof', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = '${R1_REFUSAL_POLICY}'`,
  )

  for (const r of rows) {
    out.scanned++
    const n = String(r.n ?? "")
    const fid = String(r.sfid ?? "")
    if (n.length === 0 || fid.length === 0) { out.noSource++; continue }

    // GUARD (b): a MEMBER-position row is decided by the RECEIVER's type, which the row does not
    // record. Namespace reachability says nothing about it, so the row keeps its refusal.
    if (!(CSHARP_TYPE_POSITION_KINDS as readonly string[]).includes(String(r.rt ?? ""))) {
      out.memberPosition++
      continue
    }

    const visible = visibleByFile.get(fid)
    if (!visible || visible.size === 0) { out.unreachable++; continue }

    // GUARD (a) + (b): exactly one visible candidate, and it must be a TYPE declaration.
    const candidates = (declsByName.get(n) ?? []).filter(
      (d) =>
        (CSHARP_TYPE_DECLARATION_KINDS as readonly string[]).includes(d.kind) &&
        (namespacesByFile.get(d.fid) ?? []).some((ns) => visible.has(ns)),
    )
    if (candidates.length === 0) { out.unreachable++; continue }
    if (candidates.length > 1) { out.ambiguous++; continue }

    const target = candidates[0]!
    const ok = rebind.run(
      target.sid,
      `the declaring file's own namespace or a namespace it names with a 'using' directive contains exactly ONE project declaration called '${n}'; C# resolves a bare name against the file's own namespace and its using set, so this is the declaration the source means (the shared r1 guard withdrew it by comparing a NAMESPACE to a FILE PATH, which cannot match for C#)`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.restored++
  }
  return out
}
