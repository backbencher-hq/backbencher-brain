// For the strict local-annotation candidates: is recv also an import in the same file? And
// does a parameter/other declaration at a different type coexist?
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id
const rows = db.prepare(`SELECT r.id, r.target_external leaf, r.metadata md, ss.parameters params, ss.source_text body, sf.relative_path f FROM brain_relationship r JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id WHERE r.project_id = ? AND sf.language IN ('typescript','tsx','mts','cts') AND r.target_symbol_id IS NULL AND json_extract(r.metadata,'$.bindingPolicy')='withdrawn-unproven-receiver'`).all(pid) as any[]
const imp = new Map<string, Set<string>>()
for (const r of db.prepare(`SELECT source_external s, metadata md FROM brain_relationship WHERE project_id=? AND relationship_type='imports'`).all(pid) as any[]) {
  if (!r.s) continue; if (!imp.has(r.s)) imp.set(r.s, new Set())
  let md: any = {}; try { md = JSON.parse(r.md ?? "{}") } catch {}
  for (const k of [md.alias, md.declaredName, md.importedBindings].flat()) if (typeof k === "string" && k) imp.get(r.s)!.add(k)
}
let n = 0, imported = 0
const names: string[] = []
for (const r of rows) {
  const md = JSON.parse(r.md ?? "{}")
  const ce = String(md.calleeExpression ?? "").split("\n")[0]!.trim()
  const d = ce.indexOf("."); if (d <= 0) continue
  const recv = ce.slice(0, d); if (ce !== recv + "." + ce.slice(d + 1)) continue
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(recv)) continue
  let params: any[] = []; try { params = JSON.parse(r.params ?? "[]") } catch {}
  if (params.some((p: any) => p?.name === recv)) continue
  const body = String(r.body ?? "")
  let has = false
  for (const kw of ["const ", "let ", "var "]) if (body.includes(kw + recv + ":")) has = true
  if (!has) continue
  n++
  if (imp.get(r.f)?.has(recv)) { imported++; if (names.length < 12) names.push(`${recv} @ ${r.f}`) }
}
console.log("candidate local-annotated rows:", n, "| recv also an import in the same file:", imported, JSON.stringify(names))
db.close()
