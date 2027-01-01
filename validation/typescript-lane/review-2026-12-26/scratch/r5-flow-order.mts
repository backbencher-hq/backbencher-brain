import Database from "better-sqlite3"
import { pairBridgeFacts } from "../../../../src/ast/bridge-contract.ts"
const db = new Database(process.argv[2], { readonly: true })
const pid = process.argv[3]
const rows = db.prepare(`SELECT * FROM brain_bridge_fact WHERE project_id = ?`).all(pid) as any[]
const files = new Set(db.prepare(`SELECT relative_path p FROM brain_file WHERE project_id=?`).all(pid).map((r:any)=>r.p))
const map = (r:any) => ({ id: String(r.id), language: r.source_language ?? null, fact: {
  mechanism: r.mechanism, role: r.role, evidenceKind: r.evidence_kind, certainty: r.certainty,
  contractKey: r.contract_key ?? undefined,
  from: { kind: r.from_kind, name: r.from_name, file: r.from_file ?? undefined, line: r.from_line ?? undefined, method: r.from_method ?? undefined },
  to: { kind: r.to_kind, name: r.to_name, file: r.to_file ?? undefined, line: r.to_line ?? undefined, method: r.to_method ?? undefined },
  witness: r.witness ?? undefined, line: r.line ?? undefined, sourceLanguage: r.source_language ?? undefined, targetLanguage: r.target_language ?? undefined,
} })
const mapped = rows.map(map)
const run = (label:string, xs:any[]) => {
  const out = pairBridgeFacts(xs, { knownFiles: files })
  console.log(label, "->", out.length, "links")
  return out
}
const a = run("natural", mapped)
const b = run("reverse", [...mapped].reverse())
const c = run("by-id", [...mapped].sort((x,y)=>String(x.id).localeCompare(String(y.id))))
// find differences in ffi links
const ffi = (o:any[]) => o.filter(p=>p.mechanism==="ffi").map(p=>`${p.defineFactId.split(":bridge:").pop()} <-> ${p.requestFactId.split(":bridge:").pop()}`).sort()
for (const [lbl,o] of [["natural",a],["reverse",b],["by-id",c]] as any[]) {
  console.log(lbl, "ffi links:", JSON.stringify(ffi(o), null, 0).slice(0,700))
}
db.close()
