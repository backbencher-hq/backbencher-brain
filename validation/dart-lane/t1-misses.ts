#!/usr/bin/env -S npx tsx
/** Characterise the T1 misses: the target file does not match our DECL regex. Is that our regex,
 *  or a wrong target? Reads the target's own source and looks for the name in ANY declaration-like
 *  position (a broader grammar than the first regex). */
import Database from "better-sqlite3"
import { readFileSync, existsSync } from "node:fs"
const db = new Database(process.argv[2]!, { readonly: true })
const proj = (db.prepare("SELECT project_id AS p FROM brain_index_status WHERE project_id <> '__schema__' LIMIT 1").get() as any).p
const pathOf = new Map<string, string>()
for (const r of db.prepare("SELECT id, path FROM brain_file WHERE project_id = ?").all(proj) as any[]) pathOf.set(String(r.id), String(r.path))
const rows = db.prepare(`SELECT r.target_external AS name, ts.file_id AS tf, r.relationship_type AS typ
   FROM brain_relationship r JOIN brain_symbol ss ON ss.id=r.source_symbol_id
   JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file f ON f.id=ss.file_id
  WHERE r.project_id=? AND lower(COALESCE(f.language,''))='dart'
    AND json_extract(r.metadata,'$.bindingBasis')='dart-library-reachability'`).all(proj) as any[]
const NARROW = (n: string) => new RegExp(`(class|mixin|enum|extension|typedef|abstract class|const|final|var|void|Future|static|get|set)\\s+${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`)
const cache = new Map<string, string | null>()
const txt = (a: string) => { if (cache.has(a)) return cache.get(a)!; let t: string | null = null; try { if (existsSync(a)) t = readFileSync(a, "utf8") } catch {} cache.set(a, t); return t }
let narrowNo = 0, somewhere = 0, nowhere = 0; const ex: any[] = []
for (const r of rows) {
  const t = txt(pathOf.get(String(r.tf)) ?? "")
  if (t === null || NARROW(String(r.name)).test(t)) continue
  narrowNo++
  if (t.includes(String(r.name))) { somewhere++; if (ex.length < 6) ex.push({ n: r.name, typ: r.typ, f: pathOf.get(String(r.tf))?.split(".corpus3/flutter/")[1] }) }
  else nowhere++
}
console.log(`T1 narrow-regex misses: ${narrowNo.toLocaleString()}`)
console.log(`  name appears elsewhere in target file (broader grammar)  ${somewhere.toLocaleString()}`)
console.log(`  name appears NOWHERE in target file                      ${nowhere.toLocaleString()}`)
for (const e of ex) console.log(`    ${e.n} (${e.typ})  ${e.f}`)
db.close()
