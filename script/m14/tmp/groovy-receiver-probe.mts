// PROBE the inert receiver-type index: does it find the declared types a file states, and does it
// record conflicts instead of guessing? Emits nothing — it only reads metadata.receiverTypeIndex.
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
const parser = new ParserClass(); parser.setLanguage(grammar)
const tree = parser.parse(src)
const res = a.analyze(tree.rootNode, src, file)
console.log(`file: ${file}`)
console.log(`receiverTypeIndex (INERT):`, JSON.stringify(res.metadata?.receiverTypeIndex, null, 2))
console.log(`edges carrying metadata.owner: ${(res.relationships ?? []).filter((r: any) => r.metadata?.owner).length}  (must be 0 — inert)`)
// Which names WERE recorded, and is the proof case's receiver among them?
const idx = (a as any).buildReceiverTypeIndex(tree.rootNode)
console.log("recorded names:", [...idx.types.entries()].map(([n, t]: any) => `${n}:${t}`).join("  "))
console.log("urlMappingsHolder recorded?", idx.types.has("urlMappingsHolder"))
