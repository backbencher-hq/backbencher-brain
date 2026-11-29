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
const CASES: Array<[string, string]> = [
  ["simple", "class Box<T> { }"],
  ["bounded", "class Box<T extends Comparable> { }"],
  ["multi", "class Pair<K, V extends Number> { }"],
  ["generic method", "class A { <T> T id(T x) { x } }"],
  ["generic interface", "interface Repo<T> { T find() }"],
  ["generic enum", "enum E<T> { A }"],
  ["wildcard only", "class A { List<? extends Foo> xs }"],
]
for (const [label, src] of CASES) {
  const p = new ParserClass(); p.setLanguage(grammar)
  const t = p.parse(src)
  const res = a.analyze(t.rootNode, src, "X.groovy")
  const tps = (res.symbols ?? []).filter((s: any) => s.metadata?.isTypeParameter)
  console.log(`${label.padEnd(18)} -> ${tps.map((s: any) => `${s.name}:${s.kind}${s.ownerName ? "@" + s.ownerName : ""}${s.metadata.bound ? "<:" + s.metadata.bound : ""}`).join(", ") || "(none)"}`)
}
