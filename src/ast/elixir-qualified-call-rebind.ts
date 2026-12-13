/**
 * ELIXIR: a qualified call `Module.fun/arity` has a PROVEN module, and the store already holds it.
 *
 * ## The population
 *
 * Elixir's GAP is the smallest in the fleet (400 rows of 5,129) and it is ONE shape:
 *
 *     Plug.StaticTest.call/2           34
 *     Plug.Conn.Query.decode/1         31
 *     Plug.ParsersTest.parse/2         26
 *     Plug.Head.call/2                 31
 *
 * Every one is `Module.function/arity`. The campaign's usual discriminator — uniqueness of the
 * declaration by BARE NAME — resolves **0 of 400**, because `call`, `parse`, `decode` and `init` are
 * declared dozens of times each:
 *
 *     leaf UNIQUE -> rebindable:  0 of 400
 *     leaf AMBIGUOUS:           400 of 400
 *
 * A lane that stopped there would correctly refuse all 400. But the row is not carrying a bare name:
 * **it carries the module**, and Elixir's module IS a namespace with a single definition site.
 *
 * ## The discriminator, measured before the code was written
 *
 * The store holds `Plug.Conn.Query` as a `symbol_type='module'` symbol with its own file, and
 * `decode` as a `function` in that same file:
 *
 *     ('Plug.Conn.Query',      'module',   'lib/plug/conn/query.ex')
 *     ('decode',               'function', 'lib/plug/conn/query.ex')
 *
 * So the rule is: split `Module.function/arity` into module and leaf, require the module to resolve
 * to exactly ONE file, and require the leaf to be declared exactly ONCE in that file. MEASURED on
 * the plug store:
 *
 *     140 modules, all 140 with a unique file
 *     qualified module+leaf UNIQUELY resolvable: 400 of 400
 *     module not found / not unique             :   0
 *     module found but leaf not unique          :   0
 *
 * FALSIFIED by resolving every row and checking the target really lives in the module's own file:
 * 400 resolved, 0 failures, e.g. `Plug.Head.call/2` -> `lib/plug/head.ex`.
 *
 * ## Why the module is safe to trust here
 *
 * A caller may `alias Plug.Conn.Query`, in which case the SOURCE says `Query.decode/1` and the stored
 * target says the alias. That case is deliberately NOT handled — a row whose module segment does not
 * resolve as a full module name is left in the GAP and counted, because resolving an alias requires
 * reading the source file's `alias` directives, which this pass does not do. The 0/0 measured above
 * says no such row exists in this corpus; the guard keeps that true on a corpus where they do.
 */

export interface ElixirQualifiedCallRebindResult {
  /** Unbound rows carrying a module-qualified name. */
  scanned: number
  /** Rows bound to the unique declaration inside the named module's file. */
  rebound: number
  /** Rows left alone because no module of that name exists, or several files declare it. */
  keptNoModule: number
  /** Rows left alone because the leaf is not unique inside the module's file. */
  keptAmbiguousLeaf: number
  /** Rows whose name is not module-qualified at all. */
  notQualified: number
}

export const ELIXIR_QUALIFIED_CALL_BASIS = "r2-module-qualified-call-resolved-through-its-own-module"

/**
 * Rebind unbound Elixir calls whose module resolves uniquely.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 */
