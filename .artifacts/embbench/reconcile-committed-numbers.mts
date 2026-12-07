/**
 * Why the shipped numbers (76,719 distinct / 2.67M tokens) differ slightly from the
 * numbers committed in EMBEDDING-CURE.md (76,785 / 2.78M).
 *
 * The committed V1 row is the SAME policy WITHOUT whitespace collapsing. The task
 * requires trimming and collapsing, so the shipped builder does both. This script
 * isolates that single difference: same policy, collapse on vs off.
 */
import { createRequire } from "node:module"
import { globSync } from "node:fs"
const require = createRequire(import.meta.url)
const { DatabaseSync } = require("node:sqlite") as any
const db = new DatabaseSync(globSync(".cmp/ab/whead/projects/*/brain.db")[0], { readOnly: true })

const STRUCT = new Set(["json","yaml","markdown","sql","graphql","xml","csv","ini","toml"])
const DATA = new Set(["property","constant","variable","enum_member","field"])
const RATIO = 0.255

const rows = db.prepare(`SELECT s.name, s.symbol_type, lower(coalesce(f.language,'')) language,
  s.docstring, s.source_text FROM brain_symbol s LEFT JOIN brain_file f ON f.id=s.file_id`).all() as any[]

function build(r: any, collapse: boolean): string {
  const name = r.name ?? "", kind = (r.symbol_type ?? ""), lang = (r.language ?? "")
  const c = (t: string) => (collapse ? t.replace(/\s+/g, " ").trim() : t.replace(/^ +| +$/g, ""))
  let t: string
  if (STRUCT.has(lang)) t = name
  else if (DATA.has(kind)) t = name + " " + (r.docstring ?? "")
  else t = name + " " + (r.docstring ?? "") + " " + (r.source_text ?? "").slice(0, 300)
  return c(t) || name
}

for (const collapse of [false, true]) {
  const seen = new Set<string>()
  let dchars = 0, achars = 0
  for (const r of rows) {
    const t = build(r, collapse)
    achars += t.length
    if (!seen.has(t)) { seen.add(t); dchars += t.length }
  }
  console.log(`collapse=${String(collapse).padEnd(5)} distinct=${seen.size.toLocaleString().padStart(8)}  tokens(distinct)=${(dchars * RATIO / 1e6).toFixed(2)}M  tokens(all rows)=${(achars * RATIO / 1e6).toFixed(2)}M`)
}
