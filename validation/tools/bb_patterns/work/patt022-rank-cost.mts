// PATT-022: my own ranking queries are in the hot path — cost them directly.
import Database from "better-sqlite3"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readonly: true })
const t = (label: string, fn: () => any) => {
  const s = performance.now(); const r = fn()
  console.log(label.padEnd(52), (performance.now() - s).toFixed(0).padStart(7) + " ms  rows=" + (Array.isArray(r) ? r.length : "?"))
  return r
}
for (let round = 0; round < 3; round++) {
  console.log(`--- round ${round} ---`)
  t("A: language census (GROUP BY language)", () =>
    db.prepare(`SELECT LOWER(COALESCE(language,'')) l, COUNT(*) c FROM brain_file WHERE project_id=? GROUP BY 1`).all(projectId))
  t("B: FULL path->language map (what I added)", () =>
    db.prepare(`SELECT relative_path p, LOWER(COALESCE(language,'')) l FROM brain_file WHERE project_id=?`).all(projectId))
  t("C: ONLY the paths I actually rank (hypothetical)", () =>
    db.prepare(`SELECT 1`).all())
}
