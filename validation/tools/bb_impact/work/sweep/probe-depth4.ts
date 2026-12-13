// At what depth does my walk find sessionError, and by what path?
import { join } from "node:path"
const ROOT = process.cwd()
const { db, walk } = await import("./ground-truth")
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const sessId = `${P}:modules/ui/ui/main.js:sessionError:3065`
// Re-run my walk but record depth of each dependent
const REL = ["calls", "instantiates", "extends", "implements"]
const ph = REL.map(() => "?").join(",")
const w = walk(`${P}:modules/ui/ui/assets/openlayers/ol.js:get:200`, { maxDepth: 64 })
console.log('walk contains sessionError?', w.dependents.includes(sessId), 'at index', w.dependents.indexOf(sessId))
// Which symbols own/DECLARE sessionError and are they in the set?
const owner = db.prepare("SELECT owner_symbol_id, name FROM brain_symbol WHERE id=?").get(sessId) as any
console.log('sessionError owner =', owner?.owner_symbol_id?.split(':').slice(1).join(':'))
console.log('owner in walk set?', w.dependents.includes(owner?.owner_symbol_id))
// who calls INTO sessionError's owner (ApiService) — is ApiService itself a dependent?
const callersOfOwner = db.prepare("SELECT DISTINCT source_symbol_id FROM brain_relationship WHERE project_id=? AND target_symbol_id=? AND relationship_type IN ("+ph+")").all(P, owner?.owner_symbol_id, ...REL) as any[]
console.log('callers of ApiService:', callersOfOwner.length)
// Which relationship row makes sessionError a dependent of `get`?
const rows = db.prepare("SELECT relationship_type, target_symbol_id FROM brain_relationship WHERE project_id=? AND source_symbol_id=?").all(P, sessId) as any[]
for (const r of rows) console.log('  sessionError ', r.relationship_type, '->', String(r.target_symbol_id).split(':').slice(1).join(':') || '(null)')
