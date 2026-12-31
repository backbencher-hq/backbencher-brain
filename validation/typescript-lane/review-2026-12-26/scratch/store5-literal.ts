import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f, ss.line_start AS ls, ss.line_end AS le, ss.parameters AS params, ss.name AS srcName
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]
let quote = 0, bracket = 0, newCall = 0, inRange = 0, outRange = 0
const qs: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const ce = String(md.calleeExpression ?? "").trim()
  const line = Number(md.line ?? 0)
  if (line && r.ls != null && r.le != null) { if (line >= r.ls && line <= r.le) inRange++; else outRange++ }
  if (ce.startsWith("'") || ce.startsWith('"') || ce.startsWith("`")) { quote++; if (qs.length < 10) qs.push(`${ce.split("\n")[0]} @ ${r.f}`) }
  if (ce.startsWith("[")) bracket++
  if (ce.startsWith("new ")) newCall++
}
console.log("rows:", rows.length, "line in source-symbol range:", inRange, "out:", outRange, "| quote-receiver:", quote, "bracket:", bracket, "new:", newCall)
console.log(JSON.stringify(qs, null, 1))
