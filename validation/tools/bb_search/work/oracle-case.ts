import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const base = (x: string) => `SELECT COUNT(*) n FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
  WHERE s.project_id=? AND COALESCE(s.line_start,0)>0 AND s.name NOT LIKE '/%/%' AND ${x}`
const esc = (q: string) => q.replace(/[\\%_]/g, m => "\\" + m)
const cnt = (x: string, ...p: any[]) => (db.prepare(base(x)).get(P, ...p) as any).n
const out: any = { pragma: db.pragma("case_sensitive_like", { simple: true }) }
for (const q of ["arp_spoof", "arpspoofer", "newarpspoofer", "NEWARPSPOOFER"]) {
  out[q] = {
    exact_cs: cnt("s.name = ?", q),
    exact_ci: cnt("s.name = ? COLLATE NOCASE", q),
    like_ci: cnt("s.name LIKE ? ESCAPE '\\'", `%${esc(q)}%`),
    like_as_written_by_caseSensitiveEngine: cnt("s.name LIKE ? ESCAPE '\\'", `%${esc(q)}%`),
    literal_instr_cs: cnt("instr(s.name, ?) > 0", q),
  }
}
// What a case-sensitive LIKE would be, stated explicitly for contrast
db.pragma("case_sensitive_like = ON")
out.like_with_pragma_ON = {}
for (const q of ["arp_spoof", "arpspoofer", "newarpspoofer", "NEWARPSPOOFER"]) out.like_with_pragma_ON[q] = cnt("s.name LIKE ? ESCAPE '\\'", `%${esc(q)}%`)
db.pragma("case_sensitive_like = OFF")
console.log(JSON.stringify(out, null, 2))
