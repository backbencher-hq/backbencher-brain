import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const ctx: any = { projectId: getProjectId("<corpus-root>/bettercap"), projectPath: "<corpus-root>/bettercap" }
for (const [mode,target] of [["feature","session"],["project",undefined],["module","network"]]) {
  for (const fmt of ["markdown","json"]) {
    const r: any = await handler({ mode, target, format: fmt, maxTokens: 16000 }, ctx)
    const text = (r?.content ?? []).map((c:any)=>c?.text??"").join("")
    const bytes = Buffer.byteLength(text,"utf8")
    let est: number | null = null
    if (fmt === "json") est = JSON.parse(text).quality.budget.estimatedTokens
    else { const m = text.match(/budget: \w+ \((\d+)\/(\d+) tokens\)/); est = m ? Number(m[1]) : null }
    console.log(`${mode}/${fmt}: bytes=${bytes} est=${est} est*4=${est!==null?est*4:"?"} contract=${est!==null? est*4>=bytes : "?"}`)
  }
}
process.exit(0)
