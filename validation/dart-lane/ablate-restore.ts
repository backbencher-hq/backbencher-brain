#!/usr/bin/env -S npx tsx
/**
 * ABLATION — which half of the restore proof actually does the work?
 *
 * The repointed-target attack showed reachability alone accepts 42% of random repoints, because a
 * Dart barrel's export closure is enormous (403 files from one `package:flutter/widgets.dart`
 * import). That is not a defect in the rule — it is what Dart scope IS — but it means the rule
 * cannot be the thing that makes the restore correct. This measures which requirement does.
 *
 *   (a) UNIQUENESS  the target name is declared exactly once in the project
 *   (b) REACHABILITY the declaring file is in the source's import+export closure
 *
 * Three populations are compared: (a) alone, (a)+(b) = the shipped rule, and (b) alone.
 * If (b) alone accepts far more than it should, then (a) is the load-bearing requirement and the
 * module's documentation MUST say so rather than crediting reachability.
 */
import Database from "better-sqlite3"
const DB = process.argv[2]
if (!DB) { console.error("usage: ablate-restore.ts <copy-or-live-store.db>"); process.exit(2) }
const db = new Database(DB, { readonly: true })
const proj = (db.prepare("SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1").get() as any).p
const { dartLibraryReachability } = await import("../../src/ast/dart-library-reachability")
const reach = dartLibraryReachability(db, proj)
const decls = new Map<string, Array<{ file: string }>>()
for (const r of db.prepare("SELECT name, file_id FROM brain_symbol WHERE project_id = ?").all(proj) as any[]) {
  const k = String(r.name ?? ""); if (!k) continue
  const a = decls.get(k) ?? []; a.push({ file: String(r.file_id) }); decls.set(k, a)
}
const rows = db.prepare(`SELECT r.target_external AS name, ss.file_id AS sf
   FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
   JOIN brain_file f ON f.id=ss.file_id
  WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart' AND r.target_symbol_id IS NULL
    AND json_extract(r.metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'`).all(proj) as any[]

let aOnly = 0, both = 0, bOnly = 0
const bRejectAmbiguous = { n: 0, reachTrue: 0 }
for (const r of rows) {
  const c = decls.get(String(r.name ?? "")) ?? []
  const unique = c.length === 1
  const reachable = c.length >= 1 && c.some((d) => reach(String(r.sf ?? ""), d.file))
  if (unique) aOnly++
  if (unique && reachable) both++
  if (reachable) bOnly++
  // of the AMBIGUOUS rows (name declared 2+ times), how many would reachability alone accept?
  if (!unique && c.length > 1) { bRejectAmbiguous.n++; if (reachable) bRejectAmbiguous.reachTrue++ }
}
const p = (n: number) => ((n / rows.length) * 100).toFixed(1)
console.log(`refused-r1 dart rows                                        ${rows.length.toLocaleString()}`)
console.log(`  (a) ALONE   unique name, reachability IGNORED             ${aOnly.toLocaleString().padStart(7)}  (${p(aOnly)}%)`)
console.log(`  (a)+(b)     SHIPPED rule                                  ${both.toLocaleString().padStart(7)}  (${p(both)}%)`)
console.log(`  (b) ALONE   reachability only, uniqueness IGNORED         ${bOnly.toLocaleString().padStart(7)}  (${p(bOnly)}%)`)
console.log(``)
console.log(`  (b) rejects ${(aOnly - both).toLocaleString()} of the ${aOnly.toLocaleString()} unique-name rows ` +
  `= ${((aOnly - both) / aOnly * 100).toFixed(1)}% of (a)'s acceptances`)
console.log(`  ambiguous rows (name declared 2+ times): ${bRejectAmbiguous.n.toLocaleString()}, of which reachability ` +
  `alone would have ACCEPTED ${bRejectAmbiguous.reachTrue.toLocaleString()} ` +
  `(${(bRejectAmbiguous.reachTrue / Math.max(1, bRejectAmbiguous.n) * 100).toFixed(1)}%)`)
console.log(``)
console.log(`VERDICT: ${(aOnly - both) / Math.max(1, aOnly) < 0.05
  ? "UNIQUENESS (a) is the load-bearing requirement; reachability (b) filters a small remainder."
  : "reachability (b) contributes material filtering."}`)
db.close()
