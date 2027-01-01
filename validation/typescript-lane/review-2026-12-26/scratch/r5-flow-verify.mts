import Database from "better-sqlite3"
import { pairBridgeFacts } from "../../../../src/ast/bridge-contract.ts"
const db = new Database(process.argv[2], { readonly: true })
const pid = process.argv[3]
const rows = db.prepare(`SELECT * FROM brain_bridge_fact WHERE project_id = ?`).all(pid) as any[]
const files = new Set(db.prepare(`SELECT relative_path p FROM brain_file WHERE project_id=?`).all(pid).map((r:any)=>r.p))
const map = (r:any) => ({ id: String(r.id), language: r.source_language ?? null, fact: {
  mechanism: r.mechanism, role: r.role, evidenceKind: r.evidence_kind, certainty: r.certainty,
  contractKey: r.contract_key ?? undefined,
  from: { kind: r.from_kind, name: r.from_name, file: r.from_file ?? undefined, line: r.from_line ?? undefined },
  to: { kind: r.to_kind, name: r.to_name, file: r.to_file ?? undefined, line: r.to_line ?? undefined },
  sourceLanguage: r.source_language ?? undefined, targetLanguage: r.target_language ?? undefined,
} })
const mapped = rows.map(map)
const sortById = (xs:any[]) => [...xs].sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const a = pairBridgeFacts(sortById(mapped), { knownFiles: files })
const b = pairBridgeFacts(sortById(mapped).reverse(), { knownFiles: files })
const c = pairBridgeFacts(mapped, { knownFiles: files })
console.log("sorted by id:", a.length, "| sorted reversed:", b.length, "| natural:", c.length)
const canon=(o:any[])=>o.map(p=>`${p.mechanism}|${p.contractKey}|${p.defineLanguage}|${p.requestLanguage}`).sort()
console.log("sorted == reversed:", JSON.stringify(canon(a))===JSON.stringify(canon(b)))
console.log("sorted == natural:", JSON.stringify(canon(a))===JSON.stringify(canon(c)))
db.close()
