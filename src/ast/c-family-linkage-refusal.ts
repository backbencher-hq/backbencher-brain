/**
 * C-FAMILY LINKAGE REFUSALS — three wrong-binding classes that are structural, not heuristic.
 *
 * Each rule rests on a LANGUAGE fact about reachability, so a row it refuses cannot be correct:
 *
 *   P1 (C)   a file-scope `static` function has INTERNAL LINKAGE. It is invisible to every other
 *            translation unit, so a row binding it from another file is wrong by construction.
 *            `src/expire.c:421` binding `mstime()` to `redis-benchmark.c:199`'s `static mstime`
 *            is the example, when `server.h:3459` declares `mstime` publicly.
 *
 *   P2 (C#)  a `private` member is reachable only from inside its declaring TYPE. `partial` types
 *            complicate it: one type carries several fragments, so the owner test must consult
 *            the file's own `declaredTypeNames` as well as the symbol table.
 *
 *   P3 (C)   a `field_access` edge asserts a field READ; a function or method cannot be the field
 *            being read. `src/acl.c:3018` binding `shared.ok` to `intset.c:369`'s
 *            `static void ok(void)`.
 *
 * WHY THESE ARE GATED BY LANGUAGE, AND WHY THAT IS THE MOST IMPORTANT PART
 *
 * `static` is NOT one concept. In C, file-scope `static` means internal linkage. In C#, `static`
 * on a member means a static member, which is callable from anywhere. Applying C's rule to C#
 * withdrew 16,275 LEGITIMATE bindings on the newtonsoft store - `JsonConvert.cs:550
 * public static string SerializeObject` is called right across the assembly.
 *
 * Symmetrically, C `visibility` is not linkage: applying P2 to C flags unrelated locals
 * (`filter`, `tid`, `x`) and would have withdrawn 2,147 legitimate rows.
 *
 * So P1/P3 run only on C files and P2 only on C# files. A careless version of this module is a
 * net loss of 18,000 bindings, which is why the gating is enforced here and not at the call site.
 *
 * InternalsVisibleTo: IVT grants `internal` ONLY, never `private`. Restricting P2 to `private`
 * makes it IVT-safe BY CONSTRUCTION - the 558 bindings that
 * `InternalsVisibleTo("Newtonsoft.Json.Tests")` legitimises are simply never examined. Widening
 * to `internal` would withdraw them.
 *
 * A NAMESPACE CANNOT OWN A PRIVATE MEMBER. The store sometimes attributes a private method to its
 * namespace rather than its class, and an owner that is not a type carries no accessibility, so
 * it cannot establish reachability. Those rows are left BOUND rather than withdrawn: refusing
 * them would rest on a mis-attribution, and this campaign does not withdraw on a guess.
 */

export interface CfsLinkageResult {
  p1CStatic: number
  p2CSharpPrivate: number
  p3FieldToCallable: number
  withdrawn: number
  scanned: number
}

const C_EXTS = `('c','h')`
const CSHARP_EXTS = `('cs')`

