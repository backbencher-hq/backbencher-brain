// Find a root whose transitive dependent set exceeds the declared 200-node
// budget, so the node-budget truncation path can be measured live rather than
// asserted. Level-1 closure = rows targeting the root symbol or any symbol in
// its owner cascade range.
import Database from "better-sqlite3"

const db = new Database(".bbdata-readonly/projects/4c7590f1cba319aac298a50453c0ec440f2dc857/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const TYPES = ["calls", "instantiates", "extends", "implements"]
const ph = TYPES.map(() => "?").join(",")
const cands = db
  .prepare(
    `SELECT s.id AS id, s.name AS name, s.symbol_type AS st, f.relative_path AS fp, COUNT(*) AS c
     FROM brain_relationship r JOIN brain_symbol s ON s.id = r.target_symbol_id
     JOIN brain_file f ON f.id = s.file_id
     WHERE r.project_id = ? AND r.relationship_type IN (${ph})
       AND s.symbol_type IN ('function','class','struct','interface','method','enum','trait')
     GROUP BY s.id ORDER BY c DESC LIMIT 60`,
  )
  .all(P, ...TYPES) as any[]
for (const c of cands) {
  const prefix = c.id.slice(0, c.id.lastIndexOf(":") + 1)
  const level1 = db
    .prepare(
      `SELECT COUNT(DISTINCT r.source_symbol_id) AS n FROM brain_relationship r
       WHERE r.project_id = ? AND r.relationship_type IN (${ph})
         AND r.target_symbol_id IN (SELECT id FROM brain_symbol WHERE project_id = ? AND (id = ? OR (owner_symbol_id >= ? AND owner_symbol_id < ?)))`,
    )
    .get(P, ...TYPES, P, c.id, prefix, prefix + ";") as any
  if (level1.n > 30) console.log(`${c.name} [${c.st}] ${c.fp} directEdges=${c.c} level1Symbols=${level1.n}`)
}
