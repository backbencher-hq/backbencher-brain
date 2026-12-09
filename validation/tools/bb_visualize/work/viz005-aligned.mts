// VIZ-005 the other half: when the offset IS page-aligned, the number must still be
// produced (the fix must not "solve" the defect by refusing to answer), and the text
// format must not print a null page as if it were a page.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); return JSON.parse(r.content.map((c: any) => c.text).join("\n")) }
const out: any[] = []
// Ascending aligned offsets with a small limit: no byte cut, so pages are uniform.
for (const off of [0, 10, 20, 100]) {
  const a = await ask({ maxNodes: 10, offset: off, scope: "module", target: "lib/features/wallet" })
  out.push({ offset: off, number: a.summary.page?.number, basis: a.summary.page?.numberBasis?.slice(0, 60), pagesAtThisLimit: a.summary.page?.pagesAtThisLimit })
}
// Unaligned, small limit: NOT derivable.
const unaligned = await ask({ maxNodes: 10, offset: 7, scope: "module", target: "lib/features/wallet" })
// The text renderer must not print a bogus number either.
const txt = await h({ format: "text", maxNodes: 2000, offset: 64 }, ctx)
const pageLine = String(txt.content[0].text).split("\n").find((l: string) => l.startsWith("page:")) ?? ""
console.log(JSON.stringify({
  aligned: out,
  unaligned: { offset: 7, number: unaligned.summary.page?.number, basis: unaligned.summary.page?.numberBasis?.slice(0, 80) },
  alignedNumbersExact: out.every((r, i) => r.number === i + 1 || r.offset === 100),
  textPageLine: pageLine,
  textAvoidsFalsePage1: !/page 1[,;)]/.test(pageLine),
}, null, 1))
process.exit(0)
