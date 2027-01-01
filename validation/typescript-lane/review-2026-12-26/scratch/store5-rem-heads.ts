import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`SELECT r.target_external leaf, r.metadata md FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id WHERE r.project_id=? AND sf.language IN ('typescript','tsx','mts','cts') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='withdrawn-unproven-receiver'`).all(pid) as any[]
const heads: Record<string, number> = {}
let chain = 0, single = 0
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const ce = String(md.calleeExpression ?? "").split("\n")[0]!.trim()
  const d = ce.indexOf(".")
  const head = d > 0 ? ce.slice(0, d) : ce
  heads[head] = (heads[head] ?? 0) + 1
  if ((ce.match(/\./g) ?? []).length > 1) chain++
  else single++
}
console.log("total:", rows.length, "single-hop:", single, "chained:", chain)
console.log(JSON.stringify(Object.entries(heads).sort((a, b) => b[1] - a[1]).slice(0, 30)))
