// READ-ONLY: how many rows would the mechanismTier wiring change, per store, and
// does it leave `name-resolution` untouched? Reads indexes mode=ro; writes nothing.
const stores: Array<[string, string]> = [
  ["SampleApp (T2 reference)", "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"],
  ["aspnetcore (11,875 files)", "<corpus-root>/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db"],
]
import Database from "better-sqlite3"

const ADMISSIBLE = ["import-path", "include-chain", "ffi", "subprocess", "http-contract", "generated-code"]
for (const [label, path] of stores) {
  const db = new Database(path, { readonly: true, fileMustExist: true })
  const flagged = (db.prepare("SELECT count(*) c FROM brain_relationship WHERE is_cross_language=1").get() as any).c
  const hit = db.prepare(
    `SELECT bridge_mechanism m, count(*) c FROM brain_relationship
      WHERE is_cross_language=1 AND bridge_mechanism IS NOT NULL
        AND json_extract(metadata,'$.bindingBasis')='name-only'
      GROUP BY bridge_mechanism ORDER BY c DESC`,
  ).all() as Array<{ m: string; c: number }>
  console.log(`\n${label}: ${flagged.toLocaleString()} flagged rows`)
  let changed = 0
  for (const h of hit) {
    const admissible = ADMISSIBLE.includes(h.m)
    if (admissible) changed += h.c
    console.log(`   ${h.m.padEnd(16)} name-only rows=${String(h.c).padStart(5)}  -> ${admissible ? "TIER CHANGES (mechanism wins)" : "unchanged (not admissible)"}`)
  }
  console.log(`   rows whose tier would change: ${changed}`)
  db.close()
}
