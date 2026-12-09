// SEC-009: the answer's freshness measures the FILE, not the FINDING.
// If a file has not changed since it was indexed, the answer calls it fresh —
// even when the row was written by a rule set that no longer exists.
import { BrainDatabase } from "../../../../src/brain/database"
import { resolveRowsFreshnessDetailed } from "../../../../src/brain/freshness"

const pid = process.argv[2]!
const raw: any = await BrainDatabase.getRawInstance(pid, { readonly: true })
const rows = raw.prepare(`
  SELECT bf.id fid, bf.relative_path p, f.time_created t, f.rule_id r
    FROM brain_security_flow f LEFT JOIN brain_file bf ON bf.id=f.file_id
   WHERE f.project_id=? AND bf.relative_path LIKE 'functions/%'
   ORDER BY bf.relative_path LIMIT 3`).all(pid) as any[]

const detail = resolveRowsFreshnessDetailed(raw, pid, rows.map((r: any) => ({ fileId: r.fid })))
for (const r of rows) {
  const status = detail?.statuses?.get(r.fid) ?? "?"
  const writeTime = new Date(Number(r.t)).toISOString()
  console.log(`${r.p}  fileFreshness=${status}  rowWrittenAt=${writeTime}  rule=${r.r}`)
}
console.log(`\nVERDICT: the answer reports these files "${[...(detail?.statuses?.values() ?? [])].join(",") || "fresh"}",`)
console.log(`so the reader is told the lead is current. The ROW is ${Math.round((Date.now() - Math.min(...rows.map((r:any)=>Number(r.t)))) / 86400000)} day(s) old`)
console.log(`and no column stores which rule set produced it, so no surface CAN tell.`)
process.exit(0)