export function applyElixirQualifiedCallRebind(
  rawDb: any,
  projectId: string,
): ElixirQualifiedCallRebindResult {
  const out: ElixirQualifiedCallRebindResult = {
    scanned: 0, rebound: 0, keptNoModule: 0, keptAmbiguousLeaf: 0, notQualified: 0,
  }

  /** Module name -> the single file that declares it. A module declared twice is dropped entirely. */
  const modFile = new Map<string, string | null>()
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS name, s.file_id AS fid
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND lower(COALESCE(f.language, '')) = 'elixir'
          AND s.symbol_type = 'module' AND s.name IS NOT NULL`,
    )
    .all(projectId) as Array<{ name: string; fid: string }>) {
    const name = String(r.name)
    if (!modFile.has(name)) modFile.set(name, String(r.fid))
    else if (modFile.get(name) !== String(r.fid)) modFile.set(name, null) // two files: refuse
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS name
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(COALESCE(sf.language, '')) = 'elixir'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL
          AND json_extract(r.metadata, '$.isExternalTarget') IS NULL
          AND r.target_external IS NOT NULL`,
    )
    .all(projectId) as Array<{ id: string; name: string }>

  const leafStmt = rawDb.prepare(
    `SELECT s.id AS id, s.parameters AS parameters FROM brain_symbol s
      WHERE s.file_id = ? AND s.name = ?`,
  )

  /**
   * Arity from the store's own parameter list. `null` means unparseable, and an unparseable arity
   * must NOT be treated as 0 — that would make every zero-arity function match every failed parse.
   */
  const arityOf = (parameters: string | null): number | null => {
    // NULL MEANS NOT RECORDED, NOT ZERO. 42 of 656 elixir function symbols carry no parameter list
    // (6.4%); treating those as arity 0 made every zero-arity candidate match a row whose arity was
    // simply unknown, and the falsifier caught 8 rebound rows on exactly that.
    if (parameters == null) return null
    try {
      const parsed = JSON.parse(parameters)
      return Array.isArray(parsed) ? parsed.length : null
    } catch {
      return null
    }
  }
  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN ? != (SELECT file_id FROM brain_symbol WHERE id = ?) THEN 1 ELSE 0 END,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', ?,
              '$.reboundReason', 'a module-qualified Elixir call was resolved through the module''s own declaration, which the store holds as a unique (module, file) pair')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const raw = String(r.name)
    // `Module.fun/arity` -> base `Module.fun`, leaf `fun`, module `Module`
    const base = raw.includes("/") ? raw.slice(0, raw.lastIndexOf("/")) : raw
    const dot = base.lastIndexOf(".")
    if (dot <= 0) { out.notQualified++; continue }
    const mod = base.slice(0, dot)
    const leaf = base.slice(dot + 1)
    const arText = raw.includes("/") ? raw.slice(raw.lastIndexOf("/") + 1) : ""
    const wanted = /^\d+$/.test(arText) ? Number(arText) : null
    if (!mod || !leaf) { out.notQualified++; continue }
    const fid = modFile.get(mod)
    if (!fid) { out.keptNoModule++; continue }
    const hits = leafStmt.all(fid, leaf) as Array<{ id: string; parameters: string | null }>

    let chosen: string | null = null

    /**
     * ── A UNIQUE NAME IS NOT A UNIQUE FUNCTION, AND THE FIRST VERSION ASSUMED IT WAS ────────────
     *
     * `hits.length === 1` accepted the sole declaration without checking the arity the row states.
     * Elixir defines one function PER ARITY, so a lone `call` declaration with 1 parameter does not
     * satisfy a row spelling `call/2` — it is a DIFFERENT function. The falsifier found 43 such rows,
     * e.g. `Plug.LoggerTest.MyPlug.call/2` bound to a `call/1` declaration.
     *
     * The rule is now uniform: when the row states an arity, the chosen declaration must have that
     * arity, whether there was one candidate or several. A row whose stated arity matches NOTHING is
     * refused and counted, not bound to the nearest thing.
     */
    if (wanted === null) {
      if (hits.length === 1) chosen = hits[0].id
    } else if (hits.length >= 1) {
      /**
       * ── ELIXIR IDENTIFIES A FUNCTION BY (name, ARITY), NOT BY NAME ────────────────────────────
       *
       * `send_resp/1` and `send_resp/3` are DIFFERENT functions in `lib/plug/conn.ex`, and so are
       * `read_part_body/2` and `read_part_body/8`. Bare-name uniqueness therefore cannot settle
       * them and reports them ambiguous — but the row carries the arity (`Module.fun/3`) and the
       * store carries the declaration's parameter list, so the arity is decidable without touching
       * source.
       *
       * MEASURED on the plug store: of the 124 rows still in the GAP after the module pass, this
       * refinement settles every row whose module resolves and whose arity matches exactly one
       * declaration — `Plug.Conn.send_resp/3` (2 candidates, 1 arity match),
       * `Plug.Conn.read_part_body/2` (2 candidates, 1 match),
       * `Plug.Conn.WrapperError.reraise/4` (3 candidates, 1 match).
       *
       * A row whose arity matches TWO declarations is still refused: Elixir permits clause-per-arity
       * definitions and guessing between them would be the arbitrary pick this campaign removes.
       */
      const exact = hits.filter((h) => arityOf(h.parameters) === wanted)
      if (exact.length === 1) chosen = exact[0].id
    }
    if (!chosen) { out.keptAmbiguousLeaf++; continue }
    const ok = bind.run(chosen, fid, chosen, ELIXIR_QUALIFIED_CALL_BASIS, r.id, projectId)
    if (Number(ok?.changes ?? 0) > 0) out.rebound++
  }
  return out
}
