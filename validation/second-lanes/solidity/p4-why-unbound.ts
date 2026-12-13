// Why did the re-index NOT bind the solidity imports, when the resolver arm is in the build?
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

console.log("imports rows, by source language:")
for (const r of q(
  `SELECT f.language l, COUNT(*) n, SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) bound
   FROM brain_relationship r
   JOIN brain_symbol s ON s.id=r.source_symbol_id
   JOIN brain_file f ON f.id=s.file_id
   WHERE r.relationship_type='imports'
   GROUP BY l ORDER BY n DESC LIMIT 6`,
))
  console.log("  ", JSON.stringify(r))

console.log("\nsolidity imports: how many have importProjectFile AND a module symbol at that path?")
const r = db
  .prepare(
    `SELECT
      SUM(CASE WHEN json_extract(r.metadata,'$.importProjectFile') IS NOT NULL THEN 1 ELSE 0 END) withPF,
      SUM(CASE WHEN json_extract(r.metadata,'$.sourcePathClaim') IS NOT NULL THEN 1 ELSE 0 END) withSPC,
      COUNT(*) total
     FROM brain_relationship r
     JOIN brain_symbol s ON s.id=r.source_symbol_id
     JOIN brain_file f ON f.id=s.file_id
     WHERE f.language='solidity' AND r.relationship_type='imports'`,
  )
  .get() as any
console.log("  ", JSON.stringify(r))

console.log("\nIs the RESOLVER even reached? count rows with a policy written by the import lane:")
console.log(
  "  ",
  JSON.stringify(
    db
      .prepare(
        `SELECT COUNT(*) n FROM brain_relationship
         WHERE relationship_type='imports' AND target_symbol_id IS NULL
           AND json_extract(metadata,'$.bindingPolicy') IS NOT NULL`,
      )
      .get() as any,
  ),
)
