/**
 * SHARED CORE for the "is a resolved row actually correct?" verification pass.
 *
 * WHY THIS EXISTS. Every number this campaign has produced treats `target_symbol_id IS NOT NULL`
 * as "resolved". Nothing ever checks the target is the RIGHT symbol. We know that is not
 * theoretical: JS bound `this.hours()` to an unrelated module's `hours` VARIABLE at confidence
 * 1.0; Go bound a bare `Merge()` to a file declaring no `Merge`; Java called a project enum an
 * external package. The store called all of them resolved.
 *
 * Each lane verifies its own language, because only that lane knows what "this line refers to
 * that symbol" looks like in its syntax. This file supplies the parts that must be IDENTICAL
 * across lanes so the final table is comparable:
 *
 *   1. the receipt discipline (a query that touches N rows is not a census of the table)
 *   2. the four-way outcome and its exact meaning
 *   3. the row-selection query, which must NOT silently measure a minority
 *
 * THE FOUR OUTCOMES — the distinction is the whole point:
 *   OK            the source line can only mean the bound target
 *   WRONG         the source line refers to something else (this is the finding)
 *   UNVERIFIABLE  the line exists but cannot decide it (be honest; this is not a pass)
 *   NO_SOURCE     no readable source at the row's line (index/tree drift; not a verdict)
 *
 * A verifier that cannot produce WRONG is not a verifier. Every lane MUST seed a known-wrong row
 * and show its checker goes RED on it before reporting any table.
 */
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"

export type Verdict = "OK" | "WRONG" | "UNVERIFIABLE" | "NO_SOURCE"

export interface ResolvedRow {
  id: string
  relType: string
  line: number | null
  sourcePath: string | null
  sourceAbsPath: string | null
  sourceName: string | null
  targetName: string | null
  targetKind: string | null
  targetPath: string | null
  targetLine: number | null
  targetExternal: string | null
}

export interface TypeTally {
  resolved: number
  OK: number
  WRONG: number
  UNVERIFIABLE: number
  NO_SOURCE: number
}

/** One line of source, 1-indexed, or null when the file/line does not exist. */
export function sourceLine(r: ResolvedRow, cache?: Map<string, string[]>): string | null {
  const p = r.sourceAbsPath
  if (!p) return null
  let lines = cache?.get(p)
  if (!lines) {
    try { lines = readFileSync(p, "utf8").split("\n") } catch { return null }
    cache?.set(p, lines)
  }
  if (!r.line || r.line < 1 || r.line > lines.length) return null
  return lines[r.line - 1] ?? null
}

/**
 * The row set to verify: every row the store calls RESOLVED, for one project.
 *
 * NO JOIN THROUGH `source_symbol_id` IS USED HERE, and that is deliberate. That column is NULL
 * for a large share of rows (22,359 of 35,695 on one JS store; 8,133 of 10,322 on the rows this
 * check most cares about), so a JOIN would silently measure a minority while reporting a
 * population - the bug that produced a 25x-wrong number in this campaign. LEFT JOINs keep every
 * row and let the caller see how many could not be attributed.
 */
export function loadResolvedRows(db: Database.Database, projectId: string, relTypes?: string[]): ResolvedRow[] {
  const filter = relTypes && relTypes.length > 0
    ? `AND r.relationship_type IN (${relTypes.map(() => "?").join(",")})`
    : ""
  const sql = `
    SELECT r.id AS id, r.relationship_type AS relType, r.line_number AS line,
           sf.relative_path AS sourcePath, sf.path AS sourceAbsPath, ss.name AS sourceName,
           ts.name AS targetName, ts.symbol_type AS targetKind,
           tf.relative_path AS targetPath, ts.line_start AS targetLine,
           r.target_external AS targetExternal
      FROM brain_relationship r
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      LEFT JOIN brain_file   sf ON sf.id = ss.file_id
      LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      LEFT JOIN brain_file   tf ON tf.id = ts.file_id
     WHERE r.project_id = ?
       AND r.target_symbol_id IS NOT NULL
       ${filter}`
  const args: unknown[] = relTypes && relTypes.length > 0 ? [projectId, ...relTypes] : [projectId]
  return db.prepare(sql).all(...args) as ResolvedRow[]
}

/** The receipt every reported number must carry. */
export function receipt(db: Database.Database, projectId: string, relTypes?: string[]) {
  const filter = relTypes && relTypes.length > 0
    ? `AND relationship_type IN (${relTypes.map(() => "?").join(",")})`
    : ""
  const args: unknown[] = relTypes && relTypes.length > 0 ? [projectId, ...relTypes] : [projectId]
  const g = (sql: string) => (db.prepare(sql).get(...args) as any)?.c ?? 0
  return {
    tableRows: (db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?").get(projectId) as any).c,
    resolved: g(`SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NOT NULL ${filter}`),
    /** Rows the verification can attribute to a readable source file at all. */
    attributable: g(`SELECT COUNT(*) c FROM brain_relationship r
      JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL ${filter.replace(/relationship_type/g, "r.relationship_type")}`),
  }
}

export function tally(rows: ResolvedRow[], verdicts: Map<string, Verdict>): Record<string, TypeTally> {
  const out: Record<string, TypeTally> = {}
  for (const r of rows) {
    const t = (out[r.relType] ??= { resolved: 0, OK: 0, WRONG: 0, UNVERIFIABLE: 0, NO_SOURCE: 0 })
    t.resolved++
    const v = verdicts.get(r.id)
    if (v) t[v]++
  }
  return out
}

export function printTable(lang: string, tallies: Record<string, TypeTally>) {
  const types = Object.keys(tallies).sort((a, b) => tallies[b].resolved - tallies[a].resolved)
  const pad = (s: string | number, n: number) => String(s).padEnd(n)
  console.log(`\n=== ${lang}: is "resolved" TRUE? ===`)
  console.log(pad("type", 14) + pad("resolved", 10) + pad("OK", 10) + pad("WRONG", 8) + pad("UNVER", 8) + pad("NOSRC", 8) + "wrong%")
  let tr = 0, tw = 0, tk = 0, tu = 0
  for (const ty of types) {
    const t = tallies[ty]
    tr += t.resolved; tw += t.WRONG; tk += t.OK; tu += t.UNVERIFIABLE
    const pct = t.resolved ? ((100 * t.WRONG) / t.resolved).toFixed(1) + "%" : "-"
    console.log(pad(ty, 14) + pad(t.resolved, 10) + pad(t.OK, 10) + pad(t.WRONG, 8) + pad(t.UNVERIFIABLE, 8) + pad(t.NO_SOURCE, 8) + pct)
  }
  console.log(pad("TOTAL", 14) + pad(tr, 10) + pad(tk, 10) + pad(tw, 8) + pad(tu, 8))
  if (tr > 0) console.log(`WRONG = ${tw} of ${tr} resolved rows (${((100 * tw) / tr).toFixed(2)}%)`)
}
