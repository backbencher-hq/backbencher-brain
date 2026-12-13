process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_DATA_DIR = "<corpus-root>/mcp/backbencher-brain/.bbdata-readonly"
import { DatabaseSync } from "node:sqlite"
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const res: any = await handler({ scope: "orphaned", limit: 2 } as any, { projectId } as any)
const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
console.log("published:", (text.match(/on ([\d,]+) relationship row/) ?? [])[1])
const p = "<corpus-root>/mcp/backbencher-brain/.bbdata-readonly/projects/" + projectId + "/brain.db"
const db = new DatabaseSync(p, { readOnly: true } as any)
console.log("direct count:", (db.prepare("SELECT COUNT(*) c FROM brain_relationship").get() as any).c)
console.log("BB_DATA_DIR:", process.env.BB_DATA_DIR)