export function applyCFamilyLinkageRefusal(rawDb: any, projectId: string): CfsLinkageResult {
  const out: CfsLinkageResult = {
    p1CStatic: 0,
    p2CSharpPrivate: 0,
    p3FieldToCallable: 0,
    withdrawn: 0,
    scanned: 0,
  }

  const langOf = (path: string): string => {
    const i = path.lastIndexOf(".")
    return i < 0 ? "" : path.slice(i + 1).toLowerCase()
  }

  // The target's linkage fact lives on the row we are about to withdraw, so the source side is
  // all we need - and it comes from the ROW ID, never from `source_symbol_id`, which is NULL for
  // 13,085 of the C# store's rows (Hazard 5).
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS rt,
              r.target_symbol_id AS tid,
              r.source_symbol_id AS srcSym,
              CASE WHEN r.id LIKE '%:rel:file:%'
                   THEN substr(r.id, length(r.project_id) + 11,
                               instr(substr(r.id, length(r.project_id) + 11), ':') - 1)
                   ELSE NULL END AS rowSrcPath,
              json_extract(r.metadata, '$.relationshipType') AS innerRt,
              ts.is_static AS tStatic,
              ts.visibility AS tVis,
              ts.symbol_type AS tKind,
              ts.owner_symbol_id AS tOwner,
              tf.relative_path AS tPath,
              sf.relative_path AS symSrcPath,
              ow.symbol_type AS ownerKind,
              ow.name AS ownerName
         FROM brain_relationship r
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file tf ON tf.id = ts.file_id
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         LEFT JOIN brain_file sf ON sf.id = ss.file_id
         LEFT JOIN brain_symbol ow ON ow.id = ts.owner_symbol_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL`,
    )
    .all(projectId) as any[]

  const files = rawDb
    .prepare(`SELECT id, relative_path AS p, metadata FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]
  const fileByRel = new Map<string, { id: string; path: string; declared: Set<string> }>()
  for (const f of files) {
    let declared = new Set<string>()
    try {
      const m = f.metadata ? JSON.parse(String(f.metadata)) : null
      const arr = m?.declaredTypeNames
      if (Array.isArray(arr)) declared = new Set(arr.map(String))
    } catch {}
    fileByRel.set(String(f.p), { id: String(f.id), path: String(f.p), declared })
  }
  const byId = new Map<string, { path: string; declared: Set<string> }>()
  for (const v of fileByRel.values()) byId.set(v.id, { path: v.path, declared: v.declared })

  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.refusedTarget', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    out.scanned++
    // BOTH shapes: a symbol-sourced row carries its file on the source symbol; a file-sourced
    // row (`:rel:file:<path>:...`) carries it in the id. Using only the id form made this pass
    // withdraw 5 rows where the population was 309 - the same "measured a slice" failure this
    // campaign keeps finding, this time in my own guard before it shipped.
    const srcPath = String(r.symSrcPath ?? r.rowSrcPath ?? "")
    const srcFile = fileByRel.get(srcPath)
    if (!srcFile) continue
    const srcLang = langOf(srcPath)
    const tgtPath = String(r.tPath ?? "")
    const tgtLang = langOf(tgtPath)
    const tgtFileId = String(r.tid ?? "")
    // the target's file, for the cross-file test
    const tgtFile = byId.get(tgtFileId) ?? null

    // ── P1 (C only): static in another non-header file has internal linkage ──
    if (C_EXTS.includes(`'${srcLang}'`) || srcLang === "c") {
      if (
        Number(r.tStatic) === 1 &&
        tgtPath !== srcPath &&
        // HEADER MEMBERSHIP DECIDES THE RULE, so an incomplete list withdraws CORRECT bindings -
        // the direction that must never happen. `static inline` in a header is compiled into
        // every translation unit that includes it, so it has external-style visibility and a
        // cross-TU reference to it is legal. A `.c` file is NOT a header: a `static` there is
        // genuinely internal, which is the whole point of the rule.
        //
        // The first version listed only h/hpp/hxx/inl/ipp and missed hh/inc/def/tcc. The go lane
        // found those by auditing every exported-but-unimported symbol in src/ast/ and noticing
        // that the dead `isHeaderPath` in `macro-include-binding.ts` carries a WIDER set than the
        // live rule - a correct rule made unreachable, while live code re-implemented it with a
        // hole. Scoped to true headers only: the canonical set also contains .c/.cpp/.cc, which
        // are include-able but are NOT headers for linkage purposes and must not be excluded.
        !["h", "hpp", "hh", "hxx", "inc", "def", "inl", "ipp", "tcc"].includes(tgtLang) &&
        ["calls", "uses", "references", "instantiates"].includes(String(r.rt))
      ) {
        unbind.run(
          "refused-c-static-internal-linkage",
          "a-file-scope-static-has-internal-linkage-and-is-invisible-to-other-translation-units",
          r.tid,
          r.id,
          projectId,
        )
        out.p1CStatic++
        out.withdrawn++
        continue
      }
      // ── P3 (C only): a field_access edge cannot bind to a callable ──
      if (
        String(r.innerRt ?? "") === "field_access" &&
        ["function", "method", "constructor"].includes(String(r.tKind))
      ) {
        unbind.run(
          "refused-c-field-access-to-callable",
          "a-field-read-cannot-be-the-function-or-method-it-reads",
          r.tid,
          r.id,
          projectId,
        )
        out.p3FieldToCallable++
        out.withdrawn++
        continue
      }
    }

    // ── P2 (C# only): private is reachable only inside its declaring type ──
    if (srcLang === "cs" && tgtLang === "cs") {
      if (String(r.tVis ?? "") !== "private") continue
      if (!r.tOwner) continue
      // the owner must be a TYPE; a namespace carries no accessibility
      if (!["class", "struct", "interface", "record", "enum"].includes(String(r.ownerKind ?? ""))) continue
      if (tgtPath === srcPath) continue
      // reachable if the source file declares the owner (symbol table OR its own fragments)
      const ownerName = String(r.ownerName ?? "")
      const srcDeclared = srcFile.declared.has(ownerName)
      const ownerInSrcFile = files.some(
        (f) => String(f.id) === srcFile.id && false, // symbol-table check handled below
      )
      let ownerDeclaredInSource = srcDeclared
      if (!ownerDeclaredInSource) {
        const hit = rawDb
          .prepare(
            `SELECT 1 FROM brain_symbol ow JOIN brain_file of2 ON of2.id = ow.file_id
              WHERE ow.name = ? AND of2.id = ? LIMIT 1`,
          )
          .get(ownerName, srcFile.id)
        ownerDeclaredInSource = Boolean(hit)
      }
      if (ownerDeclaredInSource) continue
      unbind.run(
        "refused-csharp-private-outside-owner",
        "a-private-member-is-reachable-only-from-inside-its-declaring-type-and-the-source-file-neither-declares-nor-fragments-that-type",
        r.tid,
        r.id,
        projectId,
      )
      out.p2CSharpPrivate++
      out.withdrawn++
    }
  }
  return out
}
