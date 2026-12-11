// READ-ONLY: does the LSP hover projection agree with the MCP agent projection
// about the SAME stored row? XLNG-001 must land on both surfaces or one of them
// keeps calling an evidenced row a spelling collision.
import Database from "better-sqlite3"
import { storedCrossLanguageRows, factsFromRows, crossLanguageSection, storedCrossLanguageFactsByName } from "../../../src/lsp/cross_language_hover"

const DB_PATH = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const PID = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(DB_PATH, { readonly: true, fileMustExist: true })

// the import-path row: source = the python test, target = QueryRouter in query_router.js
const symId = `${PID}:tools/brain/brutal_stress_test_context_ranker.py:_test_query_router_integration:484`
const hover = crossLanguageSection(factsFromRows(storedCrossLanguageRows(db as any, symId), "python"))
console.log("── HOVER projection for the import-path row:")
console.log(hover || "(empty)")

const agent = storedCrossLanguageFactsByName(db as any, PID, "_test_query_router_integration")
const f = agent.facts[0]
console.log("\n── MCP agent projection for the SAME row:")
console.log(f ? `tier=${f.tier} candidate=${f.candidate} bridge=${f.bridge} callSite=${f.callSiteLine}` : "(dropped)")
console.log("\nAGREE on candidate?", f ? String(f.candidate === /candidate: name-only/.test(hover)) : "no fact")
db.close()
