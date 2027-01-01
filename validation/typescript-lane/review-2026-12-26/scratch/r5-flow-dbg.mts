import Database from "better-sqlite3"
import { pairStoredBridgeFacts } from "../../../../src/ast/bridge-pairing.ts"
const db = new Database(process.argv[2])
const pid = process.argv[3]
const factSet = () => db.prepare(`SELECT id FROM brain_bridge_fact ORDER BY id`).all().map(r=>r.id)
const f1 = factSet()
const l1 = db.prepare(`SELECT id FROM brain_bridge_link ORDER BY id`).all().map(r=>r.id)
console.log("facts:", f1.length, "links:", l1.length)
// re-run pairing alone, twice
for (const i of [1,2,3]) {
  const out = pairStoredBridgeFacts(db as any, pid)
  console.log("pair run", i, "out.links:", out.links)
}
const l2 = db.prepare(`SELECT id FROM brain_bridge_link ORDER BY id`).all().map(r=>r.id)
const lost = l1.filter(x=>!l2.includes(x)), added = l2.filter(x=>!l1.includes(x))
console.log("pairing-only changed:", "lost", lost.length, "added", added.length)
for (const x of lost.slice(0,4)) console.log("  LOST", String(x).replace(/^.*bridge-link:/,"").slice(0,130))
for (const x of added.slice(0,4)) console.log("  NEW ", String(x).replace(/^.*bridge-link:/,"").slice(0,130))
console.log("facts after pairing unchanged:", JSON.stringify(factSet())===JSON.stringify(f1))
db.close()
