// Author: Muhammad Ishaq Khan
// THE RESOLUTION AUDIT — the number behind per-language trustworthiness.
//
// A `calls` row with NO target cannot appear in ANY graph answer: the caller
// query joins the target side, the callee query joins the source side. So the
// fraction of `calls` rows that carry a target is an UPPER BOUND on what a
// caller/callee answer can ever show. This measures it per index and per
// language, and says plainly which languages are unusable for a call census.
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
const DIR = process.argv[2]
async function main() {
  const pid = getProjectId(DIR)
  const raw = await BrainDatabase.getRawInstance(pid, { readonly: true })
  const status = (raw.prepare("SELECT status FROM brain_index_status").get() as any)?.status
  console.log(`project=${DIR}\nindexStatus=${status ?? "(none)"}\n`)
  console.log("language      calls   withTarget  rate   srcOnly  neither")
  const rows = raw.prepare(`
    SELECT COALESCE(f.language,'?') lang,
           COUNT(*) n,
           SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) wt,
           SUM(CASE WHEN r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) ws,
           SUM(CASE WHEN r.target_symbol_id IS NULL AND r.source_symbol_id IS NULL THEN 1 ELSE 0 END) neither
      FROM brain_relationship r
      LEFT JOIN brain_symbol sb ON sb.id = r.source_symbol_id AND sb.project_id = r.project_id
      LEFT JOIN brain_file f ON f.id = sb.file_id AND f.project_id = r.project_id
     WHERE r.project_id = ? AND r.relationship_type = 'calls'
     GROUP BY 1 ORDER BY 2 DESC
  `).all(pid) as any[]
  for (const x of rows) {
    const rate = x.n > 0 ? (Number(x.wt) / Number(x.n)) : 0
    console.log(`${String(x.lang).padEnd(12)} ${String(x.n).padStart(6)}  ${String(x.wt).padStart(9)}  ${rate.toFixed(3)}  ${String(x.ws).padStart(7)}  ${String(x.neither).padStart(7)}`)
  }
  const tot = rows.reduce((n, x) => n + Number(x.n), 0)
  const totWt = rows.reduce((n, x) => n + Number(x.wt), 0)
  console.log(`\nALL: ${totWt}/${tot} = ${tot > 0 ? (totWt / tot).toFixed(3) : "n/a"} of calls rows can ever appear as an edge`)
  process.exit(0)
}
main()
