// Dump the calls/uses rows the objective-c analyzer emits for a fixture, so the GAP classes can be
// read off the analyzer's OWN output instead of inferred from the store.
//
//   npx tsx validation/second-lanes/objective-c/calls-probe.ts [fixture.m]
import { readFileSync } from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"
import { loadWebTreeSitter } from "../../../src/util/wasm"
import { RealObjectiveCAnalyzer } from "../../../src/ast/real-objective-c-analyzer"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../../..")
const fixture = process.argv[2] ?? path.join(ROOT, "validation/second-lanes/objective-c/fixtures/calls-probe.m")

async function main() {
  await ASTEngine.getParser("objective-c")
  const mod = await loadWebTreeSitter()
  const lang = await mod.Language.load(path.join(ROOT, "wasm/tree-sitter-objc.wasm"))
  const parser = new mod.Parser()
  parser.setLanguage(lang)
  const content = readFileSync(fixture, "utf8")
  const tree = parser.parse(content)
  const result: any = (new RealObjectiveCAnalyzer() as any).analyze(tree.rootNode, content, fixture)
  const lines = content.split("\n")
  console.log("== symbols ==")
  for (const s of result.symbols ?? []) {
    console.log(`  ${String(s.kind).padEnd(11)} ${s.name}${s.ownerName ? "  owner=" + s.ownerName : ""}  L${s.range?.startLine ?? "?"}`)
  }
  console.log("== calls / uses ==")
  for (const r of result.relationships ?? []) {
    if (r.type !== "calls" && r.type !== "uses") continue
    const src = (lines[(r.line_number ?? 1) - 1] ?? "").trim().slice(0, 82)
    console.log(`  ${String(r.type).padEnd(5)} ${String(r.source).padEnd(10)} -> ${String(r.target).padEnd(54)} L${r.line_number} conf=${r.confidence}`)
    console.log(`        md=${JSON.stringify(r.metadata ?? {})}`)
    console.log(`        | ${src}`)
  }
}
await main()
