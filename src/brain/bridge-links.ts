/**
 * `brain_bridge_link` — the read surface for the two-plane cross-language model.
 *
 * ## What this is for
 *
 * The bridge contract (`docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`) keeps contract mentions in
 * `brain_bridge_fact` and the pairings between them in `brain_bridge_link`, apart from
 * `brain_relationship`. The writer is `pairStoredBridgeFacts` (`src/ast/bridge-pairing.ts`);
 * before this module nothing in `src/` read the link table, so the plane was only usable by a
 * hand-written SQL query. This is the one query door a consumer needs.
 *
 * ## Why the link's own columns, and not a join back to the facts
 *
 * A link already carries everything a reader needs to show the hand-off: mechanism, contract
 * key, both endpoint languages, and cardinality. Joining `brain_bridge_fact` would add the
 * fact-level detail (witness, file, line), but it would also let a reader believe a link can
 * outlive its facts — the pairing pass re-derives project-wide, so a reader that wants the
 * evidence should query `brain_bridge_fact` by the ids this module returns, and a link whose
 * facts have gone is a stale row the writer is expected to replace.
 *
 * ## Bounds are declared, never silent
 *
 * The table is bounded by the number of distinct cross-language hand-offs a project actually
 * has (small — tens to hundreds, not the six-figure scale of `brain_relationship`). The
 * optional `limit` is still honoured and reported through `truncated`/`totalCount`, so a page
 * is never mistaken for the whole set. Filters are applied in SQL before the limit, so a
 * mechanism filter returns the project's links for that mechanism rather than a filtered slice
 * of the newest N.
 */

/** One stored cross-language link: two bridge facts joined on a contract key. */
export interface BridgeLinkRow {
  id: string
  mechanism: string
  /** The shared contract key (route method+path, ABI name, channel+method, …), when the
   *  mechanism pairs on one. A self-pair link (spawn, import, generated artifact) has the
   *  writer's synthesized key. */
  contractKey: string | null
  defineFactId: string
  requestFactId: string
  defineLanguage: string | null
  requestLanguage: string | null
  /** `1:1` when one cross-family pair shares the key; `M:N` when several do. */
  cardinality: string
  timeCreated: number
  timeUpdated: number
}

export interface BridgeLinkQueryOptions {
  /** Filter by mechanism (e.g. `http-contract`, `ffi`, `subprocess`, `generated-code`). */
  mechanism?: string
  /** Filter to links where either side is this language family (case-insensitive). */
  language?: string
  /** Maximum rows returned. Omitted = every matching row. Values < 1 are refused (not clamped). */
  limit?: number
}

export interface BridgeLinkQueryResult {
  links: BridgeLinkRow[]
  /** True when `limit` cut the returned page; `totalCount` is always the full matching set. */
  truncated: boolean
  totalCount: number
  /** True when the store was searched; false when the table is absent (older store, minimal
   *  schema) — a caller can tell "no links" from "nothing to read". */
  storeReadable: boolean
  /** Present only when the query could not run. */
  unavailable?: string
}

type RawDb = {
  prepare(sql: string): { all(...params: unknown[]): unknown[]; get(...params: unknown[]): unknown }
}

const SELECT_COLUMNS = `id, mechanism, contract_key, define_fact_id, request_fact_id,
       define_language, request_language, cardinality, time_created, time_updated`

function rowToLink(row: any): BridgeLinkRow {
  return {
    id: String(row.id),
    mechanism: String(row.mechanism),
    contractKey: row.contract_key ?? null,
    defineFactId: String(row.define_fact_id),
    requestFactId: String(row.request_fact_id),
    defineLanguage: row.define_language ?? null,
    requestLanguage: row.request_language ?? null,
    cardinality: String(row.cardinality ?? ""),
    timeCreated: Number(row.time_created ?? 0),
    timeUpdated: Number(row.time_updated ?? 0),
  }
}

