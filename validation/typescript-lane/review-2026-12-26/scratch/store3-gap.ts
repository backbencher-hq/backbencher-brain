import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id

const gaps = db.prepare(`
  SELECT r.id AS id, r.relationship_type AS kind, r.target_external AS leaf, r.metadata AS md,
         sf.relative_path AS srcPath, sf.id AS srcFile, ss.file_id AS symFile
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ?
     AND lower(COALESCE(sf.language,'')) IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL
     AND r.relationship_type IN ('calls','uses','instantiates','references')
     AND COALESCE(json_extract(r.metadata,'$.bindingPolicy') IS NULL, 1) = 1
     AND COALESCE(json_extract(r.metadata,'$.isExternalTarget') IS NULL, 1) = 1
     AND COALESCE(json_extract(r.metadata,'$.externalReason') IS NULL, 1) = 1
     AND json_extract(r.metadata,'$.owner') IS NOT NULL
`).all(pid) as any[]

const extImports = new Map<string, Set<string>>()
for (const r of db.prepare(`
  SELECT ir.source_external AS src, ir.target_external AS tgt, ir.metadata AS md
    FROM brain_relationship ir
   WHERE ir.project_id = ? AND ir.relationship_type = 'imports'
     AND (json_extract(ir.metadata,'$.isExternalTarget') = 1
          OR COALESCE(json_extract(ir.metadata,'$.bindingPolicy'),'') LIKE 'declared-external%')
`).all(pid) as any[]) {
  const src = String(r.src ?? "")
  if (!extImports.has(src)) extImports.set(src, new Set())
  const set = extImports.get(src)!
  for (const v of [r.tgt, String(r.tgt ?? "").split(":").pop(), r.md ? JSON.parse(r.md).declaredName : null, r.md ? JSON.parse(r.md).alias : null]) {
    if (typeof v === "string" && v.length > 0) set.add(v)
  }
}
const declsInFile = new Map<string, Set<string>>()
for (const r of db.prepare(`SELECT s.file_id AS f, s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id = ?`).all(pid) as any[]) {
  if (!declsInFile.has(r.f)) declsInFile.set(r.f, new Set())
  declsInFile.get(r.f)!.add(String(r.n))
}
let decidable = 0
const byOwner: Record<string, number> = {}
const rows: any[] = []
for (const g of gaps) {
  const md = JSON.parse(g.md ?? "{}")
  const owner = typeof md.owner === "string" ? md.owner : ""
  if (!owner) continue
  const exts = extImports.get(String(g.srcPath)) ?? new Set()
  const shadowed = declsInFile.get(g.srcFile)?.has(owner) ?? false
  if (exts.has(owner) && !shadowed) { decidable++; byOwner[owner] = (byOwner[owner] ?? 0) + 1; rows.push(g) }
}
console.log("gaps with owner (calls/uses/instantiates/references):", gaps.length)
console.log("decidable (owner imported externally by the same file, not shadowed):", decidable)
console.log("by owner:", JSON.stringify(Object.entries(byOwner).sort((a:any,b:any)=>b[1]-a[1]).slice(0,12)))
console.log("by kind:", JSON.stringify(rows.reduce((m:any,r:any)=>{m[r.kind]=(m[r.kind]??0)+1;return m},{})))
