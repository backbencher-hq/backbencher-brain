// DOC-015: does one answer carry TWO disagreeing freshness claims about the same file?
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const ctx: any = { projectId: getProjectId("<corpus-root>/bettercap"), projectPath: "<corpus-root>/bettercap" }
const r: any = await handler({ mode: "file", target: "main.go", format: "json", limit: 20 }, ctx)
const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
const d = JSON.parse(text)
for (const c of d.citations.filter((x: any) => x.kind === "finding")) {
  console.log(`citation ${c.path}: freshness=${c.freshness} confidence=${c.confidence}`)
}
console.log("")
console.log(`quality.references.stale = ${d.quality.references.stale}  (engine's own count over the SAME citations)`)
console.log(`quality.freshness.passed = ${d.quality.freshness.passed}, staleClaims=${d.quality.freshness.staleClaims}`)
console.log(`freshness block (handler) = ${JSON.stringify({fresh:d.freshness.fresh,stale:d.freshness.stale,missing:d.freshness.missing})}`)
process.exit(0)
