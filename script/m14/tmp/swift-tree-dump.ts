import { getParser } from "../../../src/ast/engine"
const src = `
protocol P: AnyObject { func req() -> Int; var v: Int { get } }
class A: NSObject, P { var x = 1; func req() -> Int { 0 } }
struct S: Equatable { let y: Int; init(y: Int) { self.y = y } }
enum E: String, CaseIterable { case a, b }
actor Act { func f() {} }
extension A: P { func req2() {} }
typealias T = Int
func free() {}
var g = 3
`
await getParser("swift")
const { parseFile } = await import("../../../src/ast/pool-worker")
const fs = await import("node:fs")
fs.writeFileSync("/tmp/sw-spec-probe.swift", src)
const r: any = await (parseFile as any)("/tmp/sw-spec-probe.swift", "/tmp")
console.log("symbols:", r.symbols.map((s:any)=>`${s.kind}:${s.name}@${s.range?.startLine}`).join(" | "))
const kinds: Record<string,number> = {}
for (const s of r.symbols) kinds[s.kind]=(kinds[s.kind]||0)+1
console.log("kinds:", JSON.stringify(kinds))
