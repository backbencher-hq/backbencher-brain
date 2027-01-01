// Owner-join potential: unresolved TS rows carrying metadata.owner, where a project symbol
// with that owner NAME owns a member with the target leaf's name (the lead's 79-row pool).
import Database from "better-sqlite3"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.id, r.relationship_type k, r.target_external leaf, r.metadata md,
         COALESCE(json_extract(r.metadata,'$.bindingPolicy'),'-') bp, sf.relative_path f
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL
`).all(pid) as any[]

const withOwner = rows.filter((r) => { try { return !!JSON.parse(r.md ?? "{}").owner } catch { return false } })
console.log("unresolved rows with metadata.owner:", withOwner.length)
const owners: Record<string, number> = {}
for (const r of withOwner) {
  const o = JSON.parse(r.md).owner
  owners[o] = (owners[o] ?? 0) + 1
}
console.log("owner histogram:", JSON.stringify(Object.entries(owners).sort((a, b) => b[1] - a[1]).slice(0, 25)))

// symbol name -> set of owner-name -> member names
const ownerNameMembers = new Map<string, Map<string, Set<string>>>() // ownerName -> memberName -> ownerSymbolIds
for (const r of db.prepare(`
  SELECT s.id, s.name, s.symbol_type, o.name AS ownerName, s.owner_symbol_id AS ownerId
    FROM brain_symbol s JOIN brain_symbol o ON o.id = s.owner_symbol_id
   WHERE s.project_id = ?`).all(pid) as any[]) {
  if (!ownerNameMembers.has(r.ownerName)) ownerNameMembers.set(r.ownerName, new Map())
  const m = ownerNameMembers.get(r.ownerName)!
  if (!m.has(r.name)) m.set(r.name, new Set())
  m.get(r.name)!.add(`${r.ownerId}|${r.ownerName}`)
}
let joinable = 0
const samples: string[] = []
for (const r of withOwner) {
  const md = JSON.parse(r.md)
  const m = ownerNameMembers.get(md.owner)
  if (!m) continue
  const hits = m.get(r.leaf)
  if (hits && hits.size === 1) {
    joinable++
    if (samples.length < 20) samples.push(`${r.leaf} <- ${md.owner} (${md.ownerEvidence ?? "?"}) @ ${r.f} [${r.bp}]`)
  }
}
console.log("owner-name + unique member-name match:", joinable)
console.log(JSON.stringify(samples, null, 1))
