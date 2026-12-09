// For each stored SQL lead whose reach is a file-read, print the SOURCE CALL's
// first argument and whether the symbol body contains its assignment.
import { BrainDatabase } from "../../../../src/brain/database"
import { readFileSync } from "node:fs"
const pid = process.argv[2]!
const raw: any = await BrainDatabase.getRawInstance(pid, { readonly: true })
const rows = raw.prepare(`
  SELECT bf.relative_path p, f.sink_line sl, f.source_line srcl, f.evidence e
    FROM brain_security_flow f LEFT JOIN brain_file bf ON bf.id=f.file_id
   WHERE f.project_id=? AND f.vulnerability_type='sql_injection'
   ORDER BY bf.relative_path, f.sink_line`).all(pid) as any[]
const seen = new Set<string>()
for (const r of rows) {
  const ev = JSON.parse(r.e)
  const reach = (ev.reachPath ?? []).join(" ")
  if (!reach.includes("file-read") && !reach.includes("readFileSync")) continue
  const key = `${r.p}:${r.srcl}`
  if (seen.has(key)) continue
  seen.add(key)
  const abs = `validation/tools/bb_security/work/fixture-real/${r.p}`
  const lines = readFileSync(abs, "utf8").split("\n")
  const line = lines[r.srcl - 1] ?? ""
  console.log(`${r.p}:${r.srcl}  ${line.trim().slice(0, 90)}`)
}
process.exit(0)
