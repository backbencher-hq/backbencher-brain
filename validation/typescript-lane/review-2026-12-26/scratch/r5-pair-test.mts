import Database from "better-sqlite3"
import { pairStoredBridgeFacts } from "../../../../src/ast/bridge-pairing.ts"
const db = new Database(".ts-store-r5b/projects/839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9/brain.db")
const pid = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const out = pairStoredBridgeFacts(db as any, pid)
console.log("pair outcome:", JSON.stringify({facts: out.facts, links: out.links, byMechanism: out.byMechanism, stale: out.staleFactsRemoved, card: out.linksByCardinality}))
db.close()
