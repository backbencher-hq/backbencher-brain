import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f,
         ss.name AS srcName, ss.owner_symbol_id AS srcOwner, ss.symbol_type AS srcType
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]
let thisRows = 0, directMember = 0, thisMethod = 0
const direct: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const ce = String(md.calleeExpression ?? "")
  if (!ce.startsWith("this.")) continue
  thisRows++
  // direct `this.<leaf>` (one hop) where leaf is a member of the enclosing class
  const rest = ce.slice(5).split(/[^A-Za-z0-9_$]/)[0]!
  const ownerId = r.srcOwner
  if (!ownerId) continue
  const m = db.prepare(`SELECT name, symbol_type FROM brain_symbol WHERE project_id=? AND owner_symbol_id=? AND name=?`).all(pid, ownerId, rest) as any[]
  if (m.length > 0 && rest === r.leaf) { directMember++; if (direct.length < 12) direct.push(`${rest} @ ${r.f} src=${r.srcName}`) }
  if (rest !== r.leaf) thisMethod++
}
console.log("this.* rows:", thisRows, "this.<member> where leaf is an own class member:", directMember, "leaf differs from this.<head> (chained):", thisMethod)
console.log(JSON.stringify(direct, null, 1))
