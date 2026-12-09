import { BrainDatabase } from "../../../../src/brain/database"
const pid = process.argv[2]!
const raw: any = await BrainDatabase.getRawInstance(pid, { readonly: true })
const cols = raw.prepare("PRAGMA table_info(brain_symbol)").all() as any[]
console.log("brain_symbol columns:", cols.map((c: any) => c.name).join(", "))
const one = raw.prepare("SELECT * FROM brain_symbol WHERE project_id=? LIMIT 1").get(pid) as any
console.log("\nsample keys:", Object.keys(one).join(", "))
for (const k of ["start_line","end_line","start_index","end_index","start_byte","end_byte","snippet"]) {
  if (k in one) console.log(`  ${k} =`, typeof one[k] === "string" ? one[k].slice(0,60) : one[k])
}
process.exit(0)
