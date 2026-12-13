// Re-derives every number in PROPOSAL-S2-30-external-key.md from a store, so the proposal cannot drift
// from the data it rests on.  npx tsx validation/second-lanes/instrument/verify-s2-30.ts <brain.db>
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const rows = q(`SELECT metadata md FROM brain_relationship WHERE metadata IS NOT NULL`)
let externalTarget = 0
let isExternalTarget = 0
let both = 0
let onlyExternalUnboundNoPolicy = 0
for (const r of rows) {
  let j: any = {}
  try { j = JSON.parse(r.md) } catch { continue }
  const a = j.externalTarget !== undefined
  const b = j.isExternalTarget !== undefined
  if (a) externalTarget++
  if (b) isExternalTarget++
  if (a && b) both++
}

// the GAP cost needs the unresolved + policy-free condition, which SQL can express directly
const gap = q(
  `SELECT COUNT(*) n FROM brain_relationship
   WHERE json_extract(metadata,'$.externalTarget') IS NOT NULL
     AND json_extract(metadata,'$.isExternalTarget') IS NULL
     AND target_symbol_id IS NULL
     AND json_extract(metadata,'$.bindingPolicy') IS NULL
     AND json_extract(metadata,'$.externalReason') IS NULL`,
)[0] as any
onlyExternalUnboundNoPolicy = gap.n

console.log(`externalTarget rows      : ${externalTarget}`)
console.log(`isExternalTarget rows    : ${isExternalTarget}`)
console.log(`rows carrying BOTH       : ${both}   ${both === 0 ? "(disjoint, as the proposal says)" : "(OVERLAP — proposal is wrong)"}`)
console.log(`counted as GAP from this : ${onlyExternalUnboundNoPolicy}`)
