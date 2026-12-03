// Compare brain_symbol identity between the pre-run backup and the live DB.
import { DatabaseSync } from "node:sqlite"
const before = new DatabaseSync("/home/ishaq2321/.bb/tmp/brain.db.pre-embed-restore", { readOnly: true })
const after  = new DatabaseSync("/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db", { readOnly: true })
const bIds = new Set(before.prepare("select id from brain_symbol").all().map(r => r.id))
const aIds = new Set(after.prepare("select id from brain_symbol").all().map(r => r.id))
let lost = 0, added = 0
for (const id of bIds) if (!aIds.has(id)) lost++
for (const id of aIds) if (!bIds.has(id)) added++
console.log(JSON.stringify({
  before_symbols: bIds.size,
  after_symbols: aIds.size,
  lost_ids: lost,
  added_ids: added,
  net: aIds.size - bIds.size,
}, null, 2))
