import Database from "better-sqlite3"
import { pairBridgeFacts } from "../../../../src/ast/bridge-contract.ts"
const db = new Database(process.argv[2], { readonly: true })
const pid = process.argv[3]
const rows = db.prepare(`SELECT * FROM brain_bridge_fact WHERE project_id = ? ORDER BY id`).all(pid) as any[]
const files = new Set(db.prepare(`SELECT relative_path p FROM brain_file WHERE project_id=?`).all(pid).map((r:any)=>r.p))
const map = (r:any) => ({ id: String(r.id), language: r.source_language ?? null, fact: {
  mechanism: r.mechanism, role: r.role, evidenceKind: r.evidence_kind, certainty: r.certainty,
  contractKey: r.contract_key ?? undefined,
  from: { kind: r.from_kind, name: r.from_name, file: r.from_file ?? undefined, line: r.from_line ?? undefined },
  to: { kind: r.to_kind, name: r.to_name, file: r.to_file ?? undefined, line: r.to_line ?? undefined },
  sourceLanguage: r.source_language ?? undefined, targetLanguage: r.target_language ?? undefined,
} })
const pairs = pairBridgeFacts(rows.map(map), { knownFiles: files })
const stored = db.prepare(`SELECT mechanism m, contract_key ck, define_fact_id df, request_fact_id rf FROM brain_bridge_link WHERE project_id=?`).all(pid) as any[]
console.log("facts:", rows.length, "stored links:", stored.length, "pairBridgeFacts output:", pairs.length)
const key = (x:any)=>`${x.m||x.mechanism}|${x.ck??x.contractKey}|${x.df||x.defineFactId}|${x.rf||x.requestFactId}`
const S=new Set(stored.map(key)), P=new Set(pairs.map(key))
console.log("--- in DB but not in fresh pairing ---")
for (const x of stored) if (!P.has(key(x))) console.log("  ", x.m, "|", String(x.ck).slice(0,40), "|", String(x.df).split(":bridge:").pop()?.slice(0,90), "->", String(x.rf).split(":bridge:").pop()?.slice(0,90))
console.log("--- in fresh pairing but not in DB ---")
for (const x of pairs) if (!S.has(key(x))) console.log("  ", x.mechanism, "|", String(x.contractKey).slice(0,40), "|", String(x.defineFactId).split(":bridge:").pop()?.slice(0,90), "->", String(x.requestFactId).split(":bridge:").pop()?.slice(0,90))
db.close()
