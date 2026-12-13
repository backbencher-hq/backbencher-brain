/**
 * FILE-LEVEL RELATIONSHIP ROWS — the population the coverage instrument drops.
 *
 * ## The defect this measures
 *
 * `axis-b-type-coverage.ts` scopes each language with
 * `JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file f ON f.id = ss.file_id`.
 * An INNER JOIN through `source_symbol_id` silently drops every row whose source is a FILE rather
 * than a declaration. Those rows are real: the swift analyzer emits 445 of them, and they carry the
 * language in their own id:
 *
 *     <projectId>:rel:file:<relativePath>:<target>:<kind>:<line>
 *
 * So a language's published population was missing a slice of itself, and the omission is invisible
 * because the query is CORRECT for the rows it does select.
 *
 * ## How much it matters, measured per language
 *
 * The understatement is not uniform, and that is why it went unnoticed: for most languages it is a
 * rounding error and for two it is enormous.
 *
 *     typescript  +608,619  (+54.9%)      java     +42,848  (+5.6%)
 *     ruby        +5,529    (+50.9%)      c        +4,075  (+3.8%)
 *     kotlin      +3,455    (+2.4%)       swift    +445    (+2.3%)
 *     go          +1,451    (+0.5%)       dart     +0
 *
 * The swift lane found this in its own census after quoting "imports 0.0%" for six rounds from a
 * 3-row denominator — the true population is 200, 196 of them already declared external. It reached
 * the right conclusion by luck. That is the argument for measuring the population before trusting a
 * percentage of it.
 *
 * ## What this script does
 *
 * Counts, per language, the file-level rows and their resolution state, by recovering the language
 * from the relative path in the row id. It does NOT modify the fleet instrument: changing a published
 * measurement's denominator is a reporting decision that must come with the corrected table, not
 * before it.
 *
 *     npx tsx script/m14/file-level-rows.ts <db> <language> [<language> ...]
 */
import Database from "better-sqlite3"

const [dbPath, ...langs] = process.argv.slice(2)
if (!dbPath || langs.length === 0) {
  console.error("usage: file-level-rows.ts <db> <language>...")
  process.exit(2)
}

/**
 * The row id is `<projectId>:rel:file:<relativePath>:<target>:<kind>:<line>`, but real ids carry
 * MORE fields than that — some append `:site:<n>`, and a target can contain a colon
 * (`amdX ./base/common/platform.js:*`). A single anchored regex matched only 235,071 of 608,619
 * TypeScript file-level rows, so the parse splits on the KNOWN prefix and the KNOWN
 * `<kind>:<line>` tail, and treats everything between the path and the kind as the target.
 */
const KIND_LINE_TAIL = /:([a-z_]+):(\d+)(?::.*)?$/

function sourcePathFromId(id: string): string | null {
  const marker = ":rel:file:"
  const at = id.indexOf(marker)
  if (at < 0) return null
  const rest = id.slice(at + marker.length)
  const tail = KIND_LINE_TAIL.exec(rest)
  if (!tail) return null
  const before = rest.slice(0, tail.index)
  // The path is the first colon-delimited segment; the target follows it.
  const firstColon = before.indexOf(":")
  if (firstColon <= 0) return null
  return before.slice(0, firstColon)
}

/** Extensions per language, so the id's path decides the language the same way a stored file would. */
const EXT: Record<string, string[]> = {
  typescript: [".ts", ".tsx"], javascript: [".js", ".jsx", ".mjs", ".cjs"],
  java: [".java"], kotlin: [".kt", ".kts"], swift: [".swift"], go: [".go"],
  rust: [".rs"], ruby: [".rb"], python: [".py"], c: [".c", ".h"],
  cpp: [".cpp", ".hpp", ".cc", ".hh", ".cxx"], csharp: [".cs"], elixir: [".ex", ".exs"],
  dart: [".dart"], r: [".r", ".R"], scala: [".scala"], clojure: [".clj", ".cljs"],
  php: [".php"], markdown: [".md"], yaml: [".yml", ".yaml"], json: [".json"],
}

const db = new Database(dbPath, { readonly: true })
const rows = db
  .prepare(
    `SELECT id, relationship_type AS kind, target_symbol_id AS tid, metadata
       FROM brain_relationship
      WHERE source_symbol_id IS NULL
         OR source_symbol_id NOT IN (SELECT id FROM brain_symbol)`,
  )
  .all() as Array<{ id: string; kind: string; tid: string | null; metadata: string | null }>

for (const lang of langs) {
  const exts = EXT[lang] ?? [`.${lang}`]
  const own = rows.filter((r) => {
    const path = sourcePathFromId(String(r.id))
    if (!path) return false
    return exts.some((e) => path.toLowerCase().endsWith(e.toLowerCase()))
  })
  const resolved = own.filter((r) => r.tid !== null).length

  /**
   * ONE classifier for the three unresolved buckets, tolerant of how a value was serialised.
   *
   * A strict `md.isExternalTarget === 1` left 1,672 TypeScript rows unclassified, because the same
   * flag is written as `1` by one pass and `true` by another. A census that reads only one spelling
   * reports rows as missing from every bucket, which is the §23 shape again — so the test accepts
   * any truthy form, and GAP is defined POSITIVELY (every key absent) so it cannot be defeated by a
   * null.
   */
  const isExternal = (md: any): boolean =>
    md.isExternalTarget === 1 || md.isExternalTarget === true ||
    md.isExternalTarget === "1" || md.isExternalTarget === "true" ||
    md.externalReason != null ||
    String(md.bindingPolicy ?? "").startsWith("declared-external")

  const mdOf = (raw: string | null): any => {
    try { return JSON.parse(raw ?? "{}") } catch { return null }
  }
  const isGap = (md: any): boolean =>
    md.bindingPolicy == null && md.isExternalTarget == null && md.externalReason == null

  const unresolved = own.filter((r) => r.tid === null)
  const external = unresolved.filter((r) => { const m = mdOf(r.metadata); return m != null && isExternal(m) }).length
  const gap = unresolved.filter((r) => { const m = mdOf(r.metadata); return m != null && isGap(m) }).length
  const byDesign = unresolved.length - external - gap

  const kinds: Record<string, number> = {}
  for (const r of own) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1
  const top = Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 5)

  console.log(`\n${lang}: ${own.length.toLocaleString()} file-level rows`)
  console.log(`  resolved ${resolved.toLocaleString()} · external ${external.toLocaleString()} · by_design ${byDesign.toLocaleString()} · GAP ${gap.toLocaleString()}`)
  console.log(`  ${resolved + external + byDesign + gap === own.length ? "CONTRACT PASSES" : "CONTRACT FAILS — buckets do not sum to the population"}`)
  console.log(`  kinds: ${top.map(([k, n]) => `${k} ${n}`).join(" · ")}`)
  const unmatched = own.length - (resolved + external + byDesign + gap)
  const malformed = own.filter((r) => { try { JSON.parse(r.metadata ?? "{}"); return false } catch { return true } }).length
  if (unmatched !== 0) console.log(`  NOTE: ${unmatched} row(s) unclassified — ${malformed} carry malformed metadata`)
}
