import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { writeFileSync } from "node:fs"

const src = `import Foundation

struct ByteBuffer {
  func readInteger() -> Int { 0 }
  var readerIndex: Int = 0
}
class Decoder {
  func decode() -> Int { 0 }
}
struct Pipeline {
  let buf: ByteBuffer = ByteBuffer()
  var dec: Decoder
  init(dec: Decoder) { self.dec = dec }
  func run(other: ByteBuffer) -> Int {
    let local = Decoder()
    let a = buf.readInteger()
    let b = other.readInteger()
    let c = local.decode()
    let d = dec.decode()
    let e = self.buf.readInteger()
    let n = buf.readerIndex
    let m = other.readerIndex
    return a + b + c + d + e + n + m
  }
}
`
writeFileSync("/tmp/sw-recv.swift", src)
await getParser("swift")
const r: any = await (parseFile as any)("/tmp/sw-recv.swift", "/tmp")
for (const typ of ["calls", "uses"]) {
  const rows = (r.relationships || []).filter((x: any) => x.type === typ)
  console.log(`--- ${typ} (${rows.length}) ---`)
  for (const e of rows) {
    console.log(`  ${e.source} -> ${e.target}  owner=${e.metadata?.owner ?? "-"} ev=${e.metadata?.ownerEvidence ?? "-"}`)
  }
}
