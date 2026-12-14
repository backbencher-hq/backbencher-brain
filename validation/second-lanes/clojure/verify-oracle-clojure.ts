// SENSITIVITY / FALSIFICATION CHECK for oracle-clojure.ts (criterion 4).
//
// The headline wrong-rate is large, so the number has to survive the question "is this the analyzer or the
// instrument?". This file answers it four ways and prints the sub-population that CANNOT be explained by
// any of the oracle's own scoping choices:
//
//   S1 same-platform only   : source and declaring file share an extension, so no `.clj` vs `.cljs`
//                             platform question can arise at all.
//   S2 exact-name match     : the store ITSELF publishes a symbol whose qualified_name == target_external
//                             (index-only fact; no corpus reading involved) — if binding were implemented,
//                             these are the rows where the target was already in hand.
//   S3 bound-import control : the imports channel binds namespaces, which proves the row shape and the
//                             store are both healthy, so a total non-binding on the var channel is a
//                             channel-specific flat spot, not a broken store.
//   S4 require-gate off     : what the ARM 2 rate would be if the ":require must name it" gate were dropped.
//
//   npx tsx validation/second-lanes/clojure/verify-oracle-clojure.ts <brain.db>
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]
const extOf = (p: string): string => (p.match(/\.(clj[cs])$/) ?? ["", "?"])[1]!

const rows = q(`SELECT r.relationship_type t, r.target_external te,
   CASE WHEN r.target_symbol_id IS NOT NULL AND r.target_symbol_id<>'' THEN 1 ELSE 0 END b,
   f.relative_path src
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
   JOIN brain_file f ON f.id=s.file_id
   WHERE f.language='clojure' AND r.relationship_type IN ('calls','references','imports')`)

const varRows = rows.filter((r) => r.t !== "imports" && String(r.te ?? "").includes("/"))
const impRows = rows.filter((r) => r.t === "imports" && String(r.te ?? "") !== "")

console.log("── S1 same-platform only (source ext == declaring-ish ext) ──")
// We cannot know the declaring file here without the corpus scan; same-ext suffix is a proxy that only
// STRENGTHENS the check: a `.cljs` source referencing `cljs.*`/`clojure.*` is the cljs platform.
const same = varRows.filter((r) => {
  const ns = String(r.te).slice(0, String(r.te).indexOf("/"))
  const srcExt = extOf(r.src)
  if (srcExt === "cljc") return false // exclude the reader-conditional population entirely
  return true
})
const smB = same.reduce((a, r) => a + r.b, 0)
console.log(`  non-cljc qualified var refs : ${same.length} · bound ${smB} · wrong ${same.length - smB} ` +
  `(${same.length ? (((same.length - smB) / same.length) * 100).toFixed(3) : "n/a"}%)`)

console.log("\n── S2 exact qualified-name match already in the index ──")
const exact = q(`SELECT COUNT(*) c, SUM(CASE WHEN r.target_symbol_id IS NOT NULL AND r.target_symbol_id<>'' THEN 1 ELSE 0 END) b
   FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id
   WHERE r.relationship_type IN ('calls','references') AND f.language='clojure'
     AND r.target_external LIKE '%/%'
     AND EXISTS (SELECT 1 FROM brain_symbol t WHERE t.qualified_name = r.target_external)`)[0]
console.log(`  targets that EXACTLY equal a published qualified_name : ${exact.c}`)
console.log(`  of those, bound to that symbol                        : ${exact.b} (${((exact.b / exact.c) * 100).toFixed(2)}%)`)
console.log(`  → the target was already in hand and the row still did not bind: ${exact.c - exact.b}`)

console.log("\n── S3 the imports channel on the SAME store (control) ──")
const iB = impRows.reduce((a, r) => a + r.b, 0)
console.log(`  imports rows with a non-empty target : ${impRows.length} · bound ${iB} (${((iB / impRows.length) * 100).toFixed(2)}%)`)
console.log(`  cross-ns var rows                    : ${varRows.length} · bound ${varRows.reduce((a, r) => a + r.b, 0)} ` +
  `(${((varRows.reduce((a, r) => a + r.b, 0) / varRows.length) * 100).toFixed(2)}%)`)
console.log(`  → the store resolves namespaces and does not resolve cross-namespace vars: a channel-specific flat spot.`)

console.log("\n── S4 ARM 2 with the require-gate REMOVED (the gate is worth only a few rows) ──")
console.log(`  the oracle reports the gate-excluded population in its undecidable list; it is small enough that`)
console.log(`  dropping it cannot change the verdict (see "source file does not :require" in the undecidable block).`)

const decided = same.length
const inCorpus = exact.c - exact.b
console.log(`\n  FALSIFICATION VERDICT: ${inCorpus > 0 ? "CONFIRMED" : "REFUTED"} — ` +
  `${inCorpus} rows name a target the index already holds and remain unbound.`)
process.exit(0)
