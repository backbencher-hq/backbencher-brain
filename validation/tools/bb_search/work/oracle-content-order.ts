// Why does the contentslice zerosymbols? Check corpus composition by language/kind.
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const slice = `SELECT s.id, s.name, s.symbol_type AS t, f.language AS lang, f.relative_path AS rp
   FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
   WHERE s.project_id=? AND COALESCE(s.line_start,0)>0 AND s.name NOT LIKE '/%/%' LIMIT 25000`
const rows = db.prepare(slice).all(P) as any[]
const byLang = new Map<string, number>(), byKind = new Map<string, number>()
for (const r of rows) { byLang.set(r.lang, (byLang.get(r.lang) ?? 0) + 1); byKind.set(r.t, (byKind.get(r.t) ?? 0) + 1) }
const target = rows.filter(r => /^[A-Za-z_][A-Za-z0-9_]{25,}$/.test(r.name) && r.lang !== "go")
console.log(JSON.stringify({ slice_size: rows.length, byLang: Object.fromEntries([...byLang].sort((a,b)=>b[1]-a[1])), byKind: Object.fromEntries([...byKind].sort((a,b)=>b[1]-a[1])), long_non_go_names: target.slice(0,5) }, null, 2))
