import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const one = (s: string) => db.prepare(s).get() as any
console.log(
  "uses rows carrying viaObjectBase:",
  JSON.stringify(
    one(`SELECT COUNT(*) n,
      SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) bound,
      SUM(CASE WHEN target_symbol_id IS NULL THEN 1 ELSE 0 END) unbound
      FROM brain_relationship
      WHERE relationship_type='uses' AND json_extract(metadata,'$.viaObjectBase') IS NOT NULL`),
  ),
)
console.log(
  "uses rows with isMemberReference:",
  JSON.stringify(
    one(`SELECT COUNT(*) n, SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) bound
      FROM brain_relationship
      WHERE relationship_type='uses' AND json_extract(metadata,'$.isMemberReference')=1`),
  ),
)
console.log(
  "uses rows with isVariableReference:",
  JSON.stringify(
    one(`SELECT COUNT(*) n, SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) bound
      FROM brain_relationship
      WHERE relationship_type='uses' AND json_extract(metadata,'$.isVariableReference')=1`),
  ),
)
