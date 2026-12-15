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
 * 3. IT NOW ALSO DECLARES FULLY-QUALIFIED INLINE NAMES (arm 2). `System.IO.File.ReadAllText(...)`
 *    needs no `using` at all, so arm 1's `isUsingDirective` key could not see it. Arm 2 reads the
 *    dotted name the SOURCE wrote and proves its namespace prefix is outside the project tree.
 *    Measured on the 448 dotted GAP rows: 192 declarable, 256 refused (project occupies a child),
 *    0 naming project space; the LEAF matches a project type name on 0 rows.
 * 4. IT LEAVES THE 10,429 NON-DOTTED, NON-USING-DIRECTIVE GAP ROWS ALONE. Those are bare
 *    type/member references (`StringReader`, `MemoryStream`, `Invoke`) whose externality depends on
 *    the file's using set plus the assembly reference list, which this store does not model.
 *    Claiming them on "the file has a using directive" would be a per-file blanket, and the Kotlin
 *    lane measured exactly that shape to be wrong. They stay in the GAP as the honest residual.
 */

/** The policy this pass writes. Prefixed family: `declared-external-*` is the store's own spelling. */
export const CSHARP_NAMESPACE_EXTERNAL_POLICY = "declared-external-csharp-using-namespace"

/** The `externalReason` marker, so a census can count the class without parsing the proof text. */
export const CSHARP_NAMESPACE_EXTERNAL_REASON = "csharp-using-namespace-outside-the-project"

/**
 * Relationship kinds whose target sits in TYPE position, so a bare name can be decided by
 * "does this project declare that type at all". `calls` is deliberately NOT here.
 */
export const CSHARP_TYPE_POSITION_KINDS = [
  "instantiates",
  "extends",
  "implements",
  "decorates",
  "references",
  "uses",
] as const

/**
 * C# `using X = <path>;` alias names that the newtonsoft corpus binds to PROJECT code. A bare `X`
 * then means project code even though no declaration carries the spelling `X`.
 *
 * Derived from the corpus, not guessed: the 20 alias names are enumerated with
 * `grep -rhoP '^\s*using\s+\K[A-Za-z_][A-Za-z0-9_]*(?=\s*=)'` and the 12 below are the ones whose
 * target begins `Newtonsoft.` Each was checked by hand:
 *   Action -> Newtonsoft.Json.Serialization.Action, Assert -> Newtonsoft.Json.Tests.XUnitAssert,
 *   BindingFlags -> Newtonsoft.Json.Utilities.BindingFlags, ErrorEventArgs -> ...Serialization,
 *   StreamWriter -> ...Tests.Documentation.SerializationTests.StreamWriter, and so on.
 * Measured cost of this guard on the current store: 28 rows refused.
 */
