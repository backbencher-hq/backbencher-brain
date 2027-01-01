// Before/after count of message-contract facts on the round-5 element-plus store files,
// by re-extracting each source file in the store's message-contract set with the CURRENT
// (pre-fix) broker extractor. After the fix, re-run to compare.
import Database from "better-sqlite3"
import { readFileSync } from "node:fs"
import { ASTEngine } from "../../../../src/ast/engine"
import { extractBridgeBrokerFacts } from "../../../../src/ast/bridge-extract-broker"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const BASE = "/home/ishaq2321/bb_tests/repositories/element-plus"
const db = new Database(`.ts-store-r5/projects/${PID}/brain.db`, { readonly: true })
const files = (db.prepare(`select distinct source_file sf, source_language sl from brain_bridge_fact where mechanism='message-contract'`).all() as any[])
let total = 0
const byShape: Record<string, number> = {}
for (const f of files) {
  const content = readFileSync(`${BASE}/${f.sf}`, "utf8")
  const lang = f.sf.endsWith(".vue") ? "vue" : f.sf.endsWith(".tsx") ? "tsx" : "typescript"
  // parse embedded SFC script trees the way engine.ts does
  const { extractBridgeFacts } = await import("../../../../src/ast/bridge-extract")
  const res: any = await ASTEngine.parseFile(`${BASE}/${f.sf}`, content)
  const facts = (res.bridgeFacts ?? []).filter((x: any) => x.mechanism === "message-contract")
  total += facts.length
  for (const x of facts) {
    const w = /^(\w+) ([\w.]+) topic/.exec(String(x.witness ?? ""))
    const k = w ? `${w[1]} ${w[2]}` : String(x.witness)
    byShape[k] = (byShape[k] ?? 0) + 1
  }
}
console.log("files:", files.length, "message-contract facts re-extracted:", total, byShape)
process.exit(0)
