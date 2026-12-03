import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { classifyEdge } from "../script/m14/incoming-rule"

const files: Record<string,string> = JSON.parse(process.argv[2])
const parser = await getParser("javascript")
const analyzer = new RealJavaScriptAnalyzer()

const declCount = new Map<string, number>()
const kinds = new Map<string, Set<string>>()
const analyze = (fp: string, src: string) => {
  const tree = parser.parse(src)
  return analyzer.analyze(tree.rootNode, src, fp, undefined) as any
}
for (const [fp, src] of Object.entries(files)) {
  const res = analyze(fp, src)
  for (const s of res.symbols ?? []) {
    for (const k of new Set([s.name, s.qualifiedName].filter(Boolean) as string[])) {
      declCount.set(k, (declCount.get(k) ?? 0) + 1)
      const set = kinds.get(k) ?? new Set(); set.add(s.kind); kinds.set(k, set)
    }
  }
}
const res_all: any[] = []
const rows: any[] = []
for (const [fp, src] of Object.entries(files)) {
  const res = analyze(fp, src)
  for (const s of res.symbols ?? []) res_all.push({fp, name:s.name, q:s.qualifiedName, kind:s.kind})
  for (const r of res.relationships ?? []) {
    const tgt = String(r.target ?? r.to ?? "")
    const c = classifyEdge(declCount, kinds, tgt, null, undefined, r.type === "contains")
    rows.push({ type: r.type, tgt, outcome: c.outcome, meta: r.metadata ?? {}, line: r.metadata?.line ?? null })
  }
}
const summary: Record<string, Record<string, number>> = {}
for (const r of rows) { summary[r.type] ??= {}; summary[r.type][r.outcome] = (summary[r.type][r.outcome] ?? 0) + 1 }
console.log("SYMBOLS " + JSON.stringify(res_all))
console.log("SUMMARY " + JSON.stringify(summary))
for (const r of rows) console.log(`  ${r.type.padEnd(13)} ${String(r.outcome).padEnd(18)} tgt=${JSON.stringify(r.tgt)} meta=${JSON.stringify(r.meta)}`)
