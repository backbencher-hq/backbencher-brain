/**
 * C# — AN UNRESOLVED ROW WHOSE TARGET IS A NAMESPACE THE PROJECT DOES NOT DECLARE IS A DECLARED
 * EXTERNAL DEPENDENCY, NOT A RESOLUTION FAILURE. This module supplies the missing store-side arm.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY C# HAD NO STORE, AND WHY THAT MADE ITS GAP INVISIBLE
 *
 * C# was the only one of the top 15 languages with no `brain.db` on disk, so it had no row in the
 * coverage table at all — it read "NO STORE (declared, not measured)". A blank row is not a pass and
 * is not a failure; it is an absence of evidence. The store was rebuilt from
 * `.corpus2/newtonsoft` (commit 52fa3aef1f2cadcd3a3f874251eddc98d3efbbaa) and this module is the
 * first thing measured against it.
 *
 * MEASURED on that fresh store, scoped to rows whose SOURCE file is C# (951 files, 14,934 symbols):
 *
 *     edges 101,831   resolved 30,135   external 0   by-design 58,927   GAP 12,769
 *
 * ZERO external rows. Every other lane publishes externality claims that the store can read, so its
 * provably-external rows are counted where they belong. C#'s analyzer writes NO `isExternalTarget`
 * marker anywhere (`grep -c isExternalTarget src/ast/real-csharp-analyzer.ts` = 0), so a row whose
 * target is `System.IO` or `Xunit` sat in INTERNAL_UNRESOLVED — the one column that means "nobody
 * has looked" — when the row itself already records that it IS a `using` directive naming that
 * namespace.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE MEASUREMENT THAT SCOPES THIS PASS (and that it must never exceed)
 *
 * Of the 12,769 C#-source GAP rows, this pass was written after measuring, for EVERY row, whether
 * ANY project symbol carries the target spelling:
 *
 *     target is a project symbol's name            0
 *     target is a project symbol's qualified name  0
 *     target's LEAF is a project symbol's name     0   (3 rows matched only as a dotted PREFIX of a
 *                                                       project name, and all 3 are namespace paths:
 *                                                       `System.Security.Permissions`, not symbols)
 *
 * So not one of these rows has a candidate inside the project key space: the resolver was not
 * choosing between candidates and picking wrong, it had nothing to pick.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PROOF, AND WHY IT IS A LANGUAGE FACT RATHER THAN A HEURISTIC
 *
 * A C# `using` directive's target is a NAMESPACE OR A TYPE NAME, and it is resolved by the
 * COMPILER against the referenced assemblies. The store already holds the fact that decides the row:
 * `metadata.isUsingDirective = 1`. That is not a guess about the analyzer's confidence — it is the
 * analyzer stating the construct it saw. 2,071 of the 12,769 GAP rows carry it, and every one of
 * them is a `references` row whose `target_external` is the namespace path the source wrote.
 *
 * The claim this pass makes is narrow and checkable: an `isUsingDirective` row whose target path is
 * (a) not a namespace ANY file in this project declares, and (b) not a PARENT of any namespace this
 * project declares, names a namespace this project does not contain. C# has no file-scoped naming
 * trick that would let a `using System.IO;` line mean a project type — a `using` directive binds a
 * NAMESPACE (or an alias target), never a declaration by leaf name. So the row cannot have a project
 * target, at any confidence, and NULL is the correct target rather than a failure.
 *
 * (b) IS LOAD-BEARING AND IT COSTS ROWS. A project that declares `System.Runtime.Serialization.
 * Formatters` DOES contain part of the `System.Runtime.Serialization` space, and 179 rows name a
 * namespace that is a PARENT of a project-declared one — `System.Runtime.Serialization` (124),
 * `System.Diagnostics` (54), `System.Runtime` (1). C# resolves a `using` against the namespace
 * tree, so those rows are genuinely ambiguous and are LEFT IN THE GAP rather than claimed.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FALSIFICATION AGAINST CORPUS SOURCE, NOT AGAINST THE STORE
 *
 * The refutation a declared-external claim must survive is "the project ships it". Measured on the
 * corpus directly (`grep -rhoP '^\s*namespace\s+\K[A-Za-z_.]+' .corpus2/newtonsoft --include=*.cs`),
 * the project declares exactly THREE `System.*` namespaces:
 *
 *     System.Diagnostics.CodeAnalysis          System.Runtime.CompilerServices
 *     System.Runtime.Serialization.Formatters
 *
 * None of `System.IO`, `System.Collections.Generic`, `System.Globalization`, `System.Reflection`,
 * `Xunit` — the targets this pass claims — is among them. So the claim is true against the source,
 * and the parent test above is what keeps it true for the sub-tree the project does touch.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS PASS DOES NOT DO
 *
 * 1. IT NEVER TOUCHES A BOUND ROW. Every statement is scoped `target_symbol_id IS NULL`, so the
 *    `resolved` column cannot change by construction.
 * 2. IT ONLY CLAIMS ROWS THE ANALYZER LABELLED AS A `using` DIRECTIVE. It does not infer
 *    externality from a name's SHAPE — a dotted name is not proof (a project namespace is dotted
 *    too), which is why the corpus grep above is the falsifier rather than a pattern rule.
 * 3. IT LEAVES THE 10,698 NON-USING-DIRECTIVE GAP ROWS ALONE. Those are bare type/member references
 *    (`StringReader`, `MemoryStream`, `Invoke`) whose externality depends on the file's using set
 *    plus the assembly reference list, which this store does not model. Claiming them on the
 *    "file has a using directive" fact alone would be a per-file blanket, and the Kotlin lane
 *    measured exactly that shape to be wrong (it skipped 45% of the gap to avoid a refutation that
 *    did not occur, while still being unsound in principle). They stay in the GAP, reported as the
 *    honest residual.
 */

