// CAN 900 solidity imports be bound to a real symbol in the store? This decides whether the class is
// fixable by a resolver arm or is a genuine "no entity" disposition.
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const rows = q(`SELECT r.id rid, json_extract(r.metadata,'$.importProjectFile') pf, r.project_id pid
  FROM brain_relationship r WHERE r.relationship_type='imports'
    AND json_extract(r.metadata,'$.importProjectFile') IS NOT NULL`)

let withModule = 0
let withAny = 0
const kindsAtTarget = new Map<string, number>()
for (const r of rows) {
  const syms = q(`SELECT s2.symbol_type t FROM brain_symbol s2 JOIN brain_file f2 ON f2.id=s2.file_id
    WHERE f2.project_id=? AND f2.relative_path=?`, r.pid, r.pf)
  if (syms.length) withAny++
  const mods = syms.filter((s: any) => s.t === "module")
  if (mods.length) withModule++
  for (const s of syms) kindsAtTarget.set(s.t, (kindsAtTarget.get(s.t) ?? 0) + 1)
}
console.log(`import rows with importProjectFile: ${rows.length}`)
console.log(`  target file has ANY symbol:      ${withAny}`)
console.log(`  target file has a MODULE symbol: ${withModule}`)
console.log("  symbol kinds found at target files:")
for (const [k, n] of [...kindsAtTarget.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`    ${k} ${n}`)
