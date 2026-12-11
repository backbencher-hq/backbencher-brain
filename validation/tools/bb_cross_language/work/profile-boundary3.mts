import { Database } from "bun:sqlite"
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(DB, { readonly: true })
const FAM = (c: string) => `CASE lower(${c}) WHEN 'tsx' THEN 'typescript' WHEN 'jsx' THEN 'javascript' WHEN 'mts' THEN 'typescript' WHEN 'cts' THEN 'typescript' WHEN 'mjs' THEN 'javascript' WHEN 'cjs' THEN 'javascript' ELSE lower(${c}) END`
const t = (label: string, fn: () => any) => {
  const t0 = performance.now()
  let v: any
  try { v = fn() } catch (e: any) { v = `ERR ${e.message}` }
  return { label, ms: Math.round(performance.now() - t0), value: v }
}
const out: any[] = []
// exact-label unflagged (today's definition)
out.push(t("exact labels, is_cross_language=0", () =>
  (db.prepare(`SELECT COUNT(*) AS c FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
    JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
   WHERE r.project_id=? AND r.is_cross_language=0 AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND sf.language<>tf.language`).get(P) as any).c))
// family-normalised, all rows
out.push(t("family-normalised, all rows (== scanned semantics)", () =>
  (db.prepare(`SELECT COUNT(*) AS c FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
    JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
   WHERE r.project_id=? AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND ${FAM("sf.language")} <> ${FAM("tf.language")}`).get(P) as any).c))
// family-normalised, unflagged
out.push(t("family-normalised, is_cross_language=0", () =>
  (db.prepare(`SELECT COUNT(*) AS c FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
    JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
   WHERE r.project_id=? AND r.is_cross_language=0 AND sf.language IS NOT NULL AND tf.language IS NOT NULL AND ${FAM("sf.language")} <> ${FAM("tf.language")}`).get(P) as any).c))
// temp-table language map, family-normalised, unflagged
out.push(t("temp lang map", () => {
  db.run(`CREATE TEMP TABLE IF NOT EXISTS _lang(sid TEXT PRIMARY KEY, lang TEXT)`)
  db.run(`INSERT OR REPLACE INTO _lang SELECT s.id, ${FAM("f.language")} FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
          WHERE s.project_id='${P}' AND f.language IS NOT NULL AND f.language<>''`)
  return (db.prepare(`SELECT COUNT(*) AS c FROM brain_relationship r
     JOIN _lang a ON a.sid=r.source_symbol_id JOIN _lang b ON b.sid=r.target_symbol_id
    WHERE r.project_id=? AND r.is_cross_language=0 AND a.lang<>b.lang`).get(P) as any).c
}))
// flagged family-normalised (for the denominator algebra check)
out.push(t("family-normalised, flagged", () =>
  (db.prepare(`SELECT COUNT(*) AS c FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
    JOIN brain_symbol ts ON ts.id=r.target_symbol_id JOIN brain_file tf ON tf.id=ts.file_id
   WHERE r.project_id=? AND r.is_cross_language=1 AND ${FAM("sf.language")} <> ${FAM("tf.language")}`).get(P) as any).c))
console.log(JSON.stringify(out, null, 2))
db.close()
