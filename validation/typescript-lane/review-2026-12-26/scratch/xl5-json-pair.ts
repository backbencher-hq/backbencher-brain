import Database from "better-sqlite3"
const db = new Database(".ts-store-r5/projects/839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9/brain.db", { readonly: true })
const { pairBridgeFacts, bridgeLanguageFamily } = await import("../../../../src/ast/bridge-contract.ts")
const row: any = db.prepare("select * from brain_bridge_fact where source_file='scripts/gen-version.ts' and to_file='packages/element-plus/package.json'").get()
const f = { id: row.id, language: row.source_language, fact: { mechanism: row.mechanism, role: row.role, evidenceKind: row.evidence_kind, certainty: row.certainty, from: { kind: row.from_kind, name: row.from_name, file: row.from_file }, to: { kind: row.to_kind, name: row.to_name, file: row.to_file }, sourceLanguage: row.source_language } }
const census = new Set(db.prepare('select relative_path p from brain_file').all().map((r: any) => r.p))
console.log("without census", pairBridgeFacts([f] as any).length)
console.log("with census", pairBridgeFacts([f] as any, { knownFiles: census }).length)
const { inferLanguageFromFile } = await import("../../../../src/ast/bridge-contract.ts")
console.log("inferred", inferLanguageFromFile(row.to_file), "family", bridgeLanguageFamily(row.source_language), bridgeLanguageFamily(inferLanguageFromFile(row.to_file)))