/** The policy this pass writes. Prefixed family: `declared-external-*` is the store's own spelling. */
export const CSHARP_NAMESPACE_EXTERNAL_POLICY = "declared-external-csharp-using-namespace"

/** The `externalReason` marker, so a census can count the class without parsing the proof text. */
export const CSHARP_NAMESPACE_EXTERNAL_REASON = "csharp-using-namespace-outside-the-project"

export interface CSharpExternalOutcome {
  /** Unresolved C#-source rows the pass CONSIDERED (carrying `isUsingDirective`). */
  scanned: number
  /** Rows re-labelled declared-external. */
  declared: number
  /** Rows whose path an EXACT project namespace already declares — refuted, left alone. */
  refutedExact: number
  /** Rows whose path is a PARENT of a project namespace — ambiguous, left alone. */
  refutedParent: number
  /** Rows with an empty or unreadable target spelling. */
  noTarget: number
}

/**
 * Apply the C# declared-external arm.
 *
 * `onlySourceFileIds` narrows the pass to specific files (the bounded post-processing path passes
 * the files it touched); omitting it runs over every C# file in the project.
 */
export function applyCSharpExternalDeclaration(
  rawDb: any,
  projectId: string,
  onlySourceFileIds?: string[],
): CSharpExternalOutcome {
  const out: CSharpExternalOutcome = {
    scanned: 0,
    declared: 0,
    refutedExact: 0,
    refutedParent: 0,
    noTarget: 0,
  }

  // ── the project's own namespace space, which is what REFUTES a claim ───────────────────────
  // Read once. A namespace symbol's `name` is the last segment (`Formatters`) while its
  // `qualified_name` is the full dotted path, so the qualified form is the one a `using` names.
  const projectNamespaces = new Set<string>()
  for (const r of rawDb
    .prepare(
      `SELECT DISTINCT s.qualified_name AS qn, s.name AS n
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND s.symbol_type = 'namespace'`,
    )
    .all(projectId) as any[]) {
    const qn = String(r.qn ?? "").trim()
    const n = String(r.n ?? "").trim()
    if (qn.length > 0) projectNamespaces.add(qn)
    if (n.length > 0) projectNamespaces.add(n)
  }

  const fileFilter =
    onlySourceFileIds && onlySourceFileIds.length > 0
      ? `AND sf.id IN (${onlySourceFileIds.map(() => "?").join(",")})`
      : ""

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS ns
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'csharp'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.isUsingDirective') = 1
          AND (json_extract(r.metadata, '$.bindingPolicy') IS NULL
               OR json_extract(r.metadata, '$.bindingPolicy') = '')
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? onlySourceFileIds! : [])) as any[]

  const declare = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', '${CSHARP_NAMESPACE_EXTERNAL_REASON}',
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', '${CSHARP_NAMESPACE_EXTERNAL_POLICY}',
              '$.externalProvenance', 'csharp-external-declaration')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const ns = String(r.ns ?? "").trim()
    if (ns.length === 0) {
      out.noTarget++
      continue
    }
    // An EXACT project namespace refutes the claim outright.
    if (projectNamespaces.has(ns)) {
      out.refutedExact++
      continue
    }
    // A project namespace UNDER this path means the project ships part of the space, and C#
    // resolves a `using` against the namespace tree. Ambiguous — leave it in the GAP.
    let isParentOfProject = false
    for (const pn of projectNamespaces) {
      if (pn.startsWith(ns + ".")) {
        isParentOfProject = true
        break
      }
    }
    if (isParentOfProject) {
      out.refutedParent++
      continue
    }

    const ok = declare.run(
      ns,
      `this row IS a C# 'using' directive naming '${ns}' (metadata.isUsingDirective = 1). A using directive binds a NAMESPACE, never a declaration by leaf name, and no namespace this project declares is '${ns}' nor a child of it (checked against ${projectNamespaces.size} project namespaces). The target therefore cannot be project code at any confidence, so NULL is the correct target rather than an unresolved one.`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }
  return out
}
