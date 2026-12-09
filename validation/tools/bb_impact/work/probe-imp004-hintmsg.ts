// IMP-004: does a hint-MISMATCH get the teaching refusal the code has, or a false "not found"?
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
// formatAmount exists in 10 places; every one of these hints names a file that does not carry it.
for (const file of ["lib/nope/none.dart", "lib/services/pms/stripe_service.dart", "README.md"]) {
  const r = await h({ symbol: "formatAmount", file }, { projectPath: proj, projectId: pid })
  const txt = r.content.map((i: any) => i.text).join("\n")
  const claimsNotFound = txt.includes("not found")
  const namesHintProblem = txt.toLowerCase().includes("hint") || txt.toLowerCase().includes("file")
  console.log(JSON.stringify({ file, refused: r.isError === true, claimsSymbolNotFound: claimsNotFound,
    explainsFileHint: namesHintProblem, msg: txt.slice(0, 150) }))
}
