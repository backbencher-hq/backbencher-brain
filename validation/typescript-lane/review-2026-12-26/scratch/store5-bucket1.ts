import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f, ss.owner_symbol_id AS srcOwner, r.relationship_type AS kind
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]
const heads: Record<string, number> = {}
let hasOwner = 0, thisHead = 0
const thisSamples: string[] = []
for (const r of rows) {
  let md: any = {}; try { md = JSON.parse(r.md ?? "{}") } catch {}
  const callee = String(md.calleeExpression ?? r.leaf ?? "")
  const d = callee.indexOf(".")
  const head = d > 0 ? callee.slice(0, d) : ""
  heads[head] = (heads[head] ?? 0) + 1
  if (md.owner) hasOwner++
  if (head === "this") {
    thisHead++
    if (thisSamples.length < 12) thisSamples.push(`${callee} @ ${r.f} owner=${r.srcOwner ? String(r.srcOwner).split(":").slice(-2).join(":") : "?"} calleeFull=${JSON.stringify(callee)}`)
  }
}
console.log("rows:", rows.length, "metadata.owner present:", hasOwner, "this.*:", thisHead)
console.log("top heads:", JSON.stringify(Object.entries(heads).sort((a, b) => b[1] - a[1]).slice(0, 30)))
console.log("this samples:", JSON.stringify(thisSamples, null, 1))
