import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const one = (s: string) => db.prepare(s).get() as any
console.log("unbound total / testCode / external:", JSON.stringify(one(
  `SELECT COUNT(*) n,
    SUM(CASE WHEN json_extract(metadata,'$.isTestCode')=1 THEN 1 ELSE 0 END) testCode,
    SUM(CASE WHEN json_extract(metadata,'$.isExternalTarget')=1 THEN 1 ELSE 0 END) ext
   FROM brain_relationship WHERE target_symbol_id IS NULL`)))
console.log("unbound scala GAP rows that are test code:", JSON.stringify(one(
  `SELECT COUNT(*) n FROM brain_relationship
   WHERE target_symbol_id IS NULL
     AND json_extract(metadata,'$.isTestCode')=1
     AND json_extract(metadata,'$.bindingPolicy') IS NULL
     AND json_extract(metadata,'$.externalReason') IS NULL`)))
