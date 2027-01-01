import Database from "better-sqlite3"
import { pairStoredBridgeFacts } from "../../../../src/ast/bridge-pairing.ts"
const db = new Database(process.argv[2])
const pid = process.argv[3]
const out = pairStoredBridgeFacts(db as any, pid)
console.log("pair outcome:", JSON.stringify({facts: out.facts, links: out.links, byMechanism: out.byMechanism, stale: out.staleFactsRemoved}))
db.close()
