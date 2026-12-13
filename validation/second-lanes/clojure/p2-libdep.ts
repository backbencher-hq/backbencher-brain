// S2-17: the 124 `needs-external-flag` rows — what do they actually NAME?
// R4 says a row may only become external ON THE MERITS, so before flagging anything I must see whether
// these libraries are genuinely outside the project (a third-party dep) or declared IN the corpus.
import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const EX = `(COALESCE(json_extract(r.metadata,'$.isExternalTarget'),0) IN (1,'1','true'))`
const rows = q(`SELECT r.relationship_type kind, r.target_external tgt, r.metadata md
  FROM brain_relationship r
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  JOIN brain_file f ON f.id = s.file_id
  WHERE f.language='clojure' AND r.target_symbol_id IS NULL
    AND NOT ${EX}
    AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
    AND json_extract(r.metadata,'$.externalReason') IS NULL
    AND json_extract(r.metadata,'$.isLibraryDep') = 1`)

console.log(`rows with isLibraryDep and no policy/flag: ${rows.length}`)
const byKind = new Map<string, number>()
const targets = new Map<string, number>()
for (const r of rows) {
  byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + 1)
  const t = String(r.tgt ?? "<null>")
  targets.set(t, (targets.get(t) ?? 0) + 1)
}
console.log("by kind:", JSON.stringify([...byKind.entries()]))
console.log(`\ndistinct target names: ${targets.size}`)
for (const [t, n] of [...targets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${String(n).padStart(4)} ${t}`)

// Is the name declared ANYWHERE in the clojure population? If yes it is not external on the merits.
const nsPrefix = (t: string) => (t.includes("/") ? t.slice(0, t.indexOf("/")) : t)
console.log("\n-- does the named NAMESPACE exist as a clojure file/namespace in this project? --")
let declared = 0
let notDeclared = 0
const notDeclaredSample: string[] = []
for (const [t, n] of targets.entries()) {
  const ns = nsPrefix(t)
  const hit = q(`SELECT COUNT(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
    WHERE f.language='clojure' AND (s.name = ? OR s.qualified_name = ?)`, ns, ns)[0].c
  if (hit > 0) declared += n
  else {
    notDeclared += n
    if (notDeclaredSample.length < 10) notDeclaredSample.push(ns)
  }
}
console.log(`  declared in the project: ${declared} rows`)
console.log(`  NOT declared          : ${notDeclared} rows`)
console.log(`  sample not-declared namespaces: ${JSON.stringify(notDeclaredSample)}`)
