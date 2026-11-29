import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
const files = [
  "/home/ishaq2321/bb_tests/repositories/alamofire/Source/Core/AFError.swift",
  "/home/ishaq2321/bb_tests/repositories/swift-nio/Sources/NIOCore/ByteBuffer-int.swift",
]
await getParser("swift")
for (const f of files) {
  const r: any = await (parseFile as any)(f, "/home/ishaq2321/bb_tests/repositories/alamofire")
  const m: Record<string, number> = {}
  for (const x of r.relationships || []) m[x.type] = (m[x.type] || 0) + 1
  console.log(f.split("/").pop(), "syms=", r.symbols.length, "rels=", (r.relationships||[]).length, JSON.stringify(m))
}
