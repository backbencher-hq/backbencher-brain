import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const ctx: any = { projectId: getProjectId("<corpus-root>/bettercap"), projectPath: "<corpus-root>/bettercap" }
const r: any = await handler({ mode: "feature", target: "session", format: "markdown", maxTokens: 16000 }, ctx)
const text = (r?.content ?? []).map((c:any)=>c?.text??"").join("")
const bytes = Buffer.byteLength(text,"utf8"), utf16 = text.length
const m = text.match(/budget: (\w+) \((\d+)\/(\d+) tokens\)/)
console.log(`utf16len=${utf16} bytes=${bytes} diff=${bytes-utf16}`)
console.log(`declared=${m?.[2]} declared*4=${Number(m?.[2])*4} bytes=${bytes} short=${bytes-Number(m?.[2])*4}`)
const na = [...text].filter(c=>c.codePointAt(0)!>127)
console.log(`non-ascii count=${na.length} distinct=${JSON.stringify([...new Set(na)])}`)
