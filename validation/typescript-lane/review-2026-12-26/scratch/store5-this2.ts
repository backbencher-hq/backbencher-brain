import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f, ss.id AS srcId, ss.name AS srcName, ss.owner_symbol_id AS srcOwner
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]
const membersOf = (ownerId: string) => db.prepare(`SELECT name, symbol_type FROM brain_symbol WHERE project_id=? AND owner_symbol_id=?`).all(pid, ownerId) as any[]
let thisRows = 0, thisSimple = 0
const simple: any[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const callee = String(md.calleeExpression ?? "")
  if (!callee.startsWith("this.")) continue
  thisRows++
  // plain one-hop `this.leaf`
  const rest = callee.slice("this.".length)
  if (!rest.includes(".") && !rest.includes("(") && !rest.includes("?") && !rest.includes("\n")) {
    thisSimple++
    const ownerId = r.srcOwner
    const m = ownerId ? membersOf(ownerId) : []
    const hit = m.filter((x: any) => x.name === rest)
    simple.push({ leaf: rest, f: r.f, src: r.srcName, owner: ownerId ? String(ownerId).split(":").slice(-2).join(":") : null, matches: hit.map((h: any) => h.symbol_type) })
  }
}
console.log("this.* rows:", thisRows, "simple this.<leaf>:", thisSimple)
console.log(JSON.stringify(simple, null, 1))
