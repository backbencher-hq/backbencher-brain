import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
const files = [
  "/home/ishaq2321/bb_tests/repositories/duckdb/tools/swift/duckdb-swift/Examples/SwiftUI/ExoplanetExplorer/ContentView.swift",
  "/home/ishaq2321/bb_tests/repositories/ghostty/macos/Sources/Helpers/MetalView.swift",
  "/home/ishaq2321/bb_tests/repositories/alamofire/watchOS Example/watchOS Example WatchKit Extension/ContentView.swift",
]
await getParser("swift")
for (const f of files) {
  try {
    const r: any = await (parseFile as any)(f, "swift")
    const rels = r.relationships || []
    const rends = rels.filter((x: any) => x.type === "renders")
    const impl = rels.filter((x: any) => x.type === "implements")
    const m: Record<string, number> = {}
    for (const x of rels) m[x.type] = (m[x.type] || 0) + 1
    console.log(f.split("/").slice(-1)[0], "| renders:", rends.length, JSON.stringify(rends.map((x:any)=>[x.source,String(x.target)])), "| implements:", impl.length, "| counts:", JSON.stringify(m))
  } catch (e: any) { console.log(f, "ERR", e.message) }
}
