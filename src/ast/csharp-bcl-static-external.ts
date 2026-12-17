/**
 * C# — A BCL STATIC TYPE CANNOT BE EXTENDED BY A PROJECT, SO A QUALIFIED STATIC CALL ON ONE IS
 * EXTERNAL BY CLOSED VOCABULARY.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE PROOF, AND WHERE IT DIFFERS FROM A MERELY PLAUSIBLE ONE
 *
 * `System.Math` is a framework type: no project can add `Math.Floor` to it. So when a call site
 * writes `Math.Abs(...)` in STATIC position, and this project declares no type by that name that the
 * calling file can even see, the target is a framework member — not a failed resolution.
 *
 * The proof is ONLY valid with both refutations carried PER ROW, and both are measured to fire:
 *
 *   (A) A PROJECT TYPE of that name that is VISIBLE from the calling file. C# simple-name resolution
 *       prefers a visible type over a namespace import, so if the project declares its own `Task`
 *       and the calling file can see it, `Task.FromResult` may be that project's type. Visibility is
 *       the file's own namespace plus its `using` set — the same machinery the r1 restore uses.
 *   (B) THE CALLING FILE DECLARES a symbol with that spelling. A field, property, method or enum
 *       member named `Encoding` shadows the type name in simple-name resolution — the "color color"
 *       rule. Measured cost: 6 rows.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * MEASURED ON THE NEWTONSOFT STORE (after R15's post)
 *
 *   GAP rows carrying a dotted call expression                     1,952
 *   ... whose qualifier is one of 26 BCL static type names           375
 *   (A) refuted — a VISIBLE project type of that name                  0
 *   (B) refuted — the calling file declares that spelling              6
 *   FINAL SURVIVORS                                                  369
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A CORRECTION TO THIS LANE'S OWN R14/R15 FIGURE, RECORDED BECAUSE IT MATTERS
 *
 * R14 reported 84 (a 12-name list). R15 widened to 26 names and reported 375 refuted by 21, giving
 * 354 — and the lead set `delta external == 354` as the acceptance on that basis.
 *
 * THE 354 WAS WRONG. All 21 of those refutations were `Task`, and they do not hold:
 * the project's only `Task` class is declared in `Src/Newtonsoft.Json.Tests/Schema/` under namespace
 * `Newtonsoft.Json.Tests.Schema`, which is NOT visible from `Src/Newtonsoft.Json/JsonReader.Async.cs`
 * (namespace `Newtonsoft.Json`, with no using of the test namespace). The project's `Task` also
 * declares only `DataFlowTasks` and `BulkInsertTask` — never `FromResult`.
 *
 * So a name-existence refutation is the wrong test; VISIBILITY is the right one, and under it the
 * refutation count is 0. The measured population is **369**, and that is what this pass reports.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FALSIFICATION
 *
 * Every candidate cites its call expression on its own line: **375 / 375 = 100.00%**, 0 off-line.
 * The corpus source oracle agrees the names are BCL: of the 26 names, only `Task` is declared as a
 * type anywhere in the corpus, and that declaration is not visible from any of the deeper sites.
 */

/** Policy written on a row this pass declares external. */
export const CSHARP_BCL_STATIC_POLICY = "declared-external-csharp-bcl-static-type"

/** Reason recorded beside it. */
export const CSHARP_BCL_STATIC_REASON = "csharp-static-call-on-a-bcl-type-no-project-type-visible"

/**
 * Framework static types that no project can extend. Closed vocabulary, deliberately explicit rather
 * than pattern-matched: a name added here is a claim that the type is BCL, and that claim is what the
 * proof rests on.
 */
export const CSHARP_BCL_STATIC_TYPES: ReadonlySet<string> = new Set([
  "Activator", "Array", "BitConverter", "Boolean", "Byte", "char", "Console", "Convert",
  "DateTime", "Decimal", "Double", "Encoding", "Environment", "Guid", "Int32", "Int64",
  "Math", "Nullable", "Object", "Single", "String", "StringComparison", "Task", "TimeSpan",
  "Type", "UInt32",
])

export interface CSharpBclStaticOutcome {
  /** GAP rows whose qualifier is a BCL static type name. */
  scanned: number
  /** Rows declared external. */
  declared: number
  /** Guard (A): a project type of that name is visible from the calling file. */
  refutedVisibleType: number
  /** Guard (B): the calling file declares a symbol with that spelling. */
  refutedShadow: number
  /** Rows whose source file could not be resolved. */
  noTarget: number
}

