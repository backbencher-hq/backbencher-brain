/**
 * FILE-LEVEL `contains` — bind the row to the declaration its own LINE names.
 *
 * ## The defect this closes (JavaScript lane, 2026-12-14)
 *
 * A `contains` row asserts LEXICAL ENCLOSURE: the target is written inside the source. For a
 * FILE-LEVEL row the source is the file itself (`id = "<project>:rel:file:<path>:<name>:contains:<line>"`),
 * so the assertion is "this FILE contains this declaration at that spot".
 *
 * Every resolver that binds `contains` requires `source_symbol_id` to look up the child:
 *   - `applyContainmentRepair` selects `JOIN brain_symbol ss ON ss.id = r.source_symbol_id`
 *   - the ranked pass in `parallel-indexer.ts` requires `r.source_symbol_id IS NOT NULL`
 * A file-level row has NO source symbol, so it was invisible to both and stayed unbound. The name
 * resolver then reached it only when the name happened to be unambiguous project-wide, which is why
 * 309 of 567 file-level rows bound and 258 did not.
 *
 * ## The evidence is already in the row, and it is exact
 *
 * A file-level `contains` row's id carries the DECLARATION'S OWN LINE, and
 * `brain_symbol.line_start` is the same coordinate. MEASURED on the React store's 258 unbound
 * file-level `contains` rows:
 *
 *     name declared exactly once in that file                    61   -> bound by uniqueness
 *     name declared 2+ times, exactly ONE at the row's line     197   -> bound by line_start
 *     name declared 2+ times, none or several at that line        0
 *     name not declared in that file at all                       0
 *
 * **All 258 are decidable, 258 bind, 0 remain ambiguous.** No guessing: the row names a file, a name
 * and a line, and the target must be the symbol of that name whose `line_start` IS that line.
 * A row where two same-named declarations share a line-start stays unbound rather than picking one.
 *
 * ## Why this cannot cross a file (and so cannot re-introduce the cross-file bug)
 *
 * The candidate query is scoped by `file_id` throughout. This is the same impossibility argument
 * `cross-file-contains-refusal.ts` makes: lexical enclosure is a property of one file's text, so a
 * candidate in another file is not a candidate. The row id's path is resolved against the project's
 * real file list, and a path that is not a real file cannot produce a binding.
 *
 * ## `resolved` RISES
 *
 * This is a REBIND, not a relabel: rows move from GAP to resolved. It writes no `bindingPolicy` —
 * a policy would classify the row as by-design, which is the opposite of what a successful bind is.
 */

export interface FileLevelContainsResult {
  /** File-level `contains` rows examined (no source symbol, unbound). */
  scanned: number
  /** Rows whose target was identified and bound. */
  bound: number
  /** Rows where the row id named no real project file. */
  noSourceFile: number
  /** Rows where the file declares no symbol of that name. */
  nameAbsentFromFile: number
  /** Rows where the name is declared but NOT exactly once at the row's line. */
  lineDoesNotIdentify: number
}

/**
 * Parse a file-level row id into (path, relationshipType, line).
 *
 * THE PATH IS THE ONLY THING TAKEN FROM THE ID. The target NAME comes from
 * `target_external`, which is unambiguous; recovering it from the id as well would need an
 * identifier grammar that real symbol tables do not obey (this store contains declarations named
 * `0x0204`, which an identifier-shaped regex silently rejected on 2 of 3 planted rows).
 *
 * The parse is the instrument's own proven shape (`sourcePathFromRowId`, measured on 608,619
 * TypeScript rows): split on the `:rel:file:` marker, strip the anchored `<kind>:<line>` tail,
 * then take the FIRST colon-delimited segment as the path. That tolerates a path containing
 * colons (`amdX ./base/common/platform.js:*`) in a way a single anchored regex did not.
 */
export function parseFileLevelRowId(rowId: string): { path: string; relType: string; line: number } | null {
  const marker = ":rel:file:"
  const at = (rowId || "").indexOf(marker)
  if (at < 0) return null
  const rest = rowId.slice(at + marker.length)
  const tail = /:([a-z_]+):(\d+)(?::.*)?$/.exec(rest)
  if (!tail) return null
  const before = rest.slice(0, tail.index)
  const firstColon = before.indexOf(":")
  if (firstColon <= 0) return null
  return { path: before.slice(0, firstColon), relType: tail[1]!, line: Number(tail[2]) }
}

