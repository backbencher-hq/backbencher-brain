// Does the solidity analyzer already carry the resolved project path on its import rows?
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const stats = q(`SELECT
  SUM(CASE WHEN json_extract(r.metadata,'$.importProjectFile') IS NOT NULL THEN 1 ELSE 0 END) withProjectFile,
  SUM(CASE WHEN json_extract(r.metadata,'$.sourcePathClaim') IS NOT NULL THEN 1 ELSE 0 END) sourcePathClaim,
  COUNT(*) total
  FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='solidity' AND r.relationship_type='imports'`)[0]
console.log("solidity imports:", JSON.stringify(stats))

// Of those carrying importProjectFile, does a FILE symbol exist at that path?
const bound = q(`SELECT COUNT(*) n FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
  WHERE f.language='solidity' AND r.relationship_type='imports'
  AND json_extract(r.metadata,'$.importProjectFile') IS NOT NULL
  AND EXISTS (SELECT 1 FROM brain_file t WHERE t.project_id=r.project_id
              AND t.relative_path=json_extract(r.metadata,'$.importProjectFile'))`)[0]
console.log("  ... of which the named project file EXISTS in brain_file:", JSON.stringify(bound))

console.log("\nfile-level 'module' symbols available to bind a path to:")
console.log(JSON.stringify(q(`SELECT kind, COUNT(*) n FROM brain_symbol GROUP BY kind ORDER BY n DESC LIMIT 8`)))
const mods = q(`SELECT COUNT(*) n FROM brain_symbol WHERE kind='module'`)[0]
console.log("  module symbols:", JSON.stringify(mods))
