import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const corpus = "<corpus-root>/bettercap"
const ctx: any = { projectId: getProjectId(corpus), projectPath: corpus }
const r: any = await handler({ mode: "feature", target: "session", format: "json", maxTokens: 16000 }, ctx)
const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
const d = JSON.parse(text)
const utf16 = text.length
const bytes = Buffer.byteLength(text, "utf8")
const est = d.quality.budget.estimatedTokens
console.log(`utf16len=${utf16} bytes=${bytes} diff=${bytes - utf16}`)
console.log(`ceil(utf16/4)=${Math.ceil(utf16 / 4)} ceil(bytes/4)=${Math.ceil(bytes / 4)} published est=${est}`)
console.log(`est*4=${est * 4} vs bytes=${bytes} -> short by ${bytes - est * 4}`)
// where are the multibyte chars?
const nonAscii = [...text].filter((ch) => ch.codePointAt(0)! > 127)
console.log(`non-ascii chars: ${nonAscii.length}, distinct: ${[...new Set(nonAscii)].slice(0, 12).join("")}`)
