// READ-ONLY probe: what the ENGINE emits for every flagged row on the reference
// index. Opens the shared store mode=ro; writes nothing; indexes nothing.
import Database from "better-sqlite3"
import { storedCrossLanguageFactsByName } from "../../../src/lsp/cross_language_hover"

const DB_PATH = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const PID = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(DB_PATH, { readonly: true, fileMustExist: true })

const names = (db.prepare(
  `SELECT DISTINCT s.name AS name FROM brain_relationship r
     JOIN brain_symbol s ON s.id = r.source_symbol_id OR s.id = r.target_symbol_id
    WHERE r.is_cross_language = 1 AND s.project_id = ?`,
).all(PID) as Array<{ name: string }>).map((r) => r.name)

console.log(`flagged rows present for ${names.length} distinct symbol names\n`)
for (const name of names) {
  const res = storedCrossLanguageFactsByName(db as any, PID, name)
  console.log(`── ${name}  storedRowCount=${res.storedRowCount} facts=${res.facts.length} nameOnlyCandidates=${res.nameOnlyCandidateCount}`)
  for (const f of [...res.facts, ...res.memberFacts]) {
    console.log(`     ${f.direction} ${f.pair} via ${f.bridge}`)
    console.log(`       tier=${f.tier} candidate=${f.candidate} bindingBasis=${f.bindingBasis} mech=${f.bridgeMechanism} callSite=${f.callSiteLine} src=${(f as any).callSiteSource}`)
  }
  console.log()
}
db.close()