/**
 * Query the cross-language links of one project.
 *
 * Accepts a `better-sqlite3` handle (raw or wrapped) — the same shape every `brain/*` module
 * reads through. Never throws for a data reason: a missing table or a failed statement is
 * reported through `storeReadable: false` / `unavailable`, so a reader can tell "no links
 * exist" from "the store could not be read".
 */
export function getBridgeLinks(
  rawDb: RawDb,
  projectId: string,
  options: BridgeLinkQueryOptions = {},
): BridgeLinkQueryResult {
  const empty: BridgeLinkQueryResult = { links: [], truncated: false, totalCount: 0, storeReadable: false }
  const limit = options.limit
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    return { ...empty, storeReadable: false, unavailable: `limit must be a positive integer (got ${JSON.stringify(limit)})` }
  }

  const where: string[] = ["project_id = ?"]
  const args: unknown[] = [projectId]
  if (typeof options.mechanism === "string" && options.mechanism.trim() !== "") {
    where.push("mechanism = ?")
    args.push(options.mechanism.trim().toLowerCase())
  }
  if (typeof options.language === "string" && options.language.trim() !== "") {
    const lang = options.language.trim().toLowerCase()
    where.push("(lower(COALESCE(define_language,'')) = ? OR lower(COALESCE(request_language,'')) = ?)")
    args.push(lang, lang)
  }
  const whereSql = where.join(" AND ")

  try {
    const total = Number(
      (rawDb.prepare(`SELECT COUNT(*) AS c FROM brain_bridge_link WHERE ${whereSql}`).get(...args) as any)?.c ?? 0,
    )
    const rows = (
      limit !== undefined
        ? rawDb
            .prepare(
              `SELECT ${SELECT_COLUMNS} FROM brain_bridge_link
                WHERE ${whereSql}
                ORDER BY mechanism, contract_key, id
                LIMIT ?`,
            )
            .all(...args, limit)
        : rawDb
            .prepare(
              `SELECT ${SELECT_COLUMNS} FROM brain_bridge_link
                WHERE ${whereSql}
                ORDER BY mechanism, contract_key, id`,
            )
            .all(...args)
    ) as any[]
    const links = rows.map(rowToLink)
    return {
      links,
      truncated: limit !== undefined && total > links.length,
      totalCount: total,
      storeReadable: true,
    }
  } catch (err: any) {
    // A store without `brain_bridge_link` is an OLDER store, not an error to throw: the caller
    // asked a question about a plane that does not exist in that schema yet.
    const message = String(err?.message ?? err)
    return {
      links: [],
      truncated: false,
      totalCount: 0,
      storeReadable: false,
      unavailable: message.toLowerCase().includes("no such table") ? "the store has no brain_bridge_link table (older schema)" : message,
    }
  }
}

/** Per-mechanism counts for one project — the census a caller needs to show "no link is a
 *  name-resolution guess" alongside what each mechanism produced. */
export function getBridgeLinkCounts(
  rawDb: RawDb,
  projectId: string,
): { byMechanism: Record<string, number>; total: number; storeReadable: boolean; unavailable?: string } {
  try {
    const rows = rawDb
      .prepare(`SELECT mechanism, COUNT(*) AS c FROM brain_bridge_link WHERE project_id = ? GROUP BY mechanism ORDER BY mechanism`)
      .all(projectId) as Array<{ mechanism: string; c: number }>
    const byMechanism: Record<string, number> = {}
    let total = 0
    for (const r of rows) {
      const n = Number(r.c ?? 0)
      byMechanism[String(r.mechanism)] = n
      total += n
    }
    return { byMechanism, total, storeReadable: true }
  } catch (err: any) {
    const message = String(err?.message ?? err)
    return {
      byMechanism: {},
      total: 0,
      storeReadable: false,
      unavailable: message.toLowerCase().includes("no such table") ? "the store has no brain_bridge_link table (older schema)" : message,
    }
  }
}
