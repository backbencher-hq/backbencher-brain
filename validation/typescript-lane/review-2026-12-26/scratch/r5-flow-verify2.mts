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
const canon=(o:any[])=>o.map(p=>`${p.mechanism}|${p.contractKey}|${p.defineLanguage}|${p.requestLanguage}`).sort().join("\n")
const a = pairBridgeFacts(mapped, { knownFiles: files })
const b = pairBridgeFacts([...mapped].reverse(), { knownFiles: files })
console.log("natural:", a.length, "| reversed:", b.length, "| identical:", canon(a)===canon(b))
// DB's stored links vs pairing now
const stored = db.prepare(`SELECT mechanism m, contract_key ck, define_language dl, request_language rl FROM brain_bridge_link WHERE project_id=?`).all(pid) as any[]
console.log("stored links:", stored.length, "| pairing:", a.length)
db.close()
