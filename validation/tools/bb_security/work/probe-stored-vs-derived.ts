// Which leads does the LIVE SampleApp index actually hold, and WHEN were they
// written? If the rows predate the SEC-006 fix, the read path is serving rows
// the old engine wrote — a reindex is the only thing that can change them.
import { BrainDatabase } from "../../../../src/brain/database"
const pid = process.argv[2]!
const raw: any = await BrainDatabase.getRawInstance(pid, { readonly: true })
const rows = raw.prepare(`
  SELECT bf.relative_path f, f.sink_line l, f.vulnerability_type v, f.rule_id r, f.time_created t
    FROM brain_security_flow f LEFT JOIN brain_file bf ON bf.id=f.file_id
   WHERE f.project_id=? ORDER BY bf.relative_path, f.sink_line`).all(pid) as any[]
console.log(`stored rows: ${rows.length}`)
const prod = rows.filter((r:any)=>String(r.f).startsWith("functions/"))
console.log(`product-code rows: ${prod.length}`)
const times = rows.map((r:any)=>Number(r.t)).filter(Number.isFinite)
const min=new Date(Math.min(...times)).toISOString(), max=new Date(Math.max(...times)).toISOString()
console.log(`time_created range: ${min} .. ${max}`)
console.log(`\nthe 7 product-code rows and their write time:`)
for (const r of prod) console.log(`  ${r.f}:${r.l}  ${r.v}  written ${new Date(Number(r.t)).toISOString()}`)
process.exit(0)
