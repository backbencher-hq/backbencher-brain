// Solidity's 1,163 "unexplained" rows: split by the two discriminators that are already ON them.
//   - `externalTarget`  -> the S2-30 key divergence (invisible to the taxonomy)
//   - `isTestCode`      -> the row sits in a test file
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const EX = `(COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true'))`
const scope = `FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file f ON f.id = s.file_id
  WHERE f.language='solidity' AND r.target_symbol_id IS NULL AND NOT ${EX}
    AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
    AND json_extract(r.metadata,'$.externalReason') IS NULL`

const total = (q(`SELECT COUNT(*) n ${scope}`)[0] as any).n
const withExt = (q(`SELECT COUNT(*) n ${scope} AND json_extract(r.metadata,'$.externalTarget') IS NOT NULL`)[0] as any).n
const withTest = (q(`SELECT COUNT(*) n ${scope} AND json_extract(r.metadata,'$.isTestCode')=1`)[0] as any).n
const both = (q(`SELECT COUNT(*) n ${scope} AND json_extract(r.metadata,'$.externalTarget') IS NOT NULL AND json_extract(r.metadata,'$.isTestCode')=1`)[0] as any).n
const neither = (q(`SELECT COUNT(*) n ${scope} AND json_extract(r.metadata,'$.externalTarget') IS NULL AND COALESCE(json_extract(r.metadata,'$.isTestCode'),0)<>1`)[0] as any).n

console.log(`GAP total                         ${total}`)
console.log(`  carry externalTarget (S2-30)    ${withExt}`)
console.log(`  carry isTestCode                ${withTest}`)
console.log(`  both                            ${both}`)
console.log(`  NEITHER (the truly unexplained) ${neither}`)

console.log("\nthe NEITHER rows, by kind:")
for (const r of q(`SELECT r.relationship_type k, COUNT(*) n ${scope}
  AND json_extract(r.metadata,'$.externalTarget') IS NULL
  AND COALESCE(json_extract(r.metadata,'$.isTestCode'),0)<>1
  GROUP BY k ORDER BY n DESC`)) console.log(`  ${String(r.n).padStart(4)} ${r.k}`)

console.log("\nthe NEITHER `uses` rows — what kind of reference are they?")
for (const r of q(`SELECT
    json_extract(r.metadata,'$.isMemberReference') mem,
    json_extract(r.metadata,'$.viaObjectBase') base,
    json_extract(r.metadata,'$.isVariableReference') vr,
    COUNT(*) n ${scope}
  AND json_extract(r.metadata,'$.externalTarget') IS NULL
  AND COALESCE(json_extract(r.metadata,'$.isTestCode'),0)<>1
  AND r.relationship_type='uses'
  GROUP BY mem, base, vr ORDER BY n DESC`))
  console.log(`  ${String(r.n).padStart(4)} member=${r.mem} base=${JSON.stringify(r.base)} var=${r.vr}`)

console.log("\nthe NEITHER rows, sample targets:")
for (const r of q(`SELECT r.relationship_type k, r.target_external t ${scope}
  AND json_extract(r.metadata,'$.externalTarget') IS NULL
  AND COALESCE(json_extract(r.metadata,'$.isTestCode'),0)<>1 LIMIT 12`))
  console.log(`  ${String(r.k).padEnd(12)} ${JSON.stringify(r.t)}`)