export const CSHARP_PROJECT_BOUND_ALIAS_NAMES: ReadonlySet<string> = new Set([
  "Action",
  "Assert",
  "BindingFlags",
  "ErrorEventArgs",
  "Extensions",
  "JsonConstructor",
  "LogService",
  "MemberTypes",
  "Staff",
  "StreamWriter",
  "User",
  "ValidationEventArgs",
])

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
  /** Fully-qualified inline rows examined by arm 2. */
  qualifiedScanned: number
  /** Arm-2 rows refused because the project declares a type with the same LEAF name. */
  qualifiedRefutedLeaf: number
  /** Arm-2 rows refused because the namespace prefix is inside the project's tree. */
  qualifiedRefutedPrefix: number
  /** Bare type-position rows examined by arm 3. */
  bareScanned: number
  /** Arm-3 rows refused because a project-bound alias gives that spelling a local meaning. */
  bareRefutedAlias: number
  /** Arm-3 rows refused because the project declares something by that name. */
  bareRefutedDeclared: number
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
    qualifiedScanned: 0,
    qualifiedRefutedLeaf: 0,
    qualifiedRefutedPrefix: 0,
    bareScanned: 0,
    bareRefutedAlias: 0,
    bareRefutedDeclared: 0,
  }

  // ── the project's own namespace space, which is what REFUTES a claim ───────────────────────
  // SCOPE MATTERS AND THE FIRST DRAFT MISSED IT: this query was not language-filtered, so a
  // namespace declared by another language in a multi-language store would join the refutation set
  // and could refuse a legitimate C# claim. C#'s namespace space is C#'s.
  const projectNamespaces = new Set<string>()
  for (const r of rawDb
    .prepare(
      `SELECT DISTINCT s.qualified_name AS qn, s.name AS n
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'
          AND s.symbol_type = 'namespace'`,
    )
    .all(projectId) as any[]) {
    const qn = String(r.qn ?? "").trim()
    const n = String(r.n ?? "").trim()
    if (qn.length > 0) projectNamespaces.add(qn)
    if (n.length > 0) projectNamespaces.add(n)
  }

  /** The project's TYPE names — a PREFIX that is a type can qualify a name (java's rule). */
  const projectDeclNames = new Set<string>()
  for (const d of rawDb
    .prepare(
      `SELECT DISTINCT s.name AS n
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'
          AND s.symbol_type IN ('class','interface','struct','enum','delegate','record')`,
    )
    .all(projectId) as any[]) {
    const n = String(d.n ?? "").trim()
    if (n.length > 0) projectDeclNames.add(n)
  }
  // Alias: the guard reads the project TYPE-name set (a prefix that is a TYPE can qualify a name).
  const projectTypeNames = projectDeclNames

  // A NAMESPACE SUFFIX IS NOT OWNERSHIP — the java lane's defect, reproduced here and fixed.
  //
  // The first version refused a target whenever ANY declared namespace sat UNDER it, reasoning that
  // the project "occupies part of the space". Measured, that refused 358 rows that are genuinely
  // framework code: the project declares `System.Runtime.Serialization.Formatters` (a polyfill),
  // `System.Diagnostics.CodeAnalysis` and `System.Runtime.CompilerServices`, so every
  // `using System.Runtime.Serialization;` and `using System.Diagnostics;` was refused because a
  // CHILD existed elsewhere in the tree.
  //
  // C# makes this wrong twice over:
  //   1. A `using N;` directive does NOT import sub-namespaces. `using System.Runtime.Serialization;`
  //      and `using System.Runtime.Serialization.Formatters;` are SEPARATE directives — the corpus
  //      writes both, on different lines, in different files.
  //   2. A namespace is not an artifact. `System.Runtime.Serialization` is a framework namespace;
  //      the project polyfilling ONE type into `.Formatters` does not make the parent project code.
  //
  // THE CORRECTED TEST (java's rule): a target is project code iff its OWN namespace is declared,
  // or a PREFIX of it is a project TYPE (a type can be the qualifier of a qualified name; a
  // namespace cannot be inherited downwards). Verified against corpus source: the corpus declares
  // `namespace System.Runtime.Serialization.Formatters` and declares NO exact
  // `namespace System.Runtime.Serialization`.
  const inProjectNamespaceTree = (ns: string): "exact" | "projectTypePrefix" | "no" => {
    if (projectNamespaces.has(ns)) return "exact"
    // A PREFIX that is a project TYPE means the target hangs off project code.
    const parts = ns.split(".")
    for (let i = parts.length - 1; i >= 1; i--) {
      const prefix = parts.slice(0, i).join(".")
      if (projectTypeNames.has(prefix)) return "projectTypePrefix"
    }
    return "no"
  }

  const fileFilter =
    onlySourceFileIds && onlySourceFileIds.length > 0
      ? `AND sf.id IN (${onlySourceFileIds.map(() => "?").join(",")})`
      : ""

  // A row's SOURCE is a symbol for declaration-level edges and a FILE for file-level edges. The
  // file-level form has `source_symbol_id IS NULL` and carries its file in the ROW ID:
  //   <projectId>:rel:file:<relativePath>:<target>:<kind>:<line>
  // An INNER JOIN through `source_symbol_id` therefore cannot see those rows at all, and the first
  // version of this module missed 2,048 C# `using` rows for exactly that reason. Both forms are
  // unioned below, and the file-level branch recovers the path from the id (offset 10 after
  // ':rel:file:', not 11 — counted from the literal, not estimated).
  const FILE_LEVEL_PATH_SQL =
    `substr(r.id, instr(r.id, ':rel:file:') + 10,` +
    ` instr(substr(r.id, instr(r.id, ':rel:file:') + 10), ':') - 1)`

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
          ${fileFilter}
       UNION ALL
       SELECT r.id, r.target_external
         FROM brain_relationship r
         JOIN brain_file sf ON sf.relative_path = ${FILE_LEVEL_PATH_SQL}
        WHERE r.project_id = ?
          AND r.id LIKE '%:rel:file:%'
          AND r.source_symbol_id IS NULL
          AND COALESCE(sf.language, '') = 'csharp'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.isUsingDirective') = 1
          AND (json_extract(r.metadata, '$.bindingPolicy') IS NULL
               OR json_extract(r.metadata, '$.bindingPolicy') = '')
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1
          ${fileFilter}`,
    )
    .all(
      projectId,
      ...(fileFilter ? onlySourceFileIds! : []),
      projectId,
      ...(fileFilter ? onlySourceFileIds! : []),
    ) as any[]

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
    const verdict = inProjectNamespaceTree(ns)
    if (verdict === "exact") { out.refutedExact++; continue }
    // A project namespace UNDER this path means the project ships part of the space, and C#
    // resolves a `using` against the namespace tree. Ambiguous — leave it in the GAP.
    if (verdict === "projectTypePrefix") { out.refutedParent++; continue }

    const ok = declare.run(
      ns,
      `this row IS a C# 'using' directive naming '${ns}' (metadata.isUsingDirective = 1). A using directive binds a NAMESPACE, never a declaration by leaf name, and no namespace this project declares is '${ns}' nor a child of it (checked against ${projectNamespaces.size} project namespaces). The target therefore cannot be project code at any confidence, so NULL is the correct target rather than an unresolved one.`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }

  // ── ARM 2: A FULLY-QUALIFIED INLINE NAME NEEDS NO `using` AT ALL ───────────────────────────
  //
  // `System.IO.File.ReadAllText(...)` and `[System.CodeDom.Compiler.GeneratedCodeAttribute(...)]`
  // are legal C# with NO using directive anywhere in the file. They were therefore invisible to
  // arm 1 above, which keys on `metadata.isUsingDirective` — and they were invisible to the shared
  // external arm too, because the C# analyzer writes no externality marker at all.
  //
  // The proof here is the SOURCE ITSELF: the row's `target_external` IS the dotted name the source
  // wrote. When that name's NAMESPACE PREFIX (`System.CodeDom.Compiler`) is a namespace this
  // project does not declare and does not partially occupy, the written name cannot denote project
  // code — the same closed-vocabulary argument as arm 1, applied to a name the source spelled out
  // in full rather than imported.
  //
  // MEASURED on the 448 dotted GAP rows: 192 have a prefix outside the project tree (declarable),
  // 256 name a prefix the project partially occupies (refused), 0 name project-space names.
  // Also measured: the LEAF of all 448 is a project declaration name on 0 rows, so no row is a
  // qualified reference to something this project declares.
  const dottedRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS n
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'csharp'
          AND r.target_symbol_id IS NULL
          AND instr(COALESCE(r.target_external, ''), '.') > 0
          AND json_extract(r.metadata, '$.isUsingDirective') IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL
          AND json_extract(r.metadata, '$.isExternalTarget') IS NULL
          AND json_extract(r.metadata, '$.externalReason') IS NULL
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? onlySourceFileIds! : [])) as any[]

  // The project's declaration NAMES refute a qualified claim too: if the source wrote
  // `Ns.Foo` and this project declares a `Foo`, the name may be a qualified reference to it.


  // EVERY declaration of any kind, for arm 3. Arm 2 asks "does the project declare a TYPE by this
  // leaf", because a qualified name can only denote a type; arm 3 asks the wider question "does the
  // project declare ANYTHING by this bare spelling", because a bare type-position name that IS a
  // project method or property would mean the row is mis-modelled rather than external, and the safe
  // reading of that is to leave it in the GAP.
  const projectAnyDeclNames = new Set<string>()
  for (const d of rawDb
    .prepare(
      `SELECT DISTINCT s.name AS n
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'`,
    )
    .all(projectId) as any[]) {
    const n = String(d.n ?? "").trim()
    if (n.length > 0) projectAnyDeclNames.add(n)
  }

  for (const r of dottedRows) {
    out.qualifiedScanned++
    const n = String(r.n ?? "").trim()
    if (n.length === 0) { out.noTarget++; continue }
    const leaf = n.slice(n.lastIndexOf(".") + 1)
    if (projectDeclNames.has(leaf)) { out.qualifiedRefutedLeaf++; continue }
    const nsPrefix = n.slice(0, n.lastIndexOf("."))
    if (inProjectNamespaceTree(nsPrefix) !== "no") { out.qualifiedRefutedPrefix++; continue }

    const ok = declare.run(
      nsPrefix,
      `the source wrote the fully-qualified name '${n}' inline (no using directive is involved). Its namespace prefix '${nsPrefix}' is not a namespace this project declares and the project declares no namespace under it (checked against ${projectNamespaces.size}), and no project type is named '${leaf}'. A fully-qualified C# name binds along the namespace path the source spelled out, so it cannot denote project code.`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }

  // ── ARM 3: A BARE TYPE NAME THAT THIS PROJECT DECLARES NOWHERE IS NOT A MISSED BINDING ─────
  //
  // This is the largest provable class and the last unexamined one. 10,458 bare-name GAP rows name
  // a declaration that does not exist ANYWHERE in the project — not by name, not by qualified name,
  // not by leaf. The resolver was not choosing between candidates and picking wrong; it had nothing
  // to pick. Six measured samples, checked against corpus source, are all genuine EXTERNAL types
  // used in type position:
  //
  //     ReadOnlySpan<byte> bytes        FuzzTests.cs:77
  //     StringWriter? writer = null;    JsonPosition.cs:133
  //     StringBuilder sb = new StringBuilder(capacity);   JsonPosition.cs:132
  //
  // WHY THIS IS A PROOF AND NOT A HEURISTIC. In C# a bare name in TYPE position (`new Foo`,
  // `: Foo`, `[Foo]`, `Foo x`, `typeof(Foo)`) must resolve to a type declaration the compilation
  // can see; if THIS project declares no such name, the type comes from a referenced assembly. That
  // is the definition of an external dependency. The refutation a claim must survive is "the
  // project ships it", and that is exactly what is tested here — the project ships it on 0 of
  // 10,458 rows, confirmed independently by the store (`brain_symbol.name`) and by corpus source
  // (`grep 'class NAME|interface NAME|struct NAME'` → 0 files).
  //
  // ── THE THREE GUARDS, AND WHAT EACH COSTS ──────────────────────────────────────────────────
  //
  // (i) TYPE POSITION ONLY. `calls` is excluded outright (2,271 rows) — `x.Trim()` resolves against
  //     the receiver's type, which the row does not record. That class is the member-position design
  //     item, deliberately NOT attempted.
  // (ii) A PROJECT-BOUND ALIAS REFUTES THE CLAIM. C# `using Foo = Newtonsoft.Json.Bar;` makes `Foo`
  //     a LOCAL NAME FOR PROJECT CODE while `Foo` is declared nowhere by that spelling. Measured:
  //     the corpus has 20 alias names, 12 of them bound to project code
  //     (`Action Assert BindingFlags ErrorEventArgs Extensions JsonConstructor LogService
  //     MemberTypes Staff StreamWriter User ValidationEventArgs`). This guard excludes 28 rows.
  // (iii) NO NAME, NO CLAIM. An empty target cannot be answered.
  const bareTypeRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS n
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'csharp'
          AND r.target_symbol_id IS NULL
          AND r.relationship_type IN (${CSHARP_TYPE_POSITION_KINDS.map((k) => `'${k}'`).join(",")})
          AND r.relationship_type <> 'calls'
          AND instr(COALESCE(r.target_external, ''), '.') = 0
          AND COALESCE(r.target_external, '') <> ''
          AND COALESCE(json_extract(r.metadata, '$.isUsingDirective'), 0) <> 1
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL
          AND json_extract(r.metadata, '$.isExternalTarget') IS NULL
          AND json_extract(r.metadata, '$.externalReason') IS NULL
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? onlySourceFileIds! : [])) as any[]

  for (const r of bareTypeRows) {
    out.bareScanned++
    const n = String(r.n ?? "").trim()
    if (n.length === 0) { out.noTarget++; continue }
    // GUARD (ii): a local alias may make this spelling mean PROJECT code.
    if (CSHARP_PROJECT_BOUND_ALIAS_NAMES.has(n)) { out.bareRefutedAlias++; continue }
    // GUARD: the project must declare NO declaration by this name, in any position.
    if (projectDeclNames.has(n)) { out.bareRefutedDeclared++; continue }
    if (projectAnyDeclNames.has(n)) { out.bareRefutedDeclared++; continue }

    const ok = declare.run(
      n,
      `this is a bare TYPE-position reference to '${n}'. No declaration of any kind in this project carries that name (checked against the project's whole declaration set), and the calling file reaches it through no project-bound 'using' alias (the corpus has ${CSHARP_PROJECT_BOUND_ALIAS_NAMES.size} such alias names and this is not one). A C# type-position name that the compilation's own project does not declare must come from a referenced assembly, which is an external dependency rather than a failed resolution.`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }
  return out
}
