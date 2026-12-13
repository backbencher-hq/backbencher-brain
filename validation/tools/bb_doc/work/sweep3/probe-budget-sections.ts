// Item 2: force a small budget and prove no REQUIRED section is silently dropped
// and that the shortfall is NAMED. Also proves the byte contract on the payload.
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const C = "<corpus-root>/bettercap"
const ctx: any = { projectId: getProjectId(C), projectPath: C }
const REQUIRED: Record<string, string[]> = {
  symbol: ["api", "behavior", "dependencies", "tests", "limitations"],
  project: ["architecture", "inventory", "risks", "documentation-map", "dependencies"],
  file: ["overview", "public-symbols", "dependencies", "risks"],
}
for (const [mode, target] of [["symbol", "NewArpSpoofer"], ["project", undefined], ["file", "network/arp.go"]] as any[]) {
  for (const mt of [1, 200, 1500, 8000]) {
    const r: any = await handler({ mode, target, format: "json", maxTokens: mt }, ctx)
    const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
    const d = JSON.parse(text)
    const ids = d.sections.map((s: any) => s.id)
    const missingRequired = (REQUIRED[mode] ?? []).filter((id) => !ids.includes(id))
    const bytes = Buffer.byteLength(text, "utf8")
    const est = d.quality.budget.estimatedTokens
    const shortfall = (d.unknowns ?? []).filter((u: any) => /cannot fit inside/.test(String(u.statement)))
    const trimmed = (d.quality.warnings ?? []).filter((w: string) => /trimmed to stay inside/.test(w))
    console.log(`\n${mode}${target ? ":" + target : ""} mt=${mt}`)
    console.log(`   sections: ${ids.join(",")}`)
    console.log(`   required missing: ${missingRequired.length ? missingRequired.join(",") : "NONE"}`)
    console.log(`   budget.passed=${d.quality.budget.passed} est*4>=bytes: ${est * 4} >= ${bytes} -> ${est * 4 >= bytes}`)
    console.log(`   shortfall named: ${shortfall.length ? shortfall[0].statement.slice(0, 130) : "no (fits)"}`)
    console.log(`   trimmed warning: ${trimmed.length ? trimmed[0] : "none"}`)
  }
}
process.exit(0)
