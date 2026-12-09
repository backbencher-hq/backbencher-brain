// VIZ-005: page.number is ARITHMETIC (`floor(offset/maxNodes)+1`), not measured.
// It is wrong whenever pages are not all `maxNodes` long — which is exactly what the
// byte budget makes true: pages of 64, 152, 194... are all called "page 1" by the
// formula until offset reaches maxNodes.
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { getProjectId } from "../../../../src/util/project-id"
const root = process.argv[2] ?? "<corpus-root>/SampleApp"
const pid: any = getProjectId(root)
const h: any = createToolHandlers().bb_visualize
const ctx = { projectPath: root, projectId: pid }
const ask = async (a: any) => { const r = await h({ format: "json", ...a }, ctx); return JSON.parse(r.content.map((c: any) => c.text).join("\n")) }
// Byte-cut pages: each page is much shorter than maxNodes, so the arithmetic page
// number collapses every page of the first `maxNodes` rows into "page 1".
const rows: any[] = []
let offset: number | null = 0
for (let i = 0; i < 5 && offset !== null; i++) {
  const a = await ask({ maxNodes: 2000, offset })
  rows.push({ offset, delivered: a.data.nodes.length, pageNumber: a.summary.page?.number, pageReturned: a.summary.page?.returned })
  offset = a.summary.nextOffset
}
const numbers = rows.map((r) => r.pageNumber)
console.log(JSON.stringify({
  rows,
  pageNumbers: numbers,
  // Does any page AFTER the first share the first page's number?
  collidesWithFirst: numbers.slice(1).filter((n) => n === numbers[0]).length,
  monotone: numbers.every((n, i) => i === 0 || n > numbers[i - 1]),
  verdict: numbers.slice(1).every((n) => n !== numbers[0]) ? "GREEN" : "RED",
}, null, 1))
process.exit(0)
