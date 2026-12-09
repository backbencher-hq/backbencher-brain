import { BrainDatabase } from "../../../../src/brain/database"
const pid=process.argv[2]!
const raw:any=await BrainDatabase.getRawInstance(pid,{readonly:true})
const cols=raw.prepare("PRAGMA table_info(brain_security_flow)").all() as any[]
console.log("brain_security_flow columns:", cols.map((c:any)=>c.name).join(", "))
process.exit(0)