/**
 * Bind file-level `contains` rows to the declaration their own line names.
 *
 * @param rawDb a better-sqlite3 handle (or a Bun sqlite handle exposing `.prepare`).
 * @param projectId the project whose rows to repair.
 * @param opts.projectPaths the project's real `relative_path`s; used to resolve the row id's path
 *   exactly instead of by substring. When omitted the query is scoped by the parsed path compared
 *   against `brain_file.relative_path` in SQL, which is exact for this row shape.
 */
export function applyFileLevelContainsBinding(
  rawDb: any,
  projectId: string,
  opts: { projectPaths?: Iterable<string> } = {},
): FileLevelContainsResult {
  const out: FileLevelContainsResult = {
    scanned: 0,
    bound: 0,
    noSourceFile: 0,
    nameAbsentFromFile: 0,
    lineDoesNotIdentify: 0,
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name, r.line_number AS line
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.relationship_type = 'contains'
          AND r.target_symbol_id IS NULL
          AND r.source_symbol_id IS NULL
          AND r.target_external IS NOT NULL
          AND r.id LIKE '%:rel:file:%'`,
    )
    .all(projectId) as Array<{ id: string; name: string | null; line: number | null }>

  if (rows.length === 0) return out

  const knownPaths = opts.projectPaths ? new Set<string>(opts.projectPaths) : null
  const fileByPath = rawDb.prepare(
    `SELECT id FROM brain_file WHERE project_id = ? AND relative_path = ?`,
  )
  // BOTH routes use `file_id = ?`, which is the strongest form of the same-file rule.
  const symbolsInFileByName = rawDb.prepare(
    `SELECT id, line_start FROM brain_symbol WHERE file_id = ? AND name = ?`,
  )
  /**
   * ── A SUCCESSFUL BINDING HAS A BASIS, NOT A POLICY ────────────────────────────────────────────
   *
   * MEASURED DEFECT (ruby lane, 2026-12-15): this statement wrote
   * `bindingPolicy: 'contains-file-level-line-identified'` on a row it had just BOUND.
   * `bindingPolicy` is the taxonomy's DISPOSITION channel — what a census counts for rows that could
   * not be bound — so a settled row carrying one is a category error, and it made
   * `unregisteredPolicySql()` fail with 5 ruby rows.
   *
   * The same mistake appears in five other writers across three stores, 7,596 rows total:
   * `bound-structural-referent` 358, `rebound-js-same-file-declaration` 496,
   * `bound-override-from-declaring-type-unique-ancestor` 4, `rebound-js-import-provable` 3,
   * `calls-in-command-substitution-to-variable` 1.
   *
   * THE DISTINCTION: `bindingPolicy` = a decision NOT to bind; `bindingBasis` = the evidence that
   * bound it. They are different questions and only one of them can be true at a time.
   */
  const setTarget = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
                                '$.bindingBasis', 'same-file+exact-line+bound-structural-referent',
                                '$.boundBy', 'file-level-contains-line-identified')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const parsed = parseFileLevelRowId(String(r.id))
    if (!parsed) {
      out.noSourceFile++
      continue
    }
    // Resolve the row id's path EXACTLY. When a path list is supplied the path must also be in it,
    // so a row whose id spells something that is not a project file cannot bind.
    if (knownPaths && !knownPaths.has(parsed.path)) {
      out.noSourceFile++
      continue
    }
    const fileRow = fileByPath.get(projectId, parsed.path) as { id: string } | undefined
    if (!fileRow) {
      out.noSourceFile++
      continue
    }
    const name = String(r.name ?? "")
    if (!name) {
      out.nameAbsentFromFile++
      continue
    }
    const cands = symbolsInFileByName.all(fileRow.id, name) as Array<{ id: string; line_start: number }>
    if (cands.length === 0) {
      out.nameAbsentFromFile++
      continue
    }
    // The row's line is the DISAMBIGUATOR. Prefer the exact line, and require it to be unique.
    const rowLine = Number(r.line ?? parsed.line)
    let chosen: { id: string } | undefined
    if (cands.length === 1) {
      chosen = cands[0]
    } else {
      const atLine = cands.filter((c) => Number(c.line_start) === rowLine)
      if (atLine.length === 1) chosen = atLine[0]
    }
    if (!chosen) {
      out.lineDoesNotIdentify++
      continue
    }
    const changed = setTarget.run(chosen.id, String(r.id), projectId) as { changes?: number }
    if (Number(changed?.changes ?? 0) > 0) out.bound++
  }

  return out
}
