// TS-C5-001: measure what the element-plus store files emit as message-contract facts
// BEFORE and AFTER the emitter-receiver restriction, using the real engine path.
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
import { ASTEngine } from "../../../../src/ast/engine"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const BASE = "/home/ishaq2321/bb_tests/repositories/element-plus"
const db = new Database(`.ts-store-r5/projects/${PID}/brain.db`, { readonly: true })
const files = db.prepare(`select distinct source_file sf from brain_bridge_fact where mechanism='message-contract'`).all() as any[]
let total = 0
const byKind: Record<string, number> = {}
for (const f of files) {
  const content = readFileSync(`${BASE}/${f.sf}`, "utf8")
  const res: any = await ASTEngine.parseFile(`${BASE}/${f.sf}`, content)
  const facts = (res.bridgeFacts ?? []).filter((x: any) => x.mechanism === "message-contract")
  total += facts.length
  for (const x of facts) {
    const w = String(x.witness ?? "")
    const kind = /emitter\.(emit|on|once|addListener)/.test(w) ? "emitter" : "other"
    byKind[kind] = (byKind[kind] ?? 0) + 1
  }
}
console.log(JSON.stringify({ files: files.length, messageFacts: total, byKind }))
process.exit(0)
