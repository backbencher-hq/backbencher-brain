// Size the POST-SCAN handler work that the [scan-cost] figure currently includes.
process.env.BB_NO_AUTO_REFRESH = "1"
import { readFileSync } from "node:fs"
const load = () => readFileSync("/proc/loadavg","utf8").trim().split(" ").slice(0,3).join(" ")
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const { openReadOnly } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler") as any
const mod: any = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
console.log("load:", load())
// openReadOnly is not exported; open the db the same way the handler does.
const { BrainDatabase } = await import("<corpus-root>/mcp/backbencher-brain/src/brain/database")
console.log("handler exports:", Object.keys(mod).join(", "))
