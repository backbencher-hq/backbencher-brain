import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const ctx: any = { projectId: getProjectId("<corpus-root>/bettercap"), projectPath: "<corpus-root>/bettercap" }
const r: any = await handler({ mode: "project", format: "json", maxTokens: 1 }, ctx)
const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
const d = JSON.parse(text)
console.log("ALL unknowns:")
for (const u of d.unknowns ?? []) console.log(`  [${u.reason}] ${u.statement.slice(0, 170)}`)
console.log("")
console.log("warnings:", JSON.stringify(d.quality.warnings ?? []))
console.log("budget:", JSON.stringify(d.quality.budget))
console.log("any statement mentions 'tokens' or 'budget':", (d.unknowns ?? []).filter((u:any)=>/token|budget/i.test(u.statement)).map((u:any)=>u.reason+" :: "+u.statement.slice(0,140)))
process.exit(0)
