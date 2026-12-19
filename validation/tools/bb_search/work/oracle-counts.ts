// Sweep oracle: independent SQL counts over the SAME index the tool reads.
// Scope rules mirror the engine's base predicate (line_start>0, not a path-name).
import Database from "better-sqlite3"
const DB = "validation/tools/bb_search/work/oracle/brain.db"
const PROJECT = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const db = new Database(DB, { readonly: true, fileMustExist: true })
const base = (extra: string) =>
  `SELECT COUNT(*) AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
   WHERE s.project_id = ? AND COALESCE(s.line_start,0) > 0 AND s.name NOT LIKE '/%/%' AND ${extra}`
const like = (q: string) => q.replace(/[\\%_]/g, m => "\\" + m)
const q = (sql: string, ...p: any[]) => (db.prepare(sql).get(PROJECT, ...p) as any).n

const rows: any[] = []
for (const [label, name] of [["exact-arpspoofer", "ArpSpoofer"], ["exact-title", "title"], ["mixed-case", "newarpspoofer"]] as const) {
  rows.push({
    label, name,
    exact_ci: q(base("s.name = ? COLLATE NOCASE"), name),
    exact_cs: q(base("s.name = ?"), name),
    substr_ci: q(base("s.name LIKE ? ESCAPE '\\'"), `%${like(name)}%`),
    // SQLite LIKE is ASCII-case-insensitive by default; measure the pragma so the
    // oracle says what the ENGINE's LIKE actually means here.
    substr_like_pragma: (db.pragma("case_sensitive_like", { simple: true }) as any),
    substr_literal_C: q(base("instr(s.name, ?) > 0"), name),
  })
}
rows.push({ label: "total-scope-rows", total: q(base("1=1")) })
console.log(JSON.stringify({ corpus: DB, pragma_case_sensitive_like: db.pragma("case_sensitive_like", { simple: true }), rows }, null, 2))
