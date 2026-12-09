import { BrainDatabase } from "../../../../src/brain/database"
const pid = process.argv[2]!
const raw: any = await BrainDatabase.getRawInstance(pid, { readonly: true })
const r = raw.prepare("SELECT name, line_start, line_end, byte_start, byte_end, length(source_text) len, substr(source_text,1,200) head FROM brain_symbol WHERE project_id=? AND name='setupNmsRoutes'").get(pid) as any
console.log(JSON.stringify(r, null, 2))
process.exit(0)
