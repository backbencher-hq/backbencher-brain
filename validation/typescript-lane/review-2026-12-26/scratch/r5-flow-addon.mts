import Database from "better-sqlite3"
import { pairBridgeFacts } from "../../../../src/ast/bridge-contract.ts"
const db = new Database(process.argv[2], { readonly: true })
const pid = process.argv[3]
const rows = db.prepare(`SELECT * FROM brain_bridge_fact WHERE project_id = ? ORDER BY id`).all(pid) as any[]
const map = (r:any) => ({ id: String(r.id), language: r.source_language ?? null, fact: {
  mechanism: r.mechanism, role: r.role, evidenceKind: r.evidence_kind, certainty: r.certainty,
  contractKey: r.contract_key ?? undefined,
  from: { kind: r.from_kind, name: r.from_name, file: r.from_file ?? undefined, line: r.from_line ?? undefined },
  to: { kind: r.to_kind, name: r.to_name, file: r.to_file ?? undefined, line: r.to_line ?? undefined },
  sourceLanguage: r.source_language ?? undefined, targetLanguage: r.target_language ?? undefined,
} })
console.log("addon facts (ordered by id):")
for (const r of rows) if (String(r.contract_key) === "addon") console.log(" ", r.id.split(":bridge:").pop(), "| role", r.role, "| mech", r.mechanism, "| lang", r.source_language)
const out = pairBridgeFacts(rows.map(map), {})
console.log("all pairs for addon:")
for (const p of out) if (p.contractKey === "addon") console.log(" ", p.mechanism, "|", p.defineFactId.split(":bridge:").pop(), "->", p.requestFactId.split(":bridge:").pop(), "| dl", p.defineLanguage, "rl", p.requestLanguage, "card", p.cardinality)
console.log("total links:", out.length)
db.close()
