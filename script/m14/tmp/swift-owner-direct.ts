// Call the ANALYZER directly — no engine, no parseFile, no project index. Isolates the analyzer's
// own owner arithmetic from everything the production entry point adds.
import { RealSwiftAnalyzer } from "../../../src/ast/real-swift-analyzer"
import { getParser } from "../../../src/ast/engine"
const src = `
final class PlainBox {
  func a() {}
}
final class DirectiveBox {
  #if canImport(Darwin)
  private let lock = 1
  #else
  private let lock = 2
  #endif
  func e() {}
}
`
await getParser("swift")
const a: any = new RealSwiftAnalyzer()
const r: any = a.analyze(src, "/x/gen.swift", "swift")
console.log("kind      name   owner")
for (const s of r.symbols ?? []) console.log(`${String(s.kind).padEnd(9)} ${String(s.name).padEnd(6)} ${s.ownerName ?? "-"}`)
