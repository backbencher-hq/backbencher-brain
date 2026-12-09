// IMP-004 gate: a WRONG file hint must be distinguishable from an UNKNOWN SYMBOL.
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
let fail = 0
const check = (l: string, ok: boolean, d = "") => { if (!ok) { fail++; console.log(`  FAIL ${l} ${d}`) } else console.log(`  ok   ${l}`) }

// (1) WRONG hint on a symbol that exists 10 times
for (const file of ["lib/nope/none.dart", "lib/services/pms/stripe_service.dart", "README.md"]) {
  const r = await h({ symbol: "formatAmount", file }, { projectPath: proj, projectId: pid })
  const t = r.content.map((i: any) => i.text).join("\n")
  check(`wrong hint '${file}' refuses`, r.isError === true)
  check(`  … does NOT claim the symbol is unknown`, !t.includes("not found"))
  check(`  … names the hint as the problem`, t.includes("file hint"))
  check(`  … reports how many copies exist`, t.includes("10 stored symbol"))
}
// (2) genuinely absent symbol keeps the unknown-symbol message
const absent = await h({ symbol: "zzzNoSuchSymbolXyzQqq99" }, { projectPath: proj, projectId: pid })
const at = absent.content.map((i: any) => i.text).join("\n")
check("absent symbol still says not found", absent.isError && at.includes("not found"))
check("absent symbol does not blame a hint", !at.includes("file hint"))
// (3) absent symbol WITH a hint explains the hint cannot help
const absentHint = await h({ symbol: "zzzNoSuchSymbolXyzQqq99", file: "lib/nope/x.dart" }, { projectPath: proj, projectId: pid })
const aht = absentHint.content.map((i: any) => i.text).join("\n")
check("absent symbol + hint says the hint cannot help", absentHint.isError && aht.includes("cannot help"))
// (4) a CORRECT hint still answers
const good = await h({ symbol: "formatAmount", file: "lib/core/utils/cms_currency.dart" }, { projectPath: proj, projectId: pid })
check("correct hint still answers", !good.isError)
console.log(fail === 0 ? "\nIMP-004: GREEN" : `\nIMP-004: RED (${fail} failures)`)
process.exitCode = fail === 0 ? 0 : 1
