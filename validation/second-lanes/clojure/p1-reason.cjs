const D = require('better-sqlite3')
const db = new D(process.argv[2], { readonly: true })
const L = process.argv[3]
const one = (s, ...a) => db.prepare(s).get(...a)
const r = one(`SELECT
  SUM(CASE WHEN json_extract(metadata,'$.externalReason') IS NOT NULL THEN 1 ELSE 0 END) hasReason,
  SUM(CASE WHEN json_extract(metadata,'$.isExternalTarget') IS NULL
           AND json_extract(metadata,'$.externalReason') IS NOT NULL THEN 1 ELSE 0 END) reasonNoFlag
  FROM brain_relationship`)
console.log(`${L} externalReason rows:`, JSON.stringify(r))
