import { BrainDatabase } from "../../../../src/brain/database"
const pid = process.argv[2]!
const raw: any = await BrainDatabase.getRawInstance(pid, { readonly: true })
const files = raw.prepare("SELECT language, COUNT(*) c FROM brain_file WHERE project_id=? GROUP BY language ORDER BY c DESC").all(pid) as any[]
const leads = raw.prepare(`SELECT bf.language lang, COUNT(*) c FROM brain_security_flow f LEFT JOIN brain_file bf ON bf.id=f.file_id WHERE f.project_id=? GROUP BY bf.language`).all(pid) as any[]
const leadMap = new Map(leads.map((r: any) => [r.lang, r.c]))
console.log("language        files   leads   leads/1k-files")
for (const r of files) {
  const l = r.language ?? "(null)"
  const n = Number(leadMap.get(r.language) ?? 0)
  console.log(`${String(l).padEnd(15)} ${String(r.c).padStart(6)} ${String(n).padStart(7)}   ${(n / r.c * 1000).toFixed(1)}`)
}
process.exit(0)
