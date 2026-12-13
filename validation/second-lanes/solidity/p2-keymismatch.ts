// KEY MISMATCH CHECK: the solidity analyzer writes `externalTarget`, but the canonical taxonomy and the
// coverage instrument read `isExternalTarget`. If both spellings exist in the store with different
// populations, one of them is invisible to every census that reads the other.
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

console.log("== store-wide: which external spellings exist, and how many rows each")
for (const key of ["isExternalTarget", "externalTarget"]) {
  const r = db
    .prepare(`SELECT COUNT(*) n, SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) bound
      FROM brain_relationship WHERE json_extract(metadata, ?) IS NOT NULL`)
    .get(`$.${key}`) as any
  console.log(`  ${key.padEnd(18)} rows ${String(r.n).padStart(7)}  (bound ${r.bound})`)
}

console.log("\n== rows carrying externalTarget but NOT isExternalTarget (invisible to the taxonomy)")
const gap = db
  .prepare(`SELECT COUNT(*) n FROM brain_relationship
    WHERE json_extract(metadata,'$.externalTarget') IS NOT NULL
      AND json_extract(metadata,'$.isExternalTarget') IS NULL`)
  .get() as any
console.log("  ", JSON.stringify(gap))

console.log("\n== per language, for the solidity calls that carry calleeKind=external")
for (const r of q(`SELECT json_extract(metadata,'$.externalTarget') a,
   json_extract(metadata,'$.isExternalTarget') b, COUNT(*) n
  FROM brain_relationship
  WHERE relationship_type='calls' AND target_symbol_id IS NULL
    AND json_extract(metadata,'$.calleeKind')='external'
  GROUP BY a,b`)) console.log("  ", JSON.stringify(r))
