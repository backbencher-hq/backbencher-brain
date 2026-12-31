import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id

const rows = db.prepare(`
  SELECT r.id, r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f,
         ss.id AS srcId, ss.name AS srcName, ss.owner_symbol_id AS srcOwner, ss.symbol_type AS srcType,
         ss.qualified_name AS srcQ
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]

const byHead: Record<string, { total: number; withOwner: number; srcHasOwner: number }> = {}
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const callee = String(md.calleeExpression ?? r.leaf ?? "")
  const d = callee.indexOf(".")
  const head = d > 0 ? callee.slice(0, d) : ""
  if (!byHead[head]) byHead[head] = { total: 0, withOwner: 0, srcHasOwner: 0 }
  byHead[head]!.total++
  if (md.owner) byHead[head]!.withOwner++
  if (r.srcOwner) byHead[head]!.srcHasOwner++
}
const top = Object.entries(byHead).sort((a, b) => b[1].total - a[1].total).slice(0, 20)
console.log("head | total | md.owner | srcOwnerSymbol")
for (const [h, v] of top) console.log(`${h || "(empty)"} | ${v.total} | ${v.withOwner} | ${v.srcHasOwner}`)

// the this.* rows without metadata.owner: what source symbol are they in?
const thisSamples: any[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const callee = String(md.calleeExpression ?? "")
  if (!callee.startsWith("this.")) continue
  thisSamples.push({ callee, f: r.f, srcName: r.srcName, srcOwner: r.srcOwner ? String(r.srcOwner).split(":").slice(-2).join(":") : null, srcQ: r.srcQ, mdOwner: md.owner ?? null })
}
console.log("this rows:", thisSamples.length, JSON.stringify(thisSamples.slice(0, 14), null, 1))
db.close()