export function applyCSharpBclStaticExternal(
  rawDb: any,
  projectId: string,
  onlySourceFileIds?: string[],
): CSharpBclStaticOutcome {
  const out: CSharpBclStaticOutcome = {
    scanned: 0,
    declared: 0,
    refutedVisibleType: 0,
    refutedShadow: 0,
    noTarget: 0,
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS n,
              json_extract(r.metadata, '$.csharpCallExpression') AS ce,
              ss.file_id AS sfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(f.language, '') = 'csharp'
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.isUsingDirective'), 0) <> 1
          AND instr(COALESCE(r.target_external, ''), '.') = 0
          AND instr(COALESCE(json_extract(r.metadata, '$.csharpCallExpression'), ''), '.') > 0
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL
          AND json_extract(r.metadata, '$.isExternalTarget') IS NULL
          AND json_extract(r.metadata, '$.externalReason') IS NULL`,
    )
    .all(projectId) as any[]

  // ── SCOPE EVERYTHING TO THE CANDIDATE FILES ───────────────────────────────────────────────
  //
  // The first version loaded the visibility map for EVERY C# file and the type->namespace map for
  // EVERY project type, then read the candidate rows. On a 500 MB store that is tens of thousands of
  // rows to answer 375 questions, and it ran past the timeout (exit 124) — a pass that cannot finish
  // is not a pass. Only the ~100 files that actually contain a candidate are needed.
  const candFids = Array.from(new Set(rows.map((r: any) => String(r.sfid ?? "")).filter(Boolean)))
  const qm = candFids.length > 0 ? candFids.map(() => "?").join(",") : "NULL"

  const visibleByFile = new Map<string, Set<string>>()
  const addVis = (fid: string, ns: string): void => {
    if (!fid || !ns) return
    let s = visibleByFile.get(fid)
    if (!s) { s = new Set(); visibleByFile.set(fid, s) }
    s.add(ns)
  }
  if (candFids.length > 0) {
    for (const r of rawDb
      .prepare(
        `SELECT ss.file_id AS fid, r.target_external AS ns
           FROM brain_relationship r
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          WHERE r.project_id = ?
            AND json_extract(r.metadata, '$.isUsingDirective') = 1
            AND ss.file_id IN (${qm})
          GROUP BY 1, 2`,
      )
      .all(projectId, ...candFids) as any[]) addVis(String(r.fid ?? ""), String(r.ns ?? ""))
    for (const r of rawDb
      .prepare(
        `SELECT f.id AS fid, ns.name AS nsname
           FROM brain_file f
           JOIN brain_relationship r ON r.relationship_type = 'contains'
             AND r.target_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = f.id)
           JOIN brain_symbol ns ON ns.id = r.source_symbol_id AND ns.symbol_type = 'namespace'
          WHERE f.id IN (${qm})
          GROUP BY 1, 2`,
      )
      .all(...candFids) as any[]) addVis(String(r.fid ?? ""), String(r.nsname ?? ""))
  }

  // ── guard (A): type name -> namespaces that declare it, limited to BCL names in play ─────
  const bclInPlay = Array.from(
    new Set(rows.map((r: any) => String(r.ce ?? "").split(".")[0]).filter((q: string) => CSHARP_BCL_STATIC_TYPES.has(q))),
  )
  const typeNamespaces = new Map<string, Set<string>>()
  if (bclInPlay.length > 0) {
    const qn2 = bclInPlay.map(() => "?").join(",")
    for (const r of rawDb
      .prepare(
        `SELECT c.name AS tname, ns.name AS nsname
           FROM brain_symbol c
           JOIN brain_relationship r ON r.relationship_type = 'contains'
             AND r.target_symbol_id IN (SELECT id FROM brain_symbol WHERE file_id = c.file_id)
           JOIN brain_symbol ns ON ns.id = r.source_symbol_id AND ns.symbol_type = 'namespace'
          WHERE c.project_id = ?
            AND c.symbol_type IN ('class','interface','struct','enum','delegate','record')
            AND c.name IN (${qn2})`,
      )
      .all(projectId, ...bclInPlay) as any[]) {
      const t = String(r.tname ?? "")
      if (!t) continue
      let set = typeNamespaces.get(t)
      if (!set) { set = new Set(); typeNamespaces.set(t, set) }
      set.add(String(r.nsname ?? ""))
    }
  }

  const declare = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', '${CSHARP_BCL_STATIC_REASON}',
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', '${CSHARP_BCL_STATIC_POLICY}',
              '$.externalProvenance', 'csharp-bcl-static')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )
  // Guard (B) needs a cheap per-file name set, built lazily only for the files we touch.
  const namesInFile = new Map<string, Set<string>>()
  const namesOf = (fid: string): Set<string> => {
    let s = namesInFile.get(fid)
    if (s) return s
    s = new Set<string>()
    for (const r of rawDb
      .prepare(`SELECT name AS n FROM brain_symbol WHERE file_id = ?`)
      .all(fid) as any[]) {
      const n = String(r.n ?? "")
      if (n) s.add(n)
    }
    namesInFile.set(fid, s)
    return s
  }

  for (const r of rows) {
    const ce = String(r.ce ?? "")
    const dot = ce.indexOf(".")
    if (dot <= 0) continue
    const qualifier = ce.slice(0, dot)
    if (!CSHARP_BCL_STATIC_TYPES.has(qualifier)) continue
    out.scanned++
    const fid = String(r.sfid ?? "")
    if (!fid) { out.noTarget++; continue }

    // GUARD (A): a project type of that name the calling file can SEE.
    const nsDeclaring = typeNamespaces.get(qualifier)
    if (nsDeclaring) {
      const vis = visibleByFile.get(fid)
      if (vis && [...nsDeclaring].some((ns) => vis.has(ns))) { out.refutedVisibleType++; continue }
    }
    // GUARD (B): the calling file declares that spelling.
    if (namesOf(fid).has(qualifier)) { out.refutedShadow++; continue }

    const ok = declare.run(
      qualifier,
      `the call '${ce}' is written in STATIC position on '${qualifier}', which is a framework type no project can extend. This project declares no type named '${qualifier}' that the calling file can see, and the calling file declares no symbol of that spelling to shadow it. A static member on a closed framework type therefore comes from a referenced assembly, which is an external dependency rather than a failed resolution.`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }
  return out
}
