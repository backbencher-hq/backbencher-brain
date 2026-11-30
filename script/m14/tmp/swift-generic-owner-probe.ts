// ISOLATE WHICH GENERIC FORM LOSES THE OWNER.
// H1: a GENERIC CLASS loses its members' owner  (`class Box<T>`)
// H2: a GENERIC METHOD loses its owner          (`func f<U>(...)` inside a plain class)
// Both appear in alamofire's Protected.swift, so they must be separated.
import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { writeFileSync } from "node:fs"
const src = `
final class GenericBox<Value> {
  func plainMethod(_ x: Value) {}
  func genericMethod<U>(_ x: U) {}
}
final class PlainBox {
  func plainMethod() {}
  func genericMethod<U>(_ x: U) {}
}
struct GenericStruct<T> {
  func inner(_ x: T) {}
}
`
writeFileSync("/tmp/sw-gen.swift", src)
await getParser("swift")
const r: any = await (parseFile as any)("/tmp/sw-gen.swift", "/tmp")
console.log("kind        name            owner")
for (const s of r.symbols ?? []) {
  console.log(`${String(s.kind).padEnd(11)} ${String(s.name).padEnd(15)} ${s.ownerName ?? "-"}`)
}
