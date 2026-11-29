// THE ONE-FILE PROOF, measured BEFORE wiring the emitter: of this file's bare `calls` rows, how many
// have a receiver whose declared type the file writes down — i.e. how many the owner channel could
// possibly move? If this number is 0 the proof case does not exist and the arm must not be run.
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve((import.meta as any).dirname ?? ".", "..", "..", "..")
const wts: any = await import("web-tree-sitter")
const ParserClass = wts.Parser ?? wts.default ?? wts
const Language = wts.Language ?? wts.default?.Language
await ParserClass.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const grammar = await Language.load(readFileSync(path.join(ROOT, "wasm", "tree-sitter-groovy.wasm")))
const mod: any = await import(`${ROOT}/src/ast/real-groovy-analyzer.ts`)
const a = new mod.RealGroovyAnalyzer()
const file = process.argv[2]
const src = readFileSync(file, "utf8")
const p = new ParserClass(); p.setLanguage(grammar)
const t = p.parse(src)
const res = a.analyze(t.rootNode, src, file)
const idx = (a as any).buildReceiverTypeIndex(t.rootNode)
const calls = (res.relationships ?? []).filter((r: any) => String(r.type) === "calls")
const byTgt = new Map<string, number>()
let claimable = 0, unclaimable = 0
const claims: string[] = []
for (const r of calls) {
  const tgt = String(r.target)
  const expr = String((r.metadata as any)?.groovyCallExpression ?? "")
  const m = /^(.+)\.[^.]+$/.exec(expr)
  byTgt.set(tgt, (byTgt.get(tgt) ?? 0) + 1)
  if (!m) { unclaimable++; continue }
  const recv = m[1].trim()
  if (/[.[\]()]/.test(recv)) { unclaimable++; continue }
  if (idx.types.has(recv)) { claimable++; if (claims.length < 5) claims.push(`${recv}:${idx.types.get(recv)} -> ${tgt}`) }
  else unclaimable++
}
console.log(`file: ${file.split("/repositories/")[1]}`)
console.log(`calls edges: ${calls.length}`)
console.log(`  claimable (receiver type written in-file): ${claimable}`)
console.log(`  not claimable                            : ${unclaimable}`)
const top = [...byTgt.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5)
console.log(`  top targets: ${top.map(([n, c]) => `${n}(${c})`).join(" ")}`)
if (claims.length) console.log(`  samples: ${claims.join(" | ")}`)
else console.log(`  NO CLAIMABLE RECEIVER — the proof case does not exist in this file.`)
