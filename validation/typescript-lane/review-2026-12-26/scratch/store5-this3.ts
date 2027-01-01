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
let n = 0
const out: any[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const ce = String(md.calleeExpression ?? "")
  if (!ce.startsWith("this.")) continue
  n++
  // owning class symbol id -> its members
  const ownerId = r.srcOwner
  const members = ownerId ? db.prepare(`SELECT name, symbol_type FROM brain_symbol WHERE project_id=? AND owner_symbol_id=?`).all(pid, ownerId) as any[] : []
  out.push({ callee: ce.split("\n")[0], f: r.f, src: r.srcName, srcType: r.srcType, owner: ownerId ? String(ownerId).split(":").slice(-2).join(":") : null, memberNames: members.map((m: any) => m.name).slice(0, 12), leaf: r.leaf, hasOwnerMeta: !!md.owner })
}
console.log("this.* unproven rows:", n)
console.log(JSON.stringify(out, null, 1))
