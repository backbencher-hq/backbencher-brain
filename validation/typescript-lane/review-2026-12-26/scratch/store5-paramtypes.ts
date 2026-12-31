import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`
  SELECT r.target_external AS leaf, r.metadata AS md, sf.relative_path AS f, ss.parameters AS params, ss.name AS srcName
    FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
   WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts')
     AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy') = 'withdrawn-unproven-receiver'
`).all(pid) as any[]
const hits: string[] = []
for (const r of rows) {
  const ce = String(JSON.parse(r.md ?? "{}").calleeExpression ?? "").split("\n")[0]!.trim()
  const m = ce.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\.([A-Za-z_$][A-Za-z0-9_$]*)$/)
  if (!m) continue
  let params: any[] = []; try { params = JSON.parse(r.params ?? "[]") } catch {}
  const p = params.find((x: any) => x?.name === m[1])
  if (p && (String(p.type ?? "").includes("string") || String(p.type ?? "").includes("[]") || String(p.type ?? "").includes("Array"))) hits.push(`${m[1]}: ${JSON.stringify(p.type)} .${m[2]} @ ${r.f}`)
}
console.log(hits.length); console.log(JSON.stringify(hits.slice(0, 30), null, 1))
