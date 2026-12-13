// What EXACTLY does a solidity import row carry? The planner's shape assumptions decide the fix.
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

console.log("== full row shape (2 samples)")
for (const r of q(`SELECT r.id, r.source_external, r.target_external, r.metadata, f.relative_path
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='solidity' AND r.relationship_type='imports' LIMIT 2`))
  console.log(JSON.stringify(r, null, 1).slice(0, 700))

console.log("\n== does source_external carry the importing FILE?")
const se = q(`SELECT
  SUM(CASE WHEN r.source_external IS NOT NULL THEN 1 ELSE 0 END) hasSourceExternal,
  SUM(CASE WHEN json_extract(r.metadata,'$.fileLevel') IS NOT NULL THEN 1 ELSE 0 END) fileLevelFlag,
  COUNT(*) total
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='solidity' AND r.relationship_type='imports'`)[0]
console.log(JSON.stringify(se))

console.log("\n== is target_external ALWAYS a bare path with no colon (so splitImportTarget -> null)?")
const colon = q(`SELECT
  SUM(CASE WHEN instr(r.target_external, ':') > 0 THEN 1 ELSE 0 END) withColon,
  COUNT(*) total
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='solidity' AND r.relationship_type='imports'`)[0]
console.log(JSON.stringify(colon))
