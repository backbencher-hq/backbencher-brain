// Are the 74 "lost" ids deletions, or the same (file,name) under a moved line?
// Symbol id = "<project>:<file>:<name>:<line>", so an edited line changes the ID.
import { DatabaseSync } from "node:sqlite"
const before = new DatabaseSync("/home/ishaq2321/.bb/tmp/brain.db.pre-embed-restore", { readOnly: true })
const after  = new DatabaseSync("/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db", { readOnly: true })
const bIds = new Set(before.prepare("select id from brain_symbol").all().map(r => r.id))
const aIds = new Set(after.prepare("select id from brain_symbol").all().map(r => r.id))
const lost = [...bIds].filter(id => !aIds.has(id))

// identity without the trailing line: file + name
const key = (file, name) => `${file}\u0000${name}`
const aKeys = new Set(after.prepare("select file_id,name from brain_symbol").all().map(r => key(r.file_id, r.name)))
const aIdsByName = new Map()
for (const r of after.prepare("select id,file_id,name from brain_symbol").all()) {
  const k = key(r.file_id, r.name)
  if (!aIdsByName.has(k)) aIdsByName.set(k, [])
  aIdsByName.get(k).push(r.id)
}
const lostRows = before.prepare("select id,file_id,name,line_start,symbol_type from brain_symbol").all()
  .filter(r => !aIds.has(r.id))
let sameNameStillPresent = 0, trulyGone = 0
const gone = []
for (const r of lostRows) {
  const k = key(r.file_id, r.name)
  if (aKeys.has(k)) sameNameStillPresent++
  else { trulyGone++; gone.push(r) }
}
console.log(JSON.stringify({
  lost_ids: lost.length,
  same_file_and_name_still_present_elsewhere: sameNameStillPresent,
  truly_absent_file_and_name: trulyGone,
  sample_truly_gone: gone.slice(0, 10),
}, null, 2))
