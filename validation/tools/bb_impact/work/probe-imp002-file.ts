// IMP-002: `file` must REFUSE a hint naming another copy, never relabel to it.
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
const cases = [
  { name: "formatAmount picked copy", args: { symbol: "formatAmount", file: "lib/core/utils/cms_currency.dart" } },
  { name: "formatAmount OTHER copy", args: { symbol: "formatAmount", file: "lib/services/currency/currency_service.dart" } },
  { name: "formatAmount absent file", args: { symbol: "formatAmount", file: "lib/nope/none.dart" } },
  { name: "StripeService other copy", args: { symbol: "StripeService", file: "functions/services/stripe_service.js" } },
  { name: "unique + wrong file", args: { symbol: "WalletResult", file: "lib/core/utils/cms_currency.dart" } },
]
for (const c of cases) {
  const r = await h(c.args, { projectPath: proj, projectId: pid })
  const txt = r.content.map((i: any) => i.text).join("\n")
  if (r.isError) { console.log(`${c.name}: REFUSED (isError=${r.isError}) :: ${txt.slice(0, 160)}`); continue }
  const j = JSON.parse(txt)
  console.log(`${c.name}: ANSWERED root=${j.data.root.file}:${j.data.root.line} direct=${j.summary.directCount}`)
}
