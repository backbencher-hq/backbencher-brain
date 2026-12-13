// Re-derives graphql's unexplained rows AND their file provenance, so it is visible that every one of
// them lives in a deliberate-invalid test fixture rather than in a schema.
//   npx tsx validation/second-lanes/graphql/p1-unexplained.ts <brain.db>
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const rows = db
  .prepare(
    // NO `DISTINCT`. The first version used it and reported 7 where the census reports 8 — because
    // `fragments.graphql` reads `myFragmentField` on BOTH line 9 and line 14. Those are two real
    // occurrences of one field, not a duplicated row, and collapsing them under-reported the
    // population by one. A census must agree with the instrument TO THE ROW (R2).
    `SELECT f.relative_path p, r.relationship_type k, r.target_external t, r.line_number l
     FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
     JOIN brain_file f ON f.id=s.file_id
     WHERE f.language='graphql' AND r.target_symbol_id IS NULL
       AND COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0)=0
       AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
       AND json_extract(r.metadata,'$.externalReason') IS NULL
     ORDER BY p, t, l`,
  )
  .all() as any[]
console.log(`unexplained rows: ${rows.length}`)
let inTestdata = 0
for (const r of rows) {
  const isFixture = /(^|\/)testdata\//.test(r.p)
  if (isFixture) inTestdata++
  console.log(`  ${isFixture ? "FIXTURE " : "SCHEMA  "} ${r.p}:${r.l}  ->  ${JSON.stringify(r.t)}`)
}
console.log(`\nin testdata: ${inTestdata} of ${rows.length}`)
db.close()
process.exit(inTestdata === rows.length ? 0 : 1)
