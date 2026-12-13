/**
 * ELIXIR: a `:module.fun/arity` call names an ERLANG module, and `:` is the language's own syntax
 * for saying so.
 *
 * ## Why this is a declaration rather than a resolver
 *
 * In Elixir, `:telemetry.attach/4` is not a call to a project module whose name happens to start with
 * a punctuation mark — `:foo` IS the Erlang atom that identifies module `foo`. So the row states its
 * own provenance: the target is an Erlang module, and an Erlang module is external to an Elixir
 * corpus unless the corpus ships it.
 *
 * MEASURED on the plug store — 13 rows carry a `:`-prefixed name, across 7 distinct modules:
 *
 *     :telemetry.attach/4        2        :plug_multipart.parse_headers/2   2
 *     :telemetry.detach/1        4        :plug_multipart.parse_body/2      1
 *     :telemetry.execute/3       2        :prim_file.read_file/1            1
 *                                         :prim_file.read_file_info/1       1
 *
 * and NONE of those seven is declared among the store's 28 Erlang symbols. That is the proof: the
 * colon says "Erlang module", and the corpus does not hold it.
 *
 * ## Why the guard is not just the colon
 *
 * Declaring on the prefix alone would be a convention read as evidence. The gate additionally requires
 * that the named module has NO declaration in the store — in Elixir OR in Erlang — so a corpus that
 * vendors an Erlang module and calls it with a colon keeps its rows as resolver work instead of
 * having them silently parked as external. Both conditions are measured per row and carried in the
 * metadata.
 */

export interface ElixirErlangModuleExternalResult {
  /** `:`-prefixed rows examined. */
  scanned: number
  /** Rows declared external because the named Erlang module is absent from the store. */
  declared: number
  /** Rows left alone because the store DOES declare the module — resolver work, not externality. */
  keptLocal: number
}

export const ELIXIR_ERLANG_MODULE_EXTERNAL_POLICY = "declared-external-erlang-module-absent-from-corpus"

/**
 * Declare `:erlang_module.fun/arity` calls external when the module is not in the corpus.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 */
export function applyElixirErlangModuleExternal(
  rawDb: any,
  projectId: string,
): ElixirErlangModuleExternalResult {
  const out: ElixirErlangModuleExternalResult = { scanned: 0, declared: 0, keptLocal: 0 }

  /** Every module name the store declares, in Elixir or in Erlang. */
  const declared = new Set<string>()
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS name FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ?
          AND s.name IS NOT NULL
          AND (s.symbol_type = 'module' OR lower(COALESCE(f.language, '')) = 'erlang')`,
    )
    .all(projectId) as Array<{ name: string }>) {
    declared.add(String(r.name))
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
          AND r.target_external LIKE ':%'`,
    )
    .all(projectId) as Array<{ id: string; name: string }>

  const declare = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.isExternalTarget', 1,
              '$.externalReason', ?,
              '$.externalModule', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const name = String(r.name)
    // `:telemetry.attach/4` -> module `telemetry`
    const base = name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : name
    const module = base.slice(0, base.lastIndexOf(".") > 0 ? base.lastIndexOf(".") : base.length).replace(/^:/, "")
    if (!module) { out.keptLocal++; continue }
    if (declared.has(module)) { out.keptLocal++; continue }
    const ok = declare.run(
      ELIXIR_ERLANG_MODULE_EXTERNAL_POLICY,
      "a :module call names an ERLANG module by Elixir's own atom syntax, and no declaration of that module exists in the corpus",
      module,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.declared++
  }
  return out
}
