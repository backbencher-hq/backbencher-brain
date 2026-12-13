// How much of the orphan census lives in VENDORED ASSET BUNDLES that the shared
// isMinifiedOrVendorAsset() predicate does not recognise? These are unminified
// third-party bundles (Font Awesome's fontawesome.js) shipped inside the source tree,
// so the `.min.` suffix rule misses them and the path rule has no `assets` segment.
import { DatabaseSync } from "node:sqlite"
const db = new DatabaseSync(process.argv[2], { readOnly: true } as any)
const pid = process.argv[3]
const rows = db.prepare(`
  SELECT f.relative_path p, COUNT(*) c
  FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
  WHERE s.project_id = ? AND s.symbol_type IN ('function','method','class','interface','struct','enum')
  GROUP BY f.relative_path`).all(pid) as any[]
const bundles = rows.filter(r => /\/assets\/.*\.js$/.test(String(r.p)))
console.log(`files under an assets/ dir with .js: ${bundles.length}`)
console.log(`symbols in them                    : ${bundles.reduce((a,b)=>a+Number(b.c),0)}`)
console.log("samples:")
for (const b of bundles.slice(0,10)) console.log(`  ${String(b.c).padStart(5)} symbols  ${b.p}`)
// Are any of them actually product code the project authors wrote?
const productLike = bundles.filter(b => !/fontawesome|bootstrap|jquery|vendor|third|lib\//i.test(String(b.p)))
console.log(`\nassets/*.js NOT matching a known vendor name: ${productLike.length}`)
for (const b of productLike.slice(0,10)) console.log(`  ${String(b.c).padStart(5)} symbols  ${b.p}`)
